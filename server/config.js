// Everything that differs between hosts (Node server vs Cloudflare Worker) is injected here,
// so routes, auth, the mailer and the database code stay platform-neutral.

export const config = {
  prod: false,
  port: 3001,
  adminPassword: '', // sign-in password; required when prod is true
  sessionSecret: '',
  publicUrl: '', // base URL for tracking + unsubscribe links
  seedDemo: false,

  mode: 'dev', // 'dev' = emails only go to the Outbox, 'live' = really delivered
  provider: null, // label shown in Settings, e.g. "SMTP" or "Resend"
  // async ({ from: { name, address }, replyTo, to, subject, html, text, unsubUrl }) => void
  // Throw an Error with .retryable = true (and optionally .retryAfterMs) for rate limits / outages.
  deliver: null,
  verify: null, // async () => void, throws if the email provider is misconfigured

  ai: { enabled: false, apiKey: '' }, // Claude API for AI writing; an empty apiKey lets the SDK use the environment

  storeHtml: true, // keep each rendered email in the database (off where storage is metered)
  batchSize: 25, // emails per queue run
  sendDelayMs: 0, // pause between emails, for providers with per-second limits
  kick: () => {}, // wake the queue worker after new emails are queued
};

export function setConfig(patch) {
  Object.assign(config, patch);
}
