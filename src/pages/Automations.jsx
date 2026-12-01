import React, { useEffect, useState } from 'react';
import { api, go, pct, toast } from '../api.js';
import { PageHeader, Loading, Icon } from '../components/ui.jsx';
import { AUTOMATION_RECIPES, recipeById } from '../../shared/templates.js';
import { describeTrigger } from '../../shared/automations.js';

export async function createAutomation(recipeId) {
  const a = await api('/automations', { body: recipeById(recipeId) });
  go(`automations/${a.id}`);
}

export default function Automations() {
  const [rows, setRows] = useState(null);
  const load = () => api('/automations').then(setRows);
  useEffect(() => { load(); }, []);
  if (!rows) return <Loading />;

  const toggle = async (e, a) => {
    e.stopPropagation();
    if (a.status === 'active') {
      await api(`/automations/${a.id}/pause`, { method: 'POST' });
      toast('Automation paused');
      load();
    } else go(`automations/${a.id}`); // activation asks about catch-up, so do it on the detail page
  };
  const remove = async (e, a) => {
    e.stopPropagation();
    if (!confirm(`Delete "${a.name}" and its history?`)) return;
    await api(`/automations/${a.id}`, { method: 'DELETE' });
    load();
  };

  return (
    <div className="page">
      <PageHeader
        title="Automations"
        subtitle="Emails that send themselves based on each customer's service history. Set one up once and it runs every day."
        actions={<button className="btn primary" onClick={() => createAutomation()}>+ New automation</button>}
      />

      {rows.length > 0 && (
        <div className="auto-list">
          {rows.map((a) => (
            <div key={a.id} className="auto-row" onClick={() => go(`automations/${a.id}`)}>
              <span className={'auto-dot ' + a.status} />
              <div className="grow">
                <div className="auto-name">{a.name}</div>
                <div className="muted small">
                  {describeTrigger(a)}{a.segment ? ` · only ${a.segment}` : ''}
                </div>
              </div>
              <Metric label="Sent" value={a.stats.recipients} />
              <Metric label="Opened" value={a.stats.delivered ? pct(a.stats.open_rate) : '—'} />
              <Metric label="Clicked" value={a.stats.delivered ? pct(a.stats.click_rate) : '—'} />
              <Metric label="Next 30 days" value={a.upcoming_count} />
              <button className={'btn sm' + (a.status === 'active' ? '' : ' primary')} onClick={(e) => toggle(e, a)}>
                {a.status === 'active' ? 'Pause' : 'Turn on'}
              </button>
              <button className="icon-btn danger" title="Delete" onClick={(e) => remove(e, a)}><Icon name="trash" size={16} /></button>
            </div>
          ))}
        </div>
      )}

      <h3 className="section-title">{rows.length ? 'Add another' : 'Start with a recipe'}</h3>
      <p className="muted" style={{ marginTop: 0 }}>The five automations that pay for themselves at a service company. Each comes with a finished, personalized email.</p>
      <div className="template-grid">
        {AUTOMATION_RECIPES.map((r) => (
          <button key={r.id} className="template-card" onClick={() => createAutomation(r.id)}>
            <div className="template-emoji">{r.emoji}</div>
            <div className="template-name">{r.name}</div>
            <div className="muted small">{r.description}</div>
            <div className="template-subject small"><b>When:</b> {describeTrigger(r)}</div>
          </button>
        ))}
      </div>
    </div>
  );
}

function Metric({ label, value }) {
  return (
    <div className="auto-metric">
      <b>{value}</b>
      <span>{label}</span>
    </div>
  );
}
