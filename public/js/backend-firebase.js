// Firebase backend: Auth (email/password + Google) and Firestore.
// Data layout: users/{uid}/works/{workId}
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  updateProfile, GoogleAuthProvider, signInWithPopup, signOut as fbSignOut, sendPasswordResetEmail,
  EmailAuthProvider, reauthenticateWithCredential, reauthenticateWithPopup, updatePassword,
  verifyBeforeUpdateEmail, sendEmailVerification, deleteUser,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  getFirestore, collection, addDoc, updateDoc, deleteDoc, doc, onSnapshot, query, orderBy, serverTimestamp, writeBatch, setDoc, getDocs,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js?v=20261212d';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

export const mode = 'firebase';

const toUser = u => u && ({
  uid: u.uid,
  name: u.displayName || (u.email || '').split('@')[0],
  email: u.email,
  photo: u.photoURL,
  emailVerified: !!u.emailVerified,
  providers: u.providerData.map(p => p.providerId),   // 'password', 'google.com'
  created: u.metadata?.creationTime || '',
  lastSignIn: u.metadata?.lastSignInTime || '',
});
export const currentUser = () => toUser(auth.currentUser);

export const onAuth = cb => onAuthStateChanged(auth, u => cb(toUser(u)));
export const signInEmail = (email, pw) => signInWithEmailAndPassword(auth, email, pw);
export async function signUpEmail(name, email, pw) {
  const cred = await createUserWithEmailAndPassword(auth, email, pw);
  if (name) await updateProfile(cred.user, { displayName: name });
  return toUser(auth.currentUser);
}
export const signInGoogle = () => signInWithPopup(auth, new GoogleAuthProvider());
export const signOut = () => fbSignOut(auth);
export const resetPassword = email => sendPasswordResetEmail(auth, email);

// ── Profile & security ──
// Sensitive changes need a fresh sign-in: password users confirm their current password,
// Google users confirm in a Google popup.
async function reauth(currentPassword) {
  const u = auth.currentUser;
  if (u.providerData.some(p => p.providerId === 'password')) {
    if (!currentPassword) throw Object.assign(new Error('Enter your current password.'), { code: 'auth/missing-password' });
    await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, currentPassword));
  } else {
    await reauthenticateWithPopup(u, new GoogleAuthProvider());
  }
}
export async function updateName(name) { await updateProfile(auth.currentUser, { displayName: name }); return currentUser(); }
export async function changePassword(currentPassword, newPassword) { await reauth(currentPassword); await updatePassword(auth.currentUser, newPassword); }
export async function changeEmail(currentPassword, newEmail) { await reauth(currentPassword); await verifyBeforeUpdateEmail(auth.currentUser, newEmail); }
export const sendVerification = () => sendEmailVerification(auth.currentUser);
export async function deleteAccount(currentPassword) {
  await reauth(currentPassword);
  const uid = auth.currentUser.uid;
  const snap = await getDocs(worksCol(uid));
  for (let i = 0; i < snap.docs.length; i += 400) {
    const batch = writeBatch(db);
    snap.docs.slice(i, i + 400).forEach(d => batch.delete(d.ref));
    await batch.commit();
  }
  await deleteDoc(doc(db, 'users', uid, 'meta', 'catalog'));
  await deleteUser(auth.currentUser);
}

const worksCol = uid => collection(db, 'users', uid, 'works');

export function subscribeWorks(uid, cb, onError) {
  const q = query(worksCol(uid), orderBy('date', 'desc'));
  return onSnapshot(q, snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }))), onError);
}
export const addWork = async (uid, data) => (await addDoc(worksCol(uid), { ...data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() })).id;
export const updateWork = (uid, id, data) => updateDoc(doc(db, 'users', uid, 'works', id), { ...data, updatedAt: serverTimestamp() });
export const deleteWork = (uid, id) => deleteDoc(doc(db, 'users', uid, 'works', id));

export async function addMany(uid, list) {
  const ids = [];
  for (let i = 0; i < list.length; i += 400) {
    const batch = writeBatch(db);
    list.slice(i, i + 400).forEach(w => { const ref = doc(worksCol(uid)); ids.push(ref.id); batch.set(ref, { ...w, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }); });
    await batch.commit();
  }
  return ids;
}

// Per-user catalog of clients and their interfaces: users/{uid}/meta/catalog
const catalogDoc = uid => doc(db, 'users', uid, 'meta', 'catalog');
export function subscribeCatalog(uid, cb, onError) {
  return onSnapshot(catalogDoc(uid), s => cb(s.exists() ? { clients: s.data().clients || [], version: s.data().version || 1, me: s.data().me || '', notDupes: s.data().notDupes || [], daysOff: s.data().daysOff || [], onCall: s.data().onCall || [], projectStart: s.data().projectStart || '' } : { clients: [], version: 0, me: '', notDupes: [], daysOff: [], onCall: [], projectStart: '' }), onError);
}
export const saveCatalog = (uid, cat) => setDoc(catalogDoc(uid), { clients: cat.clients, version: cat.version || 0, me: cat.me || '', notDupes: cat.notDupes || [], daysOff: cat.daysOff || [], onCall: cat.onCall || [], projectStart: cat.projectStart || '', updatedAt: serverTimestamp() });
