import React, { useEffect, useState } from 'react';
import { api, go, pct, fmtDateTime } from '../api.js';
import { PageHeader, Loading, StatusBadge } from '../components/ui.jsx';
import TemplatePicker from '../components/TemplatePicker.jsx';
import { templateById } from '../../shared/templates.js';

export async function createCampaign(template, extra = {}) {
  const c = await api('/campaigns', {
    body: { name: template ? template.name : 'Untitled campaign', subject: template?.subject, preview_text: template?.preview_text, blocks: template?.blocks, ...extra },
  });
  go(`campaigns/${c.id}`);
}

export default function Dashboard() {
  const [d, setD] = useState(null);
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    api('/dashboard').then(setD);
  }, []);
  if (!d) return <Loading />;

  return (
    <div className="page">
      <PageHeader
        title="Dashboard"
        subtitle="How your email marketing is doing at a glance."
        actions={<button className="btn primary" onClick={() => setPicking(true)}>+ New campaign</button>}
      />

      {d.contacts.total === 0 && (
        <div className="card get-started">
          <h3>Welcome! Three steps to your first send</h3>
          <ol>
            <li><a href="#/settings"><b>Add your business details</b></a><span className="muted"> · company name, phone, mailing address and booking link fill in every email automatically.</span></li>
            <li><a href="#/contacts"><b>Import your customers</b></a><span className="muted"> · upload a CSV export from ServiceTitan, Housecall Pro, Jobber or a spreadsheet.</span></li>
            <li><button className="link" onClick={() => setPicking(true)}><b>Create your first campaign</b></button><span className="muted"> · start from a template and send yourself a test.</span></li>
          </ol>
        </div>
      )}

      <div className="kpis">
        <Kpi label="Subscribed contacts" value={d.contacts.subscribed} sub={`${d.contacts.total} total`} />
        <Kpi label="Campaigns sent" value={d.campaigns_sent} sub={`${d.emails_sent} emails delivered`} />
        <Kpi label="Avg. open rate" value={pct(d.avg_open_rate)} sub="Industry avg ~ 35%" />
        <Kpi label="Avg. click rate" value={pct(d.avg_click_rate)} sub="Industry avg ~ 2.5%" />
      </div>

      {d.due_count > 0 && (
        <div className="callout">
          <div className="callout-icon">🔧</div>
          <div className="grow">
            <b>{d.due_count} customers haven't had service in 6+ months.</b>
            <div className="muted">That's booked revenue waiting to happen. Send them a maintenance reminder in about 2 minutes.</div>
          </div>
          <button className="btn primary" onClick={() => createCampaign({ ...templateById('maintenance'), name: 'Maintenance reminder' }, { segment_id: d.due_segment_id })}>
            Create reminder
          </button>
        </div>
      )}

      {d.automations && (
        <div className="callout plain">
          <div className="callout-icon">⚡</div>
          <div className="grow">
            {d.automations.active > 0 ? (
              <>
                <b>{d.automations.active} {d.automations.active === 1 ? 'automation is' : 'automations are'} running.</b>
                <div className="muted">{d.automations.sent} {d.automations.sent === 1 ? 'email' : 'emails'} sent automatically so far.</div>
              </>
            ) : (
              <>
                <b>Put review requests and maintenance reminders on autopilot.</b>
                <div className="muted">Automations email each customer at the right moment after a job, without you lifting a finger.</div>
              </>
            )}
          </div>
          <a className="btn" href="#/automations">{d.automations.active > 0 ? 'View automations' : 'Set one up'}</a>
        </div>
      )}

      <div className="card">
        <div className="card-head">
          <h3>Recent campaigns</h3>
          <a href="#/campaigns">View all</a>
        </div>
        <table className="table">
          <thead>
            <tr><th>Campaign</th><th>Status</th><th>Recipients</th><th>Opens</th><th>Clicks</th><th>Date</th></tr>
          </thead>
          <tbody>
            {d.recent.length === 0 && (
              <tr><td colSpan="6" className="muted center" style={{ padding: 24 }}>No campaigns yet.</td></tr>
            )}
            {d.recent.map((c) => (
              <tr key={c.id} className="clickable" onClick={() => go(`campaigns/${c.id}${['sent', 'sending'].includes(c.status) ? '/report' : ''}`)}>
                <td><b>{c.name}</b></td>
                <td><StatusBadge status={c.status} /></td>
                <td>{c.stats.recipients || '—'}</td>
                <td>{c.stats.delivered ? pct(c.stats.open_rate) : '—'}</td>
                <td>{c.stats.delivered ? pct(c.stats.click_rate) : '—'}</td>
                <td className="muted">{fmtDateTime(c.sent_at || c.scheduled_at || c.updated_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {picking && <TemplatePicker onClose={() => setPicking(false)} onPick={(t) => createCampaign(t)} />}
    </div>
  );
}

function Kpi({ label, value, sub }) {
  return (
    <div className="kpi">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      <div className="kpi-sub">{sub}</div>
    </div>
  );
}
