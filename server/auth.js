// Single-password login for the hosted app. Set ADMIN_PASSWORD to turn it on.
// Local development without ADMIN_PASSWORD stays open; production refuses to start without it.
// Tracking and unsubscribe links (/t/, /u/) are public by design and are not covered here.

import crypto from 'node:crypto';
import { getSettings } from './db.js';

const PASSWORD = process.env.ADMIN_PASSWORD || '';
export const authEnabled = PASSWORD.length > 0;

const COOKIE = 'he_session';
const MAX_AGE_S = 30 * 86400;

// Changing the password invalidates every existing session.
const key = () => (process.env.SESSION_SECRET || getSettings({ includeSecret: true }).tracking_secret) + '|' + PASSWORD;
const sign = (v) => crypto.createHmac('sha256', key()).update('session:' + v).digest('base64url');
const sha = (v) => crypto.createHash('sha256').update(String(v)).digest();

function makeToken() {
  const exp = String(Date.now() + MAX_AGE_S * 1000);
  return `${exp}.${sign(exp)}`;
}

function validToken(token) {
  const [exp, sig] = String(token || '').split('.');
  if (!exp || !sig || !(Number(exp) > Date.now())) return false;
  const want = Buffer.from(sign(exp));
  const got = Buffer.from(sig);
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

function readCookie(req) {
  const m = (req.headers.cookie || '').match(/(?:^|;\s*)he_session=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

const cookie = (req, value, maxAge) =>
  `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${req.secure ? '; Secure' : ''}`;

// Slow down password guessing: 10 attempts per IP per 15 minutes
const attempts = new Map();
function tooMany(ip) {
  const now = Date.now();
  const a = attempts.get(ip);
  if (!a || now > a.reset) {
    attempts.set(ip, { n: 1, reset: now + 15 * 60000 });
    return false;
  }
  return ++a.n > 10;
}

export const signedIn = (req) => !authEnabled || validToken(readCookie(req));

export function mountAuth(app) {
  app.get('/api/session', (req, res) => res.json({ auth_required: authEnabled, signed_in: signedIn(req) }));

  app.post('/api/login', (req, res) => {
    if (!authEnabled) return res.json({ ok: true });
    if (tooMany(req.ip)) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
    if (!crypto.timingSafeEqual(sha(req.body?.password ?? ''), sha(PASSWORD))) return res.status(401).json({ error: 'Wrong password' });
    attempts.delete(req.ip);
    res.setHeader('Set-Cookie', cookie(req, makeToken(), MAX_AGE_S));
    res.json({ ok: true });
  });

  app.post('/api/logout', (req, res) => {
    res.setHeader('Set-Cookie', cookie(req, '', 0));
    res.json({ ok: true });
  });

  // Everything else under /api needs a session
  app.use('/api', (req, res, next) => (signedIn(req) ? next() : res.status(401).json({ error: 'Please sign in', auth_required: true })));
}
