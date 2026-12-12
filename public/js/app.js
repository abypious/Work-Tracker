import { firebaseConfig } from './firebase-config.js?v=20261212e';
import { WORK_TYPES, STATUSES, OWNER_COLORS, INTERFACE_TYPES, ENDPOINT_WORDS, NAME_STOP_WORDS, PRIORITIES, CLIENT_STATUSES, ENVIRONMENTS, DEFAULT_CATEGORIES, LEGACY_TYPES, ENDPOINTS, PATTERNS, TICKET_URL, typeById } from './config.js?v=20261212e';

const configured = !!firebaseConfig?.apiKey && !firebaseConfig.apiKey.startsWith('YOUR_') && !new URLSearchParams(location.search).has('demo');
// The company client list is optional: it's left out of the public deployment (new accounts import the sheet instead).
const CLIENT_MASTER = await import('./client-master.js?v=20261212e').then(m => m.CLIENT_MASTER || []).catch(() => []);
const api = configured ? await import('./backend-firebase.js?v=20261212e') : await import('./backend-local.js?v=20261212e');

/* ═══════════ helpers ═══════════ */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const dayDiff = (a, b) => Math.round((a - b) / 864e5);
const startOfWeek = d => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); return addDays(x, -((x.getDay() + 6) % 7)); };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const fmtDate = s => { const d = parseYmd(s); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
const num = v => (Number.isFinite(+v) ? +v : 0);
const fmtH = h => (Math.round(h * 10) / 10).toLocaleString();
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const ts = w => w.createdAt?.toMillis?.() ?? w.createdAt ?? 0;
const sortDesc = list => [...list].sort((a, b) => (a.date === b.date ? ts(b) - ts(a) : a.date < b.date ? 1 : -1));
const inRange = (w, from, to) => w.date >= from && w.date <= to;
const countBy = (list, fn) => list.reduce((m, w) => { const k = fn(w); m[k] = (m[k] || 0) + 1; return m; }, {});
const ticketUrl = t => { const m = String(t ?? '').trim().match(/^#?(\d+)$/); return m ? TICKET_URL.replace('{id}', m[1]) : ''; };
const ticketLink = t => (ticketUrl(t) ? `<a class="ticket-link" href="${esc(ticketUrl(t))}" target="_blank" rel="noopener" title="Open ticket in Greenpine">${esc(t)}</a>` : esc(t));
const listJoin = a => (a.length > 1 ? `${a.slice(0, -1).join(', ')} & ${a.at(-1)}` : a.join(''));
const uniq = list => [...new Set(list.filter(Boolean))];
const byName = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });
// Ownership ("my job" vs "others") only applies to types with owner !== false (not QA).
const typeHasOwner = t => typeById(t).owner !== false;
const isMine = w => typeHasOwner(w.type) && w.isMine !== false;
const isOthers = w => typeHasOwner(w.type) && w.isMine === false;
const NO_OWNER_LABELS = WORK_TYPES.filter(t => t.owner === false).map(t => t.label).join(', ');
const ownBadge = w => (typeHasOwner(w.type)
  ? `<span class="own ${isMine(w) ? 'mine' : 'others'}">${isMine(w) ? 'My job' : 'Others'}</span>`
  : '<span class="own na">n/a</span>');

// ── Categories ("Other" work) ──
// Old resync/incident entries are read as type "other" with that category.
const normalizeWork = w => (LEGACY_TYPES[w.type] ? { ...w, type: LEGACY_TYPES[w.type].type, category: w.category || LEGACY_TYPES[w.type].category } : w);
function allCategories() {
  const out = [];
  [...DEFAULT_CATEGORIES, ...state.works.map(w => w.category)].forEach(c => { if (c && !out.some(x => sameName(x, c))) out.push(c); });
  return out;
}

// ── Interface type + pattern detection from interface names ──
// "Attendance_Bizom_API_To_Swastik_Masala_API" → { type: 'Attendance', pattern: 'api-api' }
function parseInterfaceName(name, client = '') {
  const tokens = String(name || '').split(/[_\s\-.|/]+/).filter(Boolean);
  const lower = tokens.map(t => t.toLowerCase());
  const ep = t => ENDPOINT_WORDS[t];
  let pattern = '';
  const ti = lower.indexOf('to');
  if (ti > 0) {
    let from = null, to = null;
    for (let i = ti - 1; i >= 0 && !from; i--) from = ep(lower[i]) || null;
    for (let i = lower.length - 1; i > ti && !to; i--) to = ep(lower[i]) || null;
    if (from && to) pattern = `${from}-${to}`.toLowerCase();
  }
  const clientTok = new Set(String(client).toLowerCase().split(/[_\s\-.,()&/]+/).filter(t => t.length > 1));
  const lead = [];
  let i = 0;
  while (i < tokens.length && clientTok.has(lower[i])) i++;   // skip a leading client name
  for (; i < tokens.length; i++) {
    if (ep(lower[i]) || NAME_STOP_WORDS.includes(lower[i]) || clientTok.has(lower[i])) break;
    lead.push(tokens[i]);
  }
  // only trust it when something recognisable follows the type words
  const type = lead.length && lead.length < tokens.length
    ? lead.map(t => (/^[A-Z0-9]{2,4}$/.test(t) ? t : t[0].toUpperCase() + t.slice(1).toLowerCase())).join(' ') : '';
  return { type: type ? canonicalType(type) : '', pattern };
}
function allInterfaceTypes() {
  const out = [];
  [...INTERFACE_TYPES, ...state.works.map(w => w.ifaceType)].forEach(t => { if (t && !out.some(x => sameName(x, t))) out.push(t); });
  return out;
}
// "primary sale" → "Primary Sales" (case / trailing-s insensitive match to known types)
function canonicalType(t) {
  const k = s => s.toLowerCase().replace(/\s+/g, ' ').trim().replace(/s$/, '');
  return allInterfaceTypes().find(x => k(x) === k(t)) || t.trim();
}
const itypeCell = w => (w.ifaceType ? `<span class="itype">${esc(w.ifaceType)}</span>` : '<span class="zero">–</span>');

// ── Integration patterns (Enhancements) / status ──
const patternLabel = id => PATTERNS.find(x => x.id === id)?.label || '';
function statusCell(w) {
  if (typeById(w.type).pattern) return w.pattern ? `<span class="pattern">${esc(patternLabel(w.pattern))}</span>` : '<span class="pattern none">No pattern</span>';
  return `<span class="status ${esc(w.status)}">${esc(STATUSES.find(x => x.id === w.status)?.label || '')}</span>`;
}

// ── Document links ──
const safeUrl = u => { try { const x = new URL(String(u || '').trim()); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; } };
const withScheme = u => { u = String(u || '').trim(); return u && !/^[a-z][\w+.-]*:/i.test(u) ? 'https://' + u : u; };
// Pull a readable document name out of a link (SharePoint, OneDrive, Confluence, Jira, plain file URLs…).
// Links that only carry an ID (Google Docs, SharePoint share links) return '' → user types the name.
function docNameFromUrl(raw) {
  let u; try { u = new URL(withScheme(raw)); } catch { return ''; }
  const clean = v => { try { v = decodeURIComponent(v.replace(/\+/g, ' ')); } catch { /* keep raw */ } return v.trim(); };
  for (const k of ['file', 'filename', 'FileName', 'name', 'title', 'dn']) {
    const v = u.searchParams.get(k);
    if (v) return clean(v).split('/').pop();
  }
  const idp = u.searchParams.get('id') || u.searchParams.get('RootFolder');
  if (idp && /\.\w{2,5}$/.test(idp)) return clean(idp).split('/').pop();
  const segs = u.pathname.split('/').filter(Boolean).map(clean);
  const action = /^(edit|view|preview|htmlview|copy|pub|present|viewpage\.action|doc2?\.aspx|wopiframe\.aspx|allitems\.aspx|view\.aspx|blob|raw|download)$/i;
  const structural = /^(d|u|r|s|g|e|w|x|p|b|f|o|:\w:|_layouts|\d+|document|spreadsheets|presentation|forms|file|files|pages|display|spaces|wiki|sites|personal|drive|folders|browse)$/i;
  while (segs.length && action.test(segs.at(-1))) segs.pop();
  const c = segs.at(-1);
  if (!c || structural.test(c)) return '';
  const looksLikeId = c.length >= 20 && !/[\s.]/.test(c) && /\d/.test(c) && /[a-z]/.test(c) && /[A-Z]/.test(c);
  return looksLikeId ? '' : c;
}
function docLink(w) {
  const u = safeUrl(w.docUrl);
  if (!u) return w.docName ? esc(w.docName) : '<span class="zero">–</span>';
  return `<a class="doc-link" href="${esc(u)}" target="_blank" rel="noopener noreferrer" title="${esc(w.docName ? w.docName + ' · ' + u : u)}">📄 ${esc(w.docName || docNameFromUrl(u) || 'Open document')}</a>`;
}
const sameName = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

function toast(msg, isError = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast show' + (isError ? ' error' : '');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.className = 'toast'), 2600);
}

const AUTH_ERRORS = {
  'auth/invalid-credential': 'Wrong email or password.',
  'auth/wrong-password': 'Wrong email or password.',
  'auth/user-not-found': 'No account with that email.',
  'auth/invalid-email': 'Please enter a valid email.',
  'auth/email-already-in-use': 'An account with this email already exists. Sign in instead.',
  'auth/weak-password': 'Password must be at least 6 characters.',
  'auth/popup-closed-by-user': 'Google sign-in was cancelled.',
  'auth/too-many-requests': 'Too many attempts. Try again in a few minutes.',
  'auth/demo-google': 'Google sign-in needs Firebase. Use email + password in demo mode.',
  'auth/demo-reset': 'Password reset needs Firebase to be configured.',
  'auth/configuration-not-found': 'Firebase Authentication is not set up. In the Firebase console open Authentication → Get started and enable Email/Password.',
  'auth/operation-not-allowed': 'This sign-in method is disabled. Enable it in Firebase console → Authentication → Sign-in method.',
  'auth/missing-password': 'Enter your current password.',
  'auth/requires-recent-login': 'For security, please sign out and sign in again, then retry.',
  'auth/demo-verify': 'Email verification needs Firebase to be configured.',
  'auth/popup-blocked': 'Your browser blocked the Google popup. Allow popups and retry.',
  'auth/user-mismatch': 'Please confirm with the same Google account you are signed in with.',
  'auth/unauthorized-domain': 'This domain is not authorised in Firebase → Authentication → Settings.',
};
const authMsg = e => AUTH_ERRORS[e?.code] || e?.message || 'Something went wrong.';

/* ═══════════ state ═══════════ */
const today = new Date();
const state = {
  user: null,
  works: [],
  catalog: { clients: [], version: null, me: '', notDupes: [], daysOff: [] },   // client list from the DB
  dupCache: null,
  dirOpen: new Set(),   // client rows with the interface list expanded
  dupTab: '',
  dupOverride: false,
  worksLoaded: false,
  unsub: null,
  unsubCat: null,
  dashClient: '',
  selClient: null,
  clientSearch: '',
  view: 'dashboard',
  period: 'month',
  anchor: new Date(),
  filters: { q: '', client: '', type: '', owner: '', status: '', from: '', to: '' },
  report: { from: `${today.getFullYear()}-01-01`, to: ymd(today), client: '', autoFrom: true },
  charts: {},
  editing: null,
  authMode: 'signin',
};

/* ═══════════ Chart.js defaults ═══════════ */
Chart.defaults.color = '#9b96b8';
Chart.defaults.borderColor = '#2b2647';
Chart.defaults.font.family = 'Inter, system-ui, sans-serif';
Chart.defaults.font.size = 12;
Chart.defaults.plugins.tooltip.backgroundColor = '#1e1a35';
Chart.defaults.plugins.tooltip.borderColor = '#3a3460';
Chart.defaults.plugins.tooltip.borderWidth = 1;
Chart.defaults.plugins.tooltip.padding = 10;
Chart.defaults.plugins.tooltip.cornerRadius = 10;

function chart(id, cfg) {
  state.charts[id]?.destroy();
  state.charts[id] = new Chart($('#' + id), cfg);
}

/* ═══════════ AUTH ═══════════ */
function setAuthMode(mode) {
  state.authMode = mode;
  $$('[data-auth-tab]').forEach(b => b.classList.toggle('active', b.dataset.authTab === mode));
  $$('.signup-only').forEach(el => el.classList.toggle('hidden', mode !== 'signup'));
  $$('.signin-only').forEach(el => el.classList.toggle('hidden', mode !== 'signin'));
  $('#auth-submit').textContent = mode === 'signup' ? 'Create account' : 'Sign in';
  $('#auth-form [name=password]').autocomplete = mode === 'signup' ? 'new-password' : 'current-password';
  $('#auth-error').textContent = '';
}

async function withBusy(btn, fn) {
  btn.disabled = true;
  try { await fn(); } finally { btn.disabled = false; }
}

function bindAuth() {
  $$('[data-auth-tab]').forEach(b => b.addEventListener('click', () => setAuthMode(b.dataset.authTab)));
  $('#auth-form').addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target;
    const email = f.email.value.trim(), pw = f.password.value, name = f.name.value.trim();
    if (!email || !pw) { $('#auth-error').textContent = 'Email and password are required.'; return; }
    withBusy($('#auth-submit'), async () => {
      try {
        if (state.authMode === 'signup') {
          const u = await api.signUpEmail(name, email, pw);
          if (u && state.user) { state.user = { ...state.user, ...u }; paintUser(); }
        } else {
          await api.signInEmail(email, pw);
        }
      } catch (err) { $('#auth-error').textContent = authMsg(err); }
    });
  });
  $('#google-btn').addEventListener('click', e => withBusy(e.currentTarget, async () => {
    try { await api.signInGoogle(); } catch (err) { $('#auth-error').textContent = authMsg(err); }
  }));
  $('#forgot-btn').addEventListener('click', async () => {
    const email = $('#auth-form').email.value.trim();
    if (!email) { $('#auth-error').textContent = 'Enter your email above first.'; return; }
    try { await api.resetPassword(email); toast('Password reset email sent.'); } catch (err) { $('#auth-error').textContent = authMsg(err); }
  });
  $('#signout-btn').addEventListener('click', () => api.signOut());
}

function paintUser() {
  const u = state.user;
  const av = $('#avatar');
  av.title = `${u.name} · ${u.email}`;
  if (u.photo) { av.style.backgroundImage = `url("${u.photo}")`; av.textContent = ''; }
  else { av.style.backgroundImage = ''; av.textContent = (u.name || '?').split(/\s+/).map(p => p[0]).slice(0, 2).join('').toUpperCase(); }
}

function onUser(user) {
  $('#boot').classList.add('hidden');
  state.unsub?.(); state.unsub = null;
  state.unsubCat?.(); state.unsubCat = null;
  state.worksLoaded = false;
  state.catalog = { clients: [], version: null, notDupes: [] };
  state.dupCache = null;
  state.user = user;
  if (!user) {
    state.works = [];
    state.catalog = { clients: [], version: null, notDupes: [] };
    state.worksLoaded = false;
    $('#app').classList.add('hidden');
    $('#auth-screen').classList.remove('hidden');
    $('#auth-form').reset();
    setAuthMode('signin');
    return;
  }
  $('#auth-screen').classList.add('hidden');
  $('#app').classList.remove('hidden');
  paintUser();
  state.unsub = api.subscribeWorks(user.uid, list => { state.works = sortDesc(list.map(normalizeWork)); state.dupCache = null; state.worksLoaded = true; maybeSetupCatalog(); refreshClientLists(); render(); },
    err => toast('Could not load data: ' + (err?.message || err), true));
  state.unsubCat = api.subscribeCatalog(user.uid, cat => { state.catalog = { clients: cat.clients || [], version: cat.version ?? 0, me: cat.me || '', notDupes: cat.notDupes || [], daysOff: cat.daysOff || [], onCall: cat.onCall || [], projectStart: cat.projectStart || '' }; state.dupCache = null; applyProjectStart(); maybeSetupCatalog(); refreshClientLists(); render(); },
    err => toast('Could not load clients: ' + (err?.message || err), true));
  render();
}

