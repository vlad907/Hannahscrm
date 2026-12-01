// Sending is a queue: emails are first recorded as `queued`, then delivered in batches by
// processQueue(). That keeps big sends from blocking anything, survives restarts, and fits
// hosts that cap how much one run may do (Cloudflare Workers).

import crypto from 'node:crypto';
import { db, getCampaign, getSegment, getAutomation, getSettings, publicUrl } from './db.js';
import { config } from './config.js';
import { renderEmail, utmFor, htmlToText, signUrl } from './render.js';
import { contactVars, merge } from '../shared/personalize.js';
import { matchesSegment } from '../shared/segments.js';
import { dueContacts } from '../shared/automations.js';

export const transportMode = () => config.mode;
const newId = () => crypto.randomBytes(9).toString('base64url');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function resolveAudience({ segment_id, exclude_segment_id }) {
  let contacts = db
    .prepare("SELECT * FROM contacts WHERE unsubscribed = 0 AND email IS NOT NULL AND email <> '' ORDER BY id")
    .all();
  if (segment_id) {
    const seg = getSegment(segment_id);
    if (seg) contacts = contacts.filter((c) => matchesSegment(c, seg));
  }
  if (exclude_segment_id) {
    const ex = getSegment(exclude_segment_id);
    if (ex) contacts = contacts.filter((c) => !matchesSegment(c, ex));
  }
  return contacts;
}

// Build the personalized email for one recipient. `source` is a campaign or an automation.
function compose(source, contact, settings, sendId, variant) {
  const vars = contactVars(contact, settings);
  const base = publicUrl(settings);
  const utm = utmFor(source);
  if (utm && variant && !utm.utm_content) utm.utm_content = `subject_${variant.toLowerCase()}`;
  return {
    subject: merge(variant === 'B' ? source.subject_b : source.subject, vars),
    html: renderEmail({
      blocks: source.blocks,
      settings,
      vars,
      previewText: source.preview_text,
      utm,
      track: true,
      sendId,
      publicUrl: base,
      sign: (u) => signUrl(u, settings.tracking_secret),
    }),
    unsubUrl: `${base}/u/${sendId}`,
  };
}

async function deliver(source, to, msg, isTest) {
  if (!config.deliver) return 'delivered_dev'; // dev mode: kept in the Outbox only
  await config.deliver({
    from: { name: source.from_name || '', address: source.from_email },
    replyTo: source.reply_to || null,
    to,
    subject: msg.subject,
    html: msg.html,
    text: htmlToText(msg.html),
    unsubUrl: isTest ? null : msg.unsubUrl,
  });
  return 'sent';
}

const sourceOf = (send) => (send.campaign_id ? getCampaign(send.campaign_id) : send.automation_id ? getAutomation(send.automation_id) : null);

// Re-create an email that was sent without storing its HTML
export function renderStored(send) {
  const source = sourceOf(send);
  const contact = send.contact_id && db.prepare('SELECT * FROM contacts WHERE id = ?').get(send.contact_id);
  if (!source || !contact) return '<p style="font-family:sans-serif;padding:24px;color:#64748b">This email can no longer be shown because its campaign or contact was deleted.</p>';
  return compose(source, contact, getSettings({ includeSecret: true }), send.id, send.variant).html;
}

// Tests are sent immediately, not queued. meta: { campaign_id } or { automation_id }
export async function sendTest(source, to, contactId, meta = {}) {
  const settings = getSettings({ includeSecret: true });
  const contact =
    (contactId && db.prepare('SELECT * FROM contacts WHERE id = ?').get(contactId)) ||
    db.prepare('SELECT * FROM contacts ORDER BY id LIMIT 1').get() ||
    {};
  const sendId = newId();
  const msg = compose(source, contact, settings, sendId, null);
  msg.subject = `[TEST] ${msg.subject}`;
  db.prepare('INSERT INTO sends (id, campaign_id, automation_id, contact_id, email, subject, html, status, is_test) VALUES (?,?,?,?,?,?,?,?,1)').run(
    sendId, meta.campaign_id ?? null, meta.automation_id ?? null, contact.id ?? null, to, msg.subject, msg.html, 'sending'
  );
  try {
    const status = await deliver(source, to, msg, true);
    db.prepare("UPDATE sends SET status = ?, sent_at = datetime('now') WHERE id = ?").run(status, sendId);
    return { mode: config.mode, send_id: sendId };
  } catch (e) {
    db.prepare('UPDATE sends SET status = ?, error = ? WHERE id = ?').run('failed', e.message, sendId);
    throw e;
  }
}

function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const queueInsert = () =>
  db.prepare('INSERT INTO sends (id, campaign_id, automation_id, trigger_key, variant, contact_id, email, status) VALUES (?,?,?,?,?,?,?,?)');

// Queue one email per recipient and mark the campaign as sending
export function enqueueCampaign(campaignId) {
  const campaign = getCampaign(campaignId);
  if (!campaign || ['sending', 'sent'].includes(campaign.status)) return 0;
  const ab = campaign.ab_enabled && !!campaign.subject_b?.trim();
  const recipients = ab ? shuffle(resolveAudience(campaign)) : resolveAudience(campaign);
  db.transaction(() => {
    db.prepare("UPDATE campaigns SET status = 'sending', scheduled_at = NULL, sent_at = datetime('now'), recipient_count = ? WHERE id = ?").run(recipients.length, campaignId);
    const insert = queueInsert();
    recipients.forEach((contact, i) => {
      // A/B test: alternate the shuffled list so each subject gets half the audience
      const variant = ab ? (i % 2 === 0 ? 'A' : 'B') : null;
      insert.run(newId(), campaignId, null, null, variant, contact.id, contact.email, 'queued');
    });
  });
  if (!recipients.length) db.prepare("UPDATE campaigns SET status = 'sent' WHERE id = ?").run(campaignId);
  config.kick();
  return recipients.length;
}

