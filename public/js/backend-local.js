// Demo backend: same interface as backend-firebase.js, stored in localStorage.
// Used automatically while firebase-config.js still has placeholder values.
export const mode = 'local';

const K_USERS = 'oipwt_users', K_SESSION = 'oipwt_session';
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const err = code => Object.assign(new Error(code), { code });
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

async function hash(s) {
  if (crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  return btoa(s);
}

let authListeners = [];
function current() {
  const uid = read(K_SESSION, null);
  const u = uid && read(K_USERS, {})[uid];
  return u ? { uid, name: u.name, email: u.email, emailVerified: false, providers: ['password'], created: u.created || '', lastSignIn: u.lastSignIn || '' } : null;
}
const emit = () => { const u = current(); authListeners.forEach(cb => cb(u)); };

export function onAuth(cb) {
  authListeners.push(cb);
  setTimeout(() => cb(current()));
  return () => { authListeners = authListeners.filter(x => x !== cb); };
}
export async function signInEmail(email, pw) {
  const users = read(K_USERS, {});
  const hit = Object.entries(users).find(([, u]) => u.email === email.trim().toLowerCase());
  if (!hit || hit[1].pw !== await hash(pw)) throw err('auth/invalid-credential');
  users[hit[0]].lastSignIn = new Date().toUTCString(); write(K_USERS, users);
  write(K_SESSION, hit[0]); emit();
}
export async function signUpEmail(name, email, pw) {
  const users = read(K_USERS, {});
  email = email.trim().toLowerCase();
  if (Object.values(users).some(u => u.email === email)) throw err('auth/email-already-in-use');
  if (pw.length < 6) throw err('auth/weak-password');
  const uid = uuid();
  users[uid] = { name: name || email.split('@')[0], email, pw: await hash(pw), created: new Date().toUTCString(), lastSignIn: new Date().toUTCString() };
  write(K_USERS, users); write(K_SESSION, uid); emit();
  return current();
}
export async function signInGoogle() { throw err('auth/demo-google'); }
export async function signOut() { localStorage.removeItem(K_SESSION); emit(); }
export async function resetPassword() { throw err('auth/demo-reset'); }
export const currentUser = () => current();

// ── Profile & security (demo) ──
async function checkPw(pw) {
  const uid = read(K_SESSION, null), users = read(K_USERS, {});
  if (!pw) throw err('auth/missing-password');
  if (users[uid]?.pw !== await hash(pw)) throw err('auth/wrong-password');
  return [uid, users];
}
export async function updateName(name) {
  const uid = read(K_SESSION, null), users = read(K_USERS, {});
  users[uid].name = name; write(K_USERS, users); return current();
}
export async function changePassword(cur, next) {
  if (next.length < 6) throw err('auth/weak-password');
  const [uid, users] = await checkPw(cur); users[uid].pw = await hash(next); write(K_USERS, users);
}
export async function changeEmail(cur, email) {
  const [uid, users] = await checkPw(cur);
  email = email.trim().toLowerCase();
  if (Object.entries(users).some(([id, u]) => id !== uid && u.email === email)) throw err('auth/email-already-in-use');
  users[uid].email = email; write(K_USERS, users); emit();
}
export async function sendVerification() { throw err('auth/demo-verify'); }
export async function deleteAccount(cur) {
  const [uid, users] = await checkPw(cur);
  delete users[uid]; write(K_USERS, users);
  localStorage.removeItem(`oipwt_works_${uid}`); localStorage.removeItem(`oipwt_catalog_${uid}`);
  localStorage.removeItem(K_SESSION); emit();
}

const key = uid => `oipwt_works_${uid}`;
const subs = {};
const notify = uid => subs[uid]?.forEach(f => f());

export function subscribeWorks(uid, cb) {
  const fire = () => cb(read(key(uid), []));
  (subs[uid] ||= new Set()).add(fire);
  setTimeout(fire);
  return () => subs[uid].delete(fire);
}
export async function addWork(uid, data) {
  const list = read(key(uid), []);
  const id = uuid();
  list.push({ ...data, id, createdAt: Date.now() });
  write(key(uid), list); notify(uid);
  return id;
}
export async function addMany(uid, items) {
  const list = read(key(uid), []);
  const ids = items.map(() => uuid());
  items.forEach((d, i) => list.push({ ...d, id: ids[i], createdAt: Date.now() + i }));
  write(key(uid), list); notify(uid);
  return ids;
}
export async function updateWork(uid, id, data) {
  write(key(uid), read(key(uid), []).map(w => (w.id === id ? { ...w, ...data, updatedAt: Date.now() } : w)));
  notify(uid);
}
export async function deleteWork(uid, id) {
  write(key(uid), read(key(uid), []).filter(w => w.id !== id));
  notify(uid);
}

const catKey = uid => `oipwt_catalog_${uid}`;
const catSubs = {};
export function subscribeCatalog(uid, cb) {
  const fire = () => { const c = read(catKey(uid), null); cb(c ? { clients: c.clients || [], version: c.version || 1, me: c.me || '', notDupes: c.notDupes || [], daysOff: c.daysOff || [], onCall: c.onCall || [], projectStart: c.projectStart || '' } : { clients: [], version: 0, me: '', notDupes: [], daysOff: [], onCall: [], projectStart: '' }); };
  (catSubs[uid] ||= new Set()).add(fire);
  setTimeout(fire);
  return () => catSubs[uid].delete(fire);
}
export async function saveCatalog(uid, cat) {
  write(catKey(uid), { clients: cat.clients, version: cat.version || 0, me: cat.me || '', notDupes: cat.notDupes || [], daysOff: cat.daysOff || [], onCall: cat.onCall || [], projectStart: cat.projectStart || '' });
  catSubs[uid]?.forEach(f => f());
}
