import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { db, p, getSettings, setSettings, publicUrl, getCampaign, getSegment } from './db.js';
import { renderEmail, utmFor, signUrl, esc } from './render.js';
import { sendCampaign, sendTest, resolveAudience, transportMode, startScheduler } from './mailer.js';
import { seedIfEmpty } from './seed.js';
import { contactVars, merge, slugify, TOKENS } from '../shared/personalize.js';
import { CONTACT_FIELDS, matchesSegment } from '../shared/segments.js';

seedIfEmpty();

const app = express();
app.use(express.json({ limit: '10mb' }));
app.set('trust proxy', true);

const wrap = (fn) => (req, res) => {
  try {
    const out = fn(req, res);
    if (out instanceof Promise) out.catch((e) => res.status(500).json({ error: e.message }));
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
};
const fail = (status, message) => Object.assign(new Error(message), { status });

// ---------- meta / settings ----------
app.get('/api/meta', wrap((req, res) => {
  const s = getSettings();
  res.json({ mode: transportMode(), tokens: TOKENS, public_url: publicUrl(s) });
}));

app.get('/api/settings', wrap((req, res) => res.json(getSettings())));
app.put('/api/settings', wrap((req, res) => {
  setSettings(req.body || {});
  res.json(getSettings());
}));

// ---------- dashboard ----------
function campaignStats(id) {
  const r = db.prepare(`SELECT COUNT(*) AS recipients,
      COALESCE(SUM(status IN ('sent','delivered_dev')),0) AS delivered,
      COALESCE(SUM(status = 'failed'),0) AS failed,
      COALESCE(SUM(opened_at IS NOT NULL),0) AS opens,
      COALESCE(SUM(clicked_at IS NOT NULL),0) AS clicks,
      COALESCE(SUM(unsubscribed_at IS NOT NULL),0) AS unsubs,
      COALESCE(SUM(open_count),0) AS total_opens,
      COALESCE(SUM(click_count),0) AS total_clicks
    FROM sends WHERE campaign_id = ? AND is_test = 0`).get(id);
  const d = r.delivered || 0;
  return { ...r, open_rate: d ? r.opens / d : 0, click_rate: d ? r.clicks / d : 0, unsub_rate: d ? r.unsubs / d : 0 };
}

app.get('/api/dashboard', wrap((req, res) => {
  const contacts = db.prepare('SELECT COUNT(*) AS total, COALESCE(SUM(unsubscribed = 0),0) AS subscribed FROM contacts').get();
  const sentCampaigns = db.prepare("SELECT id FROM campaigns WHERE status IN ('sent','sending')").all();
  const stats = sentCampaigns.map((c) => campaignStats(c.id)).filter((s) => s.delivered > 0);
  const avg = (k) => (stats.length ? stats.reduce((a, s) => a + s[k], 0) / stats.length : 0);
  const dueSeg = db.prepare("SELECT id FROM segments WHERE name = 'Due for maintenance'").get();
  const all = db.prepare('SELECT * FROM contacts WHERE unsubscribed = 0').all();
  const dueRule = { match: 'all', rules: [{ field: 'last_service_date', op: 'older_than_days', value: 180 }] };
  const recent = db
    .prepare('SELECT id, name, status, recipient_count, sent_at, scheduled_at, updated_at FROM campaigns ORDER BY COALESCE(sent_at, updated_at) DESC LIMIT 6')
    .all()
    .map((c) => ({ ...c, stats: campaignStats(c.id) }));
  res.json({
    contacts,
    campaigns_sent: sentCampaigns.length,
    emails_sent: db.prepare('SELECT COUNT(*) AS n FROM sends WHERE is_test = 0').get().n,
    avg_open_rate: avg('open_rate'),
    avg_click_rate: avg('click_rate'),
    due_count: all.filter((c) => matchesSegment(c, dueRule)).length,
    due_segment_id: dueSeg?.id ?? null,
    recent,
  });
}));

// ---------- contacts ----------
const FIELD_KEYS = CONTACT_FIELDS.map((f) => f.key);

function cleanContact(body) {
  const out = {};
  for (const k of FIELD_KEYS) if (k in body) out[k] = body[k] == null ? '' : String(body[k]).trim();
  if ('unsubscribed' in body) out.unsubscribed = body.unsubscribed ? 1 : 0;
  return out;
}

app.get('/api/contacts', wrap((req, res) => {
  const q = String(req.query.q || '').trim();
  const limit = Math.min(Number(req.query.limit) || 50, 1000);
  const offset = Number(req.query.offset) || 0;
  let where = '1=1';
  const args = [];
  if (q) {
    where += " AND (first_name || ' ' || last_name || ' ' || email || ' ' || IFNULL(phone,'') || ' ' || IFNULL(city,'') || ' ' || IFNULL(tags,'') || ' ' || IFNULL(service_type,'')) LIKE ?";
    args.push(`%${q}%`);
  }
  if (req.query.status === 'unsubscribed') where += ' AND unsubscribed = 1';
  if (req.query.status === 'subscribed') where += ' AND unsubscribed = 0';
  const total = db.prepare(`SELECT COUNT(*) AS n FROM contacts WHERE ${where}`).get(...args).n;
  const rows = db.prepare(`SELECT * FROM contacts WHERE ${where} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...args, limit, offset);
  res.json({ rows, total });
}));

app.post('/api/contacts', wrap((req, res) => {
  const c = cleanContact(req.body);
  if (!c.email) throw fail(400, 'Email is required');
  const keys = Object.keys(c);
  try {
    const r = db.prepare(`INSERT INTO contacts (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => p(c[k])));
    res.json(db.prepare('SELECT * FROM contacts WHERE id = ?').get(r.lastInsertRowid));
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) throw fail(400, 'A contact with that email already exists');
    throw e;
  }
}));

