import nodemailer from 'nodemailer';
import crypto from 'node:crypto';
import { db, getCampaign, getSegment, getSettings, publicUrl } from './db.js';
import { renderEmail, utmFor, htmlToText, signUrl } from './render.js';
import { contactVars, merge } from '../shared/personalize.js';
import { matchesSegment } from '../shared/segments.js';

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

function buildMessage(campaign, contact, settings, sendId) {
  const vars = contactVars(contact, settings);
  const base = publicUrl(settings);
  return {
    subject: merge(campaign.subject, vars),
    html: renderEmail({
      blocks: campaign.blocks,
      settings,
      vars,
      previewText: campaign.preview_text,
      utm: utmFor(campaign),
      track: true,
      sendId,
      publicUrl: base,
      sign: (u) => signUrl(u, settings.tracking_secret),
    }),
    unsubUrl: `${base}/u/${sendId}`,
  };
}

const fromHeader = (c) => (c.from_name ? { name: c.from_name, address: c.from_email } : c.from_email);
const newId = () => crypto.randomBytes(9).toString('base64url');

export async function sendTest(campaignId, to, contactId) {
  const campaign = getCampaign(campaignId);
  const settings = getSettings({ includeSecret: true });
  const contact =
    (contactId && db.prepare('SELECT * FROM contacts WHERE id = ?').get(contactId)) ||
    db.prepare('SELECT * FROM contacts ORDER BY id LIMIT 1').get() ||
    {};
  const sendId = newId();
  const msg = buildMessage(campaign, contact, settings, sendId);
  const subject = `[TEST] ${msg.subject}`;
  db.prepare('INSERT INTO sends (id, campaign_id, contact_id, email, subject, html, status, is_test) VALUES (?,?,?,?,?,?,?,1)').run(
    sendId, campaign.id, contact.id ?? null, to, subject, msg.html, 'queued'
  );
  try {
    const status = await deliver({ from: fromHeader(campaign), replyTo: campaign.reply_to, to, subject, html: msg.html });
    db.prepare("UPDATE sends SET status = ?, sent_at = datetime('now') WHERE id = ?").run(status, sendId);
    return { mode: transportMode(), send_id: sendId };
  } catch (e) {
    db.prepare('UPDATE sends SET status = ?, error = ? WHERE id = ?').run('failed', e.message, sendId);
    throw e;
  }
}

const running = new Set();

export async function sendCampaign(campaignId) {
  if (running.has(campaignId)) return;
  running.add(campaignId);
  try {
    const campaign = getCampaign(campaignId);
    const settings = getSettings({ includeSecret: true });
    const recipients = resolveAudience(campaign);
    db.prepare("UPDATE campaigns SET status = 'sending', sent_at = datetime('now'), recipient_count = ? WHERE id = ?").run(recipients.length, campaignId);
    const insert = db.prepare('INSERT INTO sends (id, campaign_id, contact_id, email, subject, html, status) VALUES (?,?,?,?,?,?,?)');
    const update = db.prepare("UPDATE sends SET status = ?, error = ?, sent_at = datetime('now') WHERE id = ?");
    for (const contact of recipients) {
      const sendId = newId();
      const msg = buildMessage(campaign, contact, settings, sendId);
      insert.run(sendId, campaignId, contact.id, contact.email, msg.subject, msg.html, 'queued');
      try {
        const status = await deliver({ from: fromHeader(campaign), replyTo: campaign.reply_to, to: contact.email, subject: msg.subject, html: msg.html, unsubUrl: msg.unsubUrl });
        update.run(status, null, sendId);
      } catch (e) {
        update.run('failed', e.message, sendId);
      }
    }
    db.prepare("UPDATE campaigns SET status = 'sent' WHERE id = ?").run(campaignId);
  } catch (e) {
    console.error('Campaign send failed', e);
    db.prepare("UPDATE campaigns SET status = 'draft' WHERE id = ? AND status = 'sending'").run(campaignId);
  } finally {
    running.delete(campaignId);
  }
}

// Fire scheduled campaigns
export function startScheduler() {
  const tick = () => {
    const due = db.prepare("SELECT id FROM campaigns WHERE status = 'scheduled' AND scheduled_at <= ?").all(new Date().toISOString());
    for (const { id } of due) sendCampaign(id);
  };
  setInterval(tick, 20000);
  tick();
}
