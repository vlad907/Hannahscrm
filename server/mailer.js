import nodemailer from 'nodemailer';
import crypto from 'node:crypto';
import { db, getCampaign, getSegment, getAutomation, getSettings, publicUrl } from './db.js';
import { renderEmail, utmFor, htmlToText, signUrl } from './render.js';
import { contactVars, merge } from '../shared/personalize.js';
import { matchesSegment } from '../shared/segments.js';
import { dueContacts } from '../shared/automations.js';

let transporter = null;

export function transportMode() {
  return process.env.SMTP_HOST ? 'smtp' : 'dev';
}

function getTransport() {
  if (!process.env.SMTP_HOST) return null;
  transporter ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
  return transporter;
}

export async function verifySmtp() {
  const t = getTransport();
  if (!t) throw new Error('No SMTP server configured');
  await t.verify();
}

async function deliver({ from, replyTo, to, subject, html, unsubUrl }) {
  const t = getTransport();
  if (!t) return 'delivered_dev'; // dev mode: kept in the Outbox only
  await t.sendMail({
    from,
    replyTo: replyTo || undefined,
    to,
    subject,
    html,
    text: htmlToText(html),
    headers: unsubUrl ? { 'List-Unsubscribe': `<${unsubUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : undefined,
  });
  return 'sent';
}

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

const newId = () => crypto.randomBytes(9).toString('base64url');
const fromHeader = (c) => (c.from_name ? { name: c.from_name, address: c.from_email } : c.from_email);

// Render + record + deliver one email. `source` is a campaign or an automation.
// meta: { campaign_id, automation_id, trigger_key, variant, subject, utmContent, is_test, to }
async function sendOne(source, contact, settings, meta = {}) {
  const sendId = newId();
  const vars = contactVars(contact, settings);
  const base = publicUrl(settings);
  const utm = utmFor(source);
  if (utm && meta.utmContent && !utm.utm_content) utm.utm_content = meta.utmContent;
  const subject = (meta.is_test ? '[TEST] ' : '') + merge(meta.subject ?? source.subject, vars);
  const html = renderEmail({
    blocks: source.blocks,
    settings,
    vars,
    previewText: source.preview_text,
    utm,
    track: true,
    sendId,
    publicUrl: base,
    sign: (u) => signUrl(u, settings.tracking_secret),
  });
  const to = meta.to || contact.email;
  db.prepare(
    'INSERT INTO sends (id, campaign_id, automation_id, trigger_key, variant, contact_id, email, subject, html, status, is_test) VALUES (?,?,?,?,?,?,?,?,?,?,?)'
  ).run(sendId, meta.campaign_id ?? null, meta.automation_id ?? null, meta.trigger_key ?? null, meta.variant ?? null, contact.id ?? null, to, subject, html, 'queued', meta.is_test ? 1 : 0);
  try {
    const status = await deliver({ from: fromHeader(source), replyTo: source.reply_to, to, subject, html, unsubUrl: meta.is_test ? null : `${base}/u/${sendId}` });
    db.prepare("UPDATE sends SET status = ?, sent_at = datetime('now') WHERE id = ?").run(status, sendId);
  } catch (e) {
    db.prepare('UPDATE sends SET status = ?, error = ? WHERE id = ?').run('failed', e.message, sendId);
    if (meta.is_test) throw e;
  }
  return sendId;
}

// source: a campaign or automation object; meta: { campaign_id } or { automation_id }
export async function sendTest(source, to, contactId, meta = {}) {
  const settings = getSettings({ includeSecret: true });
  const contact =
    (contactId && db.prepare('SELECT * FROM contacts WHERE id = ?').get(contactId)) ||
    db.prepare('SELECT * FROM contacts ORDER BY id LIMIT 1').get() ||
    {};
  const send_id = await sendOne(source, contact, settings, { ...meta, is_test: true, to });
  return { mode: transportMode(), send_id };
}

function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const running = new Set();

export async function sendCampaign(campaignId) {
  if (running.has(campaignId)) return;
  running.add(campaignId);
  try {
    const campaign = getCampaign(campaignId);
    const settings = getSettings({ includeSecret: true });
    const ab = campaign.ab_enabled && !!campaign.subject_b?.trim();
    const recipients = ab ? shuffle(resolveAudience(campaign)) : resolveAudience(campaign);
    db.prepare("UPDATE campaigns SET status = 'sending', sent_at = datetime('now'), recipient_count = ? WHERE id = ?").run(recipients.length, campaignId);
    for (const [i, contact] of recipients.entries()) {
      // A/B test: alternate the shuffled list so each subject gets half the audience
      const variant = ab ? (i % 2 === 0 ? 'A' : 'B') : null;
      await sendOne(campaign, contact, settings, {
        campaign_id: campaignId,
        variant,
        subject: variant === 'B' ? campaign.subject_b : campaign.subject,
        utmContent: variant ? `subject_${variant.toLowerCase()}` : null,
      });
    }
    db.prepare("UPDATE campaigns SET status = 'sent' WHERE id = ?").run(campaignId);
  } catch (e) {
    console.error('Campaign send failed', e);
    db.prepare("UPDATE campaigns SET status = 'draft' WHERE id = ? AND status = 'sending'").run(campaignId);
  } finally {
    running.delete(campaignId);
  }
}

export function automationSentKeys(id) {
  return new Set(
    db.prepare('SELECT contact_id, trigger_key FROM sends WHERE automation_id = ? AND is_test = 0').all(id).map((r) => `${r.contact_id}|${r.trigger_key}`)
  );
}

let automationsRunning = false;

// Send every automation email that is due. Safe to call often: each contact gets
// one email per automation per trigger event (tracked by sends.trigger_key).
export async function runAutomations() {
  if (automationsRunning) return;
  automationsRunning = true;
  try {
    const settings = getSettings({ includeSecret: true });
    const contacts = db.prepare('SELECT * FROM contacts').all();
    const active = db.prepare("SELECT id FROM automations WHERE status = 'active'").all();
    for (const { id } of active) {
      const a = getAutomation(id);
      if (!a.subject?.trim() || !a.from_email || !a.blocks.length) continue;
      const segment = a.segment_id ? getSegment(a.segment_id) : null;
      for (const due of dueContacts(a, contacts, segment, automationSentKeys(id))) {
        await sendOne(a, due.contact, settings, { automation_id: id, trigger_key: due.key });
      }
    }
  } catch (e) {
    console.error('Automation run failed', e);
  } finally {
    automationsRunning = false;
  }
}

// Fire scheduled campaigns and due automations
export function startScheduler() {
  const tick = () => {
    const due = db.prepare("SELECT id FROM campaigns WHERE status = 'scheduled' AND scheduled_at <= ?").all(new Date().toISOString());
    for (const { id } of due) sendCampaign(id);
  };
  setInterval(tick, 20000);
  setInterval(runAutomations, 5 * 60000);
  tick();
  runAutomations();
}
