import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const dir = path.resolve(process.env.DATA_DIR || 'data');
fs.mkdirSync(dir, { recursive: true });

export const db = new DatabaseSync(path.join(dir, 'app.db'));

db.exec(`
PRAGMA journal_mode = WAL;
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
  recipient_count INTEGER DEFAULT 0,
  scheduled_at TEXT, sent_at TEXT,
  created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sends (
  id TEXT PRIMARY KEY, campaign_id INTEGER, contact_id INTEGER, email TEXT,
  subject TEXT, html TEXT, status TEXT, error TEXT, is_test INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')), sent_at TEXT,
  opened_at TEXT, open_count INTEGER DEFAULT 0,
  clicked_at TEXT, click_count INTEGER DEFAULT 0,
  unsubscribed_at TEXT
);
CREATE INDEX IF NOT EXISTS sends_campaign ON sends(campaign_id);
CREATE TABLE IF NOT EXISTS clicks (
  id INTEGER PRIMARY KEY, send_id TEXT, campaign_id INTEGER, url TEXT,
  at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS clicks_campaign ON clicks(campaign_id);
CREATE TABLE IF NOT EXISTS automations (
  id INTEGER PRIMARY KEY, name TEXT, status TEXT DEFAULT 'paused',
  trigger_type TEXT DEFAULT 'after_service', trigger_days INTEGER DEFAULT 0, segment_id INTEGER,
  from_name TEXT, from_email TEXT, reply_to TEXT,
  subject TEXT DEFAULT '', preview_text TEXT DEFAULT '', blocks TEXT DEFAULT '[]',
  utm_enabled INTEGER DEFAULT 1, utm_source TEXT, utm_medium TEXT, utm_campaign TEXT, utm_content TEXT,
  activated_at TEXT, catch_up_days INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
);
`);

// Lightweight migrations for databases created by earlier versions
function addColumn(table, column, type) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}
addColumn('sends', 'automation_id', 'INTEGER');
addColumn('sends', 'trigger_key', 'TEXT');
addColumn('sends', 'variant', 'TEXT');
addColumn('clicks', 'automation_id', 'INTEGER');
addColumn('campaigns', 'ab_enabled', 'INTEGER DEFAULT 0');
addColumn('campaigns', 'subject_b', "TEXT DEFAULT ''");
db.exec('CREATE INDEX IF NOT EXISTS sends_automation ON sends(automation_id)');

// node:sqlite rejects booleans/undefined as params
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

// Hosts (Render, Fly, Railway) assign PORT. Locally we use API_PORT so it never clashes with Vite.
export const listenPort = Number(process.env.API_PORT || (process.env.NODE_ENV === 'production' && process.env.PORT) || 3001);

export function publicUrl(settings) {
  // RENDER_EXTERNAL_URL is set automatically on Render, so tracking links work without configuration
  return (process.env.PUBLIC_URL || settings.public_url || process.env.RENDER_EXTERNAL_URL || `http://localhost:${listenPort}`).replace(/\/+$/, '');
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
