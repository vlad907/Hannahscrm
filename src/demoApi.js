// In-browser backend used for the static GitHub Pages demo (VITE_DEMO=1).
// Mirrors server/index.js routes; data lives in localStorage; delivery and
// engagement (opens/clicks) are simulated because there is no server.

import { contactVars, merge, slugify, TOKENS } from '../shared/personalize.js';
import { matchesSegment, CONTACT_FIELDS } from '../shared/segments.js';
import { renderEmail, utmFor } from '../shared/render.js';
import { SEED_SETTINGS, seedContacts, SEED_SEGMENTS, seedCampaign } from '../shared/seedData.js';
import { dueContacts, upcomingContacts, catchUpCount, ymd } from '../shared/automations.js';

const KEY = 'hannah-engage-demo-v2';
const DEFAULT_SETTINGS = {
  company_name: 'Your Company', company_phone: '', company_address: '', website_url: '', booking_url: '', review_url: '',
  logo_url: '', brand_color: '#0f766e', default_from_name: '', default_from_email: '', default_reply_to: '', public_url: '',
};
const now = () => new Date().toISOString();
const clone = (x) => JSON.parse(JSON.stringify(x));

function fresh() {
  const t = now();
  const db = { seq: 0, settings: { ...DEFAULT_SETTINGS, ...SEED_SETTINGS }, contacts: [], segments: [], campaigns: [], automations: [], sends: [], clicks: [] };
  const id = () => ++db.seq;
  db.contacts = seedContacts().map((c) => ({ id: id(), ...c, unsubscribed: 0, created_at: t }));
  db.segments = SEED_SEGMENTS.map((s) => ({ id: id(), ...clone(s), created_at: t }));
  db.campaigns = [newCampaignRow(db, { ...seedCampaign(), segment_id: db.segments[0].id })];
  return db;
}

function newCampaignRow(db, b) {
  const s = db.settings;
  const name = b.name || 'Untitled campaign';
  return {
    id: ++db.seq, name, status: 'draft', segment_id: b.segment_id ?? null, exclude_segment_id: b.exclude_segment_id ?? null,
    from_name: b.from_name ?? (s.default_from_name || s.company_name), from_email: b.from_email ?? s.default_from_email, reply_to: b.reply_to ?? s.default_reply_to,
    subject: b.subject || '', preview_text: b.preview_text || '', blocks: b.blocks || [],
    utm_enabled: b.utm_enabled ?? true, utm_source: b.utm_source ?? 'newsletter', utm_medium: b.utm_medium ?? 'email', utm_campaign: b.utm_campaign ?? slugify(name), utm_content: b.utm_content ?? '',
    ab_enabled: !!b.ab_enabled, subject_b: b.subject_b || '',
    recipient_count: 0, scheduled_at: null, sent_at: null, created_at: now(), updated_at: now(),
  };
}

let db;
function load() {
  if (db) return db;
  try { db = JSON.parse(localStorage.getItem(KEY)); } catch { db = null; }
  if (!db) { db = fresh(); save(); }
  db.automations ||= [];
  return db;
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* storage full or blocked: keep in memory */ }
}
export function resetDemo() {
  db = fresh();
  save();
}

const fail = (status, message) => Object.assign(new Error(message), { status });
const byId = (list, id) => list.find((x) => x.id === Number(id));
const subscribed = () => load().contacts.filter((c) => !c.unsubscribed && c.email);

function audience({ segment_id, exclude_segment_id }) {
  let list = subscribed();
  const seg = segment_id && byId(db.segments, segment_id);
  if (seg) list = list.filter((c) => matchesSegment(c, seg));
  const ex = exclude_segment_id && byId(db.segments, exclude_segment_id);
  if (ex) list = list.filter((c) => !matchesSegment(c, ex));
  return list;
}

function statsOf(s) {
  const delivered = s.filter((x) => ['sent', 'delivered_dev'].includes(x.status)).length;
  const r = {
    recipients: s.length, delivered, failed: s.filter((x) => x.status === 'failed').length,
    opens: s.filter((x) => x.opened_at).length, clicks: s.filter((x) => x.clicked_at).length, unsubs: s.filter((x) => x.unsubscribed_at).length,
    total_opens: s.reduce((a, x) => a + x.open_count, 0), total_clicks: s.reduce((a, x) => a + x.click_count, 0),
  };
  return { ...r, open_rate: delivered ? r.opens / delivered : 0, click_rate: delivered ? r.clicks / delivered : 0, unsub_rate: delivered ? r.unsubs / delivered : 0 };
}