export function enqueueDueCampaigns() {
  const due = db.prepare("SELECT id FROM campaigns WHERE status = 'scheduled' AND scheduled_at <= ?").all(new Date().toISOString());
  for (const { id } of due) enqueueCampaign(id);
  return due.length;
}

// Every send (queued or delivered) counts, so a contact is never queued twice for the same event
export function automationSentKeys(id) {
  return new Set(
    db.prepare('SELECT contact_id, trigger_key FROM sends WHERE automation_id = ? AND is_test = 0').all(id).map((r) => `${r.contact_id}|${r.trigger_key}`)
  );
}

// Queue every automation email that is due. Safe to call often: each contact gets
// one email per automation per trigger event (tracked by sends.trigger_key).
export function runAutomations() {
  const contacts = db.prepare('SELECT * FROM contacts').all();
  const active = db.prepare("SELECT id FROM automations WHERE status = 'active'").all();
  let queued = 0;
  for (const { id } of active) {
    const a = getAutomation(id);
    if (!a.subject?.trim() || !a.from_email || !a.blocks.length) continue;
    const segment = a.segment_id ? getSegment(a.segment_id) : null;
    const insert = queueInsert();
    for (const due of dueContacts(a, contacts, segment, automationSentKeys(id))) {
      insert.run(newId(), null, id, due.key, null, due.contact.id, due.contact.email, 'queued');
      queued++;
    }
  }
  if (queued) config.kick();
  return queued;
}

let processing = false;

// Deliver up to `limit` queued emails. Returns { remaining, retryInMs }.
export async function processQueue(limit = config.batchSize) {
  const pending = () => db.prepare("SELECT COUNT(*) AS n FROM sends WHERE status = 'queued'").get().n;
  if (processing) return { remaining: pending(), retryInMs: null };
  processing = true;
  let retryInMs = null;
  try {
    // An email left mid-delivery by a crash is not retried: a duplicate marketing email is worse than a missed one.
    db.prepare("UPDATE sends SET status = 'failed', error = 'Interrupted before delivery was confirmed' WHERE status = 'sending' AND is_test = 0").run();

    const rows = db.prepare("SELECT * FROM sends WHERE status = 'queued' ORDER BY rowid LIMIT ?").all(limit);
    if (rows.length) {
      const settings = getSettings({ includeSecret: true });
      const sources = new Map();
      const done = db.prepare("UPDATE sends SET status = ?, error = ?, html = ?, sent_at = datetime('now') WHERE id = ?");
      for (const [i, row] of rows.entries()) {
        const key = row.campaign_id ? `c${row.campaign_id}` : `a${row.automation_id}`;
        if (!sources.has(key)) sources.set(key, sourceOf(row));
        const source = sources.get(key);
        const contact = db.prepare('SELECT * FROM contacts WHERE id = ?').get(row.contact_id);
        if (!source || !contact) { done.run('failed', 'Campaign or contact was deleted before sending', null, row.id); continue; }
        if (contact.unsubscribed) { done.run('failed', 'Unsubscribed before sending', null, row.id); continue; }

        const msg = compose(source, contact, settings, row.id, row.variant);
        db.prepare("UPDATE sends SET status = 'sending', subject = ?, attempts = attempts + 1 WHERE id = ?").run(msg.subject, row.id);
        try {
          const status = await deliver(source, contact.email, msg, false);
          done.run(status, null, config.storeHtml ? msg.html : null, row.id);
        } catch (e) {
          if (e.retryable && row.attempts < 4) {
            // rate limit or provider outage: put it back and pause the whole queue
            db.prepare("UPDATE sends SET status = 'queued', error = ? WHERE id = ?").run(e.message, row.id);
            retryInMs = e.retryAfterMs || 5000;
            break;
          }
          done.run('failed', e.message, null, row.id);
        }
        if (config.sendDelayMs && i < rows.length - 1) await sleep(config.sendDelayMs);
      }
    }
    // A campaign is finished once nothing of it is left in the queue
    db.prepare(`UPDATE campaigns SET status = 'sent' WHERE status = 'sending'
      AND NOT EXISTS (SELECT 1 FROM sends WHERE sends.campaign_id = campaigns.id AND sends.status IN ('queued','sending'))`).run();
    return { remaining: pending(), retryInMs };
  } finally {
    processing = false;
  }
}

// When the queue worker should next wake up (ms timestamp), or null if there is nothing to wait for
export function nextWake(now = Date.now()) {
  if (db.prepare("SELECT 1 AS x FROM sends WHERE status = 'queued' LIMIT 1").get()) return now;
  const times = [];
  const next = db.prepare("SELECT MIN(scheduled_at) AS t FROM campaigns WHERE status = 'scheduled'").get()?.t;
  if (next) times.push(Math.max(now, Date.parse(next)));
  // automations depend on the calendar, so check them regularly while any is on
  if (db.prepare("SELECT 1 AS x FROM automations WHERE status = 'active' LIMIT 1").get()) times.push(now + 10 * 60000);
  return times.length ? Math.min(...times) : null;
}
