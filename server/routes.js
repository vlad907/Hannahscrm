// All HTTP routes, registered on any Express-style app (real Express on Node, a small
// compatible router on Cloudflare Workers). Nothing in here is host-specific.

import { db, p, getSettings, setSettings, publicUrl, getCampaign, getSegment, getAutomation } from './db.js';
import { config } from './config.js';
import { renderEmail, utmFor, signUrl, esc } from './render.js';
import { enqueueCampaign, sendTest, resolveAudience, runAutomations, automationSentKeys, renderStored } from './mailer.js';
import { mountAuth } from './auth.js';
import { runAi } from './ai.js';
import { contactVars, merge, slugify, TOKENS } from '../shared/personalize.js';
import { CONTACT_FIELDS, matchesSegment } from '../shared/segments.js';
import { upcomingContacts, catchUpCount, ymd } from '../shared/automations.js';

export function registerRoutes(app) {
  app.get('/healthz', (req, res) => res.json({ ok: true }));
  mountAuth(app);

  const wrap = (fn) => (req, res) => {
    try {
      const out = fn(req, res);
      if (out instanceof Promise) return out.catch((e) => res.status(e.status || 500).json({ error: e.message }));
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  };
  const fail = (status, message) => Object.assign(new Error(message), { status });

  // ---------- meta / settings ----------
  app.get('/api/meta', wrap((req, res) => {
    const s = getSettings();
    res.json({ mode: config.mode, provider: config.provider, ai: !!config.ai?.enabled, tokens: TOKENS, public_url: publicUrl(s) });
  }));

  // AI writing help (subject ideas, whole emails, rewrites, HTML snippets)
  app.post('/api/ai', wrap(async (req, res) => {
    const { action, ...input } = req.body || {};
    res.json(await runAi(action, input));
  }));

  app.post('/api/email/verify', wrap(async (req, res) => {
    try {
      if (!config.verify) throw new Error('No email provider is configured');
      await config.verify();
      res.json({ ok: true });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  }));

  app.get('/api/settings', wrap((req, res) => res.json(getSettings())));
  app.put('/api/settings', wrap((req, res) => {
    setSettings(req.body || {});
    res.json(getSettings());
  }));

  // ---------- dashboard ----------
  function statsWhere(where, ...args) {
    const r = db.prepare(`SELECT COUNT(*) AS recipients,
        COALESCE(SUM(status IN ('sent','delivered_dev')),0) AS delivered,
        COALESCE(SUM(status = 'failed'),0) AS failed,
        COALESCE(SUM(opened_at IS NOT NULL),0) AS opens,
        COALESCE(SUM(clicked_at IS NOT NULL),0) AS clicks,
        COALESCE(SUM(unsubscribed_at IS NOT NULL),0) AS unsubs,
        COALESCE(SUM(open_count),0) AS total_opens,
        COALESCE(SUM(click_count),0) AS total_clicks
      FROM sends WHERE ${where} AND is_test = 0`).get(...args);
    const d = r.delivered || 0;
    return { ...r, open_rate: d ? r.opens / d : 0, click_rate: d ? r.clicks / d : 0, unsub_rate: d ? r.unsubs / d : 0 };
  }
  const campaignStats = (id) => statsWhere('campaign_id = ?', id);
  const automationStats = (id) => statsWhere('automation_id = ?', id);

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
      automations: {
        total: db.prepare('SELECT COUNT(*) AS n FROM automations').get().n,
        active: db.prepare("SELECT COUNT(*) AS n FROM automations WHERE status = 'active'").get().n,
        sent: db.prepare('SELECT COUNT(*) AS n FROM sends WHERE automation_id IS NOT NULL AND is_test = 0').get().n,
      },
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
    runAutomations();
    res.json(db.prepare('SELECT * FROM contacts WHERE id = ?').get(req.params.id));
  }));

  app.get('/api/contacts/:id/activity', wrap((req, res) => {
    res.json(
      db.prepare(`SELECT s.id, s.subject, s.status, s.created_at, s.opened_at, s.clicked_at, s.unsubscribed_at, s.automation_id,
          COALESCE(c.name, a.name) AS source
        FROM sends s LEFT JOIN campaigns c ON c.id = s.campaign_id LEFT JOIN automations a ON a.id = s.automation_id
        WHERE s.contact_id = ? AND s.is_test = 0 ORDER BY s.created_at DESC, s.rowid DESC LIMIT 50`).all(req.params.id)
    );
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
    db.transaction(() => {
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
    });
    runAutomations(); // a new service date or a new contact may trigger an automation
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
  const CAMPAIGN_FIELDS = ['name', 'segment_id', 'exclude_segment_id', 'from_name', 'from_email', 'reply_to', 'subject', 'preview_text', 'blocks', 'utm_enabled', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'ab_enabled', 'subject_b'];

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
    const cols = 'segment_id, exclude_segment_id, from_name, from_email, reply_to, subject, preview_text, blocks, utm_enabled, utm_source, utm_medium, utm_content, ab_enabled, subject_b';
    const r = db.prepare(`INSERT INTO campaigns (name, utm_campaign, ${cols}) SELECT ?, ?, ${cols} FROM campaigns WHERE id = ?`).run(name, slugify(name), c.id);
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
    res.json(await sendTest(c, to, req.body.contact_id, { campaign_id: c.id }));
  }));

  app.post('/api/campaigns/:id/send', wrap((req, res) => {
    const c = getCampaign(req.params.id);
    if (!c) throw fail(404, 'Campaign not found');
    if (['sending', 'sent'].includes(c.status)) throw fail(400, 'Already sent');
    validateForSend(c);
    res.json({ ok: true, queued: enqueueCampaign(c.id) });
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
      .prepare(`SELECT s.id, s.email, s.status, s.error, s.sent_at, s.variant, s.opened_at, s.open_count, s.clicked_at, s.click_count, s.unsubscribed_at, c.first_name, c.last_name
        FROM sends s LEFT JOIN contacts c ON c.id = s.contact_id WHERE s.campaign_id = ? AND s.is_test = 0 ORDER BY s.clicked_at IS NULL, s.opened_at IS NULL, s.email`)
      .all(c.id);
    const opensByHour = db
      .prepare("SELECT strftime('%Y-%m-%d %H:00', opened_at) AS hour, COUNT(*) AS n FROM sends WHERE campaign_id = ? AND is_test = 0 AND opened_at IS NOT NULL GROUP BY hour ORDER BY hour")
      .all(c.id);
    const variants = c.ab_enabled && c.subject_b?.trim()
      ? ['A', 'B'].map((v) => ({ variant: v, subject: v === 'A' ? c.subject : c.subject_b, ...statsWhere('campaign_id = ? AND variant = ?', c.id, v) }))
      : null;
    res.json({ campaign: c, stats: campaignStats(c.id), variants, links, recipients, opens_by_hour: opensByHour, segment: c.segment_id ? getSegment(c.segment_id) : null });
  }));

  // ---------- automations ----------
  const AUTOMATION_FIELDS = ['name', 'trigger_type', 'trigger_days', 'segment_id', 'from_name', 'from_email', 'reply_to', 'subject', 'preview_text', 'blocks', 'utm_enabled', 'utm_source', 'utm_medium', 'utm_campaign'];
  const fullName = (c) => [c.first_name, c.last_name].filter(Boolean).join(' ') || c.email;

  function automationOut(a, detail = false) {
    const contacts = db.prepare('SELECT * FROM contacts').all();
    const segment = a.segment_id ? getSegment(a.segment_id) : null;
    const sentKeys = automationSentKeys(a.id);
    const upcoming = upcomingContacts(a, contacts, segment, sentKeys);
    const out = { ...a, segment: segment?.name ?? null, stats: automationStats(a.id), upcoming_count: upcoming.length };
    if (!detail) return out;
    return {
      ...out,
      upcoming: upcoming.slice(0, 12).map((x) => ({ id: x.contact.id, name: fullName(x.contact), service_type: x.contact.service_type, date: ymd(x.at) })),
      catch_up: { d0: catchUpCount(a, contacts, segment, sentKeys, 0), d30: catchUpCount(a, contacts, segment, sentKeys, 30) },
      links: db.prepare('SELECT url, COUNT(*) AS clicks, COUNT(DISTINCT send_id) AS unique_clicks FROM clicks WHERE automation_id = ? GROUP BY url ORDER BY clicks DESC').all(a.id),
      recent: db
        .prepare(`SELECT s.id, s.email, s.subject, s.status, s.created_at, s.opened_at, s.clicked_at, c.first_name, c.last_name
          FROM sends s LEFT JOIN contacts c ON c.id = s.contact_id WHERE s.automation_id = ? AND s.is_test = 0 ORDER BY s.created_at DESC, s.rowid DESC LIMIT 25`)
        .all(a.id),
    };
  }

  app.get('/api/automations', wrap((req, res) => {
    res.json(db.prepare('SELECT id FROM automations ORDER BY id').all().map(({ id }) => automationOut(getAutomation(id))));
  }));

  app.post('/api/automations', wrap((req, res) => {
    const s = getSettings();
    const b = req.body || {};
    const name = b.name || 'New automation';
    const r = db
      .prepare(`INSERT INTO automations (name, trigger_type, trigger_days, segment_id, from_name, from_email, reply_to, subject, preview_text, blocks, utm_source, utm_medium, utm_campaign)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(name, b.trigger_type || 'after_service', Number(b.trigger_days) || 0, p(b.segment_id ?? null), s.default_from_name || s.company_name, s.default_from_email, s.default_reply_to,
        b.subject || '', b.preview_text || '', JSON.stringify(b.blocks || []), 'automation', 'email', slugify(name));
    res.json(automationOut(getAutomation(r.lastInsertRowid), true));
  }));

  app.get('/api/automations/:id', wrap((req, res) => {
    const a = getAutomation(req.params.id);
    if (!a) throw fail(404, 'Automation not found');
    res.json(automationOut(a, true));
  }));

  app.put('/api/automations/:id', wrap((req, res) => {
    const a = getAutomation(req.params.id);
    if (!a) throw fail(404, 'Automation not found');
    const sets = [], vals = [];
    for (const f of AUTOMATION_FIELDS) {
      if (!(f in req.body)) continue;
      sets.push(`${f} = ?`);
      const v = req.body[f];
      vals.push(f === 'blocks' ? JSON.stringify(v || []) : f === 'trigger_days' ? Math.max(0, Number(v) || 0) : p(v === '' && f.endsWith('_id') ? null : v));
    }
    if (sets.length) db.prepare(`UPDATE automations SET ${sets.join(', ')}, updated_at = datetime('now') WHERE id = ?`).run(...vals, a.id);
    res.json(automationOut(getAutomation(a.id), true));
  }));

  app.delete('/api/automations/:id', wrap((req, res) => {
    db.prepare('DELETE FROM automations WHERE id = ?').run(req.params.id);
    db.prepare('DELETE FROM sends WHERE automation_id = ?').run(req.params.id);
    db.prepare('DELETE FROM clicks WHERE automation_id = ?').run(req.params.id);
    res.json({ ok: true });
  }));

  app.post('/api/automations/:id/activate', wrap(async (req, res) => {
    const a = getAutomation(req.params.id);
    if (!a) throw fail(404, 'Automation not found');
    const problems = [];
    if (!a.subject?.trim()) problems.push('Add a subject line');
    if (!a.from_email?.trim()) problems.push('Add a from email');
    if (!a.blocks.length) problems.push('Design the email content');
    if (problems.length) throw fail(400, problems.join(' · '));
    const catchUp = Math.max(0, Math.min(Number(req.body.catch_up_days) || 0, 365));
    db.prepare("UPDATE automations SET status = 'active', activated_at = ?, catch_up_days = ? WHERE id = ?").run(new Date().toISOString(), catchUp, a.id);
    runAutomations();
    await config.flush?.(); // local dev delivers right away so the numbers show immediately
    res.json(automationOut(getAutomation(a.id), true));
  }));

  app.post('/api/automations/:id/pause', wrap((req, res) => {
    db.prepare("UPDATE automations SET status = 'paused' WHERE id = ?").run(req.params.id);
    res.json(automationOut(getAutomation(req.params.id), true));
  }));

  app.post('/api/automations/:id/test', wrap(async (req, res) => {
    const to = String(req.body.to || '').trim();
    if (!to) throw fail(400, 'Enter an email address');
    const a = getAutomation(req.params.id);
    if (!a) throw fail(404, 'Automation not found');
    res.json(await sendTest(a, to, req.body.contact_id, { automation_id: a.id }));
  }));

  // ---------- outbox ----------
  app.get('/api/sends', wrap((req, res) => {
    res.json(
      db.prepare(`SELECT s.id, s.email, s.subject, s.status, s.error, s.is_test, s.created_at, s.opened_at, s.clicked_at, s.campaign_id, s.automation_id, COALESCE(c.name, a.name) AS campaign
        FROM sends s LEFT JOIN campaigns c ON c.id = s.campaign_id LEFT JOIN automations a ON a.id = s.automation_id ORDER BY s.created_at DESC, s.rowid DESC LIMIT 300`).all()
    );
  }));
  app.get('/api/sends/:id', wrap((req, res) => {
    const s = db.prepare('SELECT * FROM sends WHERE id = ?').get(req.params.id);
    if (!s) throw fail(404, 'Not found');
    res.json({ id: s.id, email: s.email, subject: s.subject, status: s.status, error: s.error, html: s.html || renderStored(s) });
  }));
  app.get('/api/sends/:id/html', wrap((req, res) => {
    const s = db.prepare('SELECT * FROM sends WHERE id = ?').get(req.params.id);
    if (!s) throw fail(404, 'Not found');
    res.type('html').send(s.html || renderStored(s));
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
    const send = db.prepare('SELECT id, campaign_id, automation_id, is_test FROM sends WHERE id = ?').get(req.params.id);
    if (send) {
      if (!send.is_test) db.prepare('INSERT INTO clicks (send_id, campaign_id, automation_id, url) VALUES (?,?,?,?)').run(send.id, send.campaign_id, send.automation_id, u);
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

  app.post('/u/:id', (req, res) => {
    const s = getSettings();
    const send = db.prepare('SELECT * FROM sends WHERE id = ?').get(req.params.id);
    if (send) {
      db.prepare("UPDATE sends SET unsubscribed_at = COALESCE(unsubscribed_at, datetime('now')) WHERE id = ?").run(send.id);
      if (send.contact_id && !send.is_test) db.prepare('UPDATE contacts SET unsubscribed = 1 WHERE id = ?').run(send.contact_id);
    }
    res.send(page('Unsubscribed', `<h2>You're unsubscribed</h2><p>You won't receive marketing emails from ${esc(s.company_name)} anymore. You'll still get appointment confirmations and invoices.</p>`, s.brand_color));
  });
}
