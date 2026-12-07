# Hannah Engage

Email marketing built for **home-service businesses**: HVAC, plumbing, electrical, cleaning, landscaping, pest control. It works like BayEngage, but it's built around service history: last service date, equipment, technician, and membership plan.

**Live demo:** https://vlad907.github.io/Hannahscrm/ (runs entirely in your browser: data is saved locally, and sending plus opens/clicks are simulated).

## What it does

- **Step-by-step campaign builder**: To → From → Subject → Email content → Tracking, with a green check on each step once it's done.
- **Simple personalization**: click **{ } Personalize**, pick a field (first name, equipment, last service date, technician…), and it's inserted where your cursor is. Every tag has a **fallback**, so a customer with no name gets "Hi there" instead of "Hi ,". The live inbox preview shows exactly what each customer will see.
- **Automations**: emails that send themselves from service history, e.g. a review request 3 days after every job or a maintenance reminder 11 months after the last visit. Each customer gets one email per visit; turning one on never emails old customers by surprise (optional 30-day catch-up). Five recipes included.
- **A/B subject testing**: split the audience 50/50 between two subject lines and compare opens and clicks in the report.
- **Customer email history**: every email a contact received, and whether they opened or clicked.
- **Bring your own HTML**: drop an HTML snippet block into any email, or paste a complete email exported from another tool. Merge tags, UTM tags, click tracking and the unsubscribe link still apply; scripts are stripped.
- **AI writing (Claude)**: subject line ideas, whole-email drafts from a one-line brief, one-click rewrites, and HTML snippet generation. Optional: needs an Anthropic API key.
- **Built-in UTM tracker**: adds `utm_source / utm_medium / utm_campaign / utm_content` to every link, so Google Analytics or your booking tool can credit bookings to the email.
- **Open & click tracking** with a per-campaign report: open rate, click rate, click-to-open, link clicks, and per-recipient activity.
- **Segments built on service history**, e.g. "no service in 6+ months", "serviced in the last 7 days" (review requests), "non-members with HVAC equipment".
- **Service-industry templates**: seasonal tune-up, maintenance due, review request (with star links), membership plan, win-back.
- **CSV import** that recognizes ServiceTitan, Housecall Pro, and Jobber column names.
- Scheduling, test sends, one-click unsubscribe (CAN-SPAM footer + `List-Unsubscribe` header).

## Run it

Requires Node 22.13+ (it uses the built-in `node:sqlite`).

```bash
npm install
npm run dev
```

Open http://localhost:5173. Demo data (a fictional HVAC company) loads on first run. Delete the `data/` folder to start fresh.

## Sending real email

Locally the app runs in **dev mode**: emails go to the **Outbox** page instead of being delivered. Put an email API key (`RESEND_API_KEY`, `SENDGRID_API_KEY` or `POSTMARK_SERVER_TOKEN`) or SMTP settings in a `.env` file to send from your own machine.

## Hosting it

The app deploys to **Cloudflare's free tier** (a Worker plus a Durable Object with its own SQLite database):

```bash
npm run cf:deploy
```

It also runs as a regular Node server anywhere Docker runs. See **[DEPLOY.md](DEPLOY.md)** for both, including choosing an email service. The hosted app is protected by a password (`ADMIN_PASSWORD`).

## GitHub Pages demo

Pages can only host static files, so the demo build swaps the API for an in-browser version (`src/demoApi.js`) that keeps its data in localStorage. Every push to `main` redeploys it through `.github/workflows/pages.yml`. To deploy by hand:

```bash
npm run deploy:pages
```

## Structure

```
server/   platform-neutral backend: routes, auth, send queue, automation engine (+ the Node entry point)
worker/   Cloudflare entry point: Worker + Durable Object running the same backend
shared/   personalization tags, segment + automation rules, email renderer, templates (used by server + UI)
src/      React UI (Vite)
```
