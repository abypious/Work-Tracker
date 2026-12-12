import { firebaseConfig } from './firebase-config.js';
import { WORK_TYPES, STATUSES, OWNER_COLORS, typeById } from './config.js';

const configured = !!firebaseConfig?.apiKey && !firebaseConfig.apiKey.startsWith('YOUR_') && !new URLSearchParams(location.search).has('demo');
const api = configured ? await import('./backend-firebase.js') : await import('./backend-local.js');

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
const uniq = list => [...new Set(list.filter(Boolean))];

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
  'auth/unauthorized-domain': 'This domain is not authorised in Firebase → Authentication → Settings.',
};
const authMsg = e => AUTH_ERRORS[e?.code] || e?.message || 'Something went wrong.';

/* ═══════════ state ═══════════ */
const today = new Date();
const state = {
  user: null,
  works: [],
  unsub: null,
  view: 'dashboard',
  period: 'month',
  anchor: new Date(),
  filters: { q: '', type: '', owner: '', status: '', from: '', to: '' },
  report: { from: `${today.getFullYear()}-01-01`, to: ymd(today) },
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
  state.user = user;
  if (!user) {
    state.works = [];
    $('#app').classList.add('hidden');
    $('#auth-screen').classList.remove('hidden');
    $('#auth-form').reset();
    return;
  }
  $('#auth-screen').classList.add('hidden');
  $('#app').classList.remove('hidden');
  paintUser();
  state.unsub = api.subscribeWorks(user.uid, list => { state.works = sortDesc(list); refreshDatalists(); render(); },
    err => toast('Could not load data: ' + (err?.message || err), true));
  render();
}