/* ═══════════ NAV ═══════════ */
const VIEW_META = {
  dashboard: ['Insights', 'Your work at a glance: enhancements, CRs, QA and other work'],
  clients: ['Clients', 'Client-wise insights: work types, interfaces and tickets for each client'],
  profile: ['Profile', 'Your account, security and data'],
  directory: ['Client list', 'Your clients and the interfaces mapped to each one, saved in your account'],
  log: ['Work log', 'Every ticket you have touched. Click a row to edit it.'],
  oncall: ['On-call', 'Your on-call weeks: weekday evenings after work, weekends and holidays'],
  dupes: ['Duplicates', 'Suspected duplicate entries and look-alike names. Check each one, then merge, delete or mark as not duplicates.'],
  report: ['Performance report', 'Pull this out for your appraisal or yearly review'],
};
function setView(v) {
  state.view = v;
  $$('.nav [data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === v));
  $$('.view').forEach(s => s.classList.toggle('hidden', s.id !== 'view-' + v));
  $('#page-title').textContent = VIEW_META[v][0];
  $('#page-sub').textContent = VIEW_META[v][1];
  $('#period-ctl').classList.toggle('hidden', v !== 'dashboard' && v !== 'clients');
  $('#dash-client').classList.toggle('hidden', v !== 'dashboard');
  render();
}
function render() {
  if (!state.user) return;
  updateDupBadge();
  if (state.view === 'dashboard') renderDashboard();
  else if (state.view === 'clients') renderClients();
  else if (state.view === 'directory') renderDirectory();
  else if (state.view === 'profile') renderProfile();
  else if (state.view === 'log') renderLog();
  else if (state.view === 'dupes') renderDupes();
  else if (state.view === 'oncall') renderOnCall();
  else renderReport();
}

/* ═══════════ CLIENT CATALOG (stored in the DB) ═══════════ */
// users/{uid}/meta/catalog → { version, me, clients: [{ name, group: 'mine' | 'other', interfaces: [], priority, env, oipPoc, oipSpoc, bizomPoc, bizomSpoc, status }] }
const CATALOG_VERSION = 3;
const DETAIL_FIELDS = ['priority', 'env', 'oipPoc', 'oipSpoc', 'bizomPoc', 'bizomSpoc', 'status'];
const GROUP_LABEL = { mine: 'My client', other: 'Other client' };
const catClient = name => state.catalog.clients.find(c => sameName(c.name, name));
const listedClients = group => state.catalog.clients.filter(c => !group || c.group === group).map(c => c.name).sort(byName);
const groupOf = name => catClient(name)?.group || null;   // null = not in list (only found in old work)

// Everything that appears anywhere: list + any client found in logged work (for filters & stats).
function clientNames() {
  const out = [];
  [...state.catalog.clients.map(c => c.name), ...state.works.map(w => w.client)]
    .forEach(n => { if (n && !out.some(x => sameName(x, n))) out.push(n); });
  return out.sort(byName);
}
// Interfaces mapped to a client in the DB.
const mappedInterfaces = client => [...(catClient(client)?.interfaces || [])].sort(byName);
// Mapped + any interface used in work for that client (for stats).
function interfacesFor(client) {
  const out = [];
  [...mappedInterfaces(client), ...state.works.filter(w => sameName(w.client, client)).map(w => w.iface)]
    .forEach(n => { if (n && !out.some(x => sameName(x, n))) out.push(n); });
  return out.sort(byName);
}
const canonical = (list, name) => list.find(x => sameName(x, name)) || name.trim();
const cloneCat = () => ({ version: state.catalog.version, me: state.catalog.me || '', notDupes: [...(state.catalog.notDupes || [])], daysOff: (state.catalog.daysOff || []).map(d => ({ ...d })), onCall: [...(state.catalog.onCall || [])], projectStart: state.catalog.projectStart || '', clients: state.catalog.clients.map(c => ({ ...c, group: c.group || 'other', interfaces: [...(c.interfaces || [])] })) });
const pickDetails = src => Object.fromEntries(DETAIL_FIELDS.map(k => [k, String(src[k] ?? '').trim()]));
// Does a POC name from the client master refer to the signed-in user?
function nameMatchesUser(poc) {
  if (!poc || !state.user) return false;
  if (sameName(poc, state.user.name)) return true;
  const a = poc.trim().split(/\s+/)[0].toLowerCase(), b = String(state.user.name || '').trim().split(/\s+/)[0].toLowerCase();
  return a.length >= 3 && a === b;
}
const peopleOf = field => uniq(state.catalog.clients.map(c => c[field]).filter(Boolean)).sort(byName);

async function writeCatalog(cat) {
  state.catalog = cat;
  state.dupCache = null;
  refreshClientLists();
  await api.saveCatalog(state.user.uid, cat);
}
async function saveToCatalog(client, iface = null, group = 'other', details = null) {
  const cat = cloneCat();
  let c = cat.clients.find(x => sameName(x.name, client)), changed = false;
  if (!c) { c = { name: client.trim(), group, interfaces: [], ...pickDetails(details || { status: 'Active' }) }; cat.clients.push(c); changed = true; }
  [].concat(iface || []).forEach(i => { if (i && !c.interfaces.some(x => sameName(x, i))) { c.interfaces.push(i.trim()); changed = true; } });
  if (changed) await writeCatalog(cat);
}
async function removeFromCatalog(client, iface = null) {
  const cat = cloneCat();
  if (iface) { const c = cat.clients.find(x => sameName(x.name, client)); if (c) c.interfaces = c.interfaces.filter(i => !sameName(i, iface)); }
  else cat.clients = cat.clients.filter(x => !sameName(x.name, client));
  await writeCatalog(cat);
}

// First load of an account: copy the starter list into the DB as "My clients",
// keep anything already saved, and map every client/interface found in existing work.
let migrating = false;
async function maybeSetupCatalog() {
  if (migrating || !state.worksLoaded || state.catalog.version == null || state.catalog.version >= CATALOG_VERSION) return;
  migrating = true;
  try {
    const v = state.catalog.version;
    const cat = cloneCat();
    const hadGroup = new Set(state.catalog.clients.filter(c => c.group).map(c => c.name.toLowerCase()));
    // v2: map every client/interface found in existing work
    if (v < 2) {
      state.works.forEach(w => {
        if (!w.client) return;
        let c = cat.clients.find(x => sameName(x.name, w.client));
        if (!c) { c = { name: w.client, group: 'other', interfaces: [] }; cat.clients.push(c); }
        if (w.iface && !c.interfaces.some(i => sameName(i, w.iface))) c.interfaces.push(w.iface);
      });
    }
    // v3: import the client master (details + new clients). My clients = OIP POC is me.
    if (v < 3) {
      const me = cat.me || CLIENT_MASTER.map(m => m.oipPoc).find(nameMatchesUser) || '';
      cat.me = me;
      CLIENT_MASTER.forEach(m => {
        let c = cat.clients.find(x => sameName(x.name, m.name));
        const mineByPoc = !!me && sameName(m.oipPoc, me);
        if (!c) { c = { name: m.name, group: mineByPoc ? 'mine' : 'other', interfaces: [] }; cat.clients.push(c); }
        else if (!hadGroup.has(c.name.toLowerCase())) c.group = mineByPoc ? 'mine' : 'other';
        Object.assign(c, pickDetails(m));
      });
    }
    cat.version = CATALOG_VERSION;
    await writeCatalog(cat);
  } catch (err) { toast('Could not set up client list: ' + (err?.message || err), true); }
  finally { migrating = false; }
}

function fillClientSelect(sel, first) {
  const v = sel.value;
  sel.innerHTML = `<option value="">${first}</option>` + clientNames().map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
  sel.value = clientNames().includes(v) ? v : '';
}
function refreshClientLists() {
  fillClientSelect($('#dash-client'), 'All clients');
  fillClientSelect($('#f-client'), 'All clients');
  fillClientSelect($('#r-client'), 'All clients');
  state.dashClient = $('#dash-client').value;
  state.filters.client = $('#f-client').value;
  state.report.client = $('#r-client').value;
}

/* ═══════════ PERIODS ═══════════ */
function rangeFor(period, a) {
  if (period === 'week') { const s = startOfWeek(a); return { start: s, end: addDays(s, 6) }; }
  if (period === 'month') return { start: new Date(a.getFullYear(), a.getMonth(), 1), end: new Date(a.getFullYear(), a.getMonth() + 1, 0) };
  return { start: new Date(a.getFullYear(), 0, 1), end: new Date(a.getFullYear(), 11, 31) };
}
function shiftAnchor(period, a, dir) {
  const x = new Date(a);
  if (period === 'week') x.setDate(x.getDate() + 7 * dir);
  else if (period === 'month') { x.setDate(1); x.setMonth(x.getMonth() + dir); }
  else x.setFullYear(x.getFullYear() + dir);
  return x;
}
function periodLabel(period, a) {
  if (period === 'year') return String(a.getFullYear());
  if (period === 'month') return `${MONTHS_LONG[a.getMonth()]} ${a.getFullYear()}`;
  const { start, end } = rangeFor('week', a);
  return `${start.getDate()} ${MONTHS[start.getMonth()]} – ${end.getDate()} ${MONTHS[end.getMonth()]}`;
}
function buckets(period, start, end) {
  if (period === 'year') return { labels: MONTHS, idx: w => parseYmd(w.date).getMonth() };
  const n = dayDiff(end, start) + 1;
  const labels = Array.from({ length: n }, (_, i) => {
    const d = addDays(start, i);
    return period === 'week' ? `${DOW[i]} ${d.getDate()}` : String(d.getDate());
  });
  return { labels, idx: w => dayDiff(parseYmd(w.date), start) };
}
function workingDays(start, end) {
  const stop = end > today ? today : end;
  let n = 0;
  for (let d = new Date(start); d <= stop; d = addDays(d, 1)) if (d.getDay() % 6 !== 0) n++;
  return n;
}

function bindPeriod() {
  $$('#period-seg button').forEach(b => b.addEventListener('click', () => {
    state.period = b.dataset.period;
    $$('#period-seg button').forEach(x => x.classList.toggle('active', x === b));
    render();
  }));
  $('#prev-btn').addEventListener('click', () => { state.anchor = shiftAnchor(state.period, state.anchor, -1); render(); });
  $('#next-btn').addEventListener('click', () => { state.anchor = shiftAnchor(state.period, state.anchor, 1); render(); });
}

/* ═══════════ DASHBOARD ═══════════ */
function delta(cur, prev) {
  if (!cur && !prev) return '';
  const d = cur - prev;
  if (d === 0) return `<span class="delta flat">= last ${state.period}</span>`;
  return `<span class="delta ${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${Math.abs(Math.round(d * 10) / 10)}</span>`;
}
function spark(values) {
  const max = Math.max(1, ...values);
  const v = values.length > 16 ? values.slice(-16) : values;
  return `<div class="spark">${v.map(x => `<i style="height:${Math.max(6, (x / max) * 100)}%"></i>`).join('')}</div>`;
}

function renderDashboard() {
  const { start, end } = rangeFor(state.period, state.anchor);
  const prevR = rangeFor(state.period, shiftAnchor(state.period, state.anchor, -1));
  const [from, to] = [ymd(start), ymd(end)];
  const base = state.dashClient ? state.works.filter(w => sameName(w.client, state.dashClient)) : state.works;
  const cur = base.filter(w => inRange(w, from, to));
  const prev = base.filter(w => inRange(w, ymd(prevR.start), ymd(prevR.end)));
  $('#period-label').textContent = periodLabel(state.period, state.anchor);

  const B = buckets(state.period, start, end);
  const perBucket = fn => { const a = Array(B.labels.length).fill(0); cur.forEach(w => { const i = B.idx(w); if (i >= 0 && i < a.length) a[i] += fn(w); }); return a; };
  // sparklines stop at today so future (empty) days don't flatten them
  const todayIdx = ymd(today) >= from && ymd(today) <= to ? B.idx({ date: ymd(today) }) : B.labels.length - 1;
  const sp = arr => arr.slice(0, todayIdx + 1);

  // KPIs
  const mine = cur.filter(isMine), pMine = prev.filter(isMine), othersN = cur.filter(isOthers).length;
  const itypes = Object.entries(countBy(cur.filter(w => w.ifaceType), w => w.ifaceType)).sort((a, b) => b[1] - a[1]);
  const pTypes = uniq(prev.map(w => w.ifaceType)).length;
  const days = uniq(cur.map(w => w.date)).length, pDays = uniq(prev.map(w => w.date)).length;
  const clients = uniq(cur.map(w => w.client)), ifaces = uniq(cur.map(w => w.iface));
  const wd = workingDays(start, end);
  const elapsedActive = perBucket(() => 1).map(x => (x ? 1 : 0));

  $('#kpis').innerHTML = [
    { lbl: 'Work items', val: cur.length, unit: 'tasks', sub: `${delta(cur.length, prev.length)} vs last ${state.period}`, sp: sp(perBucket(() => 1)) },
    { lbl: 'My job', val: mine.length, unit: 'tasks', sub: `${pct(mine.length, mine.length + othersN)}% own · ${othersN} for others ${delta(mine.length, pMine.length)}`, sp: sp(perBucket(w => (isMine(w) ? 1 : 0))) },
    { lbl: 'Interface types', val: itypes.length, unit: 'types', sub: `${itypes[0] ? `Top: ${esc(itypes[0][0])} (${itypes[0][1]})` : 'none set yet'} ${delta(itypes.length, pTypes)}`, sp: null },
    { lbl: 'Active days', val: days, unit: wd ? `/ ${wd} days` : 'days', sub: `${pct(days, wd)}% of working days ${delta(days, pDays)}`, sp: sp(elapsedActive) },
    { lbl: 'Clients served', val: clients.length, unit: 'clients', sub: `${ifaces.length} interfaces touched`, sp: null },
  ].map(k => `
    <div class="kpi"><div style="min-width:0">
      <div class="lbl">${k.lbl}</div>
      <div class="val">${k.val}<small>${k.unit}</small></div>
      <div class="sub">${k.sub}</div>
    </div>${k.sp ? spark(k.sp) : ''}</div>`).join('');

  // Type strip
  const byType = countBy(cur, w => w.type), pByType = countBy(prev, w => w.type);
  const strip = $('#type-strip');
  strip.style.setProperty('--n', WORK_TYPES.length);
  strip.innerHTML = WORK_TYPES.map(t => {
    const n = byType[t.id] || 0;
    const tl = cur.filter(w => w.type === t.id);
    const m = tl.filter(isMine).length, o = tl.filter(isOthers).length, d = tl.filter(w => safeUrl(w.docUrl)).length;
    return `<div class="tcard" style="--c:${t.color}">
      <div class="top"><span>${esc(t.label)}</span>${delta(n, pByType[t.id] || 0)}</div>
      <div class="n">${n}</div>
      <div class="meta">${t.category && n ? esc(Object.entries(countBy(tl, w => w.category || 'Uncategorised')).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([c, k]) => `${c} ${k}`).join(' · ')) : t.owner === false ? (t.doc ? `${d} with document` : '&nbsp;') : `${m} mine · ${o} others`}</div></div>`;
  }).join('');

  // Trend
  $('#trend-sub').textContent = state.period === 'year' ? 'per month' : 'per day';
  chart('chart-trend', {
    type: 'bar',
    data: {
      labels: B.labels,
      datasets: WORK_TYPES.map(t => ({
        label: t.label, backgroundColor: t.color, borderRadius: 4, maxBarThickness: 30, stack: 's',
        data: perBucket(w => (w.type === t.id ? 1 : 0)),
      })),
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, pointStyle: 'circle', boxWidth: 8, padding: 16 } } },
      scales: {
        x: { stacked: true, grid: { display: false } },
        y: { stacked: true, beginAtZero: true, ticks: { precision: 0 }, grid: { color: '#231f3b' }, border: { display: false } },
      },
    },
  });

  // Type donut
  const typeCounts = WORK_TYPES.map(t => byType[t.id] || 0);
  donut('chart-type', WORK_TYPES.map(t => t.label), typeCounts, WORK_TYPES.map(t => t.color));
  $('#type-center').innerHTML = `<b>${cur.length}</b><span>tasks</span>`;
  $('#type-legend').innerHTML = WORK_TYPES.map((t, i) => legendItem(t.label, t.color, typeCounts[i], cur.length)).join('');

  // Owner donut
  const others = othersN;
  donut('chart-owner', ['My job', "Others' job"], [mine.length, others], [OWNER_COLORS.mine, OWNER_COLORS.others]);
  $('#owner-center').innerHTML = `<b>${pct(mine.length, mine.length + others)}%</b><span>my own</span>`;
  $('#owner-legend').innerHTML = legendItem('My job', OWNER_COLORS.mine, mine.length, mine.length + others) + legendItem("Others' job", OWNER_COLORS.others, others, mine.length + others)
    + (NO_OWNER_LABELS ? `<li class="muted" style="border:none">${esc(NO_OWNER_LABELS)} not counted here</li>` : '');

  // Clients
  const clientTop = Object.entries(countBy(cur, w => w.client)).sort((a, b) => b[1] - a[1]).slice(0, 6);
  chart('chart-clients', {
    type: 'bar',
    data: {
      labels: clientTop.map(c => c[0]),
      datasets: [
        { label: 'My job', backgroundColor: OWNER_COLORS.mine, borderRadius: 4, data: clientTop.map(([c]) => cur.filter(w => w.client === c && isMine(w)).length) },
        { label: 'Others', backgroundColor: OWNER_COLORS.others, borderRadius: 4, data: clientTop.map(([c]) => cur.filter(w => w.client === c && isOthers(w)).length) },
      ],
    },
    options: {
      indexAxis: 'y', responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: { x: { stacked: true, beginAtZero: true, ticks: { precision: 0 }, grid: { color: '#231f3b' } }, y: { stacked: true, grid: { display: false } } },
    },
  });

  // Interfaces
  const ifTop = Object.entries(countBy(cur, w => `${w.iface}\u0000${w.client}`)).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const ifMax = ifTop[0]?.[1] || 1;
  $('#iface-list').innerHTML = ifTop.length
    ? ifTop.map(([k, n]) => { const [i, c] = k.split('\u0000'); return `<li><div class="row"><span>${esc(i)} <small>· ${esc(c)}</small></span><b>${n}</b></div><div class="bar"><i style="width:${(n / ifMax) * 100}%"></i></div></li>`; }).join('')
    : '<li class="empty-mini">No data for this period</li>';

  renderHeatmap(state.anchor.getFullYear(), base);
  renderClientBreakdown(cur);
  renderPatterns(cur);
  renderCategories(cur);
  renderInterfaceTypes(cur);

  // Recent
  const recent = cur.slice(0, 8);
  $('#recent').innerHTML = recent.length ? recent.map(w => `
    <div class="recent-row" data-edit="${esc(w.id)}">
      <span class="muted">${fmtDate(w.date)}</span>
      <span>${typePill(w.type, w.category)}</span>
      <span style="min-width:0"><div class="t">${ticketLink(w.ticket)}</div><div class="s">${esc(w.client)} · ${esc(w.iface)}</div></span>
      ${ownBadge(w)}
    </div>`).join('') : `<div class="empty">Nothing logged for ${esc(periodLabel(state.period, state.anchor))} yet.</div>`;
}

function donut(id, labels, data, colors) {
  const empty = data.every(v => !v);
  chart(id, {
    type: 'doughnut',
    data: { labels: empty ? ['None'] : labels, datasets: [{ data: empty ? [1] : data, backgroundColor: empty ? ['#262142'] : colors, borderWidth: 0, spacing: empty ? 0 : 2, borderRadius: 4 }] },
    options: { cutout: '74%', responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { enabled: !empty } } },
  });
}
const legendItem = (label, color, v, total) => `<li><span class="dot" style="background:${color}"></span>${esc(label)}<span class="v">${v}</span><span class="p">${pct(v, total)}%</span></li>`;
const typePill = (id, cat) => { const t = typeById(id); return `<span class="pill" style="--c:${t.color}">${esc(t.label)}${cat && t.category ? ` · ${esc(cat)}` : ''}</span>`; };

function renderHeatmap(year, list = state.works) {
  $('#heat-title').textContent = `Activity · ${year}${state.dashClient ? ' · ' + state.dashClient : ''}`;
  const counts = countBy(list.filter(w => w.date.startsWith(year + '-')), w => w.date);
  const first = new Date(year, 0, 1), last = new Date(year, 11, 31);
  let html = '<span class="m"></span>' + DOW.map((d, i) => `<span class="d">${i % 2 === 0 ? d : ''}</span>`).join('');
  let lastMonth = -1;
  for (let wk = startOfWeek(first); wk <= last; wk = addDays(wk, 7)) {
    const monthStart = [0, 1, 2, 3, 4, 5, 6].map(i => addDays(wk, i)).find(d => d.getDate() === 1 && d.getFullYear() === year);
    const m = monthStart ? monthStart.getMonth() : (wk < first ? 0 : -1);
    if (m >= 0 && m !== lastMonth) { html += `<span class="m">${MONTHS[m]}</span>`; lastMonth = m; } else html += '<span class="m"></span>';
    for (let i = 0; i < 7; i++) {
      const d = addDays(wk, i);
      if (d.getFullYear() !== year) { html += '<span class="c out"></span>'; continue; }
      const ds = ymd(d), n = counts[ds] || 0, kind = dayKind(ds), lbl = dayLabel(ds);
      const lvl = n === 0 ? 0 : n === 1 ? 1 : n === 2 ? 2 : n <= 4 ? 3 : 4;
      const ps = state.catalog.projectStart, pre = ps && ds < ps ? ' pre' : '', st = ps === ds ? ' start' : '';
      html += `<span class="c ${lvl ? 'l' + lvl : ''} ${kind ? 'k-' + kind : ''}${pre}${st}${isOnCall(ds) ? ' oncall' : ''}" data-day="${ds}" title="${fmtDate(ds)}${st ? ' · ★ Started on the OIP project' : pre ? ' · before you joined the project' : ''}${lbl ? ` · ${esc(lbl)}` : ''}${isOnCall(ds) ? ' · On-call' : ''}: ${n} task${n === 1 ? '' : 's'}"></span>`;
    }
  }
  $('#heatmap').innerHTML = html;
}

function renderInterfaceTypes(cur) {
  const rows = Object.entries(countBy(cur, w => w.ifaceType || '')).filter(([t]) => t).sort((a, b) => b[1] - a[1]);
  const unset = cur.filter(w => !w.ifaceType).length;
  const max = rows[0]?.[1] || 1;
  $('#itype-sub').textContent = `${rows.length} type${rows.length === 1 ? '' : 's'}${unset ? ` · ${unset} without a type` : ''}`;
  $('#itype-list').innerHTML = rows.length ? rows.slice(0, 10).map(([t, n]) => {
    const tl = cur.filter(w => w.ifaceType === t);
    const mix = WORK_TYPES.map(x => [x, tl.filter(w => w.type === x.id).length]).filter(([, k]) => k).map(([x, k]) => `${x.short} ${k}`).join(' · ');
    return `<li><div class="row"><span>${esc(t)} <small>· ${mix}</small></span><b>${n} <small>${pct(n, cur.length)}%</small></b></div><div class="bar"><i style="width:${(n / max) * 100}%"></i></div></li>`;
  }).join('') : '<li class="empty-mini">No interface types set in this period</li>';
}

function renderCategories(cur) {
  const ctypes = WORK_TYPES.filter(t => t.category);
  $('#category-card').classList.toggle('hidden', !ctypes.length);
  if (!ctypes.length) return;
  const l = cur.filter(w => typeById(w.type).category);
  const rows = Object.entries(countBy(l, w => w.category || 'Uncategorised')).sort((a, b) => b[1] - a[1]);
  const max = rows[0]?.[1] || 1;
  $('#category-sub').textContent = `${l.length} item${l.length === 1 ? '' : 's'} · ${rows.length} categor${rows.length === 1 ? 'y' : 'ies'}`;
  $('#category-list').innerHTML = rows.length ? rows.map(([c, n]) => {
    const cl = l.filter(w => (w.category || 'Uncategorised') === c);
    return `<li><div class="row"><span>${esc(c)} <small>· ${cl.filter(isMine).length} mine · ${cl.filter(isOthers).length} others</small></span><b>${n} <small>${pct(n, l.length)}%</small></b></div><div class="bar"><i style="width:${(n / max) * 100}%"></i></div></li>`;
  }).join('') : '<li class="empty-mini">No other work in this period</li>';
}

function renderPatterns(cur) {
  const ptypes = WORK_TYPES.filter(t => t.pattern);
  $('#pattern-card').classList.toggle('hidden', !ptypes.length);
  if (!ptypes.length) return;
  const l = cur.filter(w => typeById(w.type).pattern);
  const counts = countBy(l.filter(w => w.pattern), w => w.pattern);
  const max = Math.max(1, ...Object.values(counts));
  $('#pattern-sub').textContent = `${l.length} ${ptypes.map(t => t.short).join(' + ')} · source → target`;
  $('#pattern-matrix').innerHTML = `<thead><tr><th>From \\ To</th>${ENDPOINTS.map(e => `<th>${e}</th>`).join('')}</tr></thead><tbody>`
    + ENDPOINTS.map(a => `<tr><td>${a}</td>${ENDPOINTS.map(b => {
      const n = counts[`${a}-${b}`.toLowerCase()] || 0;
      return `<td class="cell ${n ? '' : 'zero'}" title="${a} to ${b}: ${n}" style="background:rgba(124,92,255,${n ? 0.12 + (n / max) * 0.6 : 0.04})">${n || '·'}</td>`;
    }).join('')}</tr>`).join('') + '</tbody>';
  const ranked = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const none = l.filter(w => !w.pattern).length;
  $('#pattern-list').innerHTML = ranked.length
    ? ranked.map(([id, n]) => `<li><div class="row"><span>${esc(patternLabel(id))}</span><b>${n} <small>${pct(n, l.length)}%</small></b></div><div class="bar"><i style="width:${(n / max) * 100}%"></i></div></li>`).join('')
      + (none ? `<li class="muted">${none} without a pattern</li>` : '')
    : `<li class="empty-mini">No ${esc(ptypes.map(t => t.label).join(' / '))} in this period</li>`;
}

function clientRowsFor(list) {
  const groups = {};
  list.forEach(w => (groups[w.client] ||= []).push(w));
  return Object.entries(groups).map(([c, l]) => ({
    c, l, total: l.length, mine: l.filter(isMine).length,
    counts: WORK_TYPES.map(t => l.filter(w => w.type === t.id).length),
    ifaces: uniq(l.map(w => w.iface)).length, hours: l.reduce((s, w) => s + num(w.hours), 0),
    last: l.reduce((m, w) => (w.date > m ? w.date : m), ''),
  })).sort((a, b) => b.total - a.total || byName(a.c, b.c));
}
function renderClientBreakdown(cur) {
  const rows = clientRowsFor(cur);
  $('#cb-head').innerHTML = `<tr><th>Client</th>${WORK_TYPES.map(t => `<th class="num" title="${esc(t.label)}" style="color:${t.color}">${esc(t.short)}</th>`).join('')}<th class="num">Total</th><th class="num">Mine</th><th class="num">Interfaces</th><th>Last worked</th></tr>`;
  $('#cb-body').innerHTML = rows.map(r => `<tr data-client-go="${esc(r.c)}">
    <td>${esc(r.c)}</td>${r.counts.map(n => `<td class="num ${n ? '' : 'zero'}">${n || '–'}</td>`).join('')}
    <td class="num"><b>${r.total}</b></td><td class="num">${r.mine}</td><td class="num">${r.ifaces}</td>
    <td class="muted">${r.last ? fmtDate(r.last) : ''}</td></tr>`).join('');
  $('#cb-empty').classList.toggle('hidden', rows.length > 0);
}

/* ═══════════ WORK LOG ═══════════ */
function filteredWorks() {
  const f = state.filters, q = f.q.trim().toLowerCase();
  return state.works.filter(w =>
    (!f.client || sameName(w.client, f.client)) &&
    (!f.type || w.type === f.type) &&
    (!f.owner || (f.owner === 'mine' ? isMine(w) : isOthers(w))) &&
    (!f.status || w.status === f.status) &&
    (!f.from || w.date >= f.from) &&
    (!f.to || w.date <= f.to) &&
    (!q || [w.ticket, w.client, w.iface, w.ifaceType, w.notes, w.docName, w.category, patternLabel(w.pattern)].some(v => String(v || '').toLowerCase().includes(q))));
}
function renderLog() {
  const list = filteredWorks();
  const statusLabel = id => STATUSES.find(s => s.id === id)?.label || '';
  $('#log-body').innerHTML = list.map(w => `
    <tr data-edit="${esc(w.id)}">
      <td style="white-space:nowrap">${fmtDate(w.date)}</td>
      <td>${typePill(w.type, w.category)}</td>
      <td class="ticket">${ticketLink(w.ticket)}</td>
      <td>${esc(w.client)}</td>
      <td>${esc(w.iface)}${w.notes ? `<div class="notes">${esc(w.notes)}</div>` : ''}</td>
      <td>${ownBadge(w)}</td>
      <td>${docLink(w)}</td>
      <td>${statusCell(w)}</td>
      <td>${itypeCell(w)}</td>
      <td class="num"><button class="link" data-edit="${esc(w.id)}">Edit</button></td>
    </tr>`).join('');
  $('#log-empty').classList.toggle('hidden', list.length > 0);
  $('#log-count').textContent = list.length ? `${list.length} of ${state.works.length} items · ${list.filter(isMine).length} mine` : '';
}
function bindLog() {
  const map = { q: '#f-q', client: '#f-client', type: '#f-type', owner: '#f-owner', status: '#f-status', from: '#f-from', to: '#f-to' };
  $('#f-type').insertAdjacentHTML('beforeend', WORK_TYPES.map(t => `<option value="${t.id}">${esc(t.label)}</option>`).join(''));
  $('#f-status').insertAdjacentHTML('beforeend', STATUSES.map(s => `<option value="${s.id}">${esc(s.label)}</option>`).join(''));
  Object.entries(map).forEach(([k, sel]) => $(sel).addEventListener('input', e => { state.filters[k] = e.target.value; renderLog(); }));
  $('#f-clear').addEventListener('click', () => { Object.entries(map).forEach(([k, sel]) => { state.filters[k] = ''; $(sel).value = ''; }); renderLog(); });
  $('#log-csv').addEventListener('click', () => downloadCsv(filteredWorks(), 'oip-work-log'));
}

