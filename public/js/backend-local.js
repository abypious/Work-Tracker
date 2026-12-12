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
  return u ? { uid, name: u.name, email: u.email } : null;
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
  write(K_SESSION, hit[0]); emit();
}
export async function signUpEmail(name, email, pw) {
  const users = read(K_USERS, {});
  email = email.trim().toLowerCase();
  if (Object.values(users).some(u => u.email === email)) throw err('auth/email-already-in-use');
  if (pw.length < 6) throw err('auth/weak-password');
  const uid = uuid();
  users[uid] = { name: name || email.split('@')[0], email, pw: await hash(pw) };
  write(K_USERS, users); write(K_SESSION, uid); emit();
  return current();
}
export async function signInGoogle() { throw err('auth/demo-google'); }
export async function signOut() { localStorage.removeItem(K_SESSION); emit(); }
export async function resetPassword() { throw err('auth/demo-reset'); }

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
  list.push({ ...data, id: uuid(), createdAt: Date.now() });
  write(key(uid), list); notify(uid);
}
export async function addMany(uid, items) {
  const list = read(key(uid), []);
  items.forEach((d, i) => list.push({ ...d, id: uuid(), createdAt: Date.now() + i }));
  write(key(uid), list); notify(uid);
}
export async function updateWork(uid, id, data) {
  write(key(uid), read(key(uid), []).map(w => (w.id === id ? { ...w, ...data, updatedAt: Date.now() } : w)));
  notify(uid);
}
export async function deleteWork(uid, id) {
  write(key(uid), read(key(uid), []).filter(w => w.id !== id));
  notify(uid);
}
