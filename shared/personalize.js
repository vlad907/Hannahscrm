// Personalization ("merge tags") shared by the server renderer and the browser UI.
// Syntax:  {{first_name}}            -> "Maria"
//          {{first_name|there}}      -> "Maria", or "there" when the contact has no first name

export const TOKENS = [
  { key: 'first_name', label: 'First name', group: 'Customer', fallback: 'there' },
  { key: 'last_name', label: 'Last name', group: 'Customer', fallback: '' },
  { key: 'full_name', label: 'Full name', group: 'Customer', fallback: 'valued customer' },
  { key: 'email', label: 'Email', group: 'Customer', fallback: '' },
  { key: 'phone', label: 'Phone', group: 'Customer', fallback: '' },
  { key: 'address', label: 'Service address', group: 'Customer', fallback: 'your home' },
  { key: 'city', label: 'City', group: 'Customer', fallback: 'your area' },
  { key: 'service_type', label: 'Last service type', group: 'Service history', fallback: 'service' },
  { key: 'equipment', label: 'Equipment / system', group: 'Service history', fallback: 'system' },
  { key: 'last_service_date', label: 'Last service date', group: 'Service history', fallback: 'a while ago' },
  { key: 'technician', label: 'Technician', group: 'Service history', fallback: 'our team' },
  { key: 'membership', label: 'Membership plan', group: 'Service history', fallback: '' },
  { key: 'company_name', label: 'Your company name', group: 'Your business', fallback: '' },
  { key: 'company_phone', label: 'Your phone number', group: 'Your business', fallback: '' },
  { key: 'booking_url', label: 'Online booking link', group: 'Your business', fallback: '' },
  { key: 'website_url', label: 'Website', group: 'Your business', fallback: '' },
  { key: 'review_url', label: 'Review link (Google, Yelp...)', group: 'Your business', fallback: '' },
  { key: 'unsubscribe_url', label: 'Unsubscribe link (for custom HTML)', group: 'Your business', fallback: '' },
];

const KNOWN = new Set(TOKENS.map((t) => t.key));

export function tokenRegex() {
  return /\{\{\s*([a-zA-Z_]+)\s*(?:\|([^}]*))?\}\}/g;
}

export function formatDate(d) {
  if (!d) return '';
  const s = String(d);
  const t = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? s + 'T12:00:00' : s.replace(' ', 'T'));
  if (isNaN(t)) return s;
  return t.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

export function contactVars(c = {}, s = {}) {
  return {
    first_name: c.first_name || '',
    last_name: c.last_name || '',
    full_name: [c.first_name, c.last_name].filter(Boolean).join(' '),
    email: c.email || '',
    phone: c.phone || '',
    address: c.address || '',
    city: c.city || '',
    service_type: c.service_type || '',
    equipment: c.equipment || '',
    last_service_date: formatDate(c.last_service_date),
    technician: c.technician || '',
    membership: c.membership || '',
    company_name: s.company_name || '',
    company_phone: s.company_phone || '',
    booking_url: s.booking_url || '',
    website_url: s.website_url || '',
    review_url: s.review_url || '',
  };
}

// opts.escapeValues: optional function applied to contact values (not to fallbacks)
export function merge(str, vars = {}, opts = {}) {
  return String(str ?? '').replace(tokenRegex(), (_, key, fb) => {
    const v = vars[key.toLowerCase()];
    if (v == null || String(v).trim() === '') return fb != null ? fb.trim() : '';
    return opts.escapeValues ? opts.escapeValues(String(v)) : String(v);
  });
}

// Returns tokens typed that we don't recognize, e.g. {{firstname}} -> ['firstname']
export function unknownTokens(str) {
  const bad = new Set();
  for (const m of String(str ?? '').matchAll(tokenRegex())) {
    if (!KNOWN.has(m[1].toLowerCase())) bad.add(m[1]);
  }
  return [...bad];
}

export function slugify(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
}