app.put('/api/contacts/:id', wrap((req, res) => {
  const c = cleanContact(req.body);
  const keys = Object.keys(c);
  if (keys.length) db.prepare(`UPDATE contacts SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => p(c[k])), req.params.id);
  res.json(db.prepare('SELECT * FROM contacts WHERE id = ?').get(req.params.id));
}));

app.delete('/api/contacts/:id', wrap((req, res) => {
  db.prepare('DELETE FROM contacts WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
}));

app.post('/api/contacts/import', wrap((req, res) => {
  const rows = Array.isArray(req.body.rows) ? req.body.rows : [];
  const extraTag = String(req.body.tag || '').trim();
  let created = 0, updated = 0, skipped = 0;
  const find = db.prepare('SELECT * FROM contacts WHERE email = ?');
  db.exec('BEGIN');
  try {
    for (const raw of rows) {
      const c = cleanContact(raw);
      if (!c.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.email)) { skipped++; continue; }
      if (extraTag) c.tags = [...new Set([...(c.tags || '').split(','), extraTag].map((t) => t.trim()).filter(Boolean))].join(', ');
      const existing = find.get(c.email);
      if (existing) {
        const keys = Object.keys(c).filter((k) => c[k] !== '' && k !== 'email');
        if (keys.includes('tags')) c.tags = [...new Set([...(existing.tags || '').split(','), ...c.tags.split(',')].map((t) => t.trim()).filter(Boolean))].join(', ');
        if (keys.length) db.prepare(`UPDATE contacts SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => c[k]), existing.id);
        updated++;
      } else {
        const keys = Object.keys(c);
        db.prepare(`INSERT INTO contacts (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => c[k]));
        created++;
      }
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  res.json({ created, updated, skipped });
}));

// ---------- segments ----------
const segOut = (s) => {
  const seg = { ...s, rules: JSON.parse(s.rules || '[]') };
  const all = db.prepare('SELECT * FROM contacts WHERE unsubscribed = 0').all();
  return { ...seg, count: all.filter((c) => matchesSegment(c, seg)).length };
};

app.get('/api/segments', wrap((req, res) => res.json(db.prepare('SELECT * FROM segments ORDER BY id').all().map(segOut))));

app.post('/api/segments', wrap((req, res) => {
  const { name = 'New segment', description = '', match = 'all', rules = [] } = req.body;
  const r = db.prepare('INSERT INTO segments (name, description, match, rules) VALUES (?,?,?,?)').run(name, description, match, JSON.stringify(rules));
  res.json(segOut(db.prepare('SELECT * FROM segments WHERE id = ?').get(r.lastInsertRowid)));
}));

app.put('/api/segments/:id', wrap((req, res) => {
  const { name, description = '', match = 'all', rules = [] } = req.body;
  db.prepare('UPDATE segments SET name = ?, description = ?, match = ?, rules = ? WHERE id = ?').run(name, description, match, JSON.stringify(rules), req.params.id);
  res.json(segOut(db.prepare('SELECT * FROM segments WHERE id = ?').get(req.params.id)));
}));

app.delete('/api/segments/:id', wrap((req, res) => {
  db.prepare('DELETE FROM segments WHERE id = ?').run(req.params.id);
  db.prepare('UPDATE campaigns SET segment_id = NULL WHERE segment_id = ?').run(req.params.id);
  db.prepare('UPDATE campaigns SET exclude_segment_id = NULL WHERE exclude_segment_id = ?').run(req.params.id);
  res.json({ ok: true });
}));

app.post('/api/segments/preview', wrap((req, res) => {
  const seg = { match: req.body.match || 'all', rules: req.body.rules || [] };
  const all = db.prepare('SELECT * FROM contacts WHERE unsubscribed = 0').all();
  const hits = all.filter((c) => matchesSegment(c, seg));
  res.json({ count: hits.length, total: all.length, sample: hits.slice(0, 8) });
}));

// ---------- campaigns ----------
const CAMPAIGN_FIELDS = ['name', 'segment_id', 'exclude_segment_id', 'from_name', 'from_email', 'reply_to', 'subject', 'preview_text', 'blocks', 'utm_enabled', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content'];

app.get('/api/campaigns', wrap((req, res) => {
  const rows = db.prepare('SELECT id, name, status, segment_id, subject, recipient_count, scheduled_at, sent_at, created_at, updated_at FROM campaigns ORDER BY id DESC').all();
  res.json(rows.map((c) => ({ ...c, segment: c.segment_id ? getSegment(c.segment_id)?.name : null, stats: campaignStats(c.id) })));
}));

app.get('/api/campaigns/:id', wrap((req, res) => {
  const c = getCampaign(req.params.id);
  if (!c) throw fail(404, 'Campaign not found');
  res.json(c);
}));

app.post('/api/campaigns', wrap((req, res) => {
  const s = getSettings();
  const b = req.body || {};
  const name = b.name || 'Untitled campaign';
  const r = db
    .prepare(`INSERT INTO campaigns (name, segment_id, from_name, from_email, reply_to, subject, preview_text, blocks, utm_enabled, utm_source, utm_medium, utm_campaign)
      VALUES (?,?,?,?,?,?,?,?,1,?,?,?)`)
    .run(name, p(b.segment_id ?? null), s.default_from_name || s.company_name, s.default_from_email, s.default_reply_to, b.subject || '', b.preview_text || '', JSON.stringify(b.blocks || []), 'newsletter', 'email', slugify(name));
  res.json(getCampaign(r.lastInsertRowid));
}));

app.put('/api/campaigns/:id', wrap((req, res) => {
  const c = getCampaign(req.params.id);
  if (!c) throw fail(404, 'Campaign not found');
  if (['sending', 'sent'].includes(c.status)) throw fail(400, 'This campaign was already sent and can no longer be edited');
  const sets = [], vals = [];
  for (const f of CAMPAIGN_FIELDS) {
    if (f in req.body) {
      sets.push(`${f} = ?`);
      vals.push(f === 'blocks' ? JSON.stringify(req.body.blocks || []) : p(req.body[f] === '' && f.endsWith('_id') ? null : req.body[f]));
    }
  }
  if (sets.length) db.prepare(`UPDATE campaigns SET ${sets.join(', ')}, updated_at = datetime('now') WHERE id = ?`).run(...vals, c.id);
  res.json(getCampaign(c.id));
}));

app.delete('/api/campaigns/:id', wrap((req, res) => {
  db.prepare('DELETE FROM campaigns WHERE id = ?').run(req.params.id);
  db.prepare('DELETE FROM sends WHERE campaign_id = ?').run(req.params.id);
  db.prepare('DELETE FROM clicks WHERE campaign_id = ?').run(req.params.id);
  res.json({ ok: true });
}));

app.post('/api/campaigns/:id/duplicate', wrap((req, res) => {
  const c = getCampaign(req.params.id);
  if (!c) throw fail(404, 'Campaign not found');
  const name = `${c.name} (copy)`;
  const r = db
    .prepare(`INSERT INTO campaigns (name, segment_id, exclude_segment_id, from_name, from_email, reply_to, subject, preview_text, blocks, utm_enabled, utm_source, utm_medium, utm_campaign, utm_content)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(name, c.segment_id, c.exclude_segment_id, c.from_name, c.from_email, c.reply_to, c.subject, c.preview_text, JSON.stringify(c.blocks), c.utm_enabled ? 1 : 0, c.utm_source, c.utm_medium, slugify(name), c.utm_content);
  res.json(getCampaign(r.lastInsertRowid));
}));