/* ═══════════ NAV ═══════════ */
const VIEW_META = {
  dashboard: ['Insights', 'Your work at a glance: enhancements, CRs, QA, resyncs and incidents'],
  log: ['Work log', 'Every ticket you have touched. Click a row to edit it.'],
  report: ['Performance report', 'Pull this out for your appraisal or yearly review'],
};
function setView(v) {
  state.view = v;
  $$('.nav [data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === v));
  $$('.view').forEach(s => s.classList.toggle('hidden', s.id !== 'view-' + v));
  $('#page-title').textContent = VIEW_META[v][0];
  $('#page-sub').textContent = VIEW_META[v][1];
  $('#period-ctl').classList.toggle('hidden', v !== 'dashboard');
  render();
}
function render() {
  if (!state.user) return;
  if (state.view === 'dashboard') renderDashboard();
  else if (state.view === 'log') renderLog();
  else renderReport();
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
  const cur = state.works.filter(w => inRange(w, from, to));
  const prev = state.works.filter(w => inRange(w, ymd(prevR.start), ymd(prevR.end)));
  $('#period-label').textContent = periodLabel(state.period, state.anchor);

  const B = buckets(state.period, start, end);
  const perBucket = fn => { const a = Array(B.labels.length).fill(0); cur.forEach(w => { const i = B.idx(w); if (i >= 0 && i < a.length) a[i] += fn(w); }); return a; };
  // sparklines stop at today so future (empty) days don't flatten them
  const todayIdx = ymd(today) >= from && ymd(today) <= to ? B.idx({ date: ymd(today) }) : B.labels.length - 1;
  const sp = arr => arr.slice(0, todayIdx + 1);

  // KPIs
  const mine = cur.filter(w => w.isMine), pMine = prev.filter(w => w.isMine);
  const hours = cur.reduce((s, w) => s + num(w.hours), 0), pHours = prev.reduce((s, w) => s + num(w.hours), 0);
  const days = uniq(cur.map(w => w.date)).length, pDays = uniq(prev.map(w => w.date)).length;
  const clients = uniq(cur.map(w => w.client)), ifaces = uniq(cur.map(w => w.iface));
  const wd = workingDays(start, end);
  const elapsedActive = perBucket(() => 1).map(x => (x ? 1 : 0));

  $('#kpis').innerHTML = [
    { lbl: 'Work items', val: cur.length, unit: 'tasks', sub: `${delta(cur.length, prev.length)} vs last ${state.period}`, sp: sp(perBucket(() => 1)) },
    { lbl: 'My job', val: mine.length, unit: 'tasks', sub: `${pct(mine.length, cur.length)}% own · ${cur.length - mine.length} for others ${delta(mine.length, pMine.length)}`, sp: sp(perBucket(w => (w.isMine ? 1 : 0))) },
    { lbl: 'Hours logged', val: fmtH(hours), unit: 'hrs', sub: `${days ? fmtH(hours / days) : 0} hrs per active day ${delta(hours, pHours)}`, sp: sp(perBucket(w => num(w.hours))) },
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
    const m = cur.filter(w => w.type === t.id && w.isMine).length;
    return `<div class="tcard" style="--c:${t.color}">
      <div class="top"><span>${esc(t.label)}</span>${delta(n, pByType[t.id] || 0)}</div>
      <div class="n">${n}</div>
      <div class="meta">${m} mine · ${n - m} others</div></div>`;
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
  const others = cur.length - mine.length;
  donut('chart-owner', ['My job', "Others' job"], [mine.length, others], [OWNER_COLORS.mine, OWNER_COLORS.others]);
  $('#owner-center').innerHTML = `<b>${pct(mine.length, cur.length)}%</b><span>my own</span>`;
  $('#owner-legend').innerHTML = legendItem('My job', OWNER_COLORS.mine, mine.length, cur.length) + legendItem("Others' job", OWNER_COLORS.others, others, cur.length);

  // Clients
  const clientTop = Object.entries(countBy(cur, w => w.client)).sort((a, b) => b[1] - a[1]).slice(0, 6);
  chart('chart-clients', {
    type: 'bar',
    data: {
      labels: clientTop.map(c => c[0]),
      datasets: [
        { label: 'My job', backgroundColor: OWNER_COLORS.mine, borderRadius: 4, data: clientTop.map(([c]) => cur.filter(w => w.client === c && w.isMine).length) },
        { label: 'Others', backgroundColor: OWNER_COLORS.others, borderRadius: 4, data: clientTop.map(([c]) => cur.filter(w => w.client === c && !w.isMine).length) },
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

  renderHeatmap(state.anchor.getFullYear());

  // Recent
  const recent = cur.slice(0, 8);
  $('#recent').innerHTML = recent.length ? recent.map(w => `
    <div class="recent-row" data-edit="${esc(w.id)}">
      <span class="muted">${fmtDate(w.date)}</span>
      <span>${typePill(w.type)}</span>
      <span style="min-width:0"><div class="t">${esc(w.ticket)}</div><div class="s">${esc(w.client)} · ${esc(w.iface)}</div></span>
      <span class="own ${w.isMine ? 'mine' : 'others'}">${w.isMine ? 'My job' : 'Others'}</span>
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
const typePill = id => { const t = typeById(id); return `<span class="pill" style="--c:${t.color}">${esc(t.label)}</span>`; };

function renderHeatmap(year) {
  $('#heat-title').textContent = `Activity · ${year}`;
  const counts = countBy(state.works.filter(w => w.date.startsWith(year + '-')), w => w.date);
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
      const n = counts[ymd(d)] || 0;
      const lvl = n === 0 ? 0 : n === 1 ? 1 : n === 2 ? 2 : n <= 4 ? 3 : 4;
      html += `<span class="c ${lvl ? 'l' + lvl : ''}" title="${fmtDate(ymd(d))}: ${n} task${n === 1 ? '' : 's'}"></span>`;
    }
  }
  $('#heatmap').innerHTML = html;
}

/* ═══════════ WORK LOG ═══════════ */
function filteredWorks() {
  const f = state.filters, q = f.q.trim().toLowerCase();
  return state.works.filter(w =>
    (!f.type || w.type === f.type) &&
    (!f.owner || (f.owner === 'mine') === !!w.isMine) &&
    (!f.status || w.status === f.status) &&
    (!f.from || w.date >= f.from) &&
    (!f.to || w.date <= f.to) &&
    (!q || [w.ticket, w.client, w.iface, w.notes].some(v => String(v || '').toLowerCase().includes(q))));
}
function renderLog() {
  const list = filteredWorks();
  const statusLabel = id => STATUSES.find(s => s.id === id)?.label || '';
  $('#log-body').innerHTML = list.map(w => `
    <tr data-edit="${esc(w.id)}">
      <td style="white-space:nowrap">${fmtDate(w.date)}</td>
      <td>${typePill(w.type)}</td>
      <td class="ticket">${esc(w.ticket)}</td>
      <td>${esc(w.client)}</td>
      <td>${esc(w.iface)}${w.notes ? `<div class="notes">${esc(w.notes)}</div>` : ''}</td>
      <td><span class="own ${w.isMine ? 'mine' : 'others'}">${w.isMine ? 'My job' : 'Others'}</span></td>
      <td><span class="status ${esc(w.status)}">${esc(statusLabel(w.status))}</span></td>
      <td class="num">${w.hours ? fmtH(num(w.hours)) : '–'}</td>
      <td class="num"><button class="link" data-edit="${esc(w.id)}">Edit</button></td>
    </tr>`).join('');
  $('#log-empty').classList.toggle('hidden', list.length > 0);
  const hrs = list.reduce((s, w) => s + num(w.hours), 0);
  $('#log-count').textContent = list.length ? `${list.length} of ${state.works.length} items · ${list.filter(w => w.isMine).length} mine · ${fmtH(hrs)} hrs` : '';
}
function bindLog() {
  const map = { q: '#f-q', type: '#f-type', owner: '#f-owner', status: '#f-status', from: '#f-from', to: '#f-to' };
  $('#f-type').insertAdjacentHTML('beforeend', WORK_TYPES.map(t => `<option value="${t.id}">${esc(t.label)}</option>`).join(''));
  $('#f-status').insertAdjacentHTML('beforeend', STATUSES.map(s => `<option value="${s.id}">${esc(s.label)}</option>`).join(''));
  Object.entries(map).forEach(([k, sel]) => $(sel).addEventListener('input', e => { state.filters[k] = e.target.value; renderLog(); }));
  $('#f-clear').addEventListener('click', () => { Object.entries(map).forEach(([k, sel]) => { state.filters[k] = ''; $(sel).value = ''; }); renderLog(); });
  $('#log-csv').addEventListener('click', () => downloadCsv(filteredWorks(), 'oip-work-log'));
}

/* ═══════════ REPORT ═══════════ */
function renderReport() {
  const { from, to } = state.report;
  $('#r-from').value = from; $('#r-to').value = to;
  const list = sortDesc(state.works.filter(w => inRange(w, from, to)));
  const mine = list.filter(w => w.isMine);
  const hours = list.reduce((s, w) => s + num(w.hours), 0);
  const clients = uniq(list.map(w => w.client)), ifaces = uniq(list.map(w => w.iface));
  const days = uniq(list.map(w => w.date)).length;
  const byType = WORK_TYPES.map(t => {
    const l = list.filter(w => w.type === t.id);
    return { t, n: l.length, mine: l.filter(w => w.isMine).length, hrs: l.reduce((s, w) => s + num(w.hours), 0) };
  });
  const topType = [...byType].sort((a, b) => b.n - a.n)[0];
  const maxShare = Math.max(1, ...byType.map(x => x.n));
  const name = esc(state.user.name);

  if (!list.length) {
    $('#report').innerHTML = `<div class="empty">No work logged between ${fmtDate(from)} and ${fmtDate(to)}.</div>`;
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
    return { label: `${MONTHS[m.getMonth()]} ${m.getFullYear()}`, counts: WORK_TYPES.map(t => l.filter(w => w.type === t.id).length), total: l.length, mine: l.filter(w => w.isMine).length };
  });
  const busiest = [...monthRows].sort((a, b) => b.total - a.total)[0];

  const th = WORK_TYPES.map(t => `<th class="num">${esc(t.short)}</th>`).join('');
  $('#report').innerHTML = `
    <div class="rhead">
      <div><h2>Work summary: ${name}</h2><div class="muted">${fmtDate(from)} – ${fmtDate(to)} · OIP (Orisond Integration Platform)</div></div>
      <div class="muted">Generated ${fmtDate(ymd(new Date()))}</div>
    </div>
    <p class="lead">Between <b>${fmtDate(from)}</b> and <b>${fmtDate(to)}</b>, ${name} handled <b>${list.length} work items</b>
      across <b>${clients.length} client${clients.length === 1 ? '' : 's'}</b> and <b>${ifaces.length} interface${ifaces.length === 1 ? '' : 's'}</b>:
      <b>${mine.length}</b> as owner and <b>${list.length - mine.length}</b> in support of teammates.
      The largest share of work was <b>${esc(topType.t.label)}</b> (${pct(topType.n, list.length)}%)${busiest?.total ? `, and the busiest month was <b>${busiest.label}</b> with ${busiest.total} items` : ''}.
      ${hours ? `A total of <b>${fmtH(hours)} hours</b> was logged over ${days} active days.` : `Work was logged on ${days} days.`}</p>

    <div class="rstats">
      <div class="rstat"><b>${list.length}</b><span>Total work items</span></div>
      ${byType.map(x => `<div class="rstat" style="border-left:3px solid ${x.t.color}"><b>${x.n}</b><span>${esc(x.t.label)}</span></div>`).join('')}
      <div class="rstat"><b>${pct(mine.length, list.length)}%</b><span>My own job</span></div>
      <div class="rstat"><b>${fmtH(hours)}</b><span>Hours logged</span></div>
    </div>

    <h3>By work type</h3>
    <div class="table-wrap"><table class="table">
      <thead><tr><th>Type</th><th class="num">Total</th><th class="num">My job</th><th class="num">Others</th><th class="num">Hours</th><th style="width:35%">Share</th></tr></thead>
      <tbody>${byType.map(x => `<tr><td>${typePill(x.t.id)}</td><td class="num">${x.n}</td><td class="num">${x.mine}</td><td class="num">${x.n - x.mine}</td><td class="num">${fmtH(x.hrs)}</td>
        <td><span class="share-bar" style="--c:${x.t.color};width:${(x.n / maxShare) * 70}%"></span>${pct(x.n, list.length)}%</td></tr>`).join('')}</tbody>
      <tfoot><tr><td>Total</td><td class="num">${list.length}</td><td class="num">${mine.length}</td><td class="num">${list.length - mine.length}</td><td class="num">${fmtH(hours)}</td><td></td></tr></tfoot>
    </table></div>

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

    <h3>All work items (${list.length})</h3>
    <div class="table-wrap"><table class="table">
      <thead><tr><th>Date</th><th>Type</th><th>Ticket</th><th>Client</th><th>Interface</th><th>Owner</th><th class="num">Hrs</th></tr></thead>
      <tbody>${list.map(w => `<tr><td style="white-space:nowrap">${fmtDate(w.date)}</td><td>${typePill(w.type)}</td><td class="ticket">${esc(w.ticket)}</td><td>${esc(w.client)}</td>
        <td>${esc(w.iface)}${w.notes ? `<div class="notes" style="white-space:normal;max-width:none">${esc(w.notes)}</div>` : ''}</td>
        <td><span class="own ${w.isMine ? 'mine' : 'others'}">${w.isMine ? 'My job' : 'Others'}</span></td><td class="num">${w.hours ? fmtH(num(w.hours)) : '–'}</td></tr>`).join('')}</tbody>
    </table></div>`;
}
function bindReport() {
  $('#r-from').addEventListener('change', e => { state.report.from = e.target.value; renderReport(); });
  $('#r-to').addEventListener('change', e => { state.report.to = e.target.value; renderReport(); });
  $$('#r-quick button').forEach(b => b.addEventListener('click', () => {
    const y = today.getFullYear();
    const q = b.dataset.quick;
    if (q === 'ytd') state.report = { from: `${y}-01-01`, to: ymd(today) };
    if (q === 'last-year') state.report = { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
    if (q === '12m') state.report = { from: ymd(addDays(new Date(y - 1, today.getMonth(), today.getDate()), 1)), to: ymd(today) };
    if (q === '6m') { const d = new Date(today); d.setMonth(d.getMonth() - 6); state.report = { from: ymd(addDays(d, 1)), to: ymd(today) }; }
    renderReport();
  }));
  $('#r-print').addEventListener('click', () => window.print());
  $('#r-csv').addEventListener('click', () => downloadCsv(state.works.filter(w => inRange(w, state.report.from, state.report.to)), `oip-report-${state.report.from}_${state.report.to}`));
}

/* ═══════════ CSV ═══════════ */
function downloadCsv(list, name) {
  if (!list.length) { toast('Nothing to export.'); return; }
  const cell = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['Date', 'Type', 'Ticket', 'Client', 'Interface', 'Ownership', 'Status', 'Hours', 'Notes']]
    .concat(sortDesc(list).map(w => [w.date, typeById(w.type).label, w.ticket, w.client, w.iface, w.isMine ? 'My job' : 'Others', STATUSES.find(s => s.id === w.status)?.label || '', w.hours ?? '', w.notes ?? '']));
  const blob = new Blob(['﻿' + rows.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${name}.csv` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ═══════════ ADD / EDIT DIALOG ═══════════ */
const dlg = $('#work-dialog'), form = $('#work-form');

function refreshDatalists() {
  const opts = vals => vals.sort((a, b) => a.localeCompare(b)).map(v => `<option value="${esc(v)}">`).join('');
  $('#dl-clients').innerHTML = opts(uniq(state.works.map(w => w.client)));
  $('#dl-ifaces').innerHTML = opts(uniq(state.works.map(w => w.iface)));
}

function openDialog(work = null) {
  state.editing = work;
  form.reset();
  $('#work-error').textContent = '';
  $('#dlg-title').textContent = work ? 'Edit work' : 'Add work';
  $('#dlg-delete').classList.toggle('hidden', !work);
  $('#dlg-another').classList.toggle('hidden', !!work);
  const w = work || { date: ymd(new Date()), type: WORK_TYPES[0].id, isMine: true, status: 'done' };
  form.date.value = w.date;
  form.ticket.value = w.ticket || '';
  form.client.value = w.client || '';
  form.iface.value = w.iface || '';
  form.status.value = w.status || 'done';
  form.hours.value = w.hours ?? '';
  form.notes.value = w.notes || '';
  form.isMine.checked = w.isMine !== false;
  const radio = form.querySelector(`[name=type][value="${w.type}"]`) || form.querySelector('[name=type]');
  radio.checked = true;
  dlg.showModal();
  form.ticket.focus();
}

function bindDialog() {
  $('#type-picker').innerHTML = WORK_TYPES.map(t => `<label title="${esc(t.desc)}"><input type="radio" name="type" value="${t.id}"><span style="--c:${t.color}">${esc(t.label)}</span></label>`).join('');
  $('#f-dlg-status').innerHTML = STATUSES.map(s => `<option value="${s.id}">${esc(s.label)}</option>`).join('');
  $$('[data-close]', dlg).forEach(b => b.addEventListener('click', () => dlg.close()));
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const another = e.submitter?.dataset.another === '1';
    const data = {
      date: form.date.value,
      type: form.querySelector('[name=type]:checked')?.value,
      ticket: form.ticket.value.trim(),
      client: form.client.value.trim(),
      iface: form.iface.value.trim(),
      status: form.status.value,
      hours: form.hours.value === '' ? null : Math.max(0, +form.hours.value),
      isMine: form.isMine.checked,
      notes: form.notes.value.trim(),
    };
    const missing = [['date', 'Date'], ['type', 'Type'], ['ticket', 'Ticket number'], ['client', 'Client name'], ['iface', 'Interface name']].filter(([k]) => !data[k]).map(([, l]) => l);
    if (missing.length) { $('#work-error').textContent = `Please fill: ${missing.join(', ')}`; return; }
    const btns = $$('button[type=submit]', form);
    btns.forEach(b => (b.disabled = true));
    try {
      if (state.editing) await api.updateWork(state.user.uid, state.editing.id, data);
      else await api.addWork(state.user.uid, data);
      toast(state.editing ? 'Updated ✓' : `Saved ${data.ticket} ✓`);
      if (another) {
        form.ticket.value = ''; form.iface.value = ''; form.notes.value = ''; form.hours.value = '';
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
    const el = e.target.closest('[data-edit]');
    if (el) { const w = state.works.find(x => x.id === el.dataset.edit); if (w) openDialog(w); }
    const go = e.target.closest('[data-goto]');
    if (go) setView(go.dataset.goto);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'n' && !e.ctrlKey && !e.metaKey && !dlg.open && state.user && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); openDialog(); }
  });
}

/* ═══════════ SAMPLE DATA (demo mode) ═══════════ */
function sampleData() {
  const clients = { 'Acme Retail': ['Order Sync', 'Invoice Outbound', 'Stock Feed'], 'Nordic Energy': ['Meter Reads', 'Billing Export'], 'BluePeak Bank': ['Payments Gateway', 'KYC Bridge', 'GL Posting'], 'Helix Pharma': ['Batch Release', 'Supplier Master'] };
  const weights = { enhancement: 2, cr: 3, qa: 5, resync: 3, incident: 2 };
  const pool = Object.entries(weights).flatMap(([k, n]) => Array(n).fill(k));
  const prefix = { enhancement: 'ENH', cr: 'CR', qa: 'QA', resync: 'RS', incident: 'INC' };
  const out = [];
  for (let d = new Date(today.getFullYear(), 0, 2); d <= today; d = addDays(d, 1)) {
    if (d.getDay() % 6 === 0 || Math.random() < 0.2) continue;
    const n = 1 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const type = pool[Math.floor(Math.random() * pool.length)];
      const client = Object.keys(clients)[Math.floor(Math.random() * 4)];
      const ifs = clients[client];
      out.push({
        date: ymd(d), type, client, iface: ifs[Math.floor(Math.random() * ifs.length)],
        ticket: `${prefix[type]}${String(10000 + Math.floor(Math.random() * 89999))}`,
        isMine: Math.random() < 0.72, status: Math.random() < 0.9 ? 'done' : 'in-progress',
        hours: [0.5, 1, 1.5, 2, 3, 4][Math.floor(Math.random() * 6)], notes: '',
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
      await api.addMany(state.user.uid, sampleData());
      toast('Sample data loaded');
    });
  }
  setAuthMode('signin');
  bindAuth();
  bindPeriod();
  bindLog();
  bindReport();
  bindDialog();
  $$('.nav [data-view]').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));
  api.onAuth(onUser);
}
init();
