import crypto from 'node:crypto';

export { esc, addUtm, utmFor, renderEmail, htmlToText } from '../shared/render.js';

export function signUrl(url, secret) {
  return crypto.createHmac('sha256', secret).update(url).digest('base64url').slice(0, 16);
}
