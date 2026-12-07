import React, { useEffect, useState } from 'react';
import { api, fmtDateTime } from '../api.js';
import { PageHeader, Loading, StatusBadge, Modal, Empty } from '../components/ui.jsx';

export default function Outbox({ mode }) {
  const [rows, setRows] = useState(null);
  const [view, setView] = useState(null);
  useEffect(() => {
    api('/sends').then(setRows);
  }, []);
  if (!rows) return <Loading />;
  return (
    <div className="page">
      <PageHeader title="Outbox" subtitle="Every email generated, exactly as each customer receives it." />
      {mode === 'demo' && (
        <div className="callout info">
          <div className="grow">
            <b>Demo:</b> nothing is actually emailed. Every message is generated here so you can see exactly what each customer would receive.
          </div>
        </div>
      )}
      {mode === 'dev' && (
        <div className="callout info">
          <div className="grow">
            <b>Dev mode:</b> no SMTP server is configured, so emails are saved here instead of being delivered. Tracking links still work, so you can click links in these emails to test the report. See the README to connect SMTP (Gmail, SendGrid, Postmark, Amazon SES…).
          </div>
        </div>
      )}
      <div className="card flush">
        {rows.length === 0 ? <Empty title="Nothing sent yet">Send a test from any campaign to see it here.</Empty> : (
          <table className="table">
            <thead><tr><th>To</th><th>Subject</th><th>Campaign</th><th>Status</th><th>Created</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="clickable" onClick={() => api(`/sends/${r.id}`).then(setView)}>
                  <td>{r.email}</td>
                  <td className="ellipsis" style={{ maxWidth: 320 }}>{r.subject}</td>
                  <td className="muted">{r.campaign}{r.is_test ? <span className="badge gray" style={{ marginLeft: 6 }}>Test</span> : null}</td>
                  <td><StatusBadge status={r.status} />{r.opened_at && <span className="badge blue" style={{ marginLeft: 4 }}>Opened</span>}{r.clicked_at && <span className="badge green" style={{ marginLeft: 4 }}>Clicked</span>}</td>
                  <td className="muted small">{fmtDateTime(r.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {view && (
        <Modal title={view.subject} onClose={() => setView(null)} wide>
          <div className="muted small" style={{ marginBottom: 8 }}>To: {view.email}{view.error ? ` · Error: ${view.error}` : ''}</div>
          <iframe sandbox="allow-popups allow-popups-to-escape-sandbox" className="outbox-frame" title="email" srcDoc={view.html} />
        </Modal>
      )}
    </div>
  );
}