/* ═══════════ REPORT ═══════════ */
function renderReport() {
  const { from, to, client } = state.report;
  $('#r-from').value = from; $('#r-to').value = to;
  const list = sortDesc(reportWorks());
  const mine = list.filter(isMine), others = list.filter(isOthers);
  const docs = list.filter(w => safeUrl(w.docUrl));
  const hours = list.reduce((s, w) => s + num(w.hours), 0);
  const clients = uniq(list.map(w => w.client)), ifaces = uniq(list.map(w => w.iface));
  const days = uniq(list.map(w => w.date)).length;
  const byType = WORK_TYPES.map(t => {
    const l = list.filter(w => w.type === t.id);
    return { t, n: l.length, mine: l.filter(isMine).length, others: l.filter(isOthers).length, hrs: l.reduce((s, w) => s + num(w.hours), 0) };
  });
  const topType = [...byType].sort((a, b) => b.n - a.n)[0];
  const maxShare = Math.max(1, ...byType.map(x => x.n));
  const name = esc(state.user.name);

  if (!list.length) {
    $('#report').innerHTML = `<div class="empty">No work logged${client ? ` for ${esc(client)}` : ''} between ${fmtDate(from)} and ${fmtDate(to)}.</div>${client ? '' : onCallReport(from, to)}`;
    return;
  }

  // client × type
  const clientRows = clients.map(c => ({ c, counts: WORK_TYPES.map(t => list.filter(w => w.client === c && w.type === t.id).length), total: list.filter(w => w.client === c).length }))
    .sort((a, b) => b.total - a.total);

  // month × type
  const months = [];
  for (let d = new Date(parseYmd(from).getFullYear(), parseYmd(from).getMonth(), 1); d <= parseYmd(to); d.setMonth(d.getMonth() + 1)) months.push(new Date(d));
  const monthRows = months.map(m => {
    const key = `${m.getFullYear()}-${pad(m.getMonth() + 1)}`;
    const l = list.filter(w => w.date.startsWith(key));
    return { label: `${MONTHS[m.getMonth()]} ${m.getFullYear()}`, counts: WORK_TYPES.map(t => l.filter(w => w.type === t.id).length), total: l.length, mine: l.filter(isMine).length };
  });
  const busiest = [...monthRows].sort((a, b) => b.total - a.total)[0];

  const th = WORK_TYPES.map(t => `<th class="num">${esc(t.short)}</th>`).join('');
  $('#report').innerHTML = `
    <div class="rhead">
      <div><h2>Work summary: ${name}${client ? ` · ${esc(client)}` : ''}</h2><div class="muted">${fmtDate(from)} – ${fmtDate(to)} · OIP (Orisond Integration Platform)${state.catalog.projectStart ? ` · on the project since ${fmtDate(state.catalog.projectStart)}` : ''}</div></div>
      <div class="muted">Generated ${fmtDate(ymd(new Date()))}</div>
    </div>
    <p class="lead">Between <b>${fmtDate(from)}</b> and <b>${fmtDate(to)}</b>, ${name} handled <b>${list.length} work items</b>
      across <b>${clients.length} client${clients.length === 1 ? '' : 's'}</b> and <b>${ifaces.length} interface${ifaces.length === 1 ? '' : 's'}</b>:
      <b>${mine.length}</b> as owner and <b>${others.length}</b> in support of teammates${NO_OWNER_LABELS ? ` (ownership is not tracked for ${esc(NO_OWNER_LABELS)})` : ''}.${docs.length ? ` <b>${docs.length}</b> QA document${docs.length === 1 ? ' is' : 's are'} linked.` : ''}
      The largest share of work was <b>${esc(topType.t.label)}</b> (${pct(topType.n, list.length)}%)${busiest?.total ? `, and the busiest month was <b>${busiest.label}</b> with ${busiest.total} items` : ''}.
      ${hours ? `A total of <b>${fmtH(hours)} hours</b> was logged over ${days} active days.` : `Work was logged on ${days} days.`}</p>

    <div class="rstats">
      <div class="rstat"><b>${list.length}</b><span>Total work items</span></div>
      ${byType.map(x => `<div class="rstat" style="border-left:3px solid ${x.t.color}"><b>${x.n}</b><span>${esc(x.t.label)}</span></div>`).join('')}
      <div class="rstat"><b>${pct(mine.length, mine.length + others.length)}%</b><span>My own job</span></div>
      <div class="rstat"><b>${uniq(list.map(w => w.ifaceType)).length}</b><span>Interface types</span></div>
      ${(() => { const ds = dayStats(from, to); return `<div class="rstat"><b>${ds.working}</b><span>Working days (${ds.weekdays} weekdays − ${ds.holidays} holiday${ds.holidays === 1 ? '' : 's'} − ${ds.leaves} leave${ds.leaves === 1 ? '' : 's'})</span></div>`; })()}
    </div>

    <h3>By work type</h3>
    <div class="table-wrap"><table class="table">
      <thead><tr><th>Type</th><th class="num">Total</th><th class="num">My job</th><th class="num">Others</th><th style="width:35%">Share</th></tr></thead>
      <tbody>${byType.map(x => `<tr><td>${typePill(x.t.id)}</td><td class="num">${x.n}</td><td class="num">${x.t.owner === false ? '–' : x.mine}</td><td class="num">${x.t.owner === false ? '–' : x.others}</td>
        <td><span class="share-bar" style="--c:${x.t.color};width:${(x.n / maxShare) * 70}%"></span>${pct(x.n, list.length)}%</td></tr>`).join('')}</tbody>
      <tfoot><tr><td>Total</td><td class="num">${list.length}</td><td class="num">${mine.length}</td><td class="num">${others.length}</td><td></td></tr></tfoot>
    </table></div>

    ${(() => {
      const pl = list.filter(w => typeById(w.type).pattern);
      if (!pl.length) return '';
      const rows = PATTERNS.map(x => { const l = pl.filter(w => w.pattern === x.id); return { x, n: l.length, mine: l.filter(isMine).length, others: l.filter(isOthers).length }; }).filter(r => r.n).sort((a, b) => b.n - a.n);
      const none = pl.filter(w => !w.pattern).length;
      return `<h3>${esc(listJoin(WORK_TYPES.filter(t => t.pattern).map(t => t.label)))} by integration pattern</h3>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>Pattern</th>${WORK_TYPES.filter(t => t.pattern).map(t => `<th class="num">${esc(t.short)}</th>`).join('')}<th class="num">Total</th><th class="num">My job</th><th class="num">Others</th><th class="num">Share</th></tr></thead>
        <tbody>${rows.map(r => `<tr><td>${esc(r.x.label)}</td>${WORK_TYPES.filter(t => t.pattern).map(t => `<td class="num">${pl.filter(w => w.type === t.id && w.pattern === r.x.id).length || '–'}</td>`).join('')}<td class="num">${r.n}</td><td class="num">${r.mine}</td><td class="num">${r.others}</td><td class="num">${pct(r.n, pl.length)}%</td></tr>`).join('')}
        ${none ? `<tr><td class="muted">No pattern set</td>${WORK_TYPES.filter(t => t.pattern).map(() => '<td></td>').join('')}<td class="num">${none}</td><td></td><td></td><td class="num">${pct(none, pl.length)}%</td></tr>` : ''}</tbody>
      </table></div>`;
    })()}

    ${(() => {
      const cl = list.filter(w => typeById(w.type).category);
      if (!cl.length) return '';
      const rows = Object.entries(countBy(cl, w => w.category || 'Uncategorised')).sort((a, b) => b[1] - a[1]).map(([c, n]) => {
        const l = cl.filter(w => (w.category || 'Uncategorised') === c);
        return `<tr><td>${esc(c)}</td><td class="num">${n}</td><td class="num">${l.filter(isMine).length}</td><td class="num">${l.filter(isOthers).length}</td><td class="num">${pct(n, cl.length)}%</td></tr>`;
      }).join('');
      return `<h3>${esc(WORK_TYPES.filter(t => t.category).map(t => t.label).join(' & '))} work by category</h3>
      <div class="table-wrap"><table class="table"><thead><tr><th>Category</th><th class="num">Total</th><th class="num">My job</th><th class="num">Others</th><th class="num">Share</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    })()}

    ${(() => {
      const tl = list.filter(w => w.ifaceType);
      if (!tl.length) return '';
      const rows = Object.entries(countBy(tl, w => w.ifaceType)).sort((a, b) => b[1] - a[1]);
      return `<h3>By interface type</h3>
      <div class="table-wrap"><table class="table"><thead><tr><th>Interface type</th>${th}<th class="num">My job</th><th class="num">Total</th><th class="num">Share</th></tr></thead>
      <tbody>${rows.map(([t, n]) => { const l = tl.filter(w => w.ifaceType === t); return `<tr><td>${esc(t)}</td>${WORK_TYPES.map(x => { const k = l.filter(w => w.type === x.id).length; return `<td class="num ${k ? '' : 'zero'}">${k || '–'}</td>`; }).join('')}<td class="num">${l.filter(isMine).length}</td><td class="num"><b>${n}</b></td><td class="num">${pct(n, list.length)}%</td></tr>`; }).join('')}
      ${list.length - tl.length ? `<tr><td class="muted">No type set</td>${WORK_TYPES.map(() => '<td></td>').join('')}<td></td><td class="num">${list.length - tl.length}</td><td class="num">${pct(list.length - tl.length, list.length)}%</td></tr>` : ''}</tbody></table></div>`;
    })()}

    <h3>By month</h3>
    <div class="table-wrap"><table class="table">
      <thead><tr><th>Month</th>${th}<th class="num">My job</th><th class="num">Total</th></tr></thead>
      <tbody>${monthRows.map(r => `<tr><td>${r.label}</td>${r.counts.map(c => `<td class="num">${c || '–'}</td>`).join('')}<td class="num">${r.mine}</td><td class="num"><b>${r.total}</b></td></tr>`).join('')}</tbody>
    </table></div>

    <h3>By client</h3>
    <div class="table-wrap"><table class="table">
      <thead><tr><th>Client</th>${th}<th class="num">Interfaces</th><th class="num">Total</th></tr></thead>
      <tbody>${clientRows.map(r => `<tr><td>${esc(r.c)}</td>${r.counts.map(c => `<td class="num">${c || '–'}</td>`).join('')}<td class="num">${uniq(list.filter(w => w.client === r.c).map(w => w.iface)).length}</td><td class="num"><b>${r.total}</b></td></tr>`).join('')}</tbody>
    </table></div>

    <h3>By client &amp; interface</h3>
    <div class="table-wrap"><table class="table">
      <thead><tr><th>Client / interface</th>${th}<th class="num">My job</th><th class="num">Total</th><th>Last worked</th></tr></thead>
      <tbody>${clientRows.map(r => {
        const cl = list.filter(w => w.client === r.c);
        const ifRows = uniq(cl.map(w => w.iface)).map(i => {
          const il = cl.filter(w => w.iface === i);
          return { i, counts: WORK_TYPES.map(t => il.filter(w => w.type === t.id).length), mine: il.filter(isMine).length, total: il.length, last: il[0].date };
        }).sort((a, b) => b.total - a.total || byName(a.i, b.i));
        return `<tr class="group"><td>${esc(r.c)}</td>${r.counts.map(c => `<td class="num">${c || '–'}</td>`).join('')}<td class="num">${cl.filter(isMine).length}</td><td class="num">${r.total}</td><td></td></tr>`
          + ifRows.map(x => `<tr><td style="padding-left:28px">${esc(x.i)}</td>${x.counts.map(c => `<td class="num ${c ? '' : 'zero'}">${c || '–'}</td>`).join('')}<td class="num">${x.mine}</td><td class="num">${x.total}</td><td class="muted">${fmtDate(x.last)}</td></tr>`).join('');
      }).join('')}</tbody>
    </table></div>

    ${client ? "" : onCallReport(from, to)}

    <h3>All work items (${list.length})</h3>
    <div class="table-wrap"><table class="table">
      <thead><tr><th>Date</th><th>Type</th><th>Ticket</th><th>Client</th><th>Interface</th><th>Owner</th><th>QA document</th><th>Interface type</th></tr></thead>
      <tbody>${list.map(w => `<tr><td style="white-space:nowrap">${fmtDate(w.date)}</td><td>${typePill(w.type, w.category)}</td><td class="ticket">${ticketLink(w.ticket)}</td><td>${esc(w.client)}</td>
        <td>${esc(w.iface)}${w.notes ? `<div class="notes" style="white-space:normal;max-width:none">${esc(w.notes)}</div>` : ''}</td>
        <td>${ownBadge(w)}</td><td>${docLink(w)}</td><td>${itypeCell(w)}</td></tr>`).join('')}</tbody>
    </table></div>`;
}
const reportWorks = () => state.works.filter(w => inRange(w, state.report.from, state.report.to) && (!state.report.client || sameName(w.client, state.report.client)));
function bindReport() {
  $('#r-client').addEventListener('change', e => { state.report.client = e.target.value; renderReport(); });
  $('#r-from').addEventListener('change', e => { state.report.from = e.target.value; state.report.autoFrom = false; renderReport(); });
  $('#r-to').addEventListener('change', e => { state.report.to = e.target.value; renderReport(); });
  $$('#r-quick button').forEach(b => b.addEventListener('click', () => {
    const y = today.getFullYear();
    const q = b.dataset.quick;
    const r = state.report;
    r.autoFrom = false;
    if (q === 'start') Object.assign(r, { from: state.catalog.projectStart, to: ymd(today) });
    if (q === 'ytd') Object.assign(r, { from: `${y}-01-01`, to: ymd(today) });
    if (q === 'last-year') Object.assign(r, { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` });
    if (q === '12m') Object.assign(r, { from: ymd(addDays(new Date(y - 1, today.getMonth(), today.getDate()), 1)), to: ymd(today) });
    if (q === '6m') { const d = new Date(today); d.setMonth(d.getMonth() - 6); Object.assign(r, { from: ymd(addDays(d, 1)), to: ymd(today) }); }
    renderReport();
  }));
  $('#r-print').addEventListener('click', () => window.print());
  $('#r-csv').addEventListener('click', () => downloadCsv(reportWorks(), `oip-report-${state.report.client ? state.report.client.replace(/[^\w-]+/g, '_') + '-' : ''}${state.report.from}_${state.report.to}`));
}

/* ═══════════ CLIENTS VIEW ═══════════ */
function renderClients() {
  const { start, end } = rangeFor(state.period, state.anchor);
  const [from, to] = [ymd(start), ymd(end)];
  $('#period-label').textContent = periodLabel(state.period, state.anchor);
  const cur = state.works.filter(w => inRange(w, from, to));
  const names = clientNames();
  const q = state.clientSearch.trim().toLowerCase();
  const rows = names.map(n => {
    const l = cur.filter(w => sameName(w.client, n));
    return { n, l, total: l.length, all: state.works.filter(w => sameName(w.client, n)).length };
  }).sort((a, b) => b.total - a.total || b.all - a.all || byName(a.n, b.n));
  if (!state.selClient || !names.some(n => sameName(n, state.selClient))) state.selClient = rows[0]?.n || null;

  $('#client-list').innerHTML = rows.filter(r => !q || r.n.toLowerCase().includes(q)).map(r => `
    <li data-client="${esc(r.n)}" class="${sameName(r.n, state.selClient) ? 'active' : ''}">
      <div class="cl-top"><span>${esc(r.n)}</span><b class="${r.total ? '' : 'zero'}">${r.total}</b></div>
      ${r.total ? `<div class="segbar">${WORK_TYPES.map(t => { const n = r.l.filter(w => w.type === t.id).length; return n ? `<i style="width:${(n / r.total) * 100}%;background:${t.color}"></i>` : ''; }).join('')}</div>`
        : `<div class="cl-meta">${r.all ? `${r.all} tasks all time` : 'No work yet'}</div>`}
    </li>`).join('') || '<li class="empty-mini">No matching clients</li>';

  renderClientDetail(state.selClient, cur, start, end);
}

function renderClientDetail(name, cur, start, end) {
  const box = $('#client-detail');
  if (!name) { box.innerHTML = '<div class="card empty">Add a client to get started.</div>'; return; }
  const l = cur.filter(w => sameName(w.client, name));
  const all = state.works.filter(w => sameName(w.client, name));
  const mine = l.filter(isMine).length, othersN = l.filter(isOthers).length;
  const saved = interfacesFor(name);
  const B = buckets(state.period, start, end);
  const label = periodLabel(state.period, state.anchor);
  const g = groupOf(name);

  const ifRows = saved.map(i => {
    const il = l.filter(w => sameName(w.iface, i)), ia = all.filter(w => sameName(w.iface, i));
    return { i, counts: WORK_TYPES.map(t => il.filter(w => w.type === t.id).length), total: il.length, mine: il.filter(isMine).length, allTotal: ia.length, last: ia[0]?.date };
  }).sort((a, b) => b.total - a.total || b.allTotal - a.allTotal || byName(a.i, b.i));

  box.innerHTML = `
    <div class="card">
      <div class="client-head">
        <div>
          <h2>${esc(name)}<span class="tag ${g || 'unlisted'}">${g ? GROUP_LABEL[g] : 'Not in client list'}</span></h2>
          <div class="muted" style="margin-top:4px">${saved.length} interface${saved.length === 1 ? '' : 's'} · ${all.length} tasks all time${all[0] ? ` · last worked ${fmtDate(all[0].date)}` : ''}</div>
          ${(() => { const c = catClient(name); if (!c) return ''; const bits = [c.priority && `<span class="prio p-${esc(c.priority.replace('/', ''))}">${esc(c.priority)}</span>`, c.status && `<span class="cstat s-${esc(c.status)}">${esc(c.status)}</span>`, c.env && esc(c.env), (c.oipPoc || c.oipSpoc) && `OIP: ${esc(c.oipPoc || '–')} / ${esc(c.oipSpoc || '–')}`, (c.bizomPoc || c.bizomSpoc) && `Bizom: ${esc(c.bizomPoc || '–')}${c.bizomSpoc ? ' / ' + esc(c.bizomSpoc) : ''}`].filter(Boolean); return bits.length ? `<div class="client-meta">${bits.join('<span class="dot-sep">·</span>')}</div>` : ''; })()}
        </div>
        <div style="display:flex;gap:8px">
          ${g ? '' : `<button class="btn ghost sm" data-list-client="${esc(name)}">Add to client list</button>`}
          <button class="btn ghost sm" data-report-client="${esc(name)}">Client report</button>
          <button class="btn primary sm" data-add-for="${esc(name)}">+ Add work</button>
        </div>
      </div>
      <div class="rstats" style="margin-bottom:0">
        <div class="rstat"><b>${l.length}</b><span>Tasks · ${esc(label)}</span></div>
        ${WORK_TYPES.map(t => `<div class="rstat" style="border-left:3px solid ${t.color}"><b>${l.filter(w => w.type === t.id).length}</b><span>${esc(t.label)}</span></div>`).join('')}
        <div class="rstat"><b>${mine}</b><span>My job · ${othersN} others</span></div>
        <div class="rstat"><b>${uniq(l.map(w => w.ifaceType)).length}</b><span>Interface types</span></div>
        <div class="rstat"><b>${uniq(l.map(w => w.iface)).length}</b><span>Interfaces touched</span></div>
      </div>
    </div>

    <div class="grid grid-2-1">
      <div class="card">
        <div class="card-head"><h3>Work trend</h3><span class="muted">${state.period === 'year' ? 'per month' : 'per day'}</span></div>
        <div class="chart-box"><canvas id="chart-client-trend"></canvas></div>
      </div>
      <div class="card">
        <div class="card-head"><h3>Work mix</h3></div>
        <div class="donut-row" style="flex-direction:column">
          <div class="donut"><canvas id="chart-client-type"></canvas><div class="donut-center"><b>${l.length}</b><span>tasks</span></div></div>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-head"><h3>Interfaces</h3><span class="muted">counts for ${esc(label)}, plus totals for all time</span></div>
      <form class="inline-add" data-add-iface="${esc(name)}">
        <input class="input grow" name="iface" placeholder="Add an interface for ${esc(name)}" maxlength="120" />
        <button class="btn ghost sm" type="submit">Add interface</button>
      </form>
      ${ifRows.length ? `<div class="table-wrap" style="margin-top:4px"><table class="table">
        <thead><tr><th>Interface</th>${WORK_TYPES.map(t => `<th class="num" title="${esc(t.label)}" style="color:${t.color}">${esc(t.short)}</th>`).join('')}<th class="num">Total</th><th class="num">Mine</th><th class="num">All time</th><th>Last worked</th><th></th></tr></thead>
        <tbody>${ifRows.map(r => `<tr>
          <td>${esc(r.i)}</td>${r.counts.map(n => `<td class="num ${n ? '' : 'zero'}">${n || '–'}</td>`).join('')}
          <td class="num"><b>${r.total}</b></td><td class="num">${r.mine}</td><td class="num">${r.allTotal}</td>
          <td class="muted">${r.last ? fmtDate(r.last) : 'never'}</td>
          <td class="num">${r.allTotal || !mappedInterfaces(name).some(x => sameName(x, r.i)) ? '' : `<button class="rm-btn" title="Unmap interface" data-remove-iface="${esc(r.i)}" data-client-of="${esc(name)}">✕</button>`}</td>
        </tr>`).join('')}</tbody></table></div>` : '<div class="empty-mini">No interfaces saved yet</div>'}
    </div>

    <div class="card">
      <div class="card-head"><h3>Tickets · ${esc(label)}</h3><span class="muted">${l.length} items</span></div>
      ${l.length ? `<div class="table-wrap" style="margin-top:0"><table class="table">
        <thead><tr><th>Date</th><th>Type</th><th>Ticket</th><th>Interface</th><th>Owner</th><th>QA document</th><th>Status / pattern</th><th>Interface type</th></tr></thead>
        <tbody>${l.slice(0, 50).map(w => `<tr data-edit="${esc(w.id)}"><td style="white-space:nowrap">${fmtDate(w.date)}</td><td>${typePill(w.type, w.category)}</td><td class="ticket">${ticketLink(w.ticket)}</td><td>${esc(w.iface)}</td>
          <td>${ownBadge(w)}</td><td>${docLink(w)}</td>
          <td>${statusCell(w)}</td><td>${itypeCell(w)}</td></tr>`).join('')}</tbody>
      </table></div>${l.length > 50 ? `<div class="muted log-count">Showing 50 of ${l.length}. See Work log for all.</div>` : ''}` : `<div class="empty">No work for ${esc(name)} in ${esc(label)}.</div>`}
    </div>`;

  const per = fn => { const a = Array(B.labels.length).fill(0); l.forEach(w => { const i = B.idx(w); if (i >= 0 && i < a.length) a[i] += fn(w); }); return a; };
  chart('chart-client-trend', {
    type: 'bar',
    data: { labels: B.labels, datasets: WORK_TYPES.map(t => ({ label: t.label, backgroundColor: t.color, borderRadius: 4, maxBarThickness: 30, stack: 's', data: per(w => (w.type === t.id ? 1 : 0)) })) },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, pointStyle: 'circle', boxWidth: 8, padding: 14 } } },
      scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 }, grid: { color: '#231f3b' }, border: { display: false } } },
    },
  });
  donut('chart-client-type', WORK_TYPES.map(t => t.label), WORK_TYPES.map(t => l.filter(w => w.type === t.id).length), WORK_TYPES.map(t => t.color));
}

function bindClients() {
  $('#client-search').addEventListener('input', e => { state.clientSearch = e.target.value; renderClients(); });
  $('#client-list').addEventListener('click', e => {
    const li = e.target.closest('[data-client]');
    if (li) { state.selClient = li.dataset.client; renderClients(); }
  });
  $('#client-detail').addEventListener('submit', async e => {
    const f = e.target.closest('[data-add-iface]');
    if (!f) return;
    e.preventDefault();
    const iface = f.iface.value.trim(), client = f.dataset.addIface;
    if (!iface) return;
    if (mappedInterfaces(client).some(i => sameName(i, iface))) { toast(`${iface} is already mapped to ${client}`); return; }
    try { await saveToCatalog(client, iface, groupOf(client) || 'other'); toast(`Mapped ${iface} to ${client} ✓`); renderClients(); }
    catch (err) { toast('Could not save interface: ' + (err?.message || err), true); }
  });
  $('#client-detail').addEventListener('click', async e => {
    const t = e.target.closest('[data-add-for],[data-report-client],[data-remove-iface],[data-list-client]');
    if (!t) return;
    if (t.dataset.addFor) { state.lastClient = t.dataset.addFor; openDialog(); }
    else if (t.dataset.reportClient) { state.report.client = t.dataset.reportClient; $('#r-client').value = t.dataset.reportClient; setView('report'); }
    else if (t.dataset.removeIface) { await removeFromCatalog(t.dataset.clientOf, t.dataset.removeIface); toast('Interface removed'); renderClients(); }
    else if (t.dataset.listClient) { await saveToCatalog(t.dataset.listClient, interfacesFor(t.dataset.listClient), 'other'); toast('Added to client list'); renderClients(); }
  });
}

