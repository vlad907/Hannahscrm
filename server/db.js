import crypto from 'node:crypto';
import { config } from './config.js';

// The database driver is injected by the host entry point (see node-db.js and worker/index.js).
// Interface: prepare(sql) -> { get(...args), all(...args), run(...args) -> { lastInsertRowid, changes } },
//            exec(sql), transaction(fn)
export let db = null;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS contacts (
  id INTEGER PRIMARY KEY,
  first_name TEXT, last_name TEXT,
  email TEXT UNIQUE COLLATE NOCASE,
  phone TEXT, address TEXT, city TEXT, zip TEXT,
  service_type TEXT, equipment TEXT, last_service_date TEXT,
  technician TEXT, membership TEXT,
  tags TEXT DEFAULT '',
  unsubscribed INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS segments (
  id INTEGER PRIMARY KEY, name TEXT, description TEXT,
  match TEXT DEFAULT 'all', rules TEXT DEFAULT '[]',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS campaigns (
  id INTEGER PRIMARY KEY, name TEXT, status TEXT DEFAULT 'draft',
  segment_id INTEGER, exclude_segment_id INTEGER,
  from_name TEXT, from_email TEXT, reply_to TEXT,
  subject TEXT DEFAULT '', preview_text TEXT DEFAULT '',
  blocks TEXT DEFAULT '[]',
  utm_enabled INTEGER DEFAULT 1, utm_source TEXT, utm_medium TEXT, utm_campaign TEXT, utm_content TEXT,
  ab_enabled INTEGER DEFAULT 0, subject_b TEXT DEFAULT '',
  recipient_count INTEGER DEFAULT 0,
  scheduled_at TEXT, sent_at TEXT,
  created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS automations (
  id INTEGER PRIMARY KEY, name TEXT, status TEXT DEFAULT 'paused',
  trigger_type TEXT DEFAULT 'after_service', trigger_days INTEGER DEFAULT 0, segment_id INTEGER,
  from_name TEXT, from_email TEXT, reply_to TEXT,
  subject TEXT DEFAULT '', preview_text TEXT DEFAULT '', blocks TEXT DEFAULT '[]',
  utm_enabled INTEGER DEFAULT 1, utm_source TEXT, utm_medium TEXT, utm_campaign TEXT, utm_content TEXT,
  activated_at TEXT, catch_up_days INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sends (
  id TEXT PRIMARY KEY, campaign_id INTEGER, automation_id INTEGER, trigger_key TEXT, variant TEXT,
  contact_id INTEGER, email TEXT,
  subject TEXT, html TEXT, status TEXT, error TEXT, attempts INTEGER DEFAULT 0, is_test INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')), sent_at TEXT,
  opened_at TEXT, open_count INTEGER DEFAULT 0,
  clicked_at TEXT, click_count INTEGER DEFAULT 0,
  unsubscribed_at TEXT
);
CREATE TABLE IF NOT EXISTS clicks (
  id INTEGER PRIMARY KEY, send_id TEXT, campaign_id INTEGER, automation_id INTEGER, url TEXT,
  at TEXT DEFAULT (datetime('now'))
);
`;

const INDEXES = `
CREATE INDEX IF NOT EXISTS sends_campaign ON sends(campaign_id);
CREATE INDEX IF NOT EXISTS sends_automation ON sends(automation_id);
CREATE INDEX IF NOT EXISTS sends_status ON sends(status);
CREATE INDEX IF NOT EXISTS clicks_campaign ON clicks(campaign_id);
`;

// Columns added after the first release, for databases created by older versions
const ADDED_COLUMNS = [
  ['sends', 'automation_id', 'INTEGER'],
  ['sends', 'trigger_key', 'TEXT'],
  ['sends', 'variant', 'TEXT'],
  ['sends', 'attempts', 'INTEGER DEFAULT 0'],
  ['clicks', 'automation_id', 'INTEGER'],
  ['campaigns', 'ab_enabled', 'INTEGER DEFAULT 0'],
  ['campaigns', 'subject_b', "TEXT DEFAULT ''"],
];

export function initDb(driver) {
  db = driver;
  db.exec(SCHEMA);
  for (const [table, column, type] of ADDED_COLUMNS) {
    try {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
    } catch {
      // column already exists
    }
  }
  db.exec(INDEXES);
}

// SQLite drivers reject booleans/undefined as params
export const p = (v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);

export const SETTING_DEFAULTS = {
  company_name: 'Your Company',
  company_phone: '',
  company_address: '',
  website_url: '',
  booking_url: '',
  review_url: '',
  logo_url: '',
  brand_color: '#0f766e',
  default_from_name: '',
  default_from_email: '',
  default_reply_to: '',
  public_url: '',
};

export function getSettings({ includeSecret = false } = {}) {
  const out = { ...SETTING_DEFAULTS };
  for (const r of db.prepare('SELECT key, value FROM settings').all()) out[r.key] = r.value;
  if (!out.tracking_secret) {
    out.tracking_secret = crypto.randomBytes(24).toString('hex');
    db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('tracking_secret', out.tracking_secret);
  }
  if (!includeSecret) delete out.tracking_secret;
  return out;
}

export function setSettings(obj) {
  const stmt = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(obj)) {
    if (k in SETTING_DEFAULTS) stmt.run(k, String(v ?? ''));
  }
}

// Base URL for tracking + unsubscribe links: explicit setting first, then the address the app was last signed in at
export function publicUrl(settings) {
  return (config.publicUrl || settings.public_url || settings.detected_origin || `http://localhost:${config.port}`).replace(/\/+$/, '');
}

export function rememberOrigin(origin) {
  if (!origin) return;
  const cur = db.prepare("SELECT value FROM settings WHERE key = 'detected_origin'").get();
  if (cur?.value !== origin) db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('detected_origin', ?)").run(origin);
}

export function getCampaign(id) {
  const c = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id);
  if (!c) return null;
  return { ...c, blocks: JSON.parse(c.blocks || '[]'), utm_enabled: !!c.utm_enabled, ab_enabled: !!c.ab_enabled };
}

export function getSegment(id) {
  const s = db.prepare('SELECT * FROM segments WHERE id = ?').get(id);
  return s ? { ...s, rules: JSON.parse(s.rules || '[]') } : null;
}

export function getAutomation(id) {
  const a = db.prepare('SELECT * FROM automations WHERE id = ?').get(id);
  return a ? { ...a, blocks: JSON.parse(a.blocks || '[]'), utm_enabled: !!a.utm_enabled } : null;
}
