// Email delivery over HTTPS APIs (no SMTP), usable on Cloudflare Workers and on Node.
// Our own open/click tracking is used, so provider-side tracking is switched off.

const unsubHeaders = (url) => (url ? { 'List-Unsubscribe': `<${url}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : {});

async function call(url, init, okStatuses = [200, 201, 202]) {
  let res;
  try {
    res = await fetch(url, init);
  } catch (e) {
    throw Object.assign(new Error(`Could not reach the email provider: ${e.message}`), { retryable: true });
  }
  if (okStatuses.includes(res.status)) return res;
  const detail = (await res.text().catch(() => '')).slice(0, 300);
  const err = new Error(`Email provider answered ${res.status}: ${detail}`);
  if (res.status === 429 || res.status >= 500) {
    err.retryable = true;
    const after = Number(res.headers.get('retry-after'));
    if (after > 0) err.retryAfterMs = Math.min(after, 120) * 1000;
  }
  throw err;
}

const json = (headers, body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

function resend(key) {
  const auth = { Authorization: `Bearer ${key}` };
  return {
    provider: 'Resend',
    sendDelayMs: 550, // Resend allows about 2 requests per second by default
    verify: () => call('https://api.resend.com/domains', { headers: auth }),
    deliver: (m) =>
      call('https://api.resend.com/emails', json(auth, {
        from: m.from.name ? `"${m.from.name.replace(/"/g, '')}" <${m.from.address}>` : m.from.address,
        to: [m.to],
        subject: m.subject,
        html: m.html,
        text: m.text,
        reply_to: m.replyTo || undefined,
        headers: unsubHeaders(m.unsubUrl),
      })),
  };
}

function sendgrid(key) {
  const auth = { Authorization: `Bearer ${key}` };
  return {
    provider: 'SendGrid',
    sendDelayMs: 0,
    verify: () => call('https://api.sendgrid.com/v3/scopes', { headers: auth }),
    deliver: (m) =>
      call('https://api.sendgrid.com/v3/mail/send', json(auth, {
        personalizations: [{ to: [{ email: m.to }] }],
        from: { email: m.from.address, name: m.from.name || undefined },
        reply_to: m.replyTo ? { email: m.replyTo } : undefined,
        subject: m.subject,
        content: [{ type: 'text/plain', value: m.text || ' ' }, { type: 'text/html', value: m.html }],
        headers: m.unsubUrl ? unsubHeaders(m.unsubUrl) : undefined,
        tracking_settings: { click_tracking: { enable: false }, open_tracking: { enable: false } },
      })),
  };
}

function postmark(token, stream) {
  const auth = { 'X-Postmark-Server-Token': token, Accept: 'application/json' };
  return {
    provider: 'Postmark',
    sendDelayMs: 0,
    verify: () => call('https://api.postmarkapp.com/server', { headers: auth }),
    deliver: (m) =>
      call('https://api.postmarkapp.com/email', json(auth, {
        From: m.from.name ? `"${m.from.name.replace(/"/g, '')}" <${m.from.address}>` : m.from.address,
        To: m.to,
        Subject: m.subject,
        HtmlBody: m.html,
        TextBody: m.text,
        ReplyTo: m.replyTo || undefined,
        Headers: Object.entries(unsubHeaders(m.unsubUrl)).map(([Name, Value]) => ({ Name, Value })),
        MessageStream: stream || 'broadcast', // Postmark requires marketing email on a broadcast stream
        TrackOpens: false,
        TrackLinks: 'None',
      })),
  };
}

// Pick a provider from whichever API key is set. Returns null when none is (dev mode).
export function httpEmailProvider(env) {
  if (env.RESEND_API_KEY) return resend(env.RESEND_API_KEY);
  if (env.SENDGRID_API_KEY) return sendgrid(env.SENDGRID_API_KEY);
  if (env.POSTMARK_SERVER_TOKEN) return postmark(env.POSTMARK_SERVER_TOKEN, env.POSTMARK_STREAM);
  return null;
}