/* ═══════════ CLIENT LIST (directory) ═══════════ */
state.dir = { group: '', q: '', status: '', priority: '', person: '' };
function directoryRows() {
  return clientNames().map(n => {
    const c = catClient(n) || {};
    const l = state.works.filter(w => sameName(w.client, n));
    const used = countBy(l, w => w.iface.toLowerCase());
    const mapped = mappedInterfaces(n);
    const unmapped = uniq(l.map(w => w.iface)).filter(i => !mapped.some(m => sameName(m, i)));
    return { n, c, g: c.group || 'unlisted', mapped, unmapped, used, tasks: l.length, last: l[0]?.date || '' };
  });
}
const prioBadge = p => (p ? `<span class="prio p-${esc(p.replace('/', ''))}">${esc(p)}</span>` : '<span class="zero">–</span>');
const statusBadge = s => (s ? `<span class="cstat s-${esc(s)}">${esc(s)}</span>` : '<span class="zero">–</span>');
function renderDirectory() {
  const all = directoryRows();
  const listed = all.filter(r => r.g !== 'unlisted');
  const kpi = (lbl, val, sub) => `<div class="kpi"><div><div class="lbl">${lbl}</div><div class="val">${val}</div><div class="sub">${sub}</div></div></div>`;
  const mineRows = all.filter(r => r.g === 'mine');
  $('#dir-kpis').innerHTML = kpi('Clients in list', listed.length, `${listed.filter(r => r.c.status === 'Active').length} active · ${listed.filter(r => r.c.status === 'Stopped').length} stopped`)
    + kpi('My clients', mineRows.length, state.catalog.me ? `OIP POC: ${esc(state.catalog.me)}` : 'set your POC name in Profile')
    + kpi('Other clients', all.filter(r => r.g === 'other').length, 'clients you help with')
    + kpi('High priority', listed.filter(r => r.c.priority === 'HIGH').length, `${mineRows.filter(r => r.c.priority === 'HIGH').length} of them are yours`)
    + kpi('Interfaces mapped', listed.reduce((s, r) => s + r.mapped.length, 0), `${mineRows.filter(r => !r.mapped.length).length} of your clients have none yet`);
  $$('#dir-tabs button').forEach(b => b.classList.toggle('active', b.dataset.g === state.dir.group));

  // filter dropdowns (keep selection)
  const fill = (sel, first, vals, cur) => { sel.innerHTML = `<option value="">${first}</option>` + vals.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join(''); sel.value = vals.includes(cur) ? cur : ''; };
  fill($('#dir-status'), 'Any status', uniq([...CLIENT_STATUSES, ...listed.map(r => r.c.status)]), state.dir.status);
  fill($('#dir-priority'), 'Any priority', uniq([...PRIORITIES, ...listed.map(r => r.c.priority)]), state.dir.priority);
  fill($('#dir-person'), 'Any OIP POC / SPOC', uniq([...peopleOf('oipPoc'), ...peopleOf('oipSpoc')]).sort(byName), state.dir.person);
  const d = state.dir, q = d.q.trim().toLowerCase();
  const rows = all.filter(r => (!d.group || r.g === d.group) && (!d.status || r.c.status === d.status) && (!d.priority || r.c.priority === d.priority)
    && (!d.person || sameName(r.c.oipPoc || '', d.person) || sameName(r.c.oipSpoc || '', d.person))
    && (!q || [r.n, r.c.env, r.c.oipPoc, r.c.oipSpoc, r.c.bizomPoc, r.c.bizomSpoc, ...r.mapped, ...r.unmapped].some(v => String(v || '').toLowerCase().includes(q))))
    .sort((a, b) => ({ mine: 0, other: 1, unlisted: 2 }[a.g] - { mine: 0, other: 1, unlisted: 2 }[b.g]) || byName(a.n, b.n));

  const open = n => state.dirOpen.has(n.toLowerCase());
  $('#dir-body').innerHTML = rows.map(r => `
    <tr data-dir-client="${esc(r.n)}">
      <td><span class="cname" data-client-go="${esc(r.n)}" title="Open client insights">${esc(r.n)}</span>${r.g === 'unlisted' ? '<span class="tag unlisted">Not in list</span>' : ''}${r.c.env ? `<div class="sub-line">${esc(r.c.env)}</div>` : ''}</td>
      <td>${prioBadge(r.c.priority)}</td>
      <td>${statusBadge(r.c.status)}</td>
      <td class="people">${r.c.oipPoc || r.c.oipSpoc ? `<div><small>POC</small> ${esc(r.c.oipPoc || '–')}</div><div><small>SPOC</small> ${esc(r.c.oipSpoc || '–')}</div>` : '<span class="zero">–</span>'}</td>
      <td class="people">${r.c.bizomPoc || r.c.bizomSpoc ? `<div><small>POC</small> ${esc(r.c.bizomPoc || '–')}</div>${r.c.bizomSpoc ? `<div><small>SPOC</small> ${esc(r.c.bizomSpoc)}</div>` : ''}` : '<span class="zero">–</span>'}</td>
      <td><button type="button" class="iface-count ${open(r.n) ? 'open' : ''}" data-toggle-ifaces title="${open(r.n) ? 'Hide' : 'Show'} interfaces">
        <b>${r.mapped.length}</b> interface${r.mapped.length === 1 ? '' : 's'}<span class="caret">▾</span></button>
        ${r.unmapped.length ? `<div class="sub-line">+${r.unmapped.length} used, not mapped</div>` : ''}</td>
      <td class="num">${r.tasks || '<span class="zero">0</span>'}${r.last ? `<div class="sub-line">${fmtDate(r.last)}</div>` : ''}</td>
      <td class="num" style="white-space:nowrap">${r.g === 'unlisted'
        ? '<button class="btn ghost sm" data-relist>Add to list</button>'
        : '<button class="btn ghost sm" data-edit-client>Edit</button>'}</td>
    </tr>${open(r.n) ? `
    <tr class="iface-row" data-dir-client="${esc(r.n)}"><td colspan="8">
      <div class="iface-panel"><div class="iface-panel-head"><b>Interfaces of ${esc(r.n)}</b><span class="muted">${r.mapped.length} mapped${r.unmapped.length ? ` · ${r.unmapped.length} used in work but not mapped (dashed, ＋ to map)` : ''}</span></div>
      <div class="chips">
        ${r.mapped.map(i => `<span class="chip">${esc(i)}${r.used[i.toLowerCase()] ? `<small>${r.used[i.toLowerCase()]}</small>` : ''}<button type="button" title="Unmap ${esc(i)}" data-unmap="${esc(i)}">✕</button></span>`).join('')}
        ${r.unmapped.map(i => `<span class="chip unmapped" title="Used in work but not mapped">${esc(i)}<small>${r.used[i.toLowerCase()]}</small><button type="button" title="Map to this client" data-map="${esc(i)}" style="color:var(--green)">＋</button></span>`).join('')}
        ${r.g === 'unlisted' ? '' : `<form class="chip-add" data-map-form><input class="input" name="iface" placeholder="+ map interface" maxlength="120" /></form>`}
        ${!r.mapped.length && !r.unmapped.length && r.g === 'unlisted' ? '<span class="muted">No interfaces</span>' : ''}
      </div></div></td></tr>` : ''}`).join('');
  $('#dir-empty').classList.toggle('hidden', rows.length > 0);
  $('#dir-count').textContent = `${rows.length} of ${all.length} clients shown`;
}

// Mark clients whose OIP POC is `me` as My clients (others with a POC → Other clients).
async function remarkMyClients(me) {
  if (!me) { toast('Pick your name first'); return false; }
  const cat = cloneCat();
  const withPoc = cat.clients.filter(c => c.oipPoc);
  const mineN = withPoc.filter(c => sameName(c.oipPoc, me)).length;
  if (!confirm(`Mark the ${mineN} clients where OIP POC is ${me} as My clients, and the other ${withPoc.length - mineN} clients with a POC as Other clients?\n\nClients without a POC are not changed.`)) return false;
  withPoc.forEach(c => { c.group = sameName(c.oipPoc, me) ? 'mine' : 'other'; });
  cat.me = me;
  try { await writeCatalog(cat); toast(`${mineN} clients marked as yours`); render(); return true; }
  catch (err) { toast('Could not update: ' + (err?.message || err), true); return false; }
}

/* client add / edit dialog */
const cdlg = $('#client-dialog'), cform = $('#client-form');
function openClientDialog(name = null) {
  const c = name ? catClient(name) : null;
  cform.reset();
  $('#cdlg-error').textContent = '';
  $('#cdlg-title').textContent = c ? `Edit ${c.name}` : 'Add client';
  cform.name.value = c?.name || '';
  cform.name.readOnly = !!c;
  cform.name.title = c ? 'Client names cannot be renamed (logged work refers to them)' : '';
  cform.group.value = c?.group || (state.dir.group === 'mine' ? 'mine' : 'other');
  cform.priority.value = c?.priority || 'MED';
  cform.status.value = c?.status || 'Active';
  DETAIL_FIELDS.filter(k => !['priority', 'status'].includes(k)).forEach(k => { cform[k].value = c?.[k] || ''; });
  $('#cdlg-ifaces-field').classList.toggle('hidden', !!c);
  $('#cdlg-delete').classList.toggle('hidden', !c);
  $('#dl-envs').innerHTML = uniq([...ENVIRONMENTS, ...peopleOf('env')]).map(v => `<option value="${esc(v)}">`).join('');
  $('#dl-people').innerHTML = uniq([...peopleOf('oipPoc'), ...peopleOf('oipSpoc')]).sort(byName).map(v => `<option value="${esc(v)}">`).join('');
  $('#dl-people-bizom').innerHTML = uniq([...peopleOf('bizomPoc'), ...peopleOf('bizomSpoc')]).sort(byName).map(v => `<option value="${esc(v)}">`).join('');
  cdlg.showModal();
  (c ? cform.priority : cform.name).focus();
}
function bindDirectory() {
  cform.priority.innerHTML = PRIORITIES.map(p => `<option>${p}</option>`).join('');
  cform.status.innerHTML = CLIENT_STATUSES.map(p => `<option>${p}</option>`).join('');
  $$('[data-close]', cdlg).forEach(b => b.addEventListener('click', () => cdlg.close()));
  $('#dir-add-btn').addEventListener('click', () => openClientDialog());
  cform.addEventListener('submit', async e => {
    e.preventDefault();
    const name = cform.name.value.trim();
    if (!name) { $('#cdlg-error').textContent = 'Client name is required.'; return; }
    const details = pickDetails(Object.fromEntries(DETAIL_FIELDS.map(k => [k, cform[k].value])));
    const existing = catClient(name);
    try {
      const cat = cloneCat();
      if (cform.name.readOnly && existing) {
        const c = cat.clients.find(x => sameName(x.name, name));
        Object.assign(c, details, { group: cform.group.value });
      } else {
        if (existing) { $('#cdlg-error').textContent = `${existing.name} is already in your client list.`; return; }
        const sim = similarNames(name, clientNames());
        if (sim.length && !confirm(`"${name}" looks like ${sim.length === 1 ? 'an existing client' : 'existing clients'}: ${sim.join(', ')}.\n\nAdd it as a separate client anyway?`)) return;
        cat.clients.push({ name, group: cform.group.value, interfaces: uniq(cform.ifaces.value.split(',').map(x => x.trim())), ...details });
      }
      await writeCatalog(cat);
      toast(existing ? `Updated ${name} ✓` : `Added ${name} ✓`);
      cdlg.close(); renderDirectory();
    } catch (err) { $('#cdlg-error').textContent = 'Could not save: ' + (err?.message || err); }
  });
  $('#cdlg-delete').addEventListener('click', async () => {
    const name = cform.name.value.trim();
    const n = state.works.filter(w => sameName(w.client, name)).length;
    if (!confirm(`Remove ${name} from your client list?${n ? ` Your ${n} logged work item(s) for it are kept.` : ''}`)) return;
    try { await removeFromCatalog(name); toast(`Removed ${name}`); cdlg.close(); renderDirectory(); }
    catch (err) { $('#cdlg-error').textContent = 'Could not remove: ' + (err?.message || err); }
  });
  $$('#dir-tabs button').forEach(b => b.addEventListener('click', () => { state.dir.group = b.dataset.g; renderDirectory(); }));
  $('#dir-search').addEventListener('input', e => { state.dir.q = e.target.value; renderDirectory(); });
  [['#dir-status', 'status'], ['#dir-priority', 'priority'], ['#dir-person', 'person']].forEach(([sel, k]) => $(sel).addEventListener('change', e => { state.dir[k] = e.target.value; renderDirectory(); }));
  $('#dir-csv').addEventListener('click', () => {
    const cell = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [['Client', 'Group', 'Priority', 'Environment / Type', 'OIP Tarento POC', 'OIP Tarento SPOC', 'Bizom POC', 'Bizom SPOC', 'Status', 'Interfaces', 'Tasks', 'Last worked']]
      .concat(directoryRows().map(r => [r.n, r.g === 'unlisted' ? 'Not in list' : GROUP_LABEL[r.g], r.c.priority, r.c.env, r.c.oipPoc, r.c.oipSpoc, r.c.bizomPoc, r.c.bizomSpoc, r.c.status, [...r.mapped, ...r.unmapped].join('; '), r.tasks, r.last]));
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' })), download: 'oip-client-list.csv' });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  const body = $('#dir-body');
  body.addEventListener('submit', async e => {
    const f = e.target.closest('[data-map-form]');
    if (!f) return;
    e.preventDefault();
    const name = f.closest('tr').dataset.dirClient, iface = f.iface.value.trim();
    if (!iface) return;
    if (mappedInterfaces(name).some(i => sameName(i, iface))) { toast(`${iface} is already mapped to ${name}`); return; }
    try { await saveToCatalog(name, iface, groupOf(name) || 'other'); toast(`Mapped ${iface} → ${name}`); renderDirectory(); body.querySelector(`tr[data-dir-client="${CSS.escape(name)}"] [data-map-form] input`)?.focus(); }
    catch (err) { toast('Could not map interface: ' + (err?.message || err), true); }
  });
  body.addEventListener('click', async e => {
    const tr = e.target.closest('tr[data-dir-client]');
    if (!tr) return;
    const name = tr.dataset.dirClient;
    try {
      if (e.target.closest('[data-edit-client]')) { openClientDialog(name); return; }
      if (e.target.closest('[data-toggle-ifaces]')) {
        const k = name.toLowerCase(), was = state.dirOpen.has(k);
        was ? state.dirOpen.delete(k) : state.dirOpen.add(k);
        renderDirectory();
        if (!was) body.querySelector(`tr.iface-row[data-dir-client="${CSS.escape(name)}"] [data-map-form] input`)?.focus({ preventScroll: true });
        return;
      }
      if (e.target.closest('[data-unmap]')) {
        const i = e.target.closest('[data-unmap]').dataset.unmap;
        const used = state.works.filter(w => sameName(w.client, name) && sameName(w.iface, i)).length;
        if (used && !confirm(`Unmap ${i} from ${name}? Your ${used} logged item(s) are kept.`)) return;
        await removeFromCatalog(name, i); toast(`Unmapped ${i}`);
      } else if (e.target.closest('[data-map]')) {
        await saveToCatalog(name, e.target.closest('[data-map]').dataset.map, groupOf(name) || 'other'); toast('Interface mapped');
      } else if (e.target.closest('[data-relist]')) {
        await saveToCatalog(name, interfacesFor(name), 'other'); toast(`${name} added to list`);
      } else return;
      renderDirectory();
    } catch (err) { toast('Could not update: ' + (err?.message || err), true); }
  });
}

/* ═══════════ IMPORT CLIENT SHEET (preview → approve → apply) ═══════════ */
const FIELD_LABEL = { priority: 'Priority', env: 'Environment', oipPoc: 'OIP POC', oipSpoc: 'OIP SPOC', bizomPoc: 'Bizom POC', bizomSpoc: 'Bizom SPOC', status: 'Status', group: 'Group' };
const imp = { changes: [] };

function parseDelimited(text) {
  text = text.replace(/^\ufeff/, '');
  const firstLine = text.split(/\r?\n/, 1)[0];
  const delim = firstLine.includes('\t') ? '\t' : (firstLine.split(';').length > firstLine.split(',').length ? ';' : ',');
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"' && cell === '') q = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
async function readSheetFile(file, headerRe = /^client\s*name$/i) {
  if (/\.xlsx?$/i.test(file.name)) {
    const XLSX = await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs');
    const wb = XLSX.read(await file.arrayBuffer());
    // first sheet that has a "Client Name" header
    for (const n of wb.SheetNames) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: false, defval: '' });
      if (rows.some(r => r.some(c => headerRe.test(String(c).trim())))) return rows;
    }
    return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
  }
  return parseDelimited(await file.text());
}
function parseClientSheet(rows) {
  const norm = v => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const hi = rows.findIndex(r => r.some(c => ['clientname', 'client'].includes(norm(c))));
  if (hi < 0) throw new Error('Could not find a "Client Name" column. Include the header row.');
  const H = rows[hi].map(norm);
  const col = test => H.findIndex(test);
  const cols = {
    name: col(h => h === 'clientname' || h === 'client'),
    priority: col(h => h === 'priority'),
    env: col(h => h.startsWith('environment') || h === 'env'),
    oipPoc: col(h => h === 'oiptarentopoc' || h === 'oippoc'),
    oipSpoc: col(h => h === 'oiptarentospoc' || h === 'oipspoc'),
    bizomPoc: col(h => h === 'bizompoc'),
    bizomSpoc: col(h => h === 'bizomspoc'),
    status: col(h => h === 'status'),
  };
  const fields = DETAIL_FIELDS.filter(k => cols[k] >= 0);
  const clients = [], seen = new Set(), dupes = [];
  rows.slice(hi + 1).forEach(r => {
    const name = String(r[cols.name] ?? '').trim();
    if (!name) return;
    if (seen.has(name.toLowerCase())) { dupes.push(name); return; }
    seen.add(name.toLowerCase());
    clients.push({ name, ...Object.fromEntries(fields.map(k => [k, String(r[cols[k]] ?? '').trim()])) });
  });
  if (!clients.length) throw new Error('No client rows found under the header.');
  return { clients, fields, missing: DETAIL_FIELDS.filter(k => cols[k] < 0), dupes };
}
function computeImportChanges({ clients, fields }) {
  const me = state.catalog.me;
  const changes = [];
  clients.forEach(sc => {
    const c = catClient(sc.name);
    if (!c) {
      const similar = similarNames(sc.name, clientNames()).filter(n => !clients.some(x => sameName(x.name, n)));
      changes.push({ kind: 'add', name: sc.name, group: me && sameName(sc.oipPoc || '', me) ? 'mine' : 'other', details: sc, similar, on: !similar.length });
      return;
    }
    const diffs = fields.filter(k => (c[k] || '') !== sc[k]).map(k => ({ k, from: c[k] || '', to: sc[k] }));
    if (me && diffs.some(d => d.k === 'oipPoc')) {
      const g = sameName(sc.oipPoc || '', me) ? 'mine' : 'other';
      if (g !== c.group) diffs.push({ k: 'group', from: GROUP_LABEL[c.group] || c.group, to: GROUP_LABEL[g], value: g });
    }
    if (diffs.length) changes.push({ kind: 'update', name: c.name, diffs, on: true });
  });
  state.catalog.clients.filter(c => !clients.some(sc => sameName(sc.name, c.name))).forEach(c => {
    const n = state.works.filter(w => sameName(w.client, c.name)).length;
    // clients that came from the sheet are pre-ticked; ones you added yourself are not
    changes.push({ kind: 'remove', name: c.name, tasks: n, on: !!c.oipPoc });
  });
  return changes;
}
function renderImportPreview(parsed) {
  const ch = imp.changes;
  const count = k => ch.filter(c => c.kind === k).length;
  $('#imp-summary').innerHTML = `
    <div class="rstat"><b>${parsed.clients.length}</b><span>Clients in sheet</span></div>
    <div class="rstat" style="border-left:3px solid var(--green)"><b>${count('add')}</b><span>New clients</span></div>
    <div class="rstat" style="border-left:3px solid var(--amber)"><b>${count('update')}</b><span>Clients with changes</span></div>
    <div class="rstat" style="border-left:3px solid var(--red)"><b>${count('remove')}</b><span>In your list, not in sheet</span></div>
    ${parsed.missing.length ? `<div class="muted" style="flex-basis:100%">Columns not in the sheet (left unchanged): ${parsed.missing.map(k => FIELD_LABEL[k]).join(', ')}</div>` : ''}
    ${parsed.dupes.length ? `<div class="muted" style="flex-basis:100%">Duplicate rows skipped: ${esc(parsed.dupes.join(', '))}</div>` : ''}`;
  if (!ch.length) { $('#imp-list').innerHTML = '<div class="empty">✓ Your client list already matches this sheet. Nothing to change.</div>'; updateImportCount(); return; }
  const dv = v => (v ? esc(v) : '<i>empty</i>');
  const item = (c, i) => {
    let body = '';
    if (c.kind === 'add') body = (c.similar?.length ? `<div class="imp-warn">⚠ Looks like existing client: <b>${esc(c.similar.join(', '))}</b>. Left unticked. Merge them on the Duplicates page if it was renamed.</div>` : '') + `<div class="imp-diffs">${[`<span><small>Group</small><b>${GROUP_LABEL[c.group]}</b></span>`, ...DETAIL_FIELDS.filter(k => c.details[k]).map(k => `<span><small>${FIELD_LABEL[k]}</small><b>${esc(c.details[k])}</b></span>`)].join('')}</div>`;
    if (c.kind === 'update') body = `<div class="imp-diffs">${c.diffs.map(d => `<span><small>${FIELD_LABEL[d.k]}</small><s>${dv(d.from)}</s> → <b>${dv(d.to)}</b></span>`).join('')}</div>`;
    if (c.kind === 'remove') body = `<div class="imp-diffs"><span>Will be removed from your client list${c.tasks ? `. Your ${c.tasks} logged work item${c.tasks === 1 ? ' is' : 's are'} kept` : ''}.</span></div>`;
    return `<label class="imp-item k-${c.kind}"><input type="checkbox" data-i="${i}" ${c.on ? 'checked' : ''} />
      <div><div class="imp-title"><span class="imp-kind">${{ add: 'NEW', update: 'CHANGE', remove: 'REMOVE' }[c.kind]}</span><b>${esc(c.name)}</b></div>${body}</div></label>`;
  };
  const sec = (kind, title) => {
    const list = ch.map((c, i) => [c, i]).filter(([c]) => c.kind === kind);
    if (!list.length) return '';
    return `<div class="imp-sec"><input type="checkbox" data-sec="${kind}" />${title} (${list.length})</div>` + list.map(([c, i]) => item(c, i)).join('');
  };
  $('#imp-list').innerHTML = sec('add', 'New clients') + sec('update', 'Changed clients') + sec('remove', 'Not in the sheet');
  updateImportCount();
}
function updateImportCount() {
  const n = imp.changes.filter(c => c.on).length;
  $('#imp-selected').textContent = imp.changes.length ? `${n} of ${imp.changes.length} selected` : '';
  $('#imp-apply').disabled = !n;
  $('#imp-apply').textContent = n ? `Apply ${n} change${n === 1 ? '' : 's'}` : 'Apply selected changes';
  $$('#imp-list [data-sec]').forEach(cb => {
    const items = imp.changes.filter(c => c.kind === cb.dataset.sec);
    const on = items.filter(c => c.on).length;
    cb.checked = on === items.length; cb.indeterminate = on > 0 && on < items.length;
  });
}
function bindImport() {
  const dlgI = $('#import-dialog');
  const reset = () => {
    $('#imp-step1').classList.remove('hidden'); $('#imp-step2').classList.add('hidden');
    $('#imp-error').textContent = ''; $('#imp-error2').textContent = '';
  };
  $('#dir-import-btn').addEventListener('click', () => {
    reset(); $('#imp-file').value = ''; $('#imp-paste').value = ''; $('#imp-file-label').textContent = '📄 Choose a file or drop it here';
    dlgI.showModal();
  });
  $$('[data-close]', dlgI).forEach(b => b.addEventListener('click', () => dlgI.close()));
  $('#imp-file').addEventListener('change', () => { const f = $('#imp-file').files[0]; $('#imp-file-label').textContent = f ? `📄 ${f.name}` : '📄 Choose a file or drop it here'; });
  const drop = $('#imp-drop');
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => { if (e.dataTransfer.files[0]) { $('#imp-file').files = e.dataTransfer.files; $('#imp-file').dispatchEvent(new Event('change')); } });
  $('#imp-preview').addEventListener('click', async e => {
    $('#imp-error').textContent = '';
    const file = $('#imp-file').files[0], pasted = $('#imp-paste').value.trim();
    if (!file && !pasted) { $('#imp-error').textContent = 'Choose a file or paste the sheet first.'; return; }
    e.target.disabled = true;
    try {
      const rows = file ? await readSheetFile(file) : parseDelimited(pasted);
      const parsed = parseClientSheet(rows);
      imp.changes = computeImportChanges(parsed);
      renderImportPreview(parsed);
      $('#imp-step1').classList.add('hidden'); $('#imp-step2').classList.remove('hidden');
    } catch (err) { $('#imp-error').textContent = err?.message || String(err); }
    finally { e.target.disabled = false; }
  });
  $('#imp-back').addEventListener('click', reset);
  $('#imp-list').addEventListener('change', e => {
    if (e.target.dataset.sec) imp.changes.filter(c => c.kind === e.target.dataset.sec).forEach(c => { c.on = e.target.checked; });
    else if (e.target.dataset.i != null) imp.changes[+e.target.dataset.i].on = e.target.checked;
    $$('#imp-list [data-i]').forEach(cb => { cb.checked = imp.changes[+cb.dataset.i].on; });
    updateImportCount();
  });
  $('#imp-apply').addEventListener('click', async e => {
    const sel = imp.changes.filter(c => c.on);
    if (!sel.length) return;
    e.target.disabled = true;
    try {
      const cat = cloneCat();
      sel.forEach(c => {
        if (c.kind === 'add') cat.clients.push({ name: c.name, group: c.group, interfaces: [], ...pickDetails({ status: 'Active', ...c.details }) });
        if (c.kind === 'update') {
          const t = cat.clients.find(x => sameName(x.name, c.name));
          if (t) c.diffs.forEach(d => { if (d.k === 'group') t.group = d.value; else t[d.k] = d.to; });
        }
        if (c.kind === 'remove') cat.clients = cat.clients.filter(x => !sameName(x.name, c.name));
      });
      await writeCatalog(cat);
      const n = k => sel.filter(c => c.kind === k).length;
      toast(`Client list updated: ${n('add')} added, ${n('update')} changed, ${n('remove')} removed`);
      $('#import-dialog').close();
      renderDirectory();
    } catch (err) { $('#imp-error2').textContent = 'Could not save: ' + (err?.message || err); }
    finally { e.target.disabled = false; }
  });
}