app.post('/api/audience', wrap((req, res) => {
  const list = resolveAudience({ segment_id: req.body.segment_id || null, exclude_segment_id: req.body.exclude_segment_id || null });
  res.json({ count: list.length, sample: list.slice(0, 5).map((c) => ({ id: c.id, name: [c.first_name, c.last_name].filter(Boolean).join(' '), email: c.email })) });
}));

// Live preview of an (unsaved) campaign for a given contact
app.post('/api/preview', wrap((req, res) => {
  const s = getSettings();
  const b = req.body || {};
  const contact = (b.contact_id && db.prepare('SELECT * FROM contacts WHERE id = ?').get(b.contact_id)) || db.prepare('SELECT * FROM contacts ORDER BY id LIMIT 1').get() || {};
  const vars = contactVars(contact, s);
  res.json({
    subject: merge(b.subject, vars),
    preview_text: merge(b.preview_text, vars),
    html: renderEmail({ blocks: b.blocks || [], settings: s, vars, previewText: b.preview_text, utm: utmFor({ ...b, utm_enabled: !!b.utm_enabled }), track: false }),
  });
}));

function validateForSend(c) {
  const problems = [];
  if (!c.subject?.trim()) problems.push('Add a subject line');
  if (!c.from_email?.trim()) problems.push('Add a from email');
  if (!c.blocks?.length) problems.push('Design the email content');
  if (!resolveAudience(c).length) problems.push('Your audience has 0 contacts');
  if (problems.length) throw fail(400, problems.join(' · '));
}

