import React, { useEffect, useState } from 'react';
import { api, toast } from '../api.js';
import { PageHeader, Loading, Field } from '../components/ui.jsx';

export default function Settings({ meta }) {
  const [s, setS] = useState(null);
  useEffect(() => { api('/settings').then(setS); }, []);
  if (!s) return <Loading />;
  const set = (k) => (e) => setS({ ...s, [k]: e.target.value });
  const save = async () => {
    setS(await api('/settings', { method: 'PUT', body: s }));
    toast('Settings saved');
  };
  return (
    <div className="page narrow">
      <PageHeader title="Settings" subtitle="Your business info fills in emails automatically, including footers and personalized fields like {{booking_url}}." actions={<button className="btn primary" onClick={save}>Save settings</button>} />
      <div className="card">
        <h3>Business profile</h3>
        <div className="grid2">
          <Field label="Company name"><input value={s.company_name} onChange={set('company_name')} /></Field>
          <Field label="Phone"><input value={s.company_phone} onChange={set('company_phone')} /></Field>
        </div>
        <Field label="Mailing address" hint="Required by CAN-SPAM. Shown in every email footer."><input value={s.company_address} onChange={set('company_address')} /></Field>
        <div className="grid2">
          <Field label="Website"><input value={s.website_url} onChange={set('website_url')} placeholder="https://" /></Field>
          <Field label="Online booking link" hint="Used by {{booking_url}}: your ServiceTitan / Housecall Pro / Jobber booking page."><input value={s.booking_url} onChange={set('booking_url')} placeholder="https://" /></Field>
        </div>
        <Field label="Review link" hint="Used by review-star blocks: your Google Business review link, Yelp, etc."><input value={s.review_url} onChange={set('review_url')} placeholder="https://g.page/r/…" /></Field>
      </div>
      <div className="card">
        <h3>Brand</h3>
        <div className="grid2">
          <Field label="Logo URL" hint="Link to a hosted PNG or JPG, about 400px wide."><input value={s.logo_url} onChange={set('logo_url')} placeholder="https://" /></Field>
          <Field label="Brand color">
            <div className="row gap"><input type="color" value={s.brand_color} onChange={set('brand_color')} /><input value={s.brand_color} onChange={set('brand_color')} /></div>
          </Field>
        </div>
        {s.logo_url && <img src={s.logo_url} alt="logo" style={{ maxHeight: 48 }} />}
      </div>
      <div className="card">
        <h3>Sending defaults</h3>
        <div className="grid2">
          <Field label="Default from name"><input value={s.default_from_name} onChange={set('default_from_name')} /></Field>
          <Field label="Default from email"><input value={s.default_from_email} onChange={set('default_from_email')} /></Field>
        </div>
        <Field label="Default reply-to"><input value={s.default_reply_to} onChange={set('default_reply_to')} /></Field>
        <Field label="Public URL for tracking links" hint={`Where customers' clicks and opens are sent. Currently ${meta?.public_url}. Must be reachable from the internet once you send real emails.`}>
          <input value={s.public_url} onChange={set('public_url')} placeholder="https://engage.yourcompany.com" />
        </Field>
      </div>
      <div className="card">
        <h3>AI writing</h3>
        {meta?.mode === 'demo' ? (
          <p className="muted">AI writing is switched off in this demo. It works in the hosted app once a Claude API key is added.</p>
        ) : meta?.ai ? (
          <p>✅ Connected to Claude. Look for the ✨ buttons: subject line ideas, "Write with AI" in the email designer, rewrite on any text block, and HTML snippet generation.</p>
        ) : (
          <>
            <p className="muted">Not connected. Add a Claude API key (from console.anthropic.com) to get subject line ideas, whole-email drafts, rewrites and HTML snippets. On Cloudflare, run this in the project folder:</p>
            <pre className="code">npx wrangler secret put ANTHROPIC_API_KEY</pre>
            <p className="muted small">AI use is billed by Anthropic per request to that key. Your customer list is never sent: only the email text and your business details are.</p>
          </>
        )}
      </div>
      <div className="card">
        <h3>Email delivery</h3>
        {meta?.mode === 'demo' ? (
          <p className="muted">This is the hosted demo, so it can't send email. Run the app yourself (see the README on GitHub) and add SMTP settings to send for real.</p>
        ) : meta?.mode === 'live' ? (
          <div className="row gap">
            <span>✅ Connected to {meta.provider || 'your email provider'}. Emails are delivered for real.</span>
            <button
              className="btn sm"
              onClick={() => api('/email/verify', { method: 'POST' }).then(() => toast('Email connection works')).catch((e) => toast(`Email problem: ${e.message}`, 'error'))}
            >
              Test connection
            </button>
          </div>
        ) : (
          <>
            <p className="muted">Not connected: emails are saved to the Outbox instead of being delivered. To send for real, add an API key from an email service (Resend, SendGrid or Postmark). On Cloudflare, run this in the project folder:</p>
            <pre className="code">{`npx wrangler secret put RESEND_API_KEY
# or SENDGRID_API_KEY, or POSTMARK_SERVER_TOKEN`}</pre>
            <p className="muted small">Running the Node server instead? Put the same key, or SMTP settings, in <code>.env</code>. See DEPLOY.md.</p>
          </>
        )}
      </div>
    </div>
  );
}