/* ═══════════ PROFILE ═══════════ */
const fmtWhen = s => { const d = s ? new Date(s) : null; return d && !isNaN(d) ? `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}` : '–'; };
function renderProfile() {
  const u = { ...state.user, ...(api.currentUser?.() || {}) };
  const hasPw = (u.providers || []).includes('password');
  const initials = (u.name || '?').split(/\s+/).map(p => p[0]).slice(0, 2).join('').toUpperCase();
  const first = state.works.length ? state.works[state.works.length - 1].date : '';
  const methods = (u.providers || []).map(p => ({ password: 'Email & password', 'google.com': 'Google' }[p] || p)).join(', ') || 'Email & password';
  $('#profile-head').innerHTML = `
    <div class="avatar" style="${u.photo ? `background-image:url('${esc(u.photo)}')` : ''}">${u.photo ? '' : esc(initials)}</div>
    <div class="who">
      <h2>${esc(u.name)}</h2>
      <div class="muted" style="margin-top:4px">${esc(u.email)} ${u.emailVerified ? '<span class="badge-ok">✓ verified</span>' : configured ? '<span class="badge-warn">not verified</span>' : ''}</div>
      <div class="meta"><span>Signs in with: ${esc(methods)}</span><span>Member since ${fmtWhen(u.created)}</span><span>Last sign-in ${fmtWhen(u.lastSignIn)}</span>${state.catalog.me ? `<span>OIP POC: ${esc(state.catalog.me)}</span>` : ''}</div>
    </div>
    <div class="rstats">
      <div class="rstat"><b>${state.works.length}</b><span>Work items logged</span></div>
      <div class="rstat"><b>${state.works.filter(isMine).length}</b><span>As my job</span></div>
      <div class="rstat"><b>${uniq(state.works.map(w => w.client)).length}</b><span>Clients worked on</span></div>
      <div class="rstat"><b>${first ? fmtDate(first) : '–'}</b><span>First entry</span></div>
    </div>`;
  const nf = $('#pf-name-form');
  if (document.activeElement !== nf.name) nf.name.value = u.name || '';
  nf.email.value = u.email || '';
  const pocs = peopleOf('oipPoc');
  $('#pf-me').innerHTML = '<option value="">Not set</option>' + pocs.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join('');
  $('#pf-me').value = pocs.find(p => sameName(p, state.catalog.me)) || '';
  $('#pf-pw-form').classList.toggle('hidden', !hasPw);
  $('#pf-pw-google').classList.toggle('hidden', hasPw);
  $$('#view-profile .pw-only').forEach(el => el.classList.toggle('hidden', !hasPw));
  $('#pf-verified').innerHTML = u.emailVerified ? '<span class="badge-ok">✓ verified</span>' : '';
  $('#pf-verify-row').classList.toggle('hidden', !!u.emailVerified || !configured);
}
function bindProfile() {
  $('#avatar').addEventListener('click', () => setView('profile'));
  const busy = async (form, errEl, fn) => {
    const btn = form.querySelector('button[type=submit]') || form;
    $(errEl).textContent = ''; btn.disabled = true;
    try { await fn(); } catch (err) { $(errEl).textContent = authMsg(err); } finally { btn.disabled = false; }
  };
  $('#pf-name-form').addEventListener('submit', e => {
    e.preventDefault();
    const name = e.target.name.value.trim();
    if (!name) { $('#pf-name-error').textContent = 'Name cannot be empty.'; return; }
    busy(e.target, '#pf-name-error', async () => {
      const u = await api.updateName(name);
      state.user = { ...state.user, ...u, name };
      paintUser(); renderProfile(); toast('Name updated ✓');
    });
  });
  $('#pf-me-save').addEventListener('click', () => remarkMyClients($('#pf-me').value));
  $('#pf-start-save').addEventListener('click', async () => {
    const cat = cloneCat(); cat.projectStart = $('#pf-start').value || '';
    try { await writeCatalog(cat); applyProjectStart(true); toast(cat.projectStart ? `Project start set to ${fmtDate(cat.projectStart)} ✓` : 'Project start cleared'); render(); }
    catch (err) { toast('Could not save: ' + (err?.message || err), true); }
  });
  $('#pf-pw-form').addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target, cur = f.current.value, next = f.next.value;
    if (!cur) { $('#pf-pw-error').textContent = 'Enter your current password.'; return; }
    if (next.length < 6) { $('#pf-pw-error').textContent = 'New password must be at least 6 characters.'; return; }
    if (next !== f.confirm.value) { $('#pf-pw-error').textContent = 'New passwords do not match.'; return; }
    if (next === cur) { $('#pf-pw-error').textContent = 'New password must be different from the current one.'; return; }
    busy(f, '#pf-pw-error', async () => { await api.changePassword(cur, next); f.reset(); toast('Password updated ✓'); });
  });
  $('#pf-email-form').addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target, email = f.email.value.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { $('#pf-email-error').textContent = 'Enter a valid email address.'; return; }
    if (sameName(email, state.user.email)) { $('#pf-email-error').textContent = 'That is already your email.'; return; }
    busy(f, '#pf-email-error', async () => {
      await api.changeEmail(f.current.value, email);
      f.reset();
      if (configured) toast(`Confirmation link sent to ${email}. Click it to finish the change.`);
      else { state.user = { ...state.user, email }; paintUser(); renderProfile(); toast('Email updated ✓'); }
    });
  });
  $('#pf-verify-btn').addEventListener('click', e => busy(e.target, '#pf-email-error', async () => { await api.sendVerification(); toast(`Verification email sent to ${state.user.email}`); }));
  const download = (text, name, type) => {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type })), download: name });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('#pf-backup').addEventListener('click', () => {
    const strip = w => Object.fromEntries(Object.entries(w).map(([k, v]) => [k, v?.toDate ? v.toDate().toISOString() : v]));
    download(JSON.stringify({ app: 'OIP Work Tracker', exportedAt: new Date().toISOString(), user: { name: state.user.name, email: state.user.email },
      works: state.works.map(strip), clientList: { me: state.catalog.me, clients: state.catalog.clients } }, null, 2), `oip-work-tracker-backup-${ymd(new Date())}.json`, 'application/json');
  });
  $('#pf-csv-work').addEventListener('click', () => downloadCsv(state.works, `oip-work-log-${ymd(new Date())}`));
  $('#pf-csv-clients').addEventListener('click', () => $('#dir-csv').click());
  $('#pf-delete-form').addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target;
    if (f.confirm.value.trim() !== 'DELETE') { $('#pf-delete-error').textContent = 'Type DELETE (in capitals) to confirm.'; return; }
    if (!confirm(`Delete your account and all ${state.works.length} work items permanently?`)) return;
    busy(f, '#pf-delete-error', async () => { await api.deleteAccount(f.current.value); toast('Your account was deleted'); });
  });
}

/* ═══════════ CSV ═══════════ */
function downloadCsv(list, name) {
  if (!list.length) { toast('Nothing to export.'); return; }
  const cell = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['Date', 'Type', 'Category', 'Ticket', 'Client', 'Interface', 'Ownership', 'Status', 'Integration pattern', 'Interface type', 'Document name', 'Document link', 'Notes']]
    .concat(sortDesc(list).map(w => [w.date, typeById(w.type).label, w.category || '', w.ticket, w.client, w.iface, typeHasOwner(w.type) ? (isMine(w) ? 'My job' : 'Others') : 'n/a', STATUSES.find(s => s.id === w.status)?.label || '', patternLabel(w.pattern), w.ifaceType || '', w.docName || '', safeUrl(w.docUrl), w.notes ?? '']));
  const blob = new Blob(['﻿' + rows.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${name}.csv` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ═══════════ ADD / EDIT DIALOG ═══════════ */
const dlg = $('#work-dialog'), form = $('#work-form');

// QA (owner:false, doc:true) swaps the "my job" checkbox for a document link.
function updateTypeFields() {
  const t = typeById(form.querySelector('[name=type]:checked')?.value);
  // QA: free type-ahead client box; other types: client dropdown
  if (!!t.freeClient !== freeClientMode()) {
    const cur = dialogClientValue();
    if (t.freeClient) {
      clientText.value = cur;
      clientText.classList.remove('hidden');
      dlgClientSel.classList.add('hidden');
      $('#dlg-client-add').classList.add('hidden');
    } else {
      clientText.classList.add('hidden');
      setClientAddMode(false);
      fillDialogClients(cur, true);
    }
    updateClientHint();
    updateIfaceSuggestions();
  }
  $('#own-row').classList.toggle('hidden', t.owner === false);
  $('#status-field').classList.toggle('hidden', t.status === false);
  $('#pattern-field').classList.toggle('hidden', !t.pattern);
  $('#category-field').classList.toggle('hidden', !t.category);
  $('#doc-row').classList.toggle('hidden', !t.doc);
}
function updateDocHint() {
  const url = form.docUrl.value.trim(), h = $('#doc-hint');
  if (!url) { h.textContent = 'Paste a link and the name is filled in for you'; h.className = 'hint'; return; }
  if (!safeUrl(withScheme(url))) { h.textContent = 'That doesn’t look like a valid link'; h.className = 'hint warn'; return; }
  const detected = docNameFromUrl(url);
  if (form.docName.dataset.auto === '1') form.docName.value = detected;
  h.textContent = detected ? (form.docName.dataset.auto === '1' ? 'Name taken from the link. You can edit it.' : 'Custom name')
    : 'This link has no readable name. Please type it.';
  h.className = 'hint ' + (detected ? 'ok' : 'warn');
}

// Fill interface type (+ pattern for ENH/CR) from an earlier entry for the same
// interface, otherwise by reading the interface name. Fields you've typed into are left alone.
function autoFillFromInterface() {
  const iface = form.iface.value.trim(), client = dialogClientValue(), h = $('#itype-hint');
  if (!iface) { if (form.ifaceType.dataset.auto === '1') form.ifaceType.value = ''; h.textContent = ''; return; }
  const prev = state.works.find(w => sameName(w.iface, iface) && (!client || sameName(w.client, client)) && (w.ifaceType || w.pattern) && w.id !== state.editing?.id);
  const parsed = parseInterfaceName(iface, client);
  const type = prev?.ifaceType || parsed.type, pattern = prev?.pattern || parsed.pattern;
  if (form.ifaceType.dataset.auto === '1') {
    form.ifaceType.value = type;
    h.textContent = type ? (prev?.ifaceType ? 'Same as your earlier entry for this interface' : 'Detected from the interface name. You can edit it.') : 'Couldn’t detect it from the name. Please type it.';
    h.className = 'hint ' + (type ? 'ok' : 'warn');
  }
  if (!$('#pattern-field').classList.contains('hidden') && form.pattern.dataset.auto === '1' && pattern) form.pattern.value = pattern;
}

const NEW_CLIENT = '__new__';
const dlgClientSel = $('#dlg-client');
const addingClient = () => !$('#dlg-client-add').classList.contains('hidden');
const clientText = $('#dlg-client-text');
const freeClientMode = () => !clientText.classList.contains('hidden');
// The client currently entered in the dialog, whichever control is active.
function dialogClientValue() {
  if (freeClientMode()) return clientText.value.trim();
  if (addingClient()) return $('#dlg-client-new').value.trim();
  return dlgClientSel.value === NEW_CLIENT ? '' : dlgClientSel.value;
}
function updateClientHint() {
  const h = $('#client-hint');
  if (!freeClientMode()) { h.className = 'hint hidden'; return; }
  const v = clientText.value.trim();
  if (!v) { h.textContent = 'Type to search all clients'; h.className = 'hint'; return; }
  const hit = clientNames().find(n => sameName(n, v));
  const partial = hit ? [] : clientNames().filter(n => n.toLowerCase().includes(v.toLowerCase()));
  h.textContent = hit ? `Existing client${groupOf(hit) ? ` · ${GROUP_LABEL[groupOf(hit)]}` : ''}`
    : partial.length ? `${partial.length} matching: ${partial.slice(0, 3).join(', ')}${partial.length > 3 ? ` and ${partial.length - 3} more` : ''}. Pick one, or save as a new client.`
    : 'New client. It will be added to your client list under Other clients.';
  h.className = 'hint ' + (hit ? 'ok' : 'warn');
}

function fillDialogClients(value, keepUnlisted = false) {
  const opt = n => { const st = catClient(n)?.status; return `<option value="${esc(n)}">${esc(n)}${st && st !== 'Active' ? ` (${esc(st.toLowerCase())})` : ''}</option>`; };
  const grp = (label, list) => (list.length ? `<optgroup label="${label}">${list.map(opt).join('')}</optgroup>` : '');
  const mine = listedClients('mine'), other = listedClients('other');
  const extra = keepUnlisted && value && !catClient(value) ? [value] : [];
  // My clients first, then Other clients (always shown) ending with "＋ Add new client…"
  dlgClientSel.innerHTML = '<option value="">Select client…</option>'
    + grp('My clients', mine)
    + `<optgroup label="Other clients">${other.length ? other.map(opt).join('') : '<option disabled>No other clients yet</option>'}<option value="${NEW_CLIENT}">＋ Add new client…</option></optgroup>`
    + grp('Not in client list', extra);
  const all = [...mine, ...other, ...extra];
  dlgClientSel.value = value ? (all.find(n => sameName(n, value)) || '') : '';
}
function setClientAddMode(on) {
  dlgClientSel.classList.toggle('hidden', on);
  $('#dlg-client-add').classList.toggle('hidden', !on);
  if (on) { $('#dlg-client-new').value = ''; $('#dlg-client-group').value = 'other'; $('#dlg-client-new').focus(); }
  else if (dlgClientSel.value === NEW_CLIENT) dlgClientSel.value = '';
  updateNewClientHint();
  updateIfaceSuggestions();
}
// Interface suggestions follow the selected client.
function updateIfaceSuggestions() {
  const client = dialogClientValue();
  const list = client ? mappedInterfaces(client) : [];
  $('#dl-ifaces').innerHTML = list.map(v => `<option value="${esc(v)}">`).join('');
  $('#iface-hint').textContent = !client ? 'Pick a client to see its interfaces'
    : list.length ? `${list.length} saved interface${list.length === 1 ? '' : 's'} for ${client}. Start typing, or enter a new one.`
    : `No interfaces mapped to ${client} yet. A new one is mapped when you save this entry.`;
  $('#iface-hint').className = 'hint';
  const v = form.iface.value.trim();
  if (client && v && !interfacesFor(client).some(n => sameName(n, v))) {
    const sim = similarNames(v, interfacesFor(client)).slice(0, 3);
    if (sim.length) {
      $('#iface-hint').innerHTML = `⚠ Looks like an existing interface: ${sim.map(n => `<button type="button" class="link" data-use-iface="${esc(n)}">${esc(n)}</button>`).join(', ')}. Click to use it.`;
      $('#iface-hint').className = 'hint warn';
    }
  }
}

function showDupWarn(list, submitter) {
  const box = $('#dup-warn');
  box.innerHTML = `<b>⚠ Possible duplicate.</b> You already logged ${list.length === 1 ? 'this' : `${list.length} similar entries`}:
    <ul>${list.slice(0, 5).map(w => `<li>${fmtDate(w.date)} · ${esc(typeById(w.type).label)} · <span class="ticket">${ticketLink(w.ticket)}</span> · ${esc(w.client)} · ${esc(w.iface)}
      <button type="button" class="link" data-dup-open="${esc(w.id)}">Open</button></li>`).join('')}</ul>
    <div class="dup-warn-act"><span class="muted">Not the same work?</span><button type="button" class="btn ghost sm" id="dup-save-anyway">Save anyway</button></div>`;
  box.classList.remove('hidden');
  state.dupSubmitter = submitter;
  box.scrollIntoView({ block: 'nearest' });
}
function hideDupWarn() { $('#dup-warn').classList.add('hidden'); $('#dup-warn').innerHTML = ''; }
// "Looks like existing client X" while adding a new client in the dialog.
function updateNewClientHint() {
  const h = $('#client-hint');
  if (!addingClient()) { if (!freeClientMode()) h.className = 'hint hidden'; return; }
  const v = $('#dlg-client-new').value.trim();
  const names = clientNames();
  const exact = v && names.find(n => sameName(n, v));
  const sim = v && !exact ? similarNames(v, names).slice(0, 3) : [];
  const use = n => `<button type="button" class="link" data-use-client="${esc(n)}">${esc(n)}</button>`;
  h.innerHTML = exact ? `${use(exact)} is already in your list. Click to use it.` : sim.length ? `⚠ Looks like an existing client: ${sim.map(use).join(', ')}. Click to use it.` : '';
  h.className = exact || sim.length ? 'hint warn' : 'hint hidden';
}

function updateTicketLink() {
  const u = ticketUrl(form.ticket.value), a = $('#ticket-open');
  a.classList.toggle('hidden', !u);
  if (u) a.href = u;
}

function openDialog(work = null) {
  state.editing = work;
  form.reset();
  $('#work-error').textContent = '';
  state.dupOverride = false; hideDupWarn();
  $('#dlg-title').textContent = work ? 'Edit work' : 'Add work';
  $('#dlg-delete').classList.toggle('hidden', !work);
  $('#dlg-another').classList.toggle('hidden', !!work);
  const w = work || { date: ymd(new Date()), type: WORK_TYPES[0].id, isMine: true, status: 'done' };
  form.date.value = w.date;
  updateDateHint();
  form.ticket.value = w.ticket || '';
  updateTicketLink();
  clientText.classList.add('hidden'); clientText.value = '';
  $('#dl-clients-all').innerHTML = clientNames().map(n => `<option value="${esc(n)}">`).join('');
  setClientAddMode(false);
  fillDialogClients(work ? w.client : state.lastClient || '', !!work);
  updateClientHint();
  updateIfaceSuggestions();
  form.iface.value = w.iface || '';
  form.status.value = w.status || 'done';
  form.ifaceType.value = w.ifaceType || '';
  form.ifaceType.dataset.auto = w.ifaceType ? '0' : '1';
  form.pattern.dataset.auto = w.pattern ? '0' : '1';
  $('#dl-itypes').innerHTML = allInterfaceTypes().map(t => `<option value="${esc(t)}">`).join('');
  form.notes.value = w.notes || '';
  form.isMine.checked = w.isMine !== false;
  form.pattern.value = w.pattern || '';
  form.category.value = w.category || '';
  $('#dl-categories').innerHTML = allCategories().map(c => `<option value="${esc(c)}">`).join('');
  form.docUrl.value = w.docUrl || '';
  form.docName.value = w.docName || '';
  form.docName.dataset.auto = w.docName ? '0' : '1';
  const radio = form.querySelector(`[name=type][value="${w.type}"]`) || form.querySelector('[name=type]');
  radio.checked = true;
  updateTypeFields();
  updateDocHint();
  dlg.showModal();
  (dlgClientSel.value ? form.ticket : dlgClientSel).focus();
}

function bindDialog() {
  $('#type-picker').innerHTML = WORK_TYPES.map(t => `<label title="${esc(t.desc)}"><input type="radio" name="type" value="${t.id}"><span style="--c:${t.color}">${esc(t.label)}</span></label>`).join('');
  $('#f-dlg-pattern').innerHTML = '<option value="">Select pattern…</option>'
    + ENDPOINTS.map(a => `<optgroup label="From ${a}">${PATTERNS.filter(x => x.from === a).map(x => `<option value="${x.id}">${esc(x.label)}</option>`).join('')}</optgroup>`).join('');
  $('#f-dlg-status').innerHTML = STATUSES.map(s => `<option value="${s.id}">${esc(s.label)}</option>`).join('');
  $$('[data-close]', dlg).forEach(b => b.addEventListener('click', () => dlg.close()));
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  dlgClientSel.addEventListener('change', () => { if (dlgClientSel.value === NEW_CLIENT) setClientAddMode(true); else updateIfaceSuggestions(); });
  $('#dlg-client-cancel').addEventListener('click', () => setClientAddMode(false));
  $('#type-picker').addEventListener('change', () => { updateTypeFields(); autoFillFromInterface(); });
  form.ticket.addEventListener('input', updateTicketLink);
  form.date.addEventListener('input', updateDateHint);
  form.date.addEventListener('change', updateDateHint);
  form.iface.addEventListener('input', () => { autoFillFromInterface(); updateIfaceSuggestions(); });
  form.iface.addEventListener('change', autoFillFromInterface);
  form.ifaceType.addEventListener('input', () => { form.ifaceType.dataset.auto = form.ifaceType.value.trim() ? '0' : '1'; $('#itype-hint').textContent = form.ifaceType.value.trim() ? '' : 'Type it, or clear to auto-detect'; $('#itype-hint').className = 'hint'; });
  form.pattern.addEventListener('change', () => { form.pattern.dataset.auto = form.pattern.value ? '0' : '1'; });
  form.docUrl.addEventListener('input', updateDocHint);
  form.docUrl.addEventListener('blur', () => { const v = form.docUrl.value.trim(); if (v && !/^[a-z][\w+.-]*:/i.test(v)) { form.docUrl.value = withScheme(v); updateDocHint(); } });
  form.docName.addEventListener('input', () => { form.docName.dataset.auto = form.docName.value.trim() ? '0' : '1'; if (!form.docName.value.trim()) updateDocHint(); else { $('#doc-hint').textContent = 'Custom name'; $('#doc-hint').className = 'hint'; } });
  $('#dlg-client-new').addEventListener('input', () => { updateIfaceSuggestions(); updateNewClientHint(); });
  form.addEventListener('input', () => { if (!$('#dup-warn').classList.contains('hidden')) hideDupWarn(); });
  form.addEventListener('click', e => {
    const uc = e.target.closest('[data-use-client]'), ui = e.target.closest('[data-use-iface]'), op = e.target.closest('[data-dup-open]');
    if (uc) { setClientAddMode(false); fillDialogClients(uc.dataset.useClient, true); updateNewClientHint(); updateIfaceSuggestions(); form.ticket.focus(); }
    if (ui) { form.iface.value = ui.dataset.useIface; autoFillFromInterface(); updateIfaceSuggestions(); }
    if (op) { const w = state.works.find(x => x.id === op.dataset.dupOpen); if (w) openDialog(w); }
    if (e.target.id === 'dup-save-anyway') { state.dupOverride = true; form.requestSubmit(state.dupSubmitter || undefined); }
  });
  clientText.addEventListener('input', () => { updateClientHint(); updateIfaceSuggestions(); });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const another = e.submitter?.dataset.another === '1';
    const data = {
      date: form.date.value,
      type: form.querySelector('[name=type]:checked')?.value,
      ticket: form.ticket.value.trim(),
      client: canonical(clientNames(), dialogClientValue()),
      iface: form.iface.value.trim(),
      status: form.status.value,
      ifaceType: form.ifaceType.value.trim() ? canonicalType(form.ifaceType.value) : '',
      isMine: form.isMine.checked,
      docUrl: '', docName: '', pattern: '', category: '',
      notes: form.notes.value.trim(),
    };
    if (data.client === NEW_CLIENT) data.client = '';
    const tdef = typeById(data.type);
    if (tdef.owner === false) data.isMine = null;
    if (tdef.status === false) data.status = null;
    if (tdef.pattern) data.pattern = form.pattern.value;
    if (tdef.category) data.category = canonical(allCategories(), form.category.value);
    if (tdef.doc) {
      const raw = form.docUrl.value.trim();
      data.docUrl = raw ? safeUrl(withScheme(raw)) : '';
      if (raw && !data.docUrl) { $('#work-error').textContent = 'The document link is not a valid http(s) link.'; return; }
      data.docName = form.docName.value.trim() || (data.docUrl ? docNameFromUrl(data.docUrl) : '');
    }
    if (data.client && data.iface) data.iface = canonical(interfacesFor(data.client), data.iface);
    const missing = [['date', 'Date'], ['type', 'Type'], ['ticket', 'Ticket number'], ['client', 'Client'], ['iface', 'Interface name'], ...(tdef.pattern ? [['pattern', 'Integration pattern']] : []), ...(tdef.category ? [['category', 'Category']] : [])].filter(([k]) => !data[k]).map(([, l]) => l);
    if (missing.length) { $('#work-error').textContent = `Please fill: ${missing.join(', ')}`; return; }
    const dupes = workDupesFor(data, state.editing?.id);
    if (dupes.length && !state.dupOverride) { showDupWarn(dupes, e.submitter); return; }
    const confirmedUnique = state.dupOverride ? dupes.map(w => w.id) : [];
    state.dupOverride = false; hideDupWarn();
    const btns = $$('button[type=submit]', form);
    btns.forEach(b => (b.disabled = true));
    try {
      let id = state.editing?.id;
      if (state.editing) await api.updateWork(state.user.uid, state.editing.id, data);
      else id = await api.addWork(state.user.uid, data);
      if (id && confirmedUnique.length) {   // "Save anyway" = you confirmed it's not a duplicate
        const cat = cloneCat(); cat.notDupes = uniq([...cat.notDupes, ...confirmedUnique.map(o => pairKey('work', id, o))]);
        writeCatalog(cat).catch(() => {});
      }
      state.lastClient = data.client;
      saveToCatalog(data.client, data.iface, addingClient() ? $('#dlg-client-group').value : 'other').catch(err => toast('Could not save client list: ' + (err?.message || err), true));
      toast(state.editing ? 'Updated ✓' : `Saved ${data.ticket} ✓`);
      if (another) {
        if (addingClient()) { setClientAddMode(false); fillDialogClients(data.client); }
        $('#dl-clients-all').innerHTML = clientNames().map(n => `<option value="${esc(n)}">`).join('');
        if (freeClientMode()) { clientText.value = data.client; updateClientHint(); }
        form.ticket.value = ''; updateTicketLink(); form.iface.value = ''; form.notes.value = '';
        form.ifaceType.value = ''; form.ifaceType.dataset.auto = '1'; form.pattern.dataset.auto = '1'; $('#itype-hint').textContent = '';
        form.docUrl.value = ''; form.docName.value = ''; form.docName.dataset.auto = '1'; updateDocHint();
        updateIfaceSuggestions();
        form.ticket.focus();
      } else dlg.close();
    } catch (err) {
      $('#work-error').textContent = 'Save failed: ' + (err?.message || err);
    } finally { btns.forEach(b => (b.disabled = false)); }
  });

  $('#dlg-delete').addEventListener('click', async () => {
    if (!state.editing || !confirm(`Delete ${state.editing.ticket}? This cannot be undone.`)) return;
    try { await api.deleteWork(state.user.uid, state.editing.id); toast('Deleted'); dlg.close(); }
    catch (err) { $('#work-error').textContent = 'Delete failed: ' + (err?.message || err); }
  });

  $('#add-btn').addEventListener('click', () => openDialog());
  document.addEventListener('click', e => {
    if (e.target.closest('a[href]')) return;   // let document links open normally
    const el = e.target.closest('[data-edit]');
    if (el) { const w = state.works.find(x => x.id === el.dataset.edit); if (w) openDialog(w); }
    const go = e.target.closest('[data-goto]');
    if (go) setView(go.dataset.goto);
    const cg = e.target.closest('[data-client-go]');
    if (cg) { state.selClient = cg.dataset.clientGo; setView('clients'); window.scrollTo({ top: 0 }); }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'n' && !e.ctrlKey && !e.metaKey && !dlg.open && state.user && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); openDialog(); }
  });
}

/* ═══════════ DUPLICATES ═══════════ */
// Suspected duplicates: work entries logged twice, and names (clients, interfaces, interface types,
// categories) that look like spelling variants of each other. Pairs you mark "Not duplicates" are
// stored in the catalog (notDupes) and never flagged again.
const normKey = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
function lev(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
function similarity(a, b) {
  const x = normKey(a), y = normKey(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const m = Math.max(x.length, y.length);
  if (Math.abs(x.length - y.length) / m > 0.25) return 0;
  return 1 - lev(x, y) / m;
}
// Same letters ignoring case/spaces/punctuation, or a near-identical spelling.
// Short names need to be closer (GCPL GT vs GCPL GP are different clients).
// Names with the same number of words are compared word by word: only small typos inside a word count
// (Sales_Ordr ~ Sales Order, Mzurri ~ Mzuri), a different word does not (CreditNote vs DebitNote, BAT ALGERIA vs NIGERIA).
const wordsOf = s => String(s ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
function looksSame(a, b) {
  if (!normKey(a) || !normKey(b)) return false;
  if (normKey(a) === normKey(b)) return true;
  const wa = wordsOf(a), wb = wordsOf(b);
  if (wa.length === wb.length && wa.length > 1) {
    let typos = 0;
    for (let i = 0; i < wa.length; i++) {
      if (wa[i] === wb[i]) continue;
      const m = Math.max(wa[i].length, wb[i].length);
      if (/\d/.test(wa[i] + wb[i]) || lev(wa[i], wb[i]) > (m >= 8 ? 2 : m >= 4 ? 1 : 0)) return false;
      typos++;
    }
    return typos <= 2;
  }
  const r = similarity(a, b);
  if (Math.max(wa.length, wb.length) > 2) return r >= 0.93;   // long names: words merged/split only (…_Dev vs …_Dev_Vtwo is a new version)
  return r >= 0.86 || (r >= 0.8 && Math.min(normKey(a).length, normKey(b).length) >= 10);
}
const pairKey = (prefix, a, b) => { const [x, y] = [a, b].sort(); return `${prefix}:${x}|${y}`; };
const pairKeys = (prefix, list) => list.flatMap((a, i) => list.slice(i + 1).map(b => pairKey(prefix, a, b)));
const dismissed = () => new Set(state.catalog.notDupes || []);
const similarNames = (name, list) => list.filter(n => !sameName(n, name) && looksSame(n, name));

// Group names that look the same (union-find over similar pairs that were not dismissed).
function similarGroups(names, prefix, nd) {
  const parent = names.map((_, i) => i);
  const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < names.length; i++)
    for (let j = i + 1; j < names.length; j++)
      if (looksSame(names[i], names[j]) && !nd.has(pairKey(prefix, normKey(names[i]), normKey(names[j])))) parent[find(i)] = find(j);
  const groups = {};
  names.forEach((n, i) => (groups[find(i)] ||= []).push(n));
  return Object.values(groups).filter(g => g.length > 1);
}

// Possible duplicates of a work entry (same type, client and interface + same ticket or same day).
function workDupesFor(d, ignoreId = null) {
  const nd = dismissed();
  return state.works.filter(w => w.id !== ignoreId && w.type === d.type
    && normKey(w.client) === normKey(d.client) && normKey(w.iface) === normKey(d.iface)
    && ((normKey(d.ticket) && normKey(w.ticket) === normKey(d.ticket)) || w.date === d.date)
    && !(ignoreId && nd.has(pairKey('work', ignoreId, w.id))));
}

function findDuplicates() {
  if (state.dupCache) return state.dupCache;
  const nd = dismissed(), out = [], seen = new Set();
  // ── work entries ──
  const bucket = (fn, reason) => {
    const m = {};
    state.works.forEach(w => { const k = fn(w); if (k) (m[k] ||= []).push(w); });
    Object.values(m).filter(l => l.length > 1).forEach(list => {
      const ids = list.map(w => w.id).sort(), sig = ids.join('|');
      if (seen.has(sig)) return;
      const keys = pairKeys('work', ids);
      if (keys.every(k => nd.has(k))) return;
      seen.add(sig);
      out.push({ kind: 'work', reason, works: sortDesc(list), keys });
    });
  };
  const base = w => `${w.type}|${normKey(w.client)}|${normKey(w.iface)}`;
  bucket(w => (normKey(w.ticket) ? `${base(w)}|${normKey(w.ticket)}` : null), 'Same ticket number, type, client and interface');
  bucket(w => `${base(w)}|${w.date}`, 'Same day, type, client and interface');

  // ── names ──
  const uses = (field, name, client = null) => state.works.filter(w => sameName(w[field] || '', name) && (!client || sameName(w.client, client))).length;
  const valueGroup = (kind, label, prefix, names, info, extra = {}) => similarGroups(names, prefix, nd).forEach(g => {
    const items = g.map(n => ({ name: n, ...info(n) })).sort((a, b) => b.score - a.score || byName(a.name, b.name));
    out.push({ kind, label, items, keys: pairKeys(prefix, g.map(normKey)), ...extra });
  });
  valueGroup('client', 'Clients with similar names', 'client', clientNames(), n => {
    const c = catClient(n), t = uses('client', n);
    return { uses: t, note: [c ? GROUP_LABEL[c.group] : 'Not in client list', c?.oipPoc ? `POC ${c.oipPoc}` : '', c?.interfaces?.length ? `${c.interfaces.length} interface${c.interfaces.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · '), score: (c ? 1e6 : 0) + t };
  });
  clientNames().forEach(client => valueGroup('iface', `Similar interface names for ${client}`, `iface:${normKey(client)}`, interfacesFor(client), n => {
    const t = uses('iface', n, client), mapped = mappedInterfaces(client).some(x => sameName(x, n));
    return { uses: t, note: mapped ? 'Mapped in client list' : 'Only in logged work', score: (mapped ? 1e6 : 0) + t };
  }, { client }));
  valueGroup('itype', 'Similar interface types', 'itype', uniq(state.works.map(w => w.ifaceType)).filter((n, i, a) => a.findIndex(x => sameName(x, n)) === i),
    n => { const t = uses('ifaceType', n); const known = INTERFACE_TYPES.some(x => sameName(x, n)); return { uses: t, note: known ? 'Standard type' : '', score: (known ? 1e6 : 0) + t }; });
  valueGroup('category', 'Similar categories', 'cat', allCategories(),
    n => { const t = uses('category', n); const known = DEFAULT_CATEGORIES.some(x => sameName(x, n)); return { uses: t, note: known ? 'Standard category' : '', score: (known ? 1e6 : 0) + t }; });
  return (state.dupCache = out);
}

