// ─── App configuration ─────────────────────────────────────────────
// Add / remove / rename work types here.
//   owner: false → no "This is my job" checkbox; excluded from my-job/others stats
//   doc: true    → shows a document link field (name auto-extracted from the link)
//   status: false → hides the Status dropdown
//   pattern: true → shows the Integration pattern dropdown (API/File/IDoc/DB combos)
//   freeClient: true → Client is a type-ahead box over ALL clients (new names get added
//                      to the client list as "Other clients") instead of the dropdown
//   category: true → shows a free-text Category field (suggestions below + anything you've used) `id` is what gets stored in the
// database, so avoid changing the id of a type you already have data for.
export const APP_NAME = 'OIP Work Tracker';

export const WORK_TYPES = [
  { id: 'enhancement', label: 'Enhancement',    short: 'ENH', color: '#7c5cff', desc: 'New interface build', status: false, pattern: true },
  { id: 'cr',          label: 'Change Request', short: 'CR',  color: '#4fd1c5', desc: 'Change to an existing interface', status: false, pattern: true },
  { id: 'qa',          label: 'QA',             short: 'QA',  color: '#f6c445', desc: 'Testing / quality assurance', owner: false, doc: true, status: false, pattern: true },
  { id: 'other',       label: 'Other',          short: 'OTH', color: '#60a5fa', desc: 'Incident, resync or any other work', category: true },
];

// Suggested categories for "Other" work; you can type any other category in the app.
export const DEFAULT_CATEGORIES = ['Incident', 'Resync'];

// Old work types that are now shown as "Other" + a category (no data is rewritten).
export const LEGACY_TYPES = {
  resync:   { type: 'other', category: 'Resync' },
  incident: { type: 'other', category: 'Incident' },
};

export const STATUSES = [
  { id: 'done',        label: 'Done' },
  { id: 'in-progress', label: 'In progress' },
  { id: 'on-hold',     label: 'On hold' },
];

// Integration endpoints → every "X to Y" combination becomes a pattern option.
export const ENDPOINTS = ['API', 'File', 'IDoc', 'DB'];
export const PATTERNS = ENDPOINTS.flatMap(a => ENDPOINTS.map(b => ({ id: `${a}-${b}`.toLowerCase(), from: a, to: b, label: `${a} to ${b}` })));

// Interface types (suggested; any other value can be typed). The type and pattern are
// auto-detected from interface names like "Attendance_Bizom_API_To_Swastik_Masala_API".
export const INTERFACE_TYPES = ['Primary Sales', 'Secondary Sales', 'Customer Master', 'Product Master', 'Material Master',
  'Price Master', 'Attendance', 'Inventory', 'Invoice', 'Order', 'Scheme', 'Payment', 'Outlet Master', 'Employee Master', 'Report'];
// Words in interface names that mean an endpoint (for the API/File/IDoc/DB pattern).
export const ENDPOINT_WORDS = { api: 'API', rest: 'API', soap: 'API', file: 'File', sftp: 'File', ftp: 'File', csv: 'File', excel: 'File', xlsx: 'File', idoc: 'IDoc', db: 'DB', database: 'DB', sql: 'DB' };
// Words that end the "type" part of an interface name.
export const NAME_STOP_WORDS = ['bizom', 'sap', 'oip', 'tarento', 'to', 'from', 'integration', 'interface'];

// Ticket numbers link here ({id} = the number). Non-numeric tickets stay plain text.
export const TICKET_URL = 'https://greenpine.idc.tarento.com/issues/{id}';

export const OWNER_COLORS = { mine: '#7c5cff', others: '#4fd1c5' };

export const typeById = id => WORK_TYPES.find(t => t.id === id) || { id, label: id, short: '?', color: '#888' };

// Client details (the full client master lives in client-master.js and is copied
// into each account's client list in the database on first load).
export const PRIORITIES = ['HIGH', 'MED', 'LOW', 'N/A'];
export const CLIENT_STATUSES = ['Active', 'New', 'Stopped'];
export const ENVIRONMENTS = ['New Prod', 'Old Prod', 'Staging', 'BAT Server', 'Not started yet'];
