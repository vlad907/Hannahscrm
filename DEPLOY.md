# Hosting Hannah Engage

The GitHub Pages site is only a demo. To send real email, the full app runs on **Cloudflare** (free tier) or on any Node host. Either way you need two things: a sign-in password and an email-sending service.

## 1. Pick an email-sending service

Cloudflare's own email product is for transactional mail only, so marketing email goes through one of these. Each has a free or cheap starting tier:

| Service | Setting to add |
| --- | --- |
| Resend | `RESEND_API_KEY` |
| SendGrid | `SENDGRID_API_KEY` |
| Postmark | `POSTMARK_SERVER_TOKEN` (uses the `broadcast` stream; override with `POSTMARK_STREAM`) |

**Verify your sending domain** in that service (it gives you SPF and DKIM records to add where your domain's DNS is managed). Without this, most of your email goes to spam. Your campaign "From email" must be on that verified domain.

## 2. Deploy on Cloudflare (recommended)

```bash
npx wrangler login                          # once
npm run cf:deploy                           # builds the web app and deploys it
npx wrangler secret put ADMIN_PASSWORD      # the password you sign in with: make it long
npx wrangler secret put RESEND_API_KEY      # or SENDGRID_API_KEY / POSTMARK_SERVER_TOKEN
```

Open the `workers.dev` URL that the deploy prints, sign in, fill in **Settings**, click **Test connection**, and send yourself a test from a campaign. Until `ADMIN_PASSWORD` is set the app stays locked.

How it runs there:

- **Worker**: serves the web app and forwards API, tracking and unsubscribe requests.
- **Durable Object `Account`**: a private SQLite database plus a timer. It delivers the send queue in batches of 40, fires scheduled campaigns, and checks automations every 10 minutes while one is on. One object means one writer, so nothing is sent twice.
- Tracking links use the address you signed in at. For a custom domain, add it to the Worker in the Cloudflare dashboard and set a `PUBLIC_URL` variable.

Free-plan limits worth knowing (check Cloudflare's pricing page for current numbers): 100,000 requests a day, 100,000 database row writes a day, 5 GB of storage. One sent email costs a handful of row writes, so the free plan covers a few thousand emails a day; beyond that, move to the paid Workers plan.

Local testing of the Cloudflare build: put `ADMIN_PASSWORD=...` (and optionally `SEED_DEMO=1`) in a `.dev.vars` file, then `npm run cf:dev`.

## 3. Or any Node host / Docker (Render, Fly.io, Railway, a VPS)

The same app runs as a regular Node server with a SQLite file. A `Dockerfile` and a Render blueprint (`render.yaml`) are included:

```bash
docker build -t hannah-engage .
docker run -d -p 3001:3001 -v hannah-data:/data \
  -e ADMIN_PASSWORD='choose-a-long-password' \
  -e PUBLIC_URL='https://engage.yourcompany.com' \
  -e RESEND_API_KEY='your-key' \
  hannah-engage
```

- Mount a **persistent volume at `/data`**, or contacts and reports are wiped on every deploy.
- Run **one instance only**: the database is a single file and the scheduler runs in-process.
- SMTP also works here: set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` instead of an API key.

## AI writing (optional)

The ✨ buttons (subject ideas, "Write with AI", rewrite, HTML snippet generation) call Claude through the Anthropic API. They stay off until you add a key from https://console.anthropic.com:

```bash
npx wrangler secret put ANTHROPIC_API_KEY     # Cloudflare
```

On the Node server, put `ANTHROPIC_API_KEY=...` in `.env` instead. Usage is billed by Anthropic to that key, per request. Only the email's text and your business details (name, phone, address, website) are sent; contact records are not.

## Settings reference

| Setting | Required | What it does |
| --- | --- | --- |
| `ADMIN_PASSWORD` | yes | Sign-in password. Without it the hosted app stays locked (Node refuses to start in production). |
| `RESEND_API_KEY` / `SENDGRID_API_KEY` / `POSTMARK_SERVER_TOKEN` | to send email | Without one, emails are only saved to the Outbox. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE` | Node only, optional | Send through any SMTP server instead. |
| `ANTHROPIC_API_KEY` | for AI writing | Turns on the ✨ AI buttons. |
| `PUBLIC_URL` | for custom domains | Public address used in tracking and unsubscribe links. |
| `SEED_DEMO` | no | Set to `1` to load the sample HVAC company into an empty database. |
| `DATA_DIR` | Node only | Database folder. Defaults to `/data` in Docker. |

## Before your first real send

- Import your customers (Contacts → Import CSV). Only email people who agreed to hear from you.
- Fill in your mailing address in Settings: it's legally required in the footer (CAN-SPAM).
- Start with a small segment and check the report before sending to everyone.