const DUP_TABS = [['', 'All'], ['work', 'Work entries'], ['client', 'Clients'], ['iface', 'Interfaces'], ['names', 'Types & categories']];
const dupTabOf = g => (g.kind === 'itype' || g.kind === 'category' ? 'names' : g.kind);
function updateDupBadge() {
  const n = state.user ? findDuplicates().length : 0;
  const b = $('#dup-badge');
  b.textContent = n > 99 ? '99+' : n;
  b.classList.toggle('hidden', !n);
}
function renderDupes() {
  const all = findDuplicates();
  const cnt = k => all.filter(g => dupTabOf(g) === k).length;
  const kpi = (lbl, val, sub) => `<div class="kpi"><div><div class="lbl">${lbl}</div><div class="val">${val}</div><div class="sub">${sub}</div></div></div>`;
  const workDupes = all.filter(g => g.kind === 'work').reduce((s, g) => s + g.works.length - 1, 0);
  $('#dup-kpis').innerHTML = kpi('Suspected duplicates', all.length, all.length ? 'groups to review' : 'nothing to review ✓')
    + kpi('Work entries', cnt('work'), workDupes ? `${workDupes} extra entr${workDupes === 1 ? 'y' : 'ies'} if all are real duplicates` : 'no repeated entries')
    + kpi('Clients', cnt('client'), 'similar client names')
    + kpi('Interfaces', cnt('iface'), 'similar names within a client')
    + kpi('Types & categories', cnt('names'), 'interface types and categories');
  $('#dup-tabs').innerHTML = DUP_TABS.map(([k, l]) => `<button data-dt="${k}" class="${state.dupTab === k ? 'active' : ''}">${l}${k ? ` (${cnt(k)})` : ` (${all.length})`}</button>`).join('');
  const nd = (state.catalog.notDupes || []).length;
  $('#dup-reset').classList.toggle('hidden', !nd);
  $('#dup-reset').textContent = `Show ${nd} dismissed pair${nd === 1 ? '' : 's'} again`;
  const list = all.map((g, i) => [g, i]).filter(([g]) => !state.dupTab || dupTabOf(g) === state.dupTab);
  if (!list.length) {
    $('#dup-list').innerHTML = `<div class="empty">✓ No suspected duplicates${state.dupTab ? ' here' : ''}. ${state.works.length ? 'Everything looks unique.' : 'Log some work first.'}</div>`;
    return;
  }
  const kindLbl = { work: 'WORK', client: 'CLIENT', iface: 'INTERFACE', itype: 'TYPE', category: 'CATEGORY' };
  $('#dup-list').innerHTML = list.map(([g, i]) => {
    const head = `<div class="dup-head"><span class="dup-kind k-${g.kind}">${kindLbl[g.kind]}</span><b>${esc(g.kind === 'work' ? g.reason : g.label)}</b><span class="grow"></span>
      <button class="btn ghost sm" data-dup-no="${i}" title="These are different. Don't flag them again.">Not duplicates</button></div>`;
    if (g.kind === 'work') {
      return `<div class="dup-card">${head}
        <div class="table-wrap"><table class="table dup-table"><tbody>${g.works.map(w => `
          <tr><td style="white-space:nowrap">${fmtDate(w.date)}</td><td>${typePill(w.type, w.category)}</td><td class="ticket">${ticketLink(w.ticket)}</td>
          <td>${esc(w.client)}</td><td>${esc(w.iface)}${w.notes ? `<div class="notes">${esc(w.notes)}</div>` : ''}</td><td>${ownBadge(w)}</td><td>${patternLabel(w.pattern) || esc(w.category || '')}</td>
          <td class="num" style="white-space:nowrap"><button class="link" data-edit="${esc(w.id)}">Edit</button> · <button class="link danger-link" data-dup-del="${esc(w.id)}">Delete</button></td></tr>`).join('')}
        </tbody></table></div>
        <div class="dup-foot"><span class="muted">If these are the same work, delete the extra entr${g.works.length > 2 ? 'ies' : 'y'}. Otherwise click <b>Not duplicates</b>.</span></div></div>`;
    }
    return `<div class="dup-card">${head}
      <div class="dup-names">${g.items.map((it, j) => `<label class="dup-name"><input type="radio" name="keep-${i}" value="${j}" ${j === 0 ? 'checked' : ''} />
        <b>${esc(it.name)}</b><small>${it.uses} work item${it.uses === 1 ? '' : 's'}${it.note ? ` · ${esc(it.note)}` : ''}</small></label>`).join('')}</div>
      <div class="dup-foot"><span class="muted">Pick the name to keep. Merging renames the others to it in all your logged work${g.kind === 'client' ? ' and combines them in your client list' : g.kind === 'iface' ? ' and the client list' : ''}.</span>
        <span class="grow"></span><button class="btn primary sm" data-dup-merge="${i}">Merge into selected</button></div></div>`;
  }).join('');
}

async function mergeNames(g, keep) {
  const others = g.items.map(x => x.name).filter(n => n !== keep);
  const hit = (v, list) => list.some(n => sameName(v || '', n));
  const field = { client: 'client', iface: 'iface', itype: 'ifaceType', category: 'category' }[g.kind];
  const targets = state.works.filter(w => hit(w[field], others) && (g.kind !== 'iface' || sameName(w.client, g.client)));
  await Promise.all(targets.map(w => api.updateWork(state.user.uid, w.id, { [field]: keep })));
  const cat = cloneCat();
  if (g.kind === 'client') {
    const merged = cat.clients.filter(c => hit(c.name, [keep, ...others]));
    if (merged.length) {
      const k = merged.find(c => sameName(c.name, keep)) || merged[0];
      k.name = keep;
      merged.filter(c => c !== k).forEach(c => {
        c.interfaces.forEach(i => { if (!k.interfaces.some(x => sameName(x, i))) k.interfaces.push(i); });
        DETAIL_FIELDS.forEach(f => { if (!k[f] && c[f]) k[f] = c[f]; });
        if (c.group === 'mine') k.group = 'mine';
      });
      cat.clients = cat.clients.filter(c => c === k || !merged.includes(c));
    }
    if (state.lastClient && hit(state.lastClient, others)) state.lastClient = keep;
  } else if (g.kind === 'iface') {
    const c = cat.clients.find(x => sameName(x.name, g.client));
    if (c && c.interfaces.some(i => hit(i, others))) {
      c.interfaces = c.interfaces.filter(i => !hit(i, others));
      if (!c.interfaces.some(i => sameName(i, keep))) c.interfaces.push(keep);
    }
  }
  await writeCatalog(cat);
  return targets.length;
}

function bindDupes() {
  $('#dup-tabs').addEventListener('click', e => { const b = e.target.closest('[data-dt]'); if (b) { state.dupTab = b.dataset.dt; renderDupes(); } });
  $('#dup-reset').addEventListener('click', async () => {
    if (!confirm('Flag all pairs you marked "Not duplicates" again?')) return;
    const cat = cloneCat(); cat.notDupes = [];
    await writeCatalog(cat); render();
  });
  $('#dup-list').addEventListener('click', async e => {
    const no = e.target.closest('[data-dup-no]'), del = e.target.closest('[data-dup-del]'), mg = e.target.closest('[data-dup-merge]');
    try {
      if (no) {
        const g = findDuplicates()[+no.dataset.dupNo];
        const cat = cloneCat(); cat.notDupes = uniq([...cat.notDupes, ...g.keys]);
        await writeCatalog(cat); render(); toast('Marked as not duplicates');
      } else if (del) {
        const w = state.works.find(x => x.id === del.dataset.dupDel);
        if (!w || !confirm(`Delete this ${typeById(w.type).label} entry ${w.ticket} (${fmtDate(w.date)})? This cannot be undone.`)) return;
        await api.deleteWork(state.user.uid, w.id); toast('Deleted');
      } else if (mg) {
        const i = +mg.dataset.dupMerge, g = findDuplicates()[i];
        const keep = g.items[+($(`input[name="keep-${i}"]:checked`)?.value ?? 0)].name;
        const others = g.items.map(x => x.name).filter(n => n !== keep);
        if (!confirm(`Merge ${listJoin(others.map(n => `"${n}"`))} into "${keep}"?\nAll logged work using ${others.length > 1 ? 'those names' : 'that name'} will be updated.`)) return;
        mg.disabled = true;
        const n = await mergeNames(g, keep);
        render(); toast(`Merged into ${keep} ✓${n ? ` · ${n} work item${n === 1 ? '' : 's'} updated` : ''}`);
      }
    } catch (err) { toast('Failed: ' + (err?.message || err), true); if (mg) mg.disabled = false; }
  });
}