app.post('/api/campaigns/:id/test', wrap(async (req, res) => {
  const to = String(req.body.to || '').trim();
  if (!to) throw fail(400, 'Enter an email address');
  const c = getCampaign(req.params.id);
  if (!c) throw fail(404, 'Campaign not found');
  res.json(await sendTest(c.id, to, req.body.contact_id));
}));

app.post('/api/campaigns/:id/send', wrap((req, res) => {
  const c = getCampaign(req.params.id);
  if (!c) throw fail(404, 'Campaign not found');
  if (['sending', 'sent'].includes(c.status)) throw fail(400, 'Already sent');
  validateForSend(c);
  db.prepare("UPDATE campaigns SET status = 'sending', scheduled_at = NULL WHERE id = ?").run(c.id);
  sendCampaign(c.id);
  res.json({ ok: true });
}));

app.post('/api/campaigns/:id/schedule', wrap((req, res) => {
  const c = getCampaign(req.params.id);
  if (!c) throw fail(404, 'Campaign not found');
  if (['sending', 'sent'].includes(c.status)) throw fail(400, 'Already sent');
  const when = new Date(req.body.scheduled_at);
  if (isNaN(when) || when.getTime() < Date.now() - 60000) throw fail(400, 'Pick a time in the future');
  validateForSend(c);
  db.prepare("UPDATE campaigns SET status = 'scheduled', scheduled_at = ? WHERE id = ?").run(when.toISOString(), c.id);
  res.json(getCampaign(c.id));
}));

app.post('/api/campaigns/:id/unschedule', wrap((req, res) => {
  db.prepare("UPDATE campaigns SET status = 'draft', scheduled_at = NULL WHERE id = ? AND status = 'scheduled'").run(req.params.id);
  res.json(getCampaign(req.params.id));
}));

app.get('/api/campaigns/:id/report', wrap((req, res) => {
  const c = getCampaign(req.params.id);
  if (!c) throw fail(404, 'Campaign not found');
  const links = db.prepare('SELECT url, COUNT(*) AS clicks, COUNT(DISTINCT send_id) AS unique_clicks FROM clicks WHERE campaign_id = ? GROUP BY url ORDER BY clicks DESC').all(c.id);
  const recipients = db
    .prepare(`SELECT s.id, s.email, s.status, s.error, s.sent_at, s.opened_at, s.open_count, s.clicked_at, s.click_count, s.unsubscribed_at, c.first_name, c.last_name
      FROM sends s LEFT JOIN contacts c ON c.id = s.contact_id WHERE s.campaign_id = ? AND s.is_test = 0 ORDER BY s.clicked_at IS NULL, s.opened_at IS NULL, s.email`)
    .all(c.id);
  const opensByHour = db
    .prepare("SELECT strftime('%Y-%m-%d %H:00', opened_at) AS hour, COUNT(*) AS n FROM sends WHERE campaign_id = ? AND is_test = 0 AND opened_at IS NOT NULL GROUP BY hour ORDER BY hour")
    .all(c.id);
  res.json({ campaign: c, stats: campaignStats(c.id), links, recipients, opens_by_hour: opensByHour, segment: c.segment_id ? getSegment(c.segment_id) : null });
}));

