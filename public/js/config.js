// ─── App configuration ─────────────────────────────────────────────
// Add / remove / rename work types here. `id` is what gets stored in the
// database, so avoid changing the id of a type you already have data for.
export const APP_NAME = 'OIP Work Tracker';

export const WORK_TYPES = [
  { id: 'enhancement', label: 'Enhancement',    short: 'ENH', color: '#7c5cff', desc: 'New interface build' },
  { id: 'cr',          label: 'Change Request', short: 'CR',  color: '#4fd1c5', desc: 'Change to an existing interface' },
  { id: 'qa',          label: 'QA',             short: 'QA',  color: '#f6c445', desc: 'Testing / quality assurance' },
  { id: 'resync',      label: 'Resync',         short: 'RSY', color: '#60a5fa', desc: 'Message / data resync' },
  { id: 'incident',    label: 'Incident',       short: 'INC', color: '#f87171', desc: 'Production issue' },
];

export const STATUSES = [
  { id: 'done',        label: 'Done' },
  { id: 'in-progress', label: 'In progress' },
  { id: 'on-hold',     label: 'On hold' },
];

export const OWNER_COLORS = { mine: '#7c5cff', others: '#4fd1c5' };

export const typeById = id => WORK_TYPES.find(t => t.id === id) || { id, label: id, short: '?', color: '#888' };
