// Automation rules shared by the server engine and the in-browser demo.
// An automation sends one email per contact per trigger event, e.g.
// "3 days after their last service" -> one email for each service visit.

import { matchesSegment } from './segments.js';

const DAY = 86400000;

export const TRIGGERS = {
  after_service: { label: 'after their last service', sameDay: 'The day of their service', field: 'last_service_date' },
  new_contact: { label: 'after they are added as a contact', sameDay: 'The day they are added as a contact', field: 'created_at' },
};

const dayStart = (ms) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

function parseDay(v) {
  if (!v) return NaN;
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d).getTime();
  }
  const t = Date.parse(s.includes('T') ? s : s.replace(' ', 'T') + 'Z');
  return isNaN(t) ? NaN : dayStart(t);
}

export function ymd(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// When this automation fires for this contact, and the key that makes it fire only once per event
function trigger(a, c) {
  const field = TRIGGERS[a.trigger_type]?.field;
  const base = parseDay(c[field]);
  if (isNaN(base)) return null;
  const at = new Date(base);
  at.setDate(at.getDate() + (Number(a.trigger_days) || 0)); // calendar days, safe across DST
  return { at: at.getTime(), key: `${a.trigger_type}:${ymd(base)}` };
}

function candidates(a, contacts, segment, sentKeys) {
  return contacts
    .filter((c) => !c.unsubscribed && c.email && (!segment || matchesSegment(c, segment)))
    .map((c) => ({ contact: c, ...trigger(a, c) }))
    .filter((x) => x.key && !sentKeys.has(`${x.contact.id}|${x.key}`));
}

// Contacts who should get the email now. Nothing dated before activation is sent,
// unless catch_up_days widens the window (so turning it on never blasts old customers by surprise).
export function dueContacts(a, contacts, segment, sentKeys, now = Date.now()) {
  const today = dayStart(now);
  const activated = a.activated_at ? dayStart(Date.parse(a.activated_at)) : today;
  const start = activated - (Number(a.catch_up_days) || 0) * DAY;
  return candidates(a, contacts, segment, sentKeys).filter((x) => x.at <= today && x.at >= start);
}

export function upcomingContacts(a, contacts, segment, sentKeys, now = Date.now(), days = 30) {
  const today = dayStart(now);
  return candidates(a, contacts, segment, sentKeys)
    .filter((x) => x.at > today && x.at <= today + days * DAY)
    .sort((x, y) => x.at - y.at);
}

// How many would be sent immediately if activated right now with this catch-up window
export function catchUpCount(a, contacts, segment, sentKeys, days, now = Date.now()) {
  return dueContacts({ ...a, activated_at: new Date(now).toISOString(), catch_up_days: days }, contacts, segment, sentKeys, now).length;
}

export function describeTrigger(a) {
  const n = Number(a.trigger_days) || 0;
  const t = TRIGGERS[a.trigger_type] || TRIGGERS.after_service;
  return n === 0 ? t.sameDay : `${n} day${n === 1 ? '' : 's'} ${t.label}`;
}
