// Firebase backend: Auth (email/password + Google) and Firestore.
// Data layout: users/{uid}/works/{workId}
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  updateProfile, GoogleAuthProvider, signInWithPopup, signOut as fbSignOut, sendPasswordResetEmail,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  getFirestore, collection, addDoc, updateDoc, deleteDoc, doc, onSnapshot, query, orderBy, serverTimestamp, writeBatch,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

export const mode = 'firebase';

const toUser = u => u && ({
  uid: u.uid,
  name: u.displayName || (u.email || '').split('@')[0],
  email: u.email,
  photo: u.photoURL,
});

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

const worksCol = uid => collection(db, 'users', uid, 'works');

export function subscribeWorks(uid, cb, onError) {
  const q = query(worksCol(uid), orderBy('date', 'desc'));
  return onSnapshot(q, snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }))), onError);
}
export const addWork = (uid, data) => addDoc(worksCol(uid), { ...data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
export const updateWork = (uid, id, data) => updateDoc(doc(db, 'users', uid, 'works', id), { ...data, updatedAt: serverTimestamp() });
export const deleteWork = (uid, id) => deleteDoc(doc(db, 'users', uid, 'works', id));

export async function addMany(uid, list) {
  for (let i = 0; i < list.length; i += 400) {
    const batch = writeBatch(db);
    list.slice(i, i + 400).forEach(w => batch.set(doc(worksCol(uid)), { ...w, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    await batch.commit();
  }
}