// ---------- outbox ----------
app.get('/api/sends', wrap((req, res) => {
  res.json(
    db.prepare(`SELECT s.id, s.email, s.subject, s.status, s.error, s.is_test, s.created_at, s.opened_at, s.clicked_at, s.campaign_id, c.name AS campaign
      FROM sends s LEFT JOIN campaigns c ON c.id = s.campaign_id ORDER BY s.created_at DESC, s.rowid DESC LIMIT 300`).all()
  );
}));
app.get('/api/sends/:id', wrap((req, res) => {
  const s = db.prepare('SELECT id, email, subject, html, status, error FROM sends WHERE id = ?').get(req.params.id);
  if (!s) throw fail(404, 'Not found');
  res.json(s);
}));
app.get('/api/sends/:id/html', wrap((req, res) => {
  const s = db.prepare('SELECT html FROM sends WHERE id = ?').get(req.params.id);
  if (!s) throw fail(404, 'Not found');
  res.type('html').send(s.html);
}));

// ---------- tracking (public) ----------
const PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

app.get('/t/o/:file', (req, res) => {
  const id = req.params.file.replace(/\.gif$/, '');
  db.prepare("UPDATE sends SET open_count = open_count + 1, opened_at = COALESCE(opened_at, datetime('now')) WHERE id = ?").run(id);
  res.set({ 'Content-Type': 'image/gif', 'Cache-Control': 'no-store, no-cache, must-revalidate, private' }).send(PIXEL);
});

app.get('/t/c/:id', (req, res) => {
  const u = String(req.query.u || '');
  const sig = String(req.query.s || '');
  const secret = getSettings({ includeSecret: true }).tracking_secret;
  if (!/^https?:\/\//i.test(u) || signUrl(u, secret) !== sig) return res.status(400).send('Invalid link');
  const send = db.prepare('SELECT id, campaign_id, is_test FROM sends WHERE id = ?').get(req.params.id);
  if (send) {
    if (!send.is_test) db.prepare('INSERT INTO clicks (send_id, campaign_id, url) VALUES (?,?,?)').run(send.id, send.campaign_id, u);
    db.prepare(`UPDATE sends SET click_count = click_count + 1, clicked_at = COALESCE(clicked_at, datetime('now')),
      opened_at = COALESCE(opened_at, datetime('now')), open_count = MAX(open_count, 1) WHERE id = ?`).run(send.id);
  }
  res.redirect(302, u);
});

const page = (title, body, color = '#0f766e') => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f1f5f9;margin:0;display:grid;place-items:center;min-height:100vh;color:#0f172a}
.card{background:#fff;border-radius:14px;padding:36px;max-width:420px;margin:16px;box-shadow:0 10px 30px rgba(15,23,42,.08);text-align:center}
button{background:${color};color:#fff;border:0;border-radius:8px;padding:12px 22px;font-size:15px;font-weight:600;cursor:pointer}p{color:#475569;line-height:1.5}</style></head><body><div class="card">${body}</div></body></html>`;

app.get('/u/:id', (req, res) => {
  const s = getSettings();
  const send = db.prepare('SELECT email FROM sends WHERE id = ?').get(req.params.id);
  if (!send) return res.status(404).send(page('Not found', '<h2>Link not found</h2>'));
  res.send(page('Unsubscribe', `<h2>Unsubscribe</h2><p>Stop receiving marketing emails from <b>${esc(s.company_name)}</b> at <b>${esc(send.email)}</b>?</p>
    <form method="post"><button type="submit">Unsubscribe me</button></form>`, s.brand_color));
});

app.post('/u/:id', express.urlencoded({ extended: false }), (req, res) => {
  const s = getSettings();
  const send = db.prepare('SELECT * FROM sends WHERE id = ?').get(req.params.id);
  if (send) {
    db.prepare("UPDATE sends SET unsubscribed_at = COALESCE(unsubscribed_at, datetime('now')) WHERE id = ?").run(send.id);
    if (send.contact_id && !send.is_test) db.prepare('UPDATE contacts SET unsubscribed = 1 WHERE id = ?').run(send.contact_id);
  }
  res.send(page('Unsubscribed', `<h2>You're unsubscribed</h2><p>You won't receive marketing emails from ${esc(s.company_name)} anymore. You'll still get appointment confirmations and invoices.</p>`, s.brand_color));
});

// ---------- static (production build) ----------
const dist = path.resolve('dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api|t\/|u\/).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.API_PORT || 3001);
app.listen(port, () => {
  console.log(`API on http://localhost:${port}  (email mode: ${transportMode()})`);
  startScheduler();
});
