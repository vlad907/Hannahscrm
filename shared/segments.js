// Segment rule engine shared by server (audience resolution) and UI (labels).

export const CONTACT_FIELDS = [
  { key: 'first_name', label: 'First name' },
  { key: 'last_name', label: 'Last name' },
  { key: 'email', label: 'Email' },
  { key: 'phone', label: 'Phone' },
  { key: 'address', label: 'Service address' },
  { key: 'city', label: 'City' },
  { key: 'zip', label: 'ZIP' },
  { key: 'service_type', label: 'Last service type' },
  { key: 'equipment', label: 'Equipment / system' },
  { key: 'last_service_date', label: 'Last service date', type: 'date' },
  { key: 'technician', label: 'Technician' },
  { key: 'membership', label: 'Membership plan' },
  { key: 'tags', label: 'Tags (comma separated)' },
];

export const SEGMENT_FIELDS = [
  { key: 'last_service_date', label: 'Last service date', type: 'date' },
  { key: 'service_type', label: 'Last service type', type: 'text' },
  { key: 'equipment', label: 'Equipment / system', type: 'text' },
  { key: 'membership', label: 'Membership plan', type: 'text' },
  { key: 'technician', label: 'Technician', type: 'text' },
  { key: 'city', label: 'City', type: 'text' },
  { key: 'zip', label: 'ZIP', type: 'text' },
  { key: 'tags', label: 'Tags', type: 'tags' },
  { key: 'email', label: 'Email', type: 'text' },
  { key: 'created_at', label: 'Date added', type: 'date' },
];

export const OPS = {
  text: [
    ['equals', 'is'],
    ['not_equals', 'is not'],
    ['contains', 'contains'],
    ['not_contains', "doesn't contain"],
    ['is_empty', 'is empty'],
    ['is_not_empty', 'is not empty'],
  ],
  tags: [
    ['has_tag', 'has tag'],
    ['not_has_tag', "doesn't have tag"],
  ],
  date: [
    ['older_than_days', 'more than N days ago'],
    ['within_days', 'within the last N days'],
    ['before', 'is before'],
    ['after', 'is after'],
    ['is_empty', 'is empty (never)'],
    ['is_not_empty', 'is not empty'],
  ],
};

export const NO_VALUE_OPS = new Set(['is_empty', 'is_not_empty']);

export function tagList(c) {
  return String(c.tags || '')
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
}

function toTime(v) {
  if (!v) return NaN;
  const s = String(v);
  return Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(s) ? s + 'T12:00:00' : s.replace(' ', 'T'));
}

export function matchRule(c, r) {
  const raw = c[r.field];
  const v = (raw ?? '').toString().trim();
  const lv = v.toLowerCase();
  const target = (r.value ?? '').toString().trim().toLowerCase();
  const DAY = 86400000;
  switch (r.op) {
    case 'equals': return lv === target;
    case 'not_equals': return lv !== target;
    case 'contains': return lv.includes(target);
    case 'not_contains': return !lv.includes(target);
    case 'is_empty': return !v;
    case 'is_not_empty': return !!v;
    case 'has_tag': return tagList(c).includes(target);
    case 'not_has_tag': return !tagList(c).includes(target);
    case 'older_than_days': {
      const t = toTime(v);
      return !isNaN(t) && Date.now() - t > Number(r.value || 0) * DAY;
    }
    case 'within_days': {
      const t = toTime(v);
      return !isNaN(t) && Date.now() - t <= Number(r.value || 0) * DAY;
    }
    case 'before': { const t = toTime(v); return !isNaN(t) && t < toTime(r.value); }
    case 'after': { const t = toTime(v); return !isNaN(t) && t > toTime(r.value); }
    default: return true;
  }
}

export function matchesSegment(c, seg) {
  const rules = (seg?.rules || []).filter((r) => r.field && r.op);
  if (!rules.length) return true;
  return seg.match === 'any' ? rules.some((r) => matchRule(c, r)) : rules.every((r) => matchRule(c, r));
}
