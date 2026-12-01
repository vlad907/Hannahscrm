import React, { useEffect, useState } from 'react';
import { api, go, pct, fmtDateTime, toast } from '../api.js';
import { PageHeader, Loading, StatusBadge, Icon, Empty } from '../components/ui.jsx';
import TemplatePicker from '../components/TemplatePicker.jsx';
import { TokenText } from '../components/Personalize.jsx';
import { createCampaign } from './Dashboard.jsx';

const TABS = [['all', 'All'], ['draft', 'Drafts'], ['scheduled', 'Scheduled'], ['sent', 'Sent']];

export default function Campaigns() {
  const [rows, setRows] = useState(null);
  const [tab, setTab] = useState('all');
  const [picking, setPicking] = useState(false);
  const load = () => api('/campaigns').then(setRows);
  useEffect(() => { load(); }, []);
  if (!rows) return <Loading />;

  const list = rows.filter((c) => tab === 'all' || c.status === tab || (tab === 'sent' && c.status === 'sending'));
  const open = (c) => go(`campaigns/${c.id}${['sent', 'sending'].includes(c.status) ? '/report' : ''}`);

  const duplicate = async (e, c) => {
    e.stopPropagation();
    const n = await api(`/campaigns/${c.id}/duplicate`, { method: 'POST' });
    toast('Campaign duplicated');
    go(`campaigns/${n.id}`);
  };
  const remove = async (e, c) => {
    e.stopPropagation();
    if (!confirm(`Delete "${c.name}"? This also deletes its report.`)) return;
    await api(`/campaigns/${c.id}`, { method: 'DELETE' });
    load();
  };

  return (
    <div className="page">
      <PageHeader title="Campaigns" subtitle="Create, schedule and track your email campaigns." actions={<button className="btn primary" onClick={() => setPicking(true)}>+ New campaign</button>} />
      <div className="tabs">
        {TABS.map(([k, l]) => (
          <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>
            {l} <span className="count">{rows.filter((c) => k === 'all' || c.status === k || (k === 'sent' && c.status === 'sending')).length}</span>
          </button>
        ))}
      </div>
      <div className="card flush">
        {list.length === 0 ? (
          <Empty title="No campaigns here yet">Start from a template built for service businesses.</Empty>
        ) : (
          <table className="table">
            <thead>
              <tr><th>Campaign</th><th>Status</th><th>Audience</th><th>Recipients</th><th>Open rate</th><th>Click rate</th><th>Date</th><th /></tr>
            </thead>
            <tbody>
              {list.map((c) => (
                <tr key={c.id} className="clickable" onClick={() => open(c)}>
                  <td>
                    <b>{c.name}</b>
                    <div className="muted small ellipsis"><TokenText text={c.subject || 'No subject yet'} /></div>
                  </td>
                  <td><StatusBadge status={c.status} /></td>
                  <td className="muted">{c.segment || 'All subscribers'}</td>
                  <td>{c.stats.recipients || c.recipient_count || '—'}</td>
                  <td>{c.stats.delivered ? pct(c.stats.open_rate) : '—'}</td>
                  <td>{c.stats.delivered ? pct(c.stats.click_rate) : '—'}</td>
                  <td className="muted small">
                    {c.status === 'scheduled' ? `Sends ${fmtDateTime(c.scheduled_at)}` : c.sent_at ? `Sent ${fmtDateTime(c.sent_at)}` : `Edited ${fmtDateTime(c.updated_at)}`}
                  </td>
                  <td className="actions">
                    <button className="icon-btn" title="Duplicate" onClick={(e) => duplicate(e, c)}><Icon name="copy" size={16} /></button>
                    <button className="icon-btn danger" title="Delete" onClick={(e) => remove(e, c)}><Icon name="trash" size={16} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {picking && <TemplatePicker onClose={() => setPicking(false)} onPick={(t) => createCampaign(t)} />}
    </div>
  );
}
