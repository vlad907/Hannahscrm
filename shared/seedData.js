import { templateById } from './templates.js';

export const PEOPLE = [
  ['Maria', 'Lopez', 'Phoenix', 'AC Tune-Up', 'Carrier AC unit', 410, 'Mike R.', 'Comfort Club'],
  ['James', 'Carter', 'Mesa', 'Furnace Repair', 'Lennox furnace', 220, 'Dana P.', ''],
  ['Priya', 'Shah', 'Tempe', 'Water Heater Install', 'Rheem water heater', 35, 'Luis G.', 'Comfort Club'],
  ['Robert', 'Nguyen', 'Chandler', 'AC Repair', 'Trane heat pump', 600, 'Mike R.', ''],
  ['Ashley', 'Brooks', 'Gilbert', 'Drain Cleaning', 'Main sewer line', 2, 'Sam T.', ''],
  ['Daniel', 'Kim', 'Phoenix', 'AC Tune-Up', 'Goodman AC unit', 380, 'Dana P.', 'Comfort Club'],
  ['Olivia', 'Martinez', 'Scottsdale', 'Duct Cleaning', 'Ductwork', 95, 'Luis G.', ''],
  ['Michael', 'Johnson', 'Mesa', 'Furnace Tune-Up', 'Carrier furnace', 700, 'Mike R.', ''],
  ['Emily', 'Davis', 'Tempe', 'Thermostat Install', 'Ecobee thermostat', 21, 'Sam T.', ''],
  ['Chris', 'Wilson', 'Chandler', 'AC Tune-Up', 'Rheem AC unit', 250, 'Dana P.', 'Comfort Club'],
  ['Sofia', 'Garcia', 'Phoenix', 'Water Heater Repair', 'Tankless water heater', 450, 'Luis G.', ''],
  ['', 'Thompson', 'Gilbert', 'AC Repair', '', 190, 'Mike R.', ''],
  ['Ethan', 'White', 'Scottsdale', 'Electrical Panel Upgrade', '200A panel', 60, 'Sam T.', ''],
  ['Ava', 'Harris', 'Mesa', 'AC Tune-Up', 'Trane AC unit', 520, 'Dana P.', ''],
  ['Noah', 'Clark', 'Tempe', 'Leak Repair', 'Kitchen plumbing', 1, 'Luis G.', ''],
  ['Mia', 'Lewis', 'Phoenix', 'Furnace Repair', 'Goodman furnace', 318, 'Mike R.', 'Comfort Club'],
  ['Liam', 'Walker', 'Chandler', 'AC Install', 'Carrier heat pump', 140, 'Sam T.', ''],
  ['Isabella', 'Hall', 'Gilbert', 'Duct Cleaning', 'Ductwork', 900, 'Dana P.', ''],
];

export const SEED_SETTINGS = {
  company_name: 'Desert Comfort Heating & Air',
  company_phone: '(602) 555-0142',
  company_address: '1200 E Camelback Rd, Phoenix, AZ 85014',
  website_url: 'https://example.com',
  booking_url: 'https://example.com/book',
  review_url: 'https://example.com/review',
  brand_color: '#0f766e',
  default_from_name: 'Desert Comfort Heating & Air',
  default_from_email: 'hello@example.com',
  default_reply_to: 'service@example.com',
};

// Local calendar date (not UTC), so "2 days ago" is right at any time of day
function localDay(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function seedContacts() {
  const day = 86400000;
  return PEOPLE.map(([f, l, city, svc, eq, daysAgo, tech, mem], i) => ({
    first_name: f,
    last_name: l,
    email: `${(f || 'customer').toLowerCase()}.${l.toLowerCase()}@example.com`,
    phone: `(602) 555-01${String(10 + i).padStart(2, '0')}`,
    address: '',
    city,
    zip: '850' + String(10 + i),
    service_type: svc,
    equipment: eq,
    last_service_date: localDay(Date.now() - daysAgo * day),
    technician: tech,
    membership: mem,
    tags: [svc.match(/AC|Furnace|Duct|Thermostat|Heat/) ? 'hvac' : svc.match(/Electrical/) ? 'electrical' : 'plumbing', i % 4 === 0 ? 'vip' : ''].filter(Boolean).join(', '),
  }));
}

// First segment is "Due for maintenance"; the sample campaign targets it.
export const SEED_SEGMENTS = [
  { name: 'Due for maintenance', description: 'No service in the last 6 months', match: 'all', rules: [{ field: 'last_service_date', op: 'older_than_days', value: '180' }] },
  { name: 'Recent jobs (review request)', description: 'Serviced in the last 14 days', match: 'all', rules: [{ field: 'last_service_date', op: 'within_days', value: '14' }] },
  { name: 'Members', description: 'Has a membership plan', match: 'all', rules: [{ field: 'membership', op: 'is_not_empty', value: '' }] },
  { name: 'Non-members (HVAC)', description: 'HVAC customers without a plan', match: 'all', rules: [{ field: 'membership', op: 'is_empty', value: '' }, { field: 'tags', op: 'has_tag', value: 'hvac' }] },
];

export function seedCampaign() {
  const t = templateById('maintenance');
  return {
    name: 'Maintenance reminder (sample)',
    from_name: SEED_SETTINGS.default_from_name,
    from_email: SEED_SETTINGS.default_from_email,
    reply_to: SEED_SETTINGS.default_reply_to,
    subject: t.subject,
    preview_text: t.preview_text,
    blocks: t.blocks,
    utm_source: 'newsletter',
    utm_medium: 'email',
    utm_campaign: 'maintenance_reminder_sample',
  };
}
