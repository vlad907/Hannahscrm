import React, { useEffect, useState } from 'react';
import { api, toast } from '../api.js';
import { PageHeader, Loading, Field, Icon } from '../components/ui.jsx';
import { SEGMENT_FIELDS, OPS, NO_VALUE_OPS } from '../../shared/segments.js';
import { formatDate } from '../../shared/personalize.js';

const PRESETS = [
  { name: 'Due for maintenance (12+ months)', description: 'No service in over a year', match: 'all', rules: [{ field: 'last_service_date', op: 'older_than_days', value: '365' }] },
  { name: 'Recent jobs: ask for review', description: 'Serviced in the last 7 days', match: 'all', rules: [{ field: 'last_service_date', op: 'within_days', value: '7' }] },
  { name: 'Water heater customers', description: 'Upsell tankless / flush service', match: 'any', rules: [{ field: 'equipment', op: 'contains', value: 'water heater' }, { field: 'service_type', op: 'contains', value: 'water heater' }] },
  { name: 'Non-members', description: 'Pitch your membership plan', match: 'all', rules: [{ field: 'membership', op: 'is_empty', value: '' }] },
];

export default function Segments() {
  const [list, setList] = useState(null);
  const [cur, setCur] = useState(null);
  const [preview, setPreview] = useState(null);

  const load = (selectId) =>
    api('/segments').then((l) => {
      setList(l);
      const pick = l.find((s) => s.id === selectId) || (cur && l.find((s) => s.id === cur.id)) || l[0];
      if (pick) setCur(pick);
    });
  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (!cur) return;
    const t = setTimeout(() => api('/segments/preview', { body: { match: cur.match, rules: cur.rules } }).then(setPreview), 250);
    return () => clearTimeout(t);
  }, [cur?.match, JSON.stringify(cur?.rules)]);

  if (!list) return <Loading />;

  const create = async (preset) => {
    const s = await api('/segments', { body: preset || { name: 'New segment', match: 'all', rules: [{ field: 'last_service_date', op: 'older_than_days', value: '180' }] } });
    load(s.id);
  };
  const save = async () => {
    await api(`/segments/${cur.id}`, { method: 'PUT', body: cur });
    toast('Segment saved');
    load(cur.id);
  };
  const remove = async () => {
    if (!confirm(`Delete segment "${cur.name}"?`)) return;
    await api(`/segments/${cur.id}`, { method: 'DELETE' });
    setCur(null);
    load();
  };
  const setRule = (i, p) => setCur({ ...cur, rules: cur.rules.map((r, j) => (j === i ? { ...r, ...p } : r)) });

  return (
    <div className="page">
      <PageHeader title="Segments" subtitle="Group customers by service history so the right people get the right email." actions={<button className="btn primary" onClick={() => create()}>+ New segment</button>} />
      <div className="split">
        <div className="card flush seg-list">
          {list.map((s) => (
            <button key={s.id} className={'seg-item' + (cur?.id === s.id ? ' active' : '')} onClick={() => setCur(s)}>
              <div><b>{s.name}</b><div className="muted small">{s.description}</div></div>
              <span className="count-pill">{s.count}</span>
            </button>
          ))}
          <div className="seg-presets">
            <div className="muted tiny upper">Quick start</div>
            {PRESETS.map((p) => <button key={p.name} className="link small" onClick={() => create(p)}>+ {p.name}</button>)}
          </div>
        </div>

        {cur ? (
          <div className="card">
            <div className="grid2">
              <Field label="Segment name"><input value={cur.name} onChange={(e) => setCur({ ...cur, name: e.target.value })} /></Field>
              <Field label="Description"><input value={cur.description || ''} onChange={(e) => setCur({ ...cur, description: e.target.value })} /></Field>
            </div>
            <div className="rule-head">
              Include contacts who match
              <select className="inline-select" value={cur.match} onChange={(e) => setCur({ ...cur, match: e.target.value })}>
                <option value="all">all</option>
                <option value="any">any</option>
              </select>
              of these conditions:
            </div>
            {cur.rules.map((r, i) => {
              const field = SEGMENT_FIELDS.find((f) => f.key === r.field) || SEGMENT_FIELDS[0];
              const ops = OPS[field.type];
              const isDays = ['older_than_days', 'within_days'].includes(r.op);
              return (
                <div key={i} className="rule">
                  <select value={r.field} onChange={(e) => { const f = SEGMENT_FIELDS.find((x) => x.key === e.target.value); setRule(i, { field: f.key, op: OPS[f.type][0][0], value: '' }); }}>
                    {SEGMENT_FIELDS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
                  </select>
                  <select value={r.op} onChange={(e) => setRule(i, { op: e.target.value })}>
                    {ops.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                  {!NO_VALUE_OPS.has(r.op) && (
                    isDays ? (
                      <span className="row gap"><input type="number" min="0" className="num" value={r.value} onChange={(e) => setRule(i, { value: e.target.value })} /> days</span>
                    ) : field.type === 'date' ? (
                      <input type="date" value={r.value} onChange={(e) => setRule(i, { value: e.target.value })} />
                    ) : (
                      <input value={r.value} placeholder="value" onChange={(e) => setRule(i, { value: e.target.value })} />
                    )
                  )}
                  <button className="icon-btn danger" onClick={() => setCur({ ...cur, rules: cur.rules.filter((_, j) => j !== i) })}><Icon name="x" size={16} /></button>
                </div>
              );
            })}
            <button className="link small" onClick={() => setCur({ ...cur, rules: [...cur.rules, { field: 'service_type', op: 'contains', value: '' }] })}>+ Add condition</button>

            <div className="seg-preview">
              <div><b className="big-num">{preview?.count ?? '…'}</b> <span className="muted">of {preview?.total} subscribed contacts match</span></div>
              <div className="sample-list">
                {preview?.sample.map((c) => (
                  <div key={c.id} className="sample">
                    <b>{[c.first_name, c.last_name].filter(Boolean).join(' ') || c.email}</b>
                    <span className="muted small">{c.service_type} · {formatDate(c.last_service_date) || 'no service date'} · {c.city}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="row gap">
              <button className="btn primary" onClick={save}>Save segment</button>
              <button className="btn danger-text" onClick={remove}>Delete</button>
            </div>
          </div>
        ) : (
          <div className="card"><p className="muted">Create a segment to get started.</p></div>
        )}
      </div>
    </div>
  );
}
