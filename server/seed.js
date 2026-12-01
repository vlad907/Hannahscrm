import { db, setSettings } from './db.js';
import { SEED_SETTINGS, seedContacts, SEED_SEGMENTS, seedCampaign } from '../shared/seedData.js';

export function seedIfEmpty() {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM contacts').get();
  if (n > 0) return;
  setSettings(SEED_SETTINGS);

  const ins = db.prepare(
    `INSERT INTO contacts (first_name,last_name,email,phone,city,zip,service_type,equipment,last_service_date,technician,membership,tags)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
  );
  for (const c of seedContacts()) {
    ins.run(c.first_name, c.last_name, c.email, c.phone, c.city, c.zip, c.service_type, c.equipment, c.last_service_date, c.technician, c.membership, c.tags);
  }

  const seg = db.prepare('INSERT INTO segments (name, description, match, rules) VALUES (?,?,?,?)');
  const ids = SEED_SEGMENTS.map((s) => seg.run(s.name, s.description, s.match, JSON.stringify(s.rules)).lastInsertRowid);

  const c = seedCampaign();
  db.prepare(
    `INSERT INTO campaigns (name, segment_id, from_name, from_email, reply_to, subject, preview_text, blocks, utm_source, utm_medium, utm_campaign)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`
  ).run(c.name, ids[0], c.from_name, c.from_email, c.reply_to, c.subject, c.preview_text, JSON.stringify(c.blocks), c.utm_source, c.utm_medium, c.utm_campaign);
  console.log('Seeded demo data');
}