const stats = (id) => statsOf(db.sends.filter((x) => x.campaign_id === Number(id) && !x.is_test));
const autoStats = (id) => statsOf(db.sends.filter((x) => x.automation_id === Number(id) && !x.is_test));

function render(c, contact, extra = {}) {
  const vars = contactVars(contact || {}, db.settings);
  return {
    subject: merge(c.subject, vars),
    preview_text: merge(c.preview_text, vars),
    html: renderEmail({ blocks: c.blocks || [], settings: db.settings, vars, previewText: c.preview_text, utm: utmFor({ ...c, utm_enabled: !!c.utm_enabled }), track: false, ...extra }),
  };
}

const sendId = () => Math.random().toString(36).slice(2, 12);

// Links in an email (after UTM tagging), used to simulate clicks
function linksIn(html) {
  return [...html.matchAll(/href="(https?:\/\/[^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&')).filter((u) => !u.includes('/u/'));
}

// Create one delivered email with simulated engagement. meta: { campaign_id, automation_id, trigger_key, variant, subject, utmContent }
function makeSend(source, contact, meta = {}) {
  const src = { ...source, subject: meta.subject ?? source.subject, utm_content: source.utm_content || meta.utmContent || '' };
  const msg = render(src, contact);
  const t0 = Date.now();
  const s = {
    id: sendId(), campaign_id: meta.campaign_id ?? null, automation_id: meta.automation_id ?? null, trigger_key: meta.trigger_key ?? null, variant: meta.variant ?? null,
    contact_id: contact.id, email: contact.email, subject: msg.subject, html: msg.html,
    status: 'delivered_dev', error: null, is_test: 0, created_at: now(), sent_at: now(),
    opened_at: null, open_count: 0, clicked_at: null, click_count: 0, unsubscribed_at: null,
  };
  if (Math.random() < 0.48) {
    s.opened_at = new Date(t0 + Math.random() * 3 * 3600000).toISOString();
    s.open_count = 1 + Math.floor(Math.random() * 3);
    const links = linksIn(msg.html);
    if (links.length && Math.random() < 0.3) {
      const url = links[Math.floor(Math.random() * links.length)];
      s.clicked_at = s.opened_at;
      s.click_count = 1;
      db.clicks.push({ id: ++db.seq, send_id: s.id, campaign_id: s.campaign_id, automation_id: s.automation_id, url, at: s.clicked_at });
    }
  }
  db.sends.push(s);
}

function sendCampaign(c) {
  const ab = c.ab_enabled && !!c.subject_b?.trim();
  let list = audience(c);
  if (ab) list = list.map((x) => [Math.random(), x]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
  c.status = 'sent';
  c.sent_at = now();
  c.scheduled_at = null;
  c.recipient_count = list.length;
  list.forEach((contact, i) => {
    const variant = ab ? (i % 2 === 0 ? 'A' : 'B') : null;
    makeSend(c, contact, { campaign_id: c.id, variant, subject: variant === 'B' ? c.subject_b : c.subject, utmContent: variant ? `subject_${variant.toLowerCase()}` : null });
  });
  save();
}

const sentKeys = (id) => new Set(db.sends.filter((s) => s.automation_id === id && !s.is_test).map((s) => `${s.contact_id}|${s.trigger_key}`));
const segmentOf = (a) => (a.segment_id && byId(db.segments, a.segment_id)) || null;

function runAutomations() {
  for (const a of db.automations.filter((x) => x.status === 'active')) {
    if (!a.subject?.trim() || !a.from_email || !a.blocks.length) continue;
    for (const due of dueContacts(a, db.contacts, segmentOf(a), sentKeys(a.id))) makeSend(a, due.contact, { automation_id: a.id, trigger_key: due.key });
  }
  save();
}

const fullName = (c) => [c.first_name, c.last_name].filter(Boolean).join(' ') || c.email;

function automationOut(a, detail = false) {
  const segment = segmentOf(a);
  const keys = sentKeys(a.id);
  const upcoming = upcomingContacts(a, db.contacts, segment, keys);
  const out = { ...a, segment: segment?.name ?? null, stats: autoStats(a.id), upcoming_count: upcoming.length };
  if (!detail) return out;
  const clicks = db.clicks.filter((k) => k.automation_id === a.id);
  return {
    ...out,
    upcoming: upcoming.slice(0, 12).map((x) => ({ id: x.contact.id, name: fullName(x.contact), service_type: x.contact.service_type, date: ymd(x.at) })),
    catch_up: { d0: catchUpCount(a, db.contacts, segment, keys, 0), d30: catchUpCount(a, db.contacts, segment, keys, 30) },
    links: linkCounts(clicks),
    recent: db.sends.filter((s) => s.automation_id === a.id && !s.is_test).reverse().slice(0, 25).map((s) => {
      const ct = byId(db.contacts, s.contact_id) || {};
      return { ...s, html: undefined, first_name: ct.first_name, last_name: ct.last_name };
    }),
  };
}

function linkCounts(clicks) {
  return Object.values(clicks.reduce((m, k) => {
    (m[k.url] ||= { url: k.url, clicks: 0, ids: new Set() }).clicks++;
    m[k.url].ids.add(k.send_id);
    return m;
  }, {})).map((l) => ({ url: l.url, clicks: l.clicks, unique_clicks: l.ids.size })).sort((x, y) => y.clicks - x.clicks);
}

// fire scheduled campaigns and due automations while the page is open
setInterval(() => {
  if (!db) return;
  db.campaigns.filter((c) => c.status === 'scheduled' && c.scheduled_at <= now()).forEach(sendCampaign);
  runAutomations();
}, 15000);

function cleanContact(body) {
  const out = {};
  for (const { key } of CONTACT_FIELDS) if (key in body) out[key] = body[key] == null ? '' : String(body[key]).trim();
  if ('unsubscribed' in body) out.unsubscribed = body.unsubscribed ? 1 : 0;
  return out;
}
const segOut = (s) => ({ ...s, count: subscribed().filter((c) => matchesSegment(c, s)).length });
const mergeTags = (...lists) => [...new Set(lists.flatMap((l) => String(l || '').split(',')).map((t) => t.trim()).filter(Boolean))].join(', ');

const routes = [
  ['GET', /^\/meta$/, () => ({ mode: 'demo', tokens: TOKENS, public_url: location.origin })],
  ['GET', /^\/settings$/, () => db.settings],
  ['PUT', /^\/settings$/, (_, b) => {
    for (const k of Object.keys(DEFAULT_SETTINGS)) if (k in b) db.settings[k] = String(b[k] ?? '');
    return db.settings;
  }],

  ['GET', /^\/dashboard$/, () => {
    const sent = db.campaigns.filter((c) => ['sent', 'sending'].includes(c.status));
    const st = sent.map((c) => stats(c.id)).filter((s) => s.delivered);
    const avg = (k) => (st.length ? st.reduce((a, s) => a + s[k], 0) / st.length : 0);
    const due = { match: 'all', rules: [{ field: 'last_service_date', op: 'older_than_days', value: 180 }] };
    return {
      contacts: { total: db.contacts.length, subscribed: subscribed().length },
      campaigns_sent: sent.length,
      emails_sent: db.sends.filter((s) => !s.is_test).length,
      avg_open_rate: avg('open_rate'),
      avg_click_rate: avg('click_rate'),
      due_count: subscribed().filter((c) => matchesSegment(c, due)).length,
      due_segment_id: db.segments.find((s) => s.name === 'Due for maintenance')?.id ?? null,
      automations: { total: db.automations.length, active: db.automations.filter((a) => a.status === 'active').length, sent: db.sends.filter((s) => s.automation_id && !s.is_test).length },
      recent: [...db.campaigns].sort((a, b) => (b.sent_at || b.updated_at).localeCompare(a.sent_at || a.updated_at)).slice(0, 6).map((c) => ({ ...c, stats: stats(c.id) })),
    };
  }],

  ['GET', /^\/contacts$/, (q) => {
    const term = (q.get('q') || '').toLowerCase().trim();
    const status = q.get('status');
    let rows = [...db.contacts].reverse();
    if (term) rows = rows.filter((c) => [c.first_name, c.last_name, c.email, c.phone, c.city, c.tags, c.service_type].join(' ').toLowerCase().includes(term));
    if (status === 'subscribed') rows = rows.filter((c) => !c.unsubscribed);
    if (status === 'unsubscribed') rows = rows.filter((c) => c.unsubscribed);
    const limit = Math.min(Number(q.get('limit')) || 50, 1000);
    const offset = Number(q.get('offset')) || 0;
    return { rows: rows.slice(offset, offset + limit), total: rows.length };
  }],
  ['POST', /^\/contacts$/, (_, b) => {
    const c = cleanContact(b);
    if (!c.email) throw fail(400, 'Email is required');
    if (db.contacts.some((x) => x.email.toLowerCase() === c.email.toLowerCase())) throw fail(400, 'A contact with that email already exists');
    const row = { id: ++db.seq, tags: '', unsubscribed: 0, created_at: now(), ...c };
    db.contacts.push(row);
    return row;
  }],
  ['POST', /^\/contacts\/import$/, (_, b) => {
    let created = 0, updated = 0, skipped = 0;
    for (const raw of b.rows || []) {
      const c = cleanContact(raw);
      if (!c.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.email)) { skipped++; continue; }
      if (b.tag) c.tags = mergeTags(c.tags, b.tag);
      const ex = db.contacts.find((x) => x.email.toLowerCase() === c.email.toLowerCase());
      if (ex) {
        for (const [k, v] of Object.entries(c)) if (v !== '' && k !== 'email') ex[k] = k === 'tags' ? mergeTags(ex.tags, v) : v;
        updated++;
      } else {
        db.contacts.push({ id: ++db.seq, tags: '', unsubscribed: 0, created_at: now(), ...c });
        created++;
      }
    }
    return { created, updated, skipped };
  }],
  ['GET', /^\/contacts\/(\d+)\/activity$/, (_, __, [id]) =>
    db.sends.filter((s) => s.contact_id === Number(id) && !s.is_test).reverse().slice(0, 50).map((s) => ({
      ...s, html: undefined, source: (byId(db.campaigns, s.campaign_id) || byId(db.automations, s.automation_id))?.name,
    }))],
  ['PUT', /^\/contacts\/(\d+)$/, (_, b, [id]) => Object.assign(byId(db.contacts, id), cleanContact(b))],
  ['DELETE', /^\/contacts\/(\d+)$/, (_, __, [id]) => { db.contacts = db.contacts.filter((c) => c.id !== Number(id)); return { ok: true }; }],

  ['GET', /^\/segments$/, () => db.segments.map(segOut)],
  ['POST', /^\/segments\/preview$/, (_, b) => {
    const all = subscribed();
    const hits = all.filter((c) => matchesSegment(c, { match: b.match || 'all', rules: b.rules || [] }));
    return { count: hits.length, total: all.length, sample: hits.slice(0, 8) };
  }],
  ['POST', /^\/segments$/, (_, b) => {
    const s = { id: ++db.seq, name: b.name || 'New segment', description: b.description || '', match: b.match || 'all', rules: b.rules || [], created_at: now() };
    db.segments.push(s);
    return segOut(s);
  }],
  ['PUT', /^\/segments\/(\d+)$/, (_, b, [id]) => {
    const s = byId(db.segments, id);
    Object.assign(s, { name: b.name, description: b.description || '', match: b.match || 'all', rules: b.rules || [] });
    return segOut(s);
  }],
  ['DELETE', /^\/segments\/(\d+)$/, (_, __, [id]) => {
    db.segments = db.segments.filter((s) => s.id !== Number(id));
    for (const c of db.campaigns) {
      if (c.segment_id === Number(id)) c.segment_id = null;
      if (c.exclude_segment_id === Number(id)) c.exclude_segment_id = null;
    }
    return { ok: true };
  }],

  ['GET', /^\/campaigns$/, () => [...db.campaigns].reverse().map((c) => ({ ...c, segment: byId(db.segments, c.segment_id)?.name || null, stats: stats(c.id) }))],
  ['POST', /^\/campaigns$/, (_, b) => {
    const c = newCampaignRow(db, b);
    db.campaigns.push(c);
    return c;
  }],
  ['GET', /^\/campaigns\/(\d+)$/, (_, __, [id]) => {
    const c = byId(db.campaigns, id);
    if (!c) throw fail(404, 'Campaign not found');
    return c;
  }],
  ['PUT', /^\/campaigns\/(\d+)$/, (_, b, [id]) => {
    const c = byId(db.campaigns, id);
    if (!c) throw fail(404, 'Campaign not found');
    if (['sending', 'sent'].includes(c.status)) throw fail(400, 'This campaign was already sent and can no longer be edited');
    for (const f of ['name', 'segment_id', 'exclude_segment_id', 'from_name', 'from_email', 'reply_to', 'subject', 'preview_text', 'blocks', 'utm_enabled', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'ab_enabled', 'subject_b']) {
      if (f in b) c[f] = f.endsWith('_id') && b[f] === '' ? null : b[f];
    }
    c.updated_at = now();
    return c;
  }],
  ['DELETE', /^\/campaigns\/(\d+)$/, (_, __, [id]) => {
    id = Number(id);
    db.campaigns = db.campaigns.filter((c) => c.id !== id);
    db.sends = db.sends.filter((s) => s.campaign_id !== id);
    db.clicks = db.clicks.filter((s) => s.campaign_id !== id);
    return { ok: true };
  }],
  ['POST', /^\/campaigns\/(\d+)\/duplicate$/, (_, __, [id]) => {
    const c = byId(db.campaigns, id);
    const name = `${c.name} (copy)`;
    const n = newCampaignRow(db, { ...clone(c), name, utm_campaign: slugify(name) });
    db.campaigns.push(n);
    return n;
  }],
  ['POST', /^\/audience$/, (_, b) => {
    const list = audience(b);
    return { count: list.length, sample: list.slice(0, 5).map((c) => ({ id: c.id, name: [c.first_name, c.last_name].filter(Boolean).join(' '), email: c.email })) };
  }],
  ['POST', /^\/preview$/, (_, b) => render(b, byId(db.contacts, b.contact_id) || db.contacts[0])],
  ['POST', /^\/campaigns\/(\d+)\/test$/, (_, b, [id]) => {
    const to = String(b.to || '').trim();
    if (!to) throw fail(400, 'Enter an email address');
    const c = byId(db.campaigns, id);
    const msg = render(c, byId(db.contacts, b.contact_id) || db.contacts[0]);
    db.sends.push({ id: sendId(), campaign_id: c.id, contact_id: b.contact_id ?? null, email: to, subject: `[TEST] ${msg.subject}`, html: msg.html, status: 'delivered_dev', is_test: 1, created_at: now(), open_count: 0, click_count: 0 });
    return { mode: 'dev' };
  }],
  ['POST', /^\/campaigns\/(\d+)\/(send|schedule)$/, (_, b, [id, action]) => {
    const c = byId(db.campaigns, id);
    if (['sending', 'sent'].includes(c.status)) throw fail(400, 'Already sent');
    const problems = [];
    if (!c.subject?.trim()) problems.push('Add a subject line');
    if (!c.from_email?.trim()) problems.push('Add a from email');
    if (!c.blocks?.length) problems.push('Design the email content');
    if (!audience(c).length) problems.push('Your audience has 0 contacts');
    if (problems.length) throw fail(400, problems.join(' · '));
    if (action === 'send') { sendCampaign(c); return { ok: true }; }
    const when = new Date(b.scheduled_at);
    if (isNaN(when) || when.getTime() < Date.now() - 60000) throw fail(400, 'Pick a time in the future');
    c.status = 'scheduled';
    c.scheduled_at = when.toISOString();
    return c;
  }],
  ['POST', /^\/campaigns\/(\d+)\/unschedule$/, (_, __, [id]) => {
    const c = byId(db.campaigns, id);
    if (c.status === 'scheduled') Object.assign(c, { status: 'draft', scheduled_at: null });
    return c;
  }],
  ['GET', /^\/campaigns\/(\d+)\/report$/, (_, __, [id]) => {
    const c = byId(db.campaigns, id);
    if (!c) throw fail(404, 'Campaign not found');
    const links = linkCounts(db.clicks.filter((k) => k.campaign_id === c.id));
    const variants = c.ab_enabled && c.subject_b?.trim()
      ? ['A', 'B'].map((v) => ({ variant: v, subject: v === 'A' ? c.subject : c.subject_b, ...statsOf(db.sends.filter((x) => x.campaign_id === c.id && x.variant === v && !x.is_test)) }))
      : null;
    const recipients = db.sends.filter((s) => s.campaign_id === c.id && !s.is_test).map((s) => {
      const ct = byId(db.contacts, s.contact_id) || {};
      return { ...s, html: undefined, first_name: ct.first_name, last_name: ct.last_name };
    }).sort((a, b) => !!b.clicked_at - !!a.clicked_at || !!b.opened_at - !!a.opened_at || a.email.localeCompare(b.email));
    return { campaign: c, stats: stats(c.id), variants, links, recipients, opens_by_hour: [], segment: byId(db.segments, c.segment_id) || null };
  }],

  ['GET', /^\/automations$/, () => db.automations.map((a) => automationOut(a))],
  ['POST', /^\/automations$/, (_, b) => {
    const st = db.settings;
    const name = b.name || 'New automation';
    const a = {
      id: ++db.seq, name, status: 'paused', trigger_type: b.trigger_type || 'after_service', trigger_days: Number(b.trigger_days) || 0, segment_id: b.segment_id ?? null,
      from_name: st.default_from_name || st.company_name, from_email: st.default_from_email, reply_to: st.default_reply_to,
      subject: b.subject || '', preview_text: b.preview_text || '', blocks: b.blocks || [],
      utm_enabled: true, utm_source: 'automation', utm_medium: 'email', utm_campaign: slugify(name), utm_content: '',
      activated_at: null, catch_up_days: 0, created_at: now(), updated_at: now(),
    };
    db.automations.push(a);
    return automationOut(a, true);
  }],
  ['GET', /^\/automations\/(\d+)$/, (_, __, [id]) => {
    const a = byId(db.automations, id);
    if (!a) throw fail(404, 'Automation not found');
    return automationOut(a, true);
  }],
  ['PUT', /^\/automations\/(\d+)$/, (_, b, [id]) => {
    const a = byId(db.automations, id);
    if (!a) throw fail(404, 'Automation not found');
    for (const f of ['name', 'trigger_type', 'trigger_days', 'segment_id', 'from_name', 'from_email', 'reply_to', 'subject', 'preview_text', 'blocks', 'utm_enabled', 'utm_source', 'utm_medium', 'utm_campaign']) {
      if (f in b) a[f] = f === 'trigger_days' ? Math.max(0, Number(b[f]) || 0) : f.endsWith('_id') && b[f] === '' ? null : b[f];
    }
    a.updated_at = now();
    return automationOut(a, true);
  }],
  ['DELETE', /^\/automations\/(\d+)$/, (_, __, [id]) => {
    id = Number(id);
    db.automations = db.automations.filter((a) => a.id !== id);
    db.sends = db.sends.filter((s) => s.automation_id !== id);
    db.clicks = db.clicks.filter((s) => s.automation_id !== id);
    return { ok: true };
  }],
  ['POST', /^\/automations\/(\d+)\/activate$/, (_, b, [id]) => {
    const a = byId(db.automations, id);
    const problems = [];
    if (!a.subject?.trim()) problems.push('Add a subject line');
    if (!a.from_email?.trim()) problems.push('Add a from email');
    if (!a.blocks.length) problems.push('Design the email content');
    if (problems.length) throw fail(400, problems.join(' · '));
    Object.assign(a, { status: 'active', activated_at: now(), catch_up_days: Math.max(0, Math.min(Number(b.catch_up_days) || 0, 365)) });
    runAutomations();
    return automationOut(a, true);
  }],
  ['POST', /^\/automations\/(\d+)\/pause$/, (_, __, [id]) => {
    const a = byId(db.automations, id);
    a.status = 'paused';
    return automationOut(a, true);
  }],
  ['POST', /^\/automations\/(\d+)\/test$/, (_, b, [id]) => {
    const to = String(b.to || '').trim();
    if (!to) throw fail(400, 'Enter an email address');
    const a = byId(db.automations, id);
    const msg = render(a, byId(db.contacts, b.contact_id) || db.contacts[0]);
    db.sends.push({ id: sendId(), campaign_id: null, automation_id: a.id, contact_id: b.contact_id ?? null, email: to, subject: `[TEST] ${msg.subject}`, html: msg.html, status: 'delivered_dev', is_test: 1, created_at: now(), open_count: 0, click_count: 0 });
    return { mode: 'dev' };
  }],

  ['POST', /^\/ai$/, () => { throw fail(400, 'AI writing needs the hosted app with a Claude API key. It is switched off in this demo.'); }],

  ['GET', /^\/sends$/, () => [...db.sends].reverse().slice(0, 300).map((s) => ({ ...s, html: undefined, campaign: (byId(db.campaigns, s.campaign_id) || byId(db.automations, s.automation_id))?.name }))],
  ['GET', /^\/sends\/([\w-]+)$/, (_, __, [id]) => {
    const s = db.sends.find((x) => x.id === id);
    if (!s) throw fail(404, 'Not found');
    return s;
  }],
];

export async function demoApi(path, opts = {}) {
  load();
  const method = opts.method || (opts.body ? 'POST' : 'GET');
  const [p, qs] = path.split('?');
  const q = new URLSearchParams(qs || '');
  for (const [m, re, fn] of routes) {
    if (m !== method) continue;
    const match = p.match(re);
    if (!match) continue;
    const result = fn(q, opts.body ? clone(opts.body) : {}, match.slice(1));
    if (method !== 'GET') save();
    return clone(result);
  }
  throw fail(404, `No demo route for ${method} ${path}`);
}
