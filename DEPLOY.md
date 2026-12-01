# Hosting Hannah Engage

The GitHub Pages site is only a demo. To send real email you need the full app running on a server, with three things: a password, a disk for the database, and an email-sending service.

## 1. Pick an email-sending service (SMTP)

Any of these work. All have a free or cheap starting tier:

| Service | SMTP_HOST | SMTP_USER | SMTP_PASS |
| --- | --- | --- | --- |
| SendGrid | `smtp.sendgrid.net` | `apikey` | your API key |
| Postmark | `smtp.postmarkapp.com` | server API token | server API token |
| Amazon SES | `email-smtp.<region>.amazonaws.com` | SMTP username | SMTP password |
| Mailgun | `smtp.mailgun.org` | SMTP login | SMTP password |

**Verify your sending domain** in that service (it gives you SPF and DKIM records to add at your domain registrar). Without this, most of your email goes to spam. Your campaign "From email" must be on that verified domain.

## 2. Deploy on Render (easiest)

1. Open **https://render.com/deploy?repo=https://github.com/vlad907/Hannahscrm** and sign in with GitHub.
2. Render reads `render.yaml` and asks for:
   - `ADMIN_PASSWORD`: the password you'll sign in with. Use a long one.
   - `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`: from step 1.
3. Click **Apply**. The first build takes a few minutes.
4. Open the URL Render gives you, sign in, and fill in **Settings** (company name, address, booking link).
5. In **Settings → Email delivery**, click **Test connection**, then send yourself a test from a campaign.

The blueprint uses Render's Starter plan because the database needs a persistent disk, which free plans don't have. Check Render's pricing page for the current cost.

Tracking links (opens, clicks, unsubscribe) use Render's URL automatically. If you add a custom domain, set `PUBLIC_URL` to it.

## 3. Or anywhere that runs Docker (Fly.io, Railway, a VPS)

```bash
docker build -t hannah-engage .
docker run -d -p 3001:3001 -v hannah-data:/data \
  -e ADMIN_PASSWORD='choose-a-long-password' \
  -e PUBLIC_URL='https://engage.yourcompany.com' \
  -e SMTP_HOST=smtp.sendgrid.net -e SMTP_PORT=587 -e SMTP_USER=apikey -e SMTP_PASS='your-key' \
  hannah-engage
```

Requirements on any host:

- **A persistent volume mounted at `/data`.** Without it, your contacts and reports are wiped on every deploy.
- **One instance only.** The database is a single SQLite file and the scheduler runs in-process; don't scale to multiple copies.
- **HTTPS** in front (every host above provides it).

## Settings reference

| Variable | Required | What it does |
| --- | --- | --- |
| `ADMIN_PASSWORD` | yes, in production | Sign-in password. The server refuses to start in production without it. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | to send email | Without `SMTP_HOST`, emails are only saved to the Outbox. |
| `SMTP_SECURE` | no | Set to `true` for port 465. |
| `PUBLIC_URL` | on non-Render hosts | Public address, used in tracking and unsubscribe links. |
| `DATA_DIR` | no | Database folder. Defaults to `/data` in Docker. |
| `SEED_DEMO` | no | Set to `1` to load the sample HVAC company into an empty database. |

## Before your first real send

- Import your customers (Contacts → Import CSV). Only email people who agreed to hear from you.
- Fill in your mailing address in Settings: it's legally required in the footer (CAN-SPAM).
- Start with a small segment and check the report before sending to everyone.
- Back up the `/data` disk (Render can snapshot disks; on a VPS, copy `app.db`).
