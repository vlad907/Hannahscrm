// Node entry point: Express + a SQLite file + SMTP. For Cloudflare, see worker/index.js.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { initDb, getSettings, publicUrl } from './db.js';
import { openNodeDb } from './node-db.js';
import { config, setConfig } from './config.js';
import { registerRoutes } from './routes.js';
import { processQueue, enqueueDueCampaigns, runAutomations } from './mailer.js';
import { smtpTransport } from './smtp.js';
import { httpEmailProvider } from './email-http.js';
import { seedIfEmpty } from './seed.js';

const env = process.env;
const prod = env.NODE_ENV === 'production';
// SMTP if configured, otherwise an HTTP email API key (Resend, SendGrid, Postmark), otherwise dev mode
const email = smtpTransport(env) || httpEmailProvider(env);

// Deliver everything in the queue; concurrent calls share one run
let draining = null;
const drain = () =>
  (draining ??= (async () => {
    try {
      for (;;) {
        const { remaining, retryInMs } = await processQueue();
        if (!remaining) break;
        if (retryInMs) await new Promise((r) => setTimeout(r, retryInMs));
      }
    } catch (e) {
      console.error('Queue run failed', e);
    } finally {
      draining = null;
    }
  })());

setConfig({
  prod,
  // Hosts (Render, Fly, Railway) assign PORT. Locally we use API_PORT so it never clashes with Vite.
  port: Number(env.API_PORT || (prod && env.PORT) || 3001),
  adminPassword: env.ADMIN_PASSWORD || '',
  sessionSecret: env.SESSION_SECRET || '',
  // RENDER_EXTERNAL_URL is set automatically on Render
  publicUrl: env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || '',
  mode: email ? 'live' : 'dev',
  provider: email?.provider ?? null,
  deliver: email?.deliver ?? null,
  verify: email?.verify ?? null,
  sendDelayMs: email?.sendDelayMs ?? 0,
  ai: { enabled: !!(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN), apiKey: '' },
  kick: () => void drain(),
  flush: drain,
});

if (prod && !config.adminPassword) {
  console.error('Refusing to start: set ADMIN_PASSWORD. Without it anyone on the internet could read your customer list and send email.');
  process.exit(1);
}

initDb(openNodeDb(env.DATA_DIR));
// Demo customers are only seeded for local development, or when asked for
if (!prod || env.SEED_DEMO === '1') seedIfEmpty();

const app = express();
app.use(express.json({ limit: '10mb' }));
app.set('trust proxy', true);
app.disable('x-powered-by');
app.use((req, res, next) => {
  req.origin = `${req.protocol}://${req.get('host')}`;
  next();
});

registerRoutes(app);

// production build of the web app
const dist = path.resolve('dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api|t\/|u\/|healthz).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.listen(config.port, () => {
  console.log(`Listening on port ${config.port} (email: ${config.provider || 'dev mode, Outbox only'}, login: ${config.adminPassword ? 'on' : 'off'}, public URL: ${publicUrl(getSettings())})`);
  const tick = () => {
    enqueueDueCampaigns();
    drain();
  };
  setInterval(tick, 20000);
  setInterval(runAutomations, 5 * 60000);
  tick();
  runAutomations();
});