/* ═══════════ SORTABLE TABLES ═══════════ */
// Click any table header to sort: first click A→Z (or highest/newest first for numbers and dates),
// second click reverses, third click goes back to the original order. The choice is remembered
// per table and re-applied whenever the table is re-rendered.
const PRIO_RANK = { HIGH: 0, MED: 1, LOW: 2, 'N/A': 3 };
const tableSorts = {};
function tableKey(table) {
  if (table.id) return table.id;
  const tb = table.tBodies[0];
  if (tb?.id) return tb.id;
  const host = table.closest('[id]');
  const head = table.closest('.table-wrap')?.previousElementSibling;
  return `${host?.id || 'doc'}:${head?.matches('h2,h3,h4') ? head.textContent.replace(/\(\d+\)/, '').trim() : [...(host || document).querySelectorAll('table')].indexOf(table)}`;
}
function cellValue(td) {
  if (!td) return { t: 3, v: '' };
  if (td.dataset.sort != null) { const n = Number(td.dataset.sort); return td.dataset.sort !== '' && Number.isFinite(n) ? { t: 0, v: n } : { t: 2, v: td.dataset.sort }; }
  const sel = td.querySelector('select');
  let s = (sel ? sel.selectedOptions[0]?.textContent : td.innerText) || '';
  s = s.replace(/[▾▴]/g, '').trim();
  if (!s || s === '–' || s === '-') return { t: 3, v: '' };   // empty: always last
  if (PRIO_RANK[s] != null) return { t: 0, v: -PRIO_RANK[s] };
  const d = s.match(/^(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* (\d{4})/);
  if (d) return { t: 1, v: new Date(+d[3], MONTHS.indexOf(d[2]), +d[1]).getTime() };
  const n = s.match(/^-?[\d,]*\.?\d+(?=%|h|\b|\s|$)/);
  if (n) return { t: 0, v: parseFloat(n[0].replace(/,/g, '')) };
  return { t: 2, v: s.toLowerCase() };
}
// Rows that belong together (a client row + its interface panel, a report group + its interfaces).
function rowBlocks(tbody) {
  const blocks = [];
  const grouped = !!tbody.querySelector(':scope > tr.group');
  [...tbody.rows].forEach(tr => {
    const child = tr.classList.contains('iface-row') || (grouped && !tr.classList.contains('group'));
    if (child && blocks.length) blocks.at(-1).push(tr); else blocks.push([tr]);
  });
  return blocks;
}
function compareRows(a, b, col, dir) {
  const x = cellValue(a.cells[col]), y = cellValue(b.cells[col]);
  if (x.t === 3 || y.t === 3) return x.t === 3 && y.t === 3 ? 0 : x.t === 3 ? 1 : -1;
  if (x.t !== y.t) return (x.t - y.t) * dir;
  return (typeof x.v === 'number' ? x.v - y.v : x.v.localeCompare(y.v, undefined, { numeric: true })) * dir;
}
function applySort(table) {
  const tb = table.tBodies[0];
  if (!tb || !table.tHead) return;
  [...tb.rows].forEach((tr, i) => { if (tr.dataset.oi == null) tr.dataset.oi = i; });
  const s = tableSorts[tableKey(table)];
  $$('th', table.tHead).forEach((th, i) => {
    th.classList.toggle('sort-asc', !!s && s.col === i && s.dir === 1);
    th.classList.toggle('sort-desc', !!s && s.col === i && s.dir === -1);
  });
  const blocks = rowBlocks(tb);
  if (blocks.length < 2 && !(blocks[0]?.length > 2)) return;
  const byOrig = (a, b) => a.dataset.oi - b.dataset.oi;
  const lead = s ? (a, b) => compareRows(a, b, s.col, s.dir) || byOrig(a, b) : byOrig;
  blocks.forEach(bl => { if (bl[0].classList.contains('group') && bl.length > 2) bl.splice(1, bl.length, ...bl.slice(1).sort(lead)); });
  blocks.sort((a, b) => lead(a[0], b[0]));
  tb.append(...blocks.flat());
}
function bindTableSort() {
  const sortable = th => th.textContent.trim() && !th.closest('#pattern-matrix') && th.closest('table.table');
  document.addEventListener('click', e => {
    const th = e.target.closest('thead th');
    if (!th || !sortable(th)) return;
    const table = th.closest('table'), key = tableKey(table), col = th.cellIndex;
    const firstVal = [...(table.tBodies[0]?.rows || [])].map(r => cellValue(r.cells[col])).find(v => v.t !== 3);
    const first = firstVal && firstVal.t < 2 ? -1 : 1;   // numbers & dates: highest / newest first
    const cur = tableSorts[key];
    tableSorts[key] = !cur || cur.col !== col ? { col, dir: first } : cur.dir === first ? { col, dir: -first } : null;
    applySort(table);
  });
  document.addEventListener('mouseover', e => { const th = e.target.closest('thead th'); if (th && sortable(th)) th.classList.add('sortable'); });
  // Re-apply after any re-render of a table body.
  const mo = new MutationObserver(recs => {
    const tables = new Set();
    recs.forEach(r => {
      const t = r.target.closest?.('table') || r.target.querySelector?.('table');
      if (t) tables.add(t);
      r.addedNodes.forEach(n => n.querySelectorAll?.('table.table').forEach(x => tables.add(x)));
    });
    tables.forEach(t => { if (t.matches('table.table') && tableSorts[tableKey(t)]) applySort(t); });
    mo.takeRecords();
  });
  mo.observe($('#app'), { childList: true, subtree: true });
}

/* ═══════════ IMPORT WORK (paste / sheet → preview → approve) ═══════════ */
// Columns are matched by header names. Without a header row they're read in this order:
// Ticket · Client · Type · Date · Interface · Pattern · Interface type · My job (YES/NO) · Notes
const WIMP_ORDER = ['ticket', 'client', 'type', 'date', 'iface', 'pattern', 'ifaceType', 'mine', 'notes'];
const wimp = { rows: [], cols: {}, hasHeader: false, dateFmt: 'mdy', patRule: 'name', clientMap: {}, items: [], manual: {}, typeEdit: {} };

function wimpColumns(header) {
  const H = header.map(normKey), cols = {}, taken = new Set();
  const pick = (k, test) => { const i = H.findIndex((h, j) => !taken.has(j) && h && test(h)); if (i >= 0) { cols[k] = i; taken.add(i); } };
  pick('ifaceType', h => h.includes('interfacetype') || h === 'itype');
  pick('ticket', h => h.includes('ticket') || h === 'id' || h === 'no');
  pick('client', h => h.includes('client') || h.includes('customer'));
  pick('iface', h => h.includes('interface') || h === 'iface');
  pick('type', h => h === 'type' || h.includes('worktype') || h === 'tasktype');
  pick('date', h => h.includes('date') || h.includes('created') || h === 'time');
  pick('pattern', h => h.includes('pattern'));
  pick('mine', h => h.includes('myjob') || h === 'mine' || h.includes('ismine') || h === 'owner' || h === 'own');
  pick('docUrl', h => h.includes('link') || h.includes('url') || h === 'document' || h === 'doc');
  pick('docName', h => h.includes('docname') || h.includes('documentname') || h.includes('filename'));
  pick('category', h => h === 'category');
  pick('notes', h => h.includes('note') || h.includes('comment') || h.includes('remark'));
  return cols;
}
function wimpParseDate(v, fmt) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  let y, m, d, x;
  if (/^\d{5}(\.\d+)?$/.test(s)) { const t = new Date(Date.UTC(1899, 11, 30) + Math.floor(+s) * 864e5); y = t.getUTCFullYear(); m = t.getUTCMonth() + 1; d = t.getUTCDate(); }
  else if ((x = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) [y, m, d] = [+x[1], +x[2], +x[3]];
  else if ((x = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/))) { [m, d] = fmt === 'dmy' ? [+x[2], +x[1]] : [+x[1], +x[2]]; y = +x[3] < 100 ? 2000 + +x[3] : +x[3]; }
  else if ((x = s.match(/^(\d{1,2})[\s-]([A-Za-z]{3})[a-z]*[\s,-]+(\d{4})/))) [y, m, d] = [+x[3], MONTHS.findIndex(n => n.toLowerCase() === x[2].toLowerCase()) + 1, +x[1]];
  else return null;
  const dt = new Date(y, m - 1, d);
  return m >= 1 && m <= 12 && dt.getMonth() === m - 1 && dt.getDate() === d ? ymd(dt) : null;
}
function wimpParseType(v) {
  const s = String(v ?? '').trim(), k = normKey(s);
  if (!k) return null;
  const direct = WORK_TYPES.find(t => normKey(t.label) === k || normKey(t.short) === k || t.id === k);
  if (direct) return { type: direct.id, category: '' };
  if (k === 'cr' || k.startsWith('changereq') || k === 'change') return { type: 'cr', category: '' };
  if (k.startsWith('enh') || k === 'newinterface') return { type: 'enhancement', category: '' };
  if (k === 'qa' || k.startsWith('quality')) return { type: 'qa', category: '' };
  if (k.startsWith('other')) return { type: 'other', category: s.replace(/^\s*others?\s*[-–:/|]?\s*/i, '').trim() };
  if (LEGACY_TYPES[k]) return { type: 'other', category: LEGACY_TYPES[k].category };
  return null;
}
// Clean up an interface type: "attendance" / "Attendance interface" → "Attendance", "Sale order" → "Sales Order".
const ITYPE_SYNONYMS = { 'sale order': 'Sales Order', 'sale return': 'Sales Return', 'sales return': 'Sales Return', debit: 'Debit Note', credit: 'Credit Note', 'visit details': 'Visit' };
function standardType(t) {
  const s = String(t ?? '').replace(/\binterfaces?\b/ig, ' ').replace(/[_\s]+/g, ' ').trim();
  if (!s) return '';
  const syn = ITYPE_SYNONYMS[s.toLowerCase()];
  if (syn) return canonicalType(syn);
  const shouting = s === s.toUpperCase() || s === s.toLowerCase();
  return canonicalType(s.split(' ').map(w => (!shouting && /^[A-Z0-9&]{2,4}$/.test(w) ? w : w[0].toUpperCase() + w.slice(1).toLowerCase())).join(' '));
}
const parseMine = v => { const k = normKey(v); return !k ? true : !['no', 'n', 'false', '0', 'others', 'other', 'notmine'].includes(k); };
const parsePatternText = v => { const k = normKey(v); return k ? PATTERNS.find(p => normKey(p.label) === k || normKey(p.id) === k)?.id || null : ''; };

// Best guess for a client name that isn't in the list (spelling variant, "GRB" ⊂ "GRB Dairy", "Trade Kings" = "TKG").
function suggestClient(name) {
  const names = clientNames();
  const sim = names.find(n => looksSame(n, name));
  if (sim) return sim;
  const toks = s => String(s).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const P = toks(name);
  const within = (a, b) => a.length && normKey(a.join('')).length >= 3 && a.every(t => b.includes(t));
  const contained = names.filter(n => { const E = toks(n); return within(E, P) || within(P, E); });
  if (contained.length === 1) return contained[0];
  return names.find(n => {
    const E = toks(n), shared = E.filter(t => P.includes(t));
    const restE = E.filter(t => !shared.includes(t)), restP = P.filter(t => !shared.includes(t));
    const ini = restP.map(t => t[0]).join('');
    return shared.length && restE.length === 1 && ini.length >= 2 && restE[0].startsWith(ini);
  }) || '';
}

