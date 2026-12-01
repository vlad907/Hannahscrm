import { db, setSettings } from './db.js';
import { templateById } from '../shared/templates.js';

const PEOPLE = [
  ['Maria', 'Lopez', 'Phoenix', 'AC Tune-Up', 'Carrier AC unit', 410, 'Mike R.', 'Comfort Club'],
  ['James', 'Carter', 'Mesa', 'Furnace Repair', 'Lennox furnace', 220, 'Dana P.', ''],
  ['Priya', 'Shah', 'Tempe', 'Water Heater Install', 'Rheem water heater', 35, 'Luis G.', 'Comfort Club'],
  ['Robert', 'Nguyen', 'Chandler', 'AC Repair', 'Trane heat pump', 600, 'Mike R.', ''],
  ['Ashley', 'Brooks', 'Gilbert', 'Drain Cleaning', 'Main sewer line', 12, 'Sam T.', ''],
  ['Daniel', 'Kim', 'Phoenix', 'AC Tune-Up', 'Goodman AC unit', 380, 'Dana P.', 'Comfort Club'],
  ['Olivia', 'Martinez', 'Scottsdale', 'Duct Cleaning', 'Ductwork', 95, 'Luis G.', ''],
  ['Michael', 'Johnson', 'Mesa', 'Furnace Tune-Up', 'Carrier furnace', 700, 'Mike R.', ''],
  ['Emily', 'Davis', 'Tempe', 'Thermostat Install', 'Ecobee thermostat', 21, 'Sam T.', ''],
  ['Chris', 'Wilson', 'Chandler', 'AC Tune-Up', 'Rheem AC unit', 250, 'Dana P.', 'Comfort Club'],
  ['Sofia', 'Garcia', 'Phoenix', 'Water Heater Repair', 'Tankless water heater', 450, 'Luis G.', ''],
  ['', 'Thompson', 'Gilbert', 'AC Repair', '', 190, 'Mike R.', ''],
  ['Ethan', 'White', 'Scottsdale', 'Electrical Panel Upgrade', '200A panel', 60, 'Sam T.', ''],
  ['Ava', 'Harris', 'Mesa', 'AC Tune-Up', 'Trane AC unit', 520, 'Dana P.', ''],
  ['Noah', 'Clark', 'Tempe', 'Leak Repair', 'Kitchen plumbing', 8, 'Luis G.', ''],
  ['Mia', 'Lewis', 'Phoenix', 'Furnace Repair', 'Goodman furnace', 330, 'Mike R.', 'Comfort Club'],
  ['Liam', 'Walker', 'Chandler', 'AC Install', 'Carrier heat pump', 140, 'Sam T.', ''],
  ['Isabella', 'Hall', 'Gilbert', 'Duct Cleaning', 'Ductwork', 900, 'Dana P.', ''],
];

export function seedIfEmpty() {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM contacts').get();
  if (n > 0) return;

  setSettings({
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
  });

  const day = 86400000;
  const ins = db.prepare(
    `INSERT INTO contacts (first_name,last_name,email,phone,city,zip,service_type,equipment,last_service_date,technician,membership,tags)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
  );
  PEOPLE.forEach(([f, l, city, svc, eq, daysAgo, tech, mem], i) => {
    const email = `${(f || 'customer').toLowerCase()}.${l.toLowerCase()}@example.com`;
    const date = new Date(Date.now() - daysAgo * day).toISOString().slice(0, 10);
    const tags = [svc.match(/AC|Furnace|Duct|Thermostat|Heat/) ? 'hvac' : svc.match(/Electrical/) ? 'electrical' : 'plumbing', i % 4 === 0 ? 'vip' : ''].filter(Boolean).join(', ');
    ins.run(f, l, email, `(602) 555-01${String(10 + i).padStart(2, '0')}`, city, '850' + String(10 + i), svc, eq, date, tech, mem, tags);
  });

  const seg = db.prepare('INSERT INTO segments (name, description, match, rules) VALUES (?,?,?,?)');
  const due = seg.run('Due for maintenance', 'No service in the last 6 months', 'all', JSON.stringify([{ field: 'last_service_date', op: 'older_than_days', value: '180' }])).lastInsertRowid;
  seg.run('Recent jobs (review request)', 'Serviced in the last 14 days', 'all', JSON.stringify([{ field: 'last_service_date', op: 'within_days', value: '14' }]));
  seg.run('Members', 'Has a membership plan', 'all', JSON.stringify([{ field: 'membership', op: 'is_not_empty', value: '' }]));
  seg.run('Non-members (HVAC)', 'HVAC customers without a plan', 'all', JSON.stringify([{ field: 'membership', op: 'is_empty', value: '' }, { field: 'tags', op: 'has_tag', value: 'hvac' }]));

  const t = templateById('maintenance');
  db.prepare(
    `INSERT INTO campaigns (name, segment_id, from_name, from_email, reply_to, subject, preview_text, blocks, utm_source, utm_medium, utm_campaign)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`
  ).run('Maintenance reminder (sample)', due, 'Desert Comfort Heating & Air', 'hello@example.com', 'service@example.com', t.subject, t.preview_text, JSON.stringify(t.blocks), 'newsletter', 'email', 'maintenance_reminder_sample');
  console.log('Seeded demo data');
}
