import React, { useEffect, useState } from 'react';
import { api, go, pct, fmtDateTime, toast, IS_DEMO } from '../api.js';
import { Loading, Icon, StatusBadge, Modal } from '../components/ui.jsx';
import { TokenText } from '../components/Personalize.jsx';

export default function CampaignReport({ id }) {
  const [r, setR] = useState(null);
  const [filter, setFilter] = useState('all');
  const [view, setView] = useState(null);
  const load = () => api(`/campaigns/${id}/report`).then(setR);

  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [id]);

  if (!r) return <Loading />;
  const { campaign: c, stats: s } = r;
  const rec = r.recipients.filter((x) =>
    filter === 'opened' ? x.opened_at : filter === 'clicked' ? x.clicked_at : filter === 'unopened' ? !x.opened_at : filter === 'unsub' ? x.unsubscribed_at : filter === 'failed' ? x.status === 'failed' : true
  );
  const maxClicks = Math.max(1, ...r.links.map((l) => l.clicks));

  const duplicate = async () => {
    const n = await api(`/campaigns/${c.id}/duplicate`, { method: 'POST' });
    toast('Copied. Edit and resend.');
    go(`campaigns/${n.id}`);
  };

  return (
    <div className="page">
      <div className="editor-top">
        <button className="icon-btn" onClick={() => go('campaigns')}><Icon name="back" /></button>
        <h1 className="report-title">{c.name}</h1>
        <StatusBadge status={c.status} />
        <div className="grow" />
        <button className="btn" onClick={duplicate}>Duplicate</button>
      </div>
      <p className="muted" style={{ marginTop: -6 }}>
        <TokenText text={c.subject} /> · sent {fmtDateTime(c.sent_at)} to {r.segment?.name || 'all subscribed contacts'}
      </p>

      {IS_DEMO && (
        <div className="callout info">
          <div className="grow"><b>Demo:</b> opens and clicks below are simulated. In the real app they come from tracking pixels and tracked links.</div>
        </div>
      )}
      <div className="kpis five">
        <Stat label="Recipients" value={s.recipients} sub={s.failed ? `${s.failed} failed` : `${s.delivered} delivered`} />
        <Stat label="Open rate" value={pct(s.open_rate)} sub={`${s.opens} unique · ${s.total_opens} total`} accent />
        <Stat label="Click rate" value={pct(s.click_rate)} sub={`${s.clicks} unique · ${s.total_clicks} total`} accent />
        <Stat label="Click-to-open" value={pct(s.opens ? s.clicks / s.opens : 0)} sub="of openers clicked" />
        <Stat label="Unsubscribes" value={s.unsubs} sub={pct(s.unsub_rate)} />
      </div>

      {r.variants && <AbResults variants={r.variants} />}

      <div className="grid-report">
        <div className="card">
          <div className="card-head"><h3>Link clicks</h3><span className="muted small">{c.utm_enabled ? 'UTM tags applied' : 'UTM off'}</span></div>
          {r.links.length === 0 ? (
            <p className="muted">No clicks yet. Clicks show up here in real time.</p>
          ) : (
            <div className="links">
              {r.links.map((l) => {
                let base = l.url, utm = '';
                try {
                  const u = new URL(l.url);
                  utm = [...u.searchParams].filter(([k]) => k.startsWith('utm_')).map(([k, v]) => `${k}=${v}`).join(' · ');
                  [...u.searchParams.keys()].filter((k) => k.startsWith('utm_')).forEach((k) => u.searchParams.delete(k));
                  base = u.toString();
                } catch {}
                return (
                  <div key={l.url} className="link-row">
                    <div className="link-top">
                      <a href={l.url} target="_blank" rel="noreferrer" className="ellipsis">{base}</a>
                      <b>{l.clicks}</b>
                    </div>
                    <div className="bar"><span style={{ width: `${(l.clicks / maxClicks) * 100}%` }} /></div>
                    {utm && <div className="muted tiny">{utm} · {l.unique_clicks} unique</div>}
                  </div>
                );
              })}
            </div>
          )}
        </div>
        <div className="card">
          <div className="card-head"><h3>Engagement funnel</h3></div>
          <Funnel steps={[['Delivered', s.delivered], ['Opened', s.opens], ['Clicked', s.clicks]]} />
          <p className="muted small">
            Opens rely on images loading; Apple Mail privacy can inflate them, so clicks and bookings are the number to trust.
          </p>
        </div>
      </div>

      <div className="card flush">
        <div className="card-head pad">
          <h3>Recipients</h3>
          <div className="tabs small">
            {[['all', 'All'], ['opened', 'Opened'], ['clicked', 'Clicked'], ['unopened', 'Not opened'], ['unsub', 'Unsubscribed'], ['failed', 'Failed']].map(([k, l]) => (
              <button key={k} className={filter === k ? 'active' : ''} onClick={() => setFilter(k)}>{l}</button>
            ))}
          </div>
        </div>
        <table className="table">
          <thead><tr><th>Contact</th><th>Status</th><th>Opened</th><th>Clicked</th><th /></tr></thead>
          <tbody>
            {rec.map((x) => (
              <tr key={x.id}>
                <td><b>{[x.first_name, x.last_name].filter(Boolean).join(' ') || '—'}</b>{x.variant && <span className="badge gray" style={{ marginLeft: 6 }}>{x.variant}</span>}<div className="muted small">{x.email}</div></td>
                <td>{x.unsubscribed_at ? <span className="badge red">Unsubscribed</span> : <StatusBadge status={x.status} />}{x.error && <div className="field-error">{x.error}</div>}</td>
                <td>{x.opened_at ? <>{fmtDateTime(x.opened_at)} <span className="muted small">×{x.open_count}</span></> : <span className="muted">—</span>}</td>
                <td>{x.clicked_at ? <>{fmtDateTime(x.clicked_at)} <span className="muted small">×{x.click_count}</span></> : <span className="muted">—</span>}</td>
                <td><button className="link small" onClick={() => api(`/sends/${x.id}`).then(setView)}>View email</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {view && (
        <Modal title={view.subject} onClose={() => setView(null)} wide>
          <div className="muted small" style={{ marginBottom: 8 }}>To: {view.email}</div>
          <iframe sandbox="allow-popups allow-popups-to-escape-sandbox" className="outbox-frame" title="email" srcDoc={view.html} />
        </Modal>
      )}
    </div>
  );
}

function AbResults({ variants }) {
  const [a, b] = variants;
  const enough = a.delivered >= 20 && b.delivered >= 20;
  const lead = a.open_rate === b.open_rate ? null : a.open_rate > b.open_rate ? 'A' : 'B';
  return (
    <div className="card">
      <div className="card-head">
        <h3>A/B test: subject line</h3>
        <span className="muted small">
          {!lead ? 'Tied so far' : enough ? `Subject ${lead} is winning on opens` : `Subject ${lead} is ahead, but the lists are small, so treat it as a hint`}
        </span>
      </div>
      <div className="ab-grid">
        {variants.map((v) => (
          <div key={v.variant} className={'ab-variant' + (lead === v.variant ? ' lead' : '')}>
            <div className="ab-label">Subject {v.variant}{lead === v.variant && <span className="badge green" style={{ marginLeft: 6 }}>Ahead</span>}</div>
            <div className="ab-subject"><TokenText text={v.subject} /></div>
            <div className="mini-kpis">
              <div><b>{v.delivered}</b><span>Delivered</span></div>
              <div><b>{pct(v.open_rate)}</b><span>Opened</span></div>
              <div><b>{pct(v.click_rate)}</b><span>Clicked</span></div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Stat({ label, value, sub, accent }) {
  return (
    <div className={'kpi' + (accent ? ' accent' : '')}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      <div className="kpi-sub">{sub}</div>
    </div>
  );
}

function Funnel({ steps }) {
  const max = Math.max(1, steps[0][1]);
  return (
    <div className="funnel">
      {steps.map(([l, n]) => (
        <div key={l} className="funnel-row">
          <span className="funnel-label">{l}</span>
          <div className="bar big"><span style={{ width: `${(n / max) * 100}%` }} /></div>
          <b>{n}</b>
        </div>
      ))}
    </div>
  );
}