function wimpLoad(rows) {
  rows = rows.map(r => r.map(c => String(c ?? '').trim())).filter(r => r.some(Boolean));
  if (!rows.length) throw new Error('Nothing to import. Paste some rows first.');
  const head = wimpColumns(rows[0]);
  wimp.hasHeader = head.ticket != null && head.client != null && head.iface != null;
  wimp.cols = wimp.hasHeader ? head : Object.fromEntries(WIMP_ORDER.map((k, i) => [k, i]));
  if (!wimp.hasHeader && rows.some(r => /^https?:\/\//i.test(r[7] || ''))) {   // QA sheets: link + document name instead of My job + notes
    delete wimp.cols.mine; delete wimp.cols.notes;
    wimp.cols.docUrl = 7; wimp.cols.docName = 8;
  }
  wimp.rows = wimp.hasHeader ? rows.slice(1) : rows;
  if (!wimp.rows.length) throw new Error('Only a header row was found.');
  // dates: MM/DD unless something can only be DD/MM
  const parts = wimp.rows.map(r => String(r[wimp.cols.date] ?? '').match(/^(\d{1,2})[/.-](\d{1,2})[/.-]/)).filter(Boolean);
  wimp.dateFmt = parts.some(x => +x[1] > 12) && !parts.some(x => +x[2] > 12) ? 'dmy' : 'mdy';
  wimp.clientMap = {};
  wimp.manual = {};
  wimp.typeEdit = {};
  uniq(wimp.rows.map(r => r[wimp.cols.client])).forEach(c => {
    if (!clientNames().some(n => normKey(n) === normKey(c))) wimp.clientMap[c] = suggestClient(c) || '__new_other';
  });
  wimpCompute();
}
function wimpCompute() {
  const get = (r, k) => (wimp.cols[k] != null ? String(r[wimp.cols[k]] ?? '').trim() : '');
  const items = [];
  wimp.rows.forEach((r, i) => {
    const errs = [], warns = [];
    const rawClient = get(r, 'client');
    const map = wimp.clientMap[rawClient];
    const client = !rawClient ? '' : map == null ? clientNames().find(n => normKey(n) === normKey(rawClient)) : map.startsWith('__new') ? rawClient : map;
    const t = wimpParseType(get(r, 'type'));
    let date = wimpParseDate(get(r, 'date'), wimp.dateFmt);
    if (date === null) { const alt = wimpParseDate(get(r, 'date'), wimp.dateFmt === 'mdy' ? 'dmy' : 'mdy'); if (alt) { date = alt; warns.push(`Date "${get(r, 'date')}" read as ${fmtDate(alt)}`); } }
    const ticket = get(r, 'ticket'), ifaceRaw = get(r, 'iface');
    if (!ticket) errs.push('No ticket number');
    if (!client) errs.push('No client');
    if (!ifaceRaw) errs.push('No interface name');
    if (!t) errs.push(get(r, 'type') ? `Unknown type "${get(r, 'type')}"` : 'No work type');
    if (date === null) errs.push(`Can't read date "${get(r, 'date')}"`); else if (!date) errs.push('No date');
    const tdef = t ? typeById(t.type) : null;
    const iface = client && ifaceRaw ? canonical(interfacesFor(client), ifaceRaw) : ifaceRaw;
    const parsed = parseInterfaceName(iface, client);
    // pattern
    let pattern = '';
    if (tdef?.pattern) {
      const sheet = parsePatternText(get(r, 'pattern')), fromName = parsed.pattern;
      if (sheet === null) warns.push(`Unknown pattern "${get(r, 'pattern')}"`);
      if (sheet && fromName && sheet !== fromName) {
        pattern = wimp.patRule === 'name' ? fromName : sheet;
        warns.push(`Sheet says ${patternLabel(sheet)}, name says ${patternLabel(fromName)}. Using ${patternLabel(pattern)}`);
      } else pattern = sheet || fromName || '';
      if (!pattern) warns.push('No integration pattern');
    }
    // category (Other)
    let category = '';
    if (tdef?.category) {
      category = canonical(allCategories(), get(r, 'category') || t.category || '');
      if (!category) warns.push('No category');
    }
    // interface type
    const sheetType = get(r, 'ifaceType');
    const edited = wimp.typeEdit[i];
    const ifaceType = edited != null ? (edited.trim() ? canonicalType(edited) : '') : sheetType ? standardType(sheetType) : parsed.type;
    const data = {
      date: date || '', type: t?.type || '', ticket, client: client || '', iface,
      status: tdef && tdef.status === false ? null : 'done',
      ifaceType, isMine: tdef?.owner === false ? null : parseMine(get(r, 'mine')),
      docUrl: '', docName: '', pattern, category, notes: get(r, 'notes'),
    };
    if (tdef?.doc) {
      const raw = get(r, 'docUrl');
      data.docUrl = raw ? safeUrl(withScheme(raw)) : '';
      if (raw && !data.docUrl) warns.push('Document link is not a valid http(s) link');
      data.docName = get(r, 'docName') || (data.docUrl ? docNameFromUrl(data.docUrl) : '');
    }
    const it = { i, data, errs, warns, sheetType, exist: [], inFile: [] };
    if (!errs.length) {
      it.exist = workDupesFor(data);
      const same = (a, b) => a.type === b.type && normKey(a.client) === normKey(b.client) && normKey(a.iface) === normKey(b.iface);
      it.inFile = items.filter(o => !o.errs.length && same(o.data, data) && (normKey(o.data.ticket) === normKey(ticket) || o.data.date === date));
      if (it.exist.length) warns.unshift(`Already logged: ${it.exist.map(w => `${w.ticket} (${fmtDate(w.date)})`).join(', ')}`);
      it.inFile.forEach(o => warns.unshift(normKey(o.data.ticket) === normKey(ticket) ? `Same ticket as row ${o.i + 1} in this sheet` : `Same day, type, client and interface as row ${o.i + 1} (${o.data.ticket})`));
    }
    const sameTicketTwice = it.inFile.some(o => normKey(o.data.ticket) === normKey(ticket));
    it.def = !errs.length && !it.exist.length && !sameTicketTwice;
    it.on = errs.length ? false : (wimp.manual[i] ?? it.def);
    items.push(it);
  });
  wimp.items = items;
}
function renderWimp() {
  const its = wimp.items;
  const n = f => its.filter(f).length;
  $('#wimp-summary').innerHTML = `
    <div class="rstat"><b>${its.length}</b><span>Rows${wimp.hasHeader ? '' : ' (no header: read in the default column order)'}</span></div>
    <div class="rstat" style="border-left:3px solid var(--green)"><b>${n(x => x.on)}</b><span>Selected to add</span></div>
    <div class="rstat" style="border-left:3px solid var(--amber)"><b>${n(x => x.exist.length || x.inFile.length)}</b><span>Possible duplicates</span></div>
    <div class="rstat" style="border-left:3px solid var(--red)"><b>${n(x => x.errs.length)}</b><span>Rows with errors</span></div>`;
  $('#wimp-datefmt').value = wimp.dateFmt;
  $('#wimp-patrule').value = wimp.patRule;
  const unknown = Object.keys(wimp.clientMap);
  const opts = c => `<option value="__new_other">＋ Add "${esc(c)}" as new client (Other clients)</option><option value="__new_mine">＋ Add "${esc(c)}" as new client (My clients)</option>
    <optgroup label="Use existing client">${clientNames().map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join('')}</optgroup>`;
  $('#wimp-clients').innerHTML = unknown.length ? `<div class="wimp-sec">Clients not in your list (${unknown.length}). Check where each one should go.</div>`
    + unknown.map(c => `<div class="wimp-map"><b>${esc(c)}</b><small>${n(x => wimp.rows[x.i][wimp.cols.client] === c)} row(s)</small><span class="muted">→</span>
      <select class="input" data-wimp-client="${esc(c)}">${opts(c)}</select>${!wimp.clientMap[c].startsWith('__new') ? '<span class="hint ok">suggested match</span>' : ''}</div>`).join('') : '';
  unknown.forEach(c => { const s = $(`[data-wimp-client="${CSS.escape(c)}"]`); s.value = wimp.clientMap[c]; });
  $('#dl-itypes').innerHTML = allInterfaceTypes().map(t => `<option value="${esc(t)}">`).join('');
  $('#wimp-body').innerHTML = its.map(it => {
    const d = it.data;
    const notes = [...it.errs.map(e => `<div class="wimp-err">✕ ${esc(e)}</div>`), ...it.warns.map(w => `<div class="wimp-warn">⚠ ${esc(w)}</div>`)].join('')
      || (d.docUrl ? `<div class="muted">📄 ${esc(d.docName || 'Document')}</div>` : '')
      || (wimp.typeEdit[it.i] != null ? '<div class="muted">Type edited</div>'
        : it.sheetType && it.sheetType !== d.ifaceType ? `<div class="muted">Type "${esc(it.sheetType)}" → ${esc(d.ifaceType)}</div>` : '<span class="hint ok">✓ OK</span>');
    return `<tr class="${it.errs.length ? 'bad' : it.on ? '' : 'off'}">
      <td><input type="checkbox" data-wimp-row="${it.i}" ${it.on ? 'checked' : ''} ${it.errs.length ? 'disabled' : ''} /></td>
      <td class="num muted">${it.i + 1}</td>
      <td class="ticket">${ticketLink(d.ticket)}</td>
      <td style="white-space:nowrap">${d.date ? fmtDate(d.date) : '–'}</td>
      <td>${d.type ? typePill(d.type, d.category) : '–'}</td>
      <td>${esc(d.client)}</td>
      <td class="wimp-iface">${esc(d.iface)}</td>
      <td>${d.pattern ? esc(patternLabel(d.pattern)) : '–'}</td>
      <td data-sort="${esc(d.ifaceType)}"><input class="input wimp-itype" data-wimp-type="${it.i}" list="dl-itypes" value="${esc(d.ifaceType)}" placeholder="–" maxlength="60" ${it.errs.length ? 'disabled' : ''} /></td>
      <td>${d.type ? ownBadge(d) : ''}</td>
      <td class="wimp-notes">${notes}</td></tr>`;
  }).join('');
  const on = n(x => x.on);
  $('#wimp-apply').disabled = !on;
  $('#wimp-apply').textContent = on ? `Add ${on} work item${on === 1 ? '' : 's'}` : 'Add selected';
  const all = $('#wimp-all'), ok = its.filter(x => !x.errs.length);
  all.checked = ok.length && ok.every(x => x.on); all.indeterminate = ok.some(x => x.on) && !all.checked;
}
async function applyWimp() {
  const chosen = wimp.items.filter(x => x.on && !x.errs.length);
  if (!chosen.length) return;
  const ids = await api.addMany(state.user.uid, chosen.map(x => x.data));
  const idOf = new Map(chosen.map((x, k) => [x.i, ids?.[k]]));
  const cat = cloneCat();
  Object.entries(wimp.clientMap).forEach(([c, m]) => {
    if (m.startsWith('__new') && chosen.some(x => x.data.client === c) && !cat.clients.some(x => sameName(x.name, c)))
      cat.clients.push({ name: c, group: m === '__new_mine' ? 'mine' : 'other', interfaces: [], ...pickDetails({ status: 'Active' }) });
  });
  chosen.forEach(x => {
    const c = cat.clients.find(y => sameName(y.name, x.data.client));
    if (c && !c.interfaces.some(i => sameName(i, x.data.iface))) c.interfaces.push(x.data.iface);
    // imported despite a duplicate warning = you confirmed they're different
    const me = idOf.get(x.i);
    if (me) {
      x.exist.forEach(w => cat.notDupes.push(pairKey('work', me, w.id)));
      x.inFile.forEach(o => { const other = idOf.get(o.i); if (other) cat.notDupes.push(pairKey('work', me, other)); });
    }
  });
  cat.notDupes = uniq(cat.notDupes);
  await writeCatalog(cat);
  return chosen.length;
}
function bindWimp() {
  const dlgW = $('#wimp-dialog');
  const step = s => { $('#wimp-step1').classList.toggle('hidden', s !== 1); $('#wimp-step2').classList.toggle('hidden', s !== 2); dlgW.classList.toggle('xwide', s === 2); };
  const reset = () => { step(1); $('#wimp-error').textContent = ''; $('#wimp-error2').textContent = ''; $('#wimp-file').value = ''; $('#wimp-file-label').textContent = '📄 Choose a file or drop it here'; };
  $('#log-import').addEventListener('click', () => { reset(); $('#wimp-paste').value = ''; dlgW.showModal(); $('#wimp-paste').focus(); });
  $$('[data-close]', dlgW).forEach(b => b.addEventListener('click', () => dlgW.close()));
  $('#wimp-file').addEventListener('change', e => { const f = e.target.files[0]; $('#wimp-file-label').textContent = f ? `📄 ${f.name}` : '📄 Choose a file or drop it here'; });
  $('#wimp-preview').addEventListener('click', async () => {
    $('#wimp-error').textContent = '';
    try {
      const f = $('#wimp-file').files[0];
      const rows = f ? await readSheetFile(f, /^(ticket|interface)/i) : parseDelimited($('#wimp-paste').value.trim());
      wimpLoad(rows); renderWimp(); step(2);
    } catch (err) { $('#wimp-error').textContent = err?.message || String(err); }
  });
  $('#wimp-back').addEventListener('click', () => step(1));
  $('#wimp-datefmt').addEventListener('change', e => { wimp.dateFmt = e.target.value; wimpCompute(); renderWimp(); });
  $('#wimp-patrule').addEventListener('change', e => { wimp.patRule = e.target.value; wimpCompute(); renderWimp(); });
  $('#wimp-clients').addEventListener('change', e => { const s = e.target.closest('[data-wimp-client]'); if (s) { wimp.clientMap[s.dataset.wimpClient] = s.value; wimpCompute(); renderWimp(); } });
  $('#wimp-body').addEventListener('change', e => {
    const cb = e.target.closest('[data-wimp-row]'), ty = e.target.closest('[data-wimp-type]');
    if (cb) wimp.manual[+cb.dataset.wimpRow] = cb.checked;
    else if (ty) wimp.typeEdit[+ty.dataset.wimpType] = ty.value;
    else return;
    wimpCompute(); renderWimp();
  });
  $('#wimp-all').addEventListener('change', e => { wimp.items.filter(x => !x.errs.length).forEach(x => (wimp.manual[x.i] = e.target.checked)); wimpCompute(); renderWimp(); });
  $('#wimp-apply').addEventListener('click', async () => {
    const btn = $('#wimp-apply'); btn.disabled = true; $('#wimp-error2').textContent = '';
    try { const n = await applyWimp(); dlgW.close(); toast(`Added ${n} work item${n === 1 ? '' : 's'} ✓`); setView('log'); }
    catch (err) { $('#wimp-error2').textContent = 'Import failed: ' + (err?.message || err); btn.disabled = false; }
  });
}

/* ═══════════ PROJECT START ═══════════ */
// The day you joined the OIP project: working days and the default report range start here.
function applyProjectStart(force = false) {
  const ps = state.catalog.projectStart;
  $('#r-quick [data-quick=start]')?.classList.toggle('hidden', !ps);
  if ($('#pf-start') && (force || document.activeElement !== $('#pf-start'))) $('#pf-start').value = ps || '';
  if (ps && (state.report.autoFrom || force)) { state.report.from = ps > ymd(today) ? ymd(today) : ps; state.report.autoFrom = true; }
}

/* ═══════════ HOLIDAYS & LEAVES ═══════════ */
// Saturdays and Sundays are weekends automatically. Holidays and leaves are stored in the catalog: daysOff [{ date, kind: 'holiday' | 'leave', note }].
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const OFF_LABEL = { holiday: 'Holiday', leave: 'Leave', weekend: 'Weekend' };
const isWeekendYmd = ds => [0, 6].includes(parseYmd(ds).getDay());
const dayOff = ds => (state.catalog.daysOff || []).find(x => x.date === ds);
const dayKind = ds => dayOff(ds)?.kind || (isWeekendYmd(ds) ? 'weekend' : '');
// Weekdays from..to (not past today) that are not holidays or leaves.
function dayStats(from, to) {
  if (state.catalog.projectStart && from < state.catalog.projectStart) from = state.catalog.projectStart;
  const end = to < ymd(today) ? to : ymd(today);
  let weekdays = 0, holidays = 0, leaves = 0, working = 0;
  for (let d = parseYmd(from); ymd(d) <= end; d = addDays(d, 1)) {
    const ds = ymd(d);
    if (isWeekendYmd(ds)) continue;
    weekdays++;
    const k = dayOff(ds)?.kind;
    if (k === 'holiday') holidays++; else if (k === 'leave') leaves++; else working++;
  }
  return { weekdays, holidays, leaves, working };
}
function dayLabel(ds) {
  const off = dayOff(ds), name = DAY_NAMES[parseYmd(ds).getDay()];
  if (off) return `${OFF_LABEL[off.kind]}${off.note ? `: ${off.note}` : ''}`;
  return isWeekendYmd(ds) ? `${name} (weekend)` : '';
}

const offDlg = $('#off-dialog'), offForm = $('#off-form');
function openOffDialog(date = '', kind = '') {
  offForm.reset();
  offForm.from.value = date || ymd(today);
  offForm.kind.value = kind || dayOff(date)?.kind || (date && isOnCall(date) ? 'oncall' : 'oncall');
  offForm.note.value = dayOff(date)?.note || '';
  $('#off-error').textContent = '';
  updateOffKind();
  renderOffList();
  offDlg.showModal();
  offForm.from.focus();
}
function updateOffKind() {
  const k = offForm.kind.value;
  $('#off-note-field').classList.toggle('hidden', k === 'oncall');
  $('#off-help').textContent = k === 'oncall'
    ? 'On-call covers every day in the range, weekends included (weekday evenings, weekends and holidays are counted separately). Tip: a full on-call week is 7 days, e.g. Mon–Sun.'
    : 'Saturdays and Sundays are weekends already and are skipped in a date range.';
  offForm.querySelector('button[type=submit]').textContent = `Mark as ${k === 'oncall' ? 'on-call' : k}`;
}
function renderOffList() {
  const offs = (state.catalog.daysOff || []).map(x => ({ ...x, sort: x.date }));
  const stints = onCallStints().map(s => ({ kind: 'oncall', date: s[0], stint: s, sort: s[0] }));
  const list = [...offs, ...stints].sort((a, b) => (a.sort < b.sort ? 1 : -1));
  const years = uniq(list.map(x => x.sort.slice(0, 4)));
  $('#off-list').innerHTML = list.length ? years.map(y => {
    const l = list.filter(x => x.sort.startsWith(y));
    const n = k => l.filter(x => x.kind === k).length;
    const ocDays = l.filter(x => x.kind === 'oncall').reduce((s, x) => s + x.stint.length, 0);
    return `<div class="off-year"><b>${y}</b><span class="muted">${ocDays} on-call day${ocDays === 1 ? '' : 's'} · ${n('leave')} leave${n('leave') === 1 ? '' : 's'} · ${n('holiday')} holiday${n('holiday') === 1 ? '' : 's'}</span></div>`
      + l.map(x => x.kind === 'oncall'
        ? `<div class="off-row"><span class="off-date">${stintLabel(x.stint)}</span><span class="off-kind k-oncall">On-call</span>
            <span class="grow muted">${x.stint.length} day${x.stint.length === 1 ? '' : 's'}</span>
            <button type="button" class="icon-btn sm" data-off-del-oc="${x.stint.join(',')}" title="Remove these on-call days">✕</button></div>`
        : `<div class="off-row"><span class="off-date">${fmtDate(x.date)} <small>${DAY_NAMES[parseYmd(x.date).getDay()].slice(0, 3)}</small></span>
            <span class="off-kind k-${x.kind}">${OFF_LABEL[x.kind]}</span><span class="grow muted">${esc(x.note || '')}</span>
            ${state.works.some(w => w.date === x.date) ? `<small class="muted" title="Work logged on this day">${state.works.filter(w => w.date === x.date).length} task(s)</small>` : ''}
            <button type="button" class="icon-btn sm" data-off-del="${x.date}" title="Remove">✕</button></div>`).join('');
  }).join('') : '<div class="empty-mini">Nothing marked yet. Saturdays and Sundays are marked as weekends automatically.</div>';
}
// Change on-call / leave / holiday for some days in one save.
async function markDays(days, kind, note = '') {
  const cat = cloneCat();
  if (kind === 'oncall') cat.onCall = uniq([...(cat.onCall || []), ...days]).sort();
  else if (kind === 'clear-oncall') cat.onCall = (cat.onCall || []).filter(d => !days.includes(d));
  else {
    cat.daysOff = cat.daysOff.filter(x => !days.includes(x.date));
    if (kind === 'leave' || kind === 'holiday') cat.daysOff.push(...days.map(date => ({ date, kind, note })));
  }
  await writeCatalog(cat);
  render();
  if (offDlg.open) renderOffList();
}
function openDayMenu(ds, x, y) {
  const m = $('#day-menu'), off = dayOff(ds), on = isOnCall(ds);
  const item = (act, label, active, cls = '') => `<button type="button" class="${cls}${active ? ' on' : ''}" data-day-act="${act}">${active ? '✓ ' : ''}${label}</button>`;
  m.innerHTML = `<div class="dm-head"><b>${DAY_NAMES[parseYmd(ds).getDay()]}, ${fmtDate(ds)}</b>
      <small>${[on ? 'On-call' : '', off ? OFF_LABEL[off.kind] + (off.note ? `: ${esc(off.note)}` : '') : isWeekendYmd(ds) ? 'Weekend' : ''].filter(Boolean).join(' · ') || 'Working day'}</small></div>
    ${item('oncall', 'On-call', on, 'dm-oncall')}${item('leave', 'Leave', off?.kind === 'leave', 'dm-leave')}${item('holiday', 'Holiday', off?.kind === 'holiday', 'dm-holiday')}
    ${on || off ? item('clear', 'Clear this day', false, 'dm-clear') : ''}
    <button type="button" class="dm-more" data-day-act="more">Range or note…</button>`;
  m.dataset.day = ds;
  m.classList.remove('hidden');
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(x, innerWidth - r.width - 8) + 'px';
  m.style.top = (y + r.height + 8 > innerHeight ? y - r.height - 6 : y + 6) + 'px';
}
const closeDayMenu = () => $('#day-menu').classList.add('hidden');
function bindDaysOff() {
  $$('[data-close]', offDlg).forEach(b => b.addEventListener('click', () => offDlg.close()));
  $('#off-btn').addEventListener('click', () => openOffDialog());
  $('#mark-btn').addEventListener('click', () => openOffDialog());
  offForm.kind.addEventListener('change', updateOffKind);
  $('#heatmap').addEventListener('click', e => { const c = e.target.closest('[data-day]'); if (c) { e.stopPropagation(); openDayMenu(c.dataset.day, e.clientX, e.clientY); } });
  $('#day-menu').addEventListener('click', async e => {
    const b = e.target.closest('[data-day-act]');
    if (!b) return;
    const ds = $('#day-menu').dataset.day, act = b.dataset.dayAct, off = dayOff(ds);
    closeDayMenu();
    try {
      if (act === 'more') return openOffDialog(ds, isOnCall(ds) ? 'oncall' : off?.kind || 'oncall');
      if (act === 'oncall') { await markDays([ds], isOnCall(ds) ? 'clear-oncall' : 'oncall'); toast(`${isOnCall(ds) ? 'On-call' : 'Removed on-call'} · ${fmtDate(ds)}`); }
      if (act === 'leave' || act === 'holiday') { await markDays([ds], off?.kind === act ? 'clear-off' : act, off?.note || ''); toast(`${dayOff(ds) ? OFF_LABEL[act] : 'Cleared'} · ${fmtDate(ds)}`); }
      if (act === 'clear') { await markDays([ds], 'clear-off'); await markDays([ds], 'clear-oncall'); toast(`Cleared ${fmtDate(ds)}`); }
    } catch (err) { toast('Could not save: ' + (err?.message || err), true); }
  });
  document.addEventListener('click', e => { if (!e.target.closest('#day-menu')) closeDayMenu(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDayMenu(); });
  window.addEventListener('scroll', closeDayMenu, true);
  offForm.addEventListener('submit', async e => {
    e.preventDefault();
    const from = offForm.from.value, to = offForm.to.value || from, kind = offForm.kind.value, note = offForm.note.value.trim();
    if (!from) { $('#off-error').textContent = 'Pick a date.'; return; }
    if (to < from) { $('#off-error').textContent = '"To" is before "From".'; return; }
    const days = [];
    for (let d = parseYmd(from); ymd(d) <= to; d = addDays(d, 1)) if (kind === 'oncall' || !isWeekendYmd(ymd(d)) || from === to) days.push(ymd(d));
    if (days.length > 60) { $('#off-error').textContent = 'That range is over 60 days. Pick a shorter range.'; return; }
    try {
      await markDays(days, kind, note);
      toast(`Marked ${days.length} day${days.length === 1 ? '' : 's'} as ${kind === 'oncall' ? 'on-call' : kind} ✓`);
      offForm.to.value = ''; offForm.note.value = '';
    } catch (err) { $('#off-error').textContent = 'Could not save: ' + (err?.message || err); }
  });
  $('#off-list').addEventListener('click', async e => {
    const b = e.target.closest('[data-off-del]'), oc = e.target.closest('[data-off-del-oc]');
    try {
      if (b) await markDays([b.dataset.offDel], 'clear-off');
      if (oc) { const s = oc.dataset.offDelOc.split(','); if (confirm(`Remove on-call ${stintLabel(s)}?`)) await markDays(s, 'clear-oncall'); }
    } catch (err) { toast('Could not remove: ' + (err?.message || err), true); }
  });
}

function updateDateHint() {
  const h = $('#date-hint'), ds = form.date.value, l = ds ? dayLabel(ds) : '';
  h.textContent = l ? `⚠ ${l}` : '';
  h.className = l ? 'hint warn' : 'hint hidden';
}

/* ═══════════ ON-CALL ═══════════ */
// Stored in the catalog as onCall: ['YYYY-MM-DD', …]. The kind of each day is worked out from the date,
// so it stays right if you add a holiday later: weekday (after work), weekend (Sat/Sun) or holiday.
const ONCALL_KINDS = [
  { id: 'weekday', label: 'Weekday after work', short: 'Weekday evenings', color: '#7c5cff' },
  { id: 'weekend', label: 'Weekend', short: 'Weekend days', color: '#4fd1c5' },
  { id: 'holiday', label: 'Holiday', short: 'Holidays', color: '#f6c445' },
];
const onCallDays = () => [...(state.catalog.onCall || [])].sort();
const onCallKind = ds => (dayOff(ds)?.kind === 'holiday' ? 'holiday' : isWeekendYmd(ds) ? 'weekend' : 'weekday');
const isOnCall = ds => (state.catalog.onCall || []).includes(ds);
// Consecutive on-call days grouped into stints (normally one week each).
function onCallStints(days = onCallDays()) {
  const out = [];
  days.forEach(ds => {
    const last = out.at(-1);
    if (last && dayDiff(parseYmd(ds), parseYmd(last.at(-1))) === 1 && last.length < 7) last.push(ds); else out.push([ds]);
  });
  return out;
}
function onCallCounts(days) {
  const c = { weekday: 0, weekend: 0, holiday: 0, total: days.length };
  days.forEach(ds => c[onCallKind(ds)]++);
  return c;
}
const stintLabel = s => (s.length === 1 ? fmtDate(s[0]) : `${fmtDate(s[0]).replace(/ \d{4}$/, s[0].slice(0, 4) === s.at(-1).slice(0, 4) ? '' : ' ' + s[0].slice(0, 4))} – ${fmtDate(s.at(-1))}`);

function renderOnCall() {
  const y = state.ocYear;
  $('#oc-year').textContent = y;
  const days = onCallDays().filter(d => d.startsWith(y + '-'));
  const c = onCallCounts(days), stints = onCallStints(days);
  const kpi = (lbl, val, sub, color) => `<div class="kpi"${color ? ` style="border-left:3px solid ${color}"` : ''}><div><div class="lbl">${lbl}</div><div class="val">${val}</div><div class="sub">${sub}</div></div></div>`;
  $('#oc-kpis').innerHTML = kpi('On-call weeks', stints.length, `${c.total} day${c.total === 1 ? '' : 's'} on call in ${y}`)
    + ONCALL_KINDS.map(k => kpi(k.short, c[k.id], k.id === 'weekday' ? 'after working hours' : k.id === 'weekend' ? 'Saturdays & Sundays' : 'public holidays on call', k.color)).join('')
    + kpi('Off-hours days', c.weekend + c.holiday, 'weekend + holiday days covered');
  if (!$('#oc-start').value) $('#oc-start').value = ymd(startOfWeek(today));
  updateOcPreview();

  // month chart
  const months = MONTHS.map((_, m) => days.filter(d => +d.slice(5, 7) === m + 1));
  chart('chart-oncall', {
    type: 'bar',
    data: { labels: MONTHS, datasets: ONCALL_KINDS.map(k => ({ label: k.label, backgroundColor: k.color, borderRadius: 4, maxBarThickness: 30, stack: 's', data: months.map(l => l.filter(d => onCallKind(d) === k.id).length) })) },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, pointStyle: 'circle', boxWidth: 8, padding: 16 } } },
      scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 }, grid: { color: '#231f3b' }, border: { display: false } } },
    },
  });

  // calendar strip (like the activity calendar)
  const first = new Date(y, 0, 1), last = new Date(y, 11, 31);
  let html = '<span class="m"></span>' + DOW.map((d, i) => `<span class="d">${i % 2 === 0 ? d : ''}</span>`).join('');
  let lastMonth = -1;
  for (let wk = startOfWeek(first); wk <= last; wk = addDays(wk, 7)) {
    const ms = [0, 1, 2, 3, 4, 5, 6].map(i => addDays(wk, i)).find(d => d.getDate() === 1 && d.getFullYear() === y);
    const m = ms ? ms.getMonth() : (wk < first ? 0 : -1);
    html += m >= 0 && m !== lastMonth ? `<span class="m">${MONTHS[(lastMonth = m)]}</span>` : '<span class="m"></span>';
    for (let i = 0; i < 7; i++) {
      const d = addDays(wk, i), ds = ymd(d);
      if (d.getFullYear() !== y) { html += '<span class="c out"></span>'; continue; }
      const on = isOnCall(ds), k = onCallKind(ds), lbl = dayLabel(ds);
      html += `<span class="c ${on ? 'oc-' + k : isWeekendYmd(ds) ? 'k-weekend' : ''} ${dayOff(ds) ? 'k-' + dayOff(ds).kind : ''}" data-oc-day="${ds}"
        title="${fmtDate(ds)}${lbl ? ` · ${esc(lbl)}` : ''}${on ? ` · ON CALL (${ONCALL_KINDS.find(x => x.id === k).label})` : ''}. Click to mark this day."></span>`;
    }
  }
  $('#oc-cal').innerHTML = html;

  // list of weeks
  $('#oc-list').innerHTML = stints.length ? [...stints].reverse().map(s => {
    const sc = onCallCounts(s);
    return `<div class="oc-stint">
      <div class="oc-stint-head"><b>${stintLabel(s)}</b>
        <span class="muted">${s.length} day${s.length === 1 ? '' : 's'} · ${ONCALL_KINDS.filter(k => sc[k.id]).map(k => `${sc[k.id]} ${k.id === 'weekday' ? 'weekday evening' + (sc[k.id] === 1 ? '' : 's') : k.id === 'weekend' ? 'weekend day' + (sc[k.id] === 1 ? '' : 's') : 'holiday' + (sc[k.id] === 1 ? '' : 's')}`).join(' · ')}</span>
        <span class="grow"></span><button class="link danger-link" data-oc-del-stint="${s.join(',')}">Remove week</button></div>
      <div class="oc-days">${s.map(ds => { const k = onCallKind(ds); return `<span class="oc-day oc-${k}" title="${ONCALL_KINDS.find(x => x.id === k).label}${dayOff(ds)?.kind === 'leave' ? ' · you marked this day as leave' : ''}">${DAY_NAMES[parseYmd(ds).getDay()].slice(0, 3)} ${parseYmd(ds).getDate()}${dayOff(ds)?.kind === 'leave' ? ' ⚠' : ''}<button type="button" data-oc-del="${ds}" title="Remove this day">✕</button></span>`; }).join('')}</div>
    </div>`;
  }).join('') : `<div class="empty-mini">No on-call marked in ${y}. Pick the first day of your on-call week above and click <b>Mark week</b>.</div>`;
}
function updateOcPreview() {
  const s = $('#oc-start').value;
  if (!s) { $('#oc-preview').textContent = ''; return; }
  const days = [...Array(7)].map((_, i) => ymd(addDays(parseYmd(s), i)));
  const c = onCallCounts(days), already = days.filter(isOnCall).length;
  $('#oc-preview').textContent = `${fmtDate(days[0])} – ${fmtDate(days[6])}: ${c.weekday} weekday evening${c.weekday === 1 ? '' : 's'}, ${c.weekend} weekend day${c.weekend === 1 ? '' : 's'}${c.holiday ? `, ${c.holiday} holiday${c.holiday === 1 ? '' : 's'}` : ''}${already ? ` · ${already} already marked` : ''}`;
}
async function saveOnCall(fn, msg) {
  const cat = cloneCat();
  cat.onCall = uniq(fn(cat.onCall || [])).sort();
  try { await writeCatalog(cat); if (msg) toast(msg); render(); } catch (err) { toast('Could not save: ' + (err?.message || err), true); }
}
function bindOnCall() {
  state.ocYear = today.getFullYear();
  $('#oc-prev').addEventListener('click', () => { state.ocYear--; renderOnCall(); });
  $('#oc-next').addEventListener('click', () => { state.ocYear++; renderOnCall(); });
  $('#oc-start').addEventListener('input', updateOcPreview);
  $('#oc-this-week').addEventListener('click', () => { $('#oc-start').value = ymd(startOfWeek(today)); updateOcPreview(); });
  $('#oc-mark').addEventListener('click', () => {
    const s = $('#oc-start').value;
    if (!s) { toast('Pick the first day of the on-call week', true); return; }
    const days = [...Array(+$('#oc-len').value || 7)].map((_, i) => ymd(addDays(parseYmd(s), i)));
    state.ocYear = +s.slice(0, 4);
    saveOnCall(cur => [...cur, ...days], `Marked on-call ${stintLabel(days)} ✓`);
  });
  $('#view-oncall').addEventListener('click', e => {
    const day = e.target.closest('[data-oc-day]'), del = e.target.closest('[data-oc-del]'), dw = e.target.closest('[data-oc-del-stint]');
    if (day) { e.stopPropagation(); openDayMenu(day.dataset.ocDay, e.clientX, e.clientY); }
    if (del) saveOnCall(cur => cur.filter(x => x !== del.dataset.ocDel));
    if (dw) { const s = dw.dataset.ocDelStint.split(','); if (confirm(`Remove on-call ${stintLabel(s)}?`)) saveOnCall(cur => cur.filter(x => !s.includes(x)), 'On-call week removed'); }
  });
}
// Report section for a date range.
function onCallReport(from, to) {
  const days = onCallDays().filter(d => d >= from && d <= to);
  if (!days.length) return '';
  const c = onCallCounts(days), stints = onCallStints(days);
  const months = uniq(days.map(d => d.slice(0, 7)));
  return `<h3>On-call duty</h3>
    <div class="rstats">
      <div class="rstat"><b>${stints.length}</b><span>On-call week${stints.length === 1 ? '' : 's'} · ${c.total} days</span></div>
      ${ONCALL_KINDS.map(k => `<div class="rstat" style="border-left:3px solid ${k.color}"><b>${c[k.id]}</b><span>${k.short}</span></div>`).join('')}
    </div>
    <div class="table-wrap"><table class="table">
      <thead><tr><th>Month</th>${ONCALL_KINDS.map(k => `<th class="num">${k.label}</th>`).join('')}<th class="num">Total days</th></tr></thead>
      <tbody>${months.map(m => { const l = days.filter(d => d.startsWith(m)), mc = onCallCounts(l); return `<tr><td>${MONTHS_LONG[+m.slice(5) - 1]} ${m.slice(0, 4)}</td>${ONCALL_KINDS.map(k => `<td class="num">${mc[k.id] || '–'}</td>`).join('')}<td class="num">${mc.total}</td></tr>`; }).join('')}</tbody>
      <tfoot><tr><td>Total</td>${ONCALL_KINDS.map(k => `<td class="num">${c[k.id]}</td>`).join('')}<td class="num">${c.total}</td></tr></tfoot>
    </table></div>
    <div class="table-wrap"><table class="table">
      <thead><tr><th>On-call period</th><th class="num">Days</th>${ONCALL_KINDS.map(k => `<th class="num">${k.short}</th>`).join('')}</tr></thead>
      <tbody>${stints.map(s => { const sc = onCallCounts(s); return `<tr><td>${stintLabel(s)}</td><td class="num">${s.length}</td>${ONCALL_KINDS.map(k => `<td class="num">${sc[k.id] || '–'}</td>`).join('')}</tr>`; }).join('')}</tbody>
    </table></div>`;
}

/* ═══════════ SAMPLE DATA (demo mode) ═══════════ */
function sampleData() {
  const IF = ['Sales Order', 'Invoice', 'Customer Master', 'Material Master', 'Stock Update', 'Price Master', 'Payment Collection', 'GRN', 'Scheme Sync', 'Credit Note'];
  const active = CLIENT_MASTER.filter(m => m.status === 'Active').map(m => m.name);
  const picked = (active.length ? active : ['Acme Foods', 'Blue Hills Dairy', 'Coral Paints', 'Delta Pharma', 'Evergreen Agro', 'Fusion Beverages', 'Granite Cements', 'Harbor Retail'])
    .sort(() => Math.random() - 0.5).slice(0, 10);
  const clients = Object.fromEntries(picked.map(c => [c, [...IF].sort(() => Math.random() - 0.5).slice(0, 2 + Math.floor(Math.random() * 4))]));
  const weights = { enhancement: 2, cr: 3, qa: 5, other: 5 };
  const pool = Object.entries(weights).flatMap(([k, n]) => Array(n).fill(k));
  const prefix = { enhancement: 'ENH', cr: 'CR', qa: 'QA', other: 'INC' };
  const cats = ['Incident', 'Incident', 'Resync', 'Resync', 'Monitoring', 'Deployment'];
  const out = [];
  for (let d = new Date(today.getFullYear(), 0, 2); d <= today; d = addDays(d, 1)) {
    if (d.getDay() % 6 === 0 || Math.random() < 0.2) continue;
    const n = 1 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const type = pool[Math.floor(Math.random() * pool.length)];
      const client = picked[Math.floor(Math.pow(Math.random(), 1.6) * picked.length)];
      const ifs = clients[client];
      out.push({
        date: ymd(d), type, client, iface: ifs[Math.floor(Math.random() * ifs.length)],
        ticket: `${prefix[type]}${String(10000 + Math.floor(Math.random() * 89999))}`,
        ...(type === 'qa'
          ? { isMine: null, docUrl: `https://example.sharepoint.com/sites/OIP/Shared%20Documents/QA/${encodeURIComponent(client.replace(/\W+/g, '_'))}_QA_${d.getMonth() + 1}${d.getDate()}.docx`, docName: '' }
          : { isMine: Math.random() < 0.72 }),
        ...(type === 'other' ? { category: cats[Math.floor(Math.random() * cats.length)] } : {}),
        ...(typeById(type).pattern ? { pattern: ['api-api', 'api-api', 'api-file', 'file-api', 'idoc-api', 'api-idoc', 'db-api', 'file-file', 'idoc-file'][Math.floor(Math.random() * 9)] } : {}),
        status: Math.random() < 0.9 ? 'done' : 'in-progress',
        ifaceType: ['Primary Sales', 'Secondary Sales', 'Customer Master', 'Product Master', 'Attendance', 'Inventory', 'Report'][Math.floor(Math.random() * 7)], notes: '',
      });
    }
  }
  return out;
}

/* ═══════════ INIT ═══════════ */
function init() {
  if (!configured) {
    $('#demo-note').classList.remove('hidden');
    $('#demo-banner').classList.remove('hidden');
    $('#sample-btn').addEventListener('click', async () => {
      if (state.works.length && !confirm('Add sample data on top of your existing entries?')) return;
      const sample = sampleData();
      await api.addMany(state.user.uid, sample);
      const cat = cloneCat();
      sample.forEach(w => { const c = cat.clients.find(x => sameName(x.name, w.client)); if (c && !c.interfaces.some(i => sameName(i, w.iface))) c.interfaces.push(w.iface); });
      await writeCatalog(cat);
      toast('Sample data loaded');
    });
  }
  setAuthMode('signin');
  bindAuth();
  bindPeriod();
  bindLog();
  bindReport();
  bindClients();
  bindDirectory();
  bindImport();
  bindProfile();
  bindDialog();
  bindDupes();
  bindTableSort();
  bindWimp();
  bindDaysOff();
  bindOnCall();
  $('#dash-client').addEventListener('change', e => { state.dashClient = e.target.value; renderDashboard(); });
  refreshClientLists();
  $$('.nav [data-view]').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));
  api.onAuth(onUser);
}
init();
