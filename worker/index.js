// Cloudflare entry point.
//
// Worker (stateless, runs everywhere): serves the built web app from static assets and
// forwards /api, /t (tracking) and /u (unsubscribe) to the account's Durable Object.
//
// Durable Object `Account` (one per business): owns a private SQLite database and an alarm.
// It runs the same routes, auth and mailer as the Node server (server/*.js). The alarm is
// the scheduler: it delivers the send queue in batches, fires scheduled campaigns and
// checks automations. One object means one writer, so nothing is ever sent twice.

import { DurableObject } from 'cloudflare:workers';
import { createRouter } from './router.js';
import { initDb } from '../server/db.js';
import { setConfig } from '../server/config.js';
import { registerRoutes } from '../server/routes.js';
import { processQueue, enqueueDueCampaigns, runAutomations, nextWake } from '../server/mailer.js';
import { httpEmailProvider } from '../server/email-http.js';
import { seedIfEmpty } from '../server/seed.js';

const MAX_BODY_BYTES = 10 * 1024 * 1024; // CSV imports arrive as JSON

// Adapts Durable Object SQLite storage to the small driver interface server/db.js expects
function doDriver(storage) {
  const sql = storage.sql;
  return {
    prepare: (query) => ({
      get: (...args) => sql.exec(query, ...args).toArray()[0],
      all: (...args) => sql.exec(query, ...args).toArray(),
      run: (...args) => {
        const cursor = sql.exec(query, ...args);
        cursor.toArray();
        return {
          changes: cursor.rowsWritten,
          get lastInsertRowid() {
            return sql.exec('SELECT last_insert_rowid() AS id').one().id;
          },
        };
      },
    }),
    exec: (query) => void sql.exec(query),
    transaction: (fn) => storage.transactionSync(fn),
  };
}

export class Account extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const email = httpEmailProvider(env);
    // NOTE: server/*.js keep the database and config in module state, which is correct while
    // there is exactly one Account object. Going multi-tenant (one object per business) means
    // passing them per request instead (for example with AsyncLocalStorage).
    setConfig({
      prod: true,
      adminPassword: env.ADMIN_PASSWORD || '',
      sessionSecret: env.SESSION_SECRET || '',
      publicUrl: env.PUBLIC_URL || '',
      mode: email ? 'live' : 'dev',
      provider: email?.provider ?? null,
      deliver: email?.deliver ?? null,
      verify: email?.verify ?? null,
      sendDelayMs: email?.sendDelayMs ?? 0,
      ai: { enabled: !!env.ANTHROPIC_API_KEY, apiKey: env.ANTHROPIC_API_KEY || '' },
      storeHtml: false, // storage is metered: emails are re-rendered on demand instead
      batchSize: 40, // one outbound call per email, under the 50-per-run limit of the free plan
    });
    initDb(doDriver(ctx.storage));
    if (env.SEED_DEMO === '1') seedIfEmpty();
    this.router = createRouter();
    registerRoutes(this.router);
  }

  // RPC from the Worker: a plain description of the HTTP request in, a plain response out
  async handle(req) {
    const out = await this.router.handle(req);
    if (req.method !== 'GET' && req.method !== 'HEAD') await this.arm();
    return out;
  }

  // Make sure the alarm will fire when there is next something to do
  async arm() {
    const at = nextWake();
    if (at == null) return;
    const current = await this.ctx.storage.getAlarm();
    if (current == null || at < current) await this.ctx.storage.setAlarm(at);
  }

  async alarm() {
    try {
      enqueueDueCampaigns();
      runAutomations();
      const { remaining, retryInMs } = await processQueue();
      if (remaining) {
        await this.ctx.storage.setAlarm(Date.now() + (retryInMs ?? 250));
        return;
      }
    } catch (e) {
      // Don't let the platform's retry-on-throw re-run a half-finished batch; back off and continue.
      console.error(JSON.stringify({ message: 'alarm failed', error: String(e?.stack || e) }));
      await this.ctx.storage.setAlarm(Date.now() + 60_000);
      return;
    }
    const at = nextWake();
    if (at != null) await this.ctx.storage.setAlarm(Math.max(at, Date.now() + 1000));
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    let body = {};
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      if (Number(request.headers.get('content-length') || 0) > MAX_BODY_BYTES) {
        return Response.json({ error: 'Request is too large (10 MB max). Split the import into smaller files.' }, { status: 413 });
      }
      const text = await request.text();
      if (text.length > MAX_BODY_BYTES) return Response.json({ error: 'Request is too large' }, { status: 413 });
      if (text && (request.headers.get('content-type') || '').includes('application/json')) {
        try {
          body = JSON.parse(text);
        } catch {
          return Response.json({ error: 'Invalid JSON' }, { status: 400 });
        }
      }
    }

    const account = env.ACCOUNT.getByName('main');
    const out = await account.handle({
      method: request.method,
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      body,
      headers: { cookie: request.headers.get('cookie') || '' },
      ip: request.headers.get('cf-connecting-ip') || '',
      secure: url.protocol === 'https:',
      origin: url.origin,
    });
    return new Response(request.method === 'HEAD' ? null : out.body, { status: out.status, headers: out.headers });
  },
};
