import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api, go, pct, fmtDateTime, toast, IS_DEMO } from '../api.js';
import { Loading, Icon, Modal, Field } from '../components/ui.jsx';
import { TokenField } from '../components/Personalize.jsx';
import EmailDesigner from './EmailDesigner.jsx';
import { AiSubjects } from '../components/Ai.jsx';
import { contactVars, merge, formatDate } from '../../shared/personalize.js';
import { TRIGGERS, describeTrigger } from '../../shared/automations.js';

export default function AutomationEditor({ id }) {
  const [a, setA] = useState(null);
  const [segments, setSegments] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [settings, setSettings] = useState({});
  const [previewId, setPreviewId] = useState(null);
  const [previewHtml, setPreviewHtml] = useState('');
  const [modal, setModal] = useState(null); // 'designer' | 'activate' | 'test'
  const [saveState, setSaveState] = useState('saved');
  const dirty = useRef(false);

  const refresh = () => api(`/automations/${id}`);

  useEffect(() => {
    Promise.all([refresh(), api('/segments'), api('/contacts?limit=100&status=subscribed'), api('/settings')])
      .then(([auto, segs, cons, s]) => {
        setA(auto);
        setSegments(segs);
        setContacts(cons.rows);
        setSettings(s);
        setPreviewId(cons.rows.find((r) => r.first_name)?.id ?? cons.rows[0]?.id ?? null);
      })
      .catch(() => go('automations'));
  }, [id]);

  const update = (patch) => {
    dirty.current = true;
    setSaveState('unsaved');
    setA((prev) => ({ ...prev, ...patch }));
  };

  useEffect(() => {
    if (!a || !dirty.current) return;
    const t = setTimeout(save, 800);
    return () => clearTimeout(t);
  }, [a]);

  async function save() {
    if (!dirty.current) return;
    dirty.current = false;
    setSaveState('saving');
    try {
      const fresh = await api(`/automations/${id}`, { method: 'PUT', body: a });
      // keep what the user is typing; take the server's recalculated numbers
      if (!dirty.current) setA((prev) => ({ ...prev, upcoming: fresh.upcoming, upcoming_count: fresh.upcoming_count, catch_up: fresh.catch_up, segment: fresh.segment }));
      setSaveState('saved');
    } catch (e) {
      setSaveState('error');
      toast(e.message, 'error');
    }
  }

  useEffect(() => {
    if (!a) return;
    const t = setTimeout(() => api('/preview', { body: { ...a, contact_id: previewId } }).then((r) => setPreviewHtml(r.html)), 400);
    return () => clearTimeout(t);
  }, [a?.blocks, previewId]);

  const previewContact = contacts.find((x) => x.id === previewId) || {};
  const vars = useMemo(() => contactVars(previewContact, settings), [previewContact, settings]);

  if (!a) return <Loading />;
  const active = a.status === 'active';
  const ready = a.subject?.trim() && a.from_email && a.blocks.length > 0;

  const pause = async () => {
    setA(await api(`/automations/${id}/pause`, { method: 'POST' }));
    toast('Automation paused. Nothing will send until you turn it back on.');
  };

  return (
    <div className="page">
      <div className="editor-top">
        <button className="icon-btn" onClick={() => go('automations')} title="Back to automations"><Icon name="back" /></button>
        <input className="title-input" value={a.name} onChange={(e) => update({ name: e.target.value })} />
        <span className={'badge ' + (active ? 'green' : 'gray')}>{active ? 'Active' : 'Paused'}</span>
        <span className={'save-state ' + saveState}>{{ saved: 'All changes saved', saving: 'Saving…', unsaved: 'Unsaved', error: 'Save failed' }[saveState]}</span>
        <div className="grow" />
        <button className="btn" onClick={async () => { await save(); setModal('test'); }}>Send test</button>
        {active ? (
          <button className="btn" onClick={pause}>Pause</button>
        ) : (
          <button className="btn primary" disabled={!ready} onClick={async () => { await save(); setA(await refresh()); setModal('activate'); }}>Turn on</button>
        )}
      </div>

      <div className="auto-layout">
        <div>
          <div className="card">
            <h3>When to send</h3>
            <div className="trigger-sentence">
              Send this email
              <input type="number" min="0" className="num" value={a.trigger_days} onChange={(e) => update({ trigger_days: Math.max(0, Number(e.target.value) || 0) })} />
              days
              <select className="inline-select" value={a.trigger_type} onChange={(e) => update({ trigger_type: e.target.value })}>
                {Object.entries(TRIGGERS).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}
              </select>
            </div>
            <div className="trigger-sentence">
              to
              <select className="inline-select" value={a.segment_id ?? ''} onChange={(e) => update({ segment_id: e.target.value ? Number(e.target.value) : null })}>
                <option value="">every customer</option>
                {segments.map((s) => <option key={s.id} value={s.id}>only “{s.name}”</option>)}
              </select>
            </div>
            <p className="muted small" style={{ marginBottom: 0 }}>
              {a.trigger_type === 'after_service'
                ? 'Each customer gets it once per visit. When their last service date changes (a new job is imported), the clock starts again.'
                : 'Each customer gets it once.'}{' '}
              Unsubscribed customers are always skipped.
            </p>
          </div>

          <div className="card">
            <h3>Subject</h3>
            <Field label="Subject line">
              <TokenField value={a.subject} onChange={(v) => update({ subject: v })} vars={vars} />
            </Field>
            <Field label="Preview text">
              <TokenField value={a.preview_text} onChange={(v) => update({ preview_text: v })} vars={vars} />
            </Field>
            <AiSubjects source={a} audience={a.segment || 'all customers'} onUse={(o) => update({ subject: o.subject, preview_text: o.preview_text })} />
            <div className="muted small">
              {previewContact.first_name || 'This customer'} would see: <b style={{ color: 'var(--text)' }}>{merge(a.subject, vars) || '(no subject)'}</b>
            </div>
          </div>

          <div className="card">
            <h3>Email content</h3>
            <div className="content-step">
              <div className="thumb">{previewHtml ? <iframe sandbox="allow-popups allow-popups-to-escape-sandbox" title="preview" srcDoc={previewHtml} /> : <div className="thumb-empty">No content yet</div>}</div>
              <div className="content-actions">
                <p className="muted">Personalized for each customer with their name, equipment, technician and last service date.</p>
                <button className="btn primary" onClick={() => setModal('designer')}>Edit design</button>
                <div className="muted small">
                  Previewing as{' '}
                  <select className="inline-select" value={previewId ?? ''} onChange={(e) => setPreviewId(Number(e.target.value))}>
                    {contacts.map((x) => <option key={x.id} value={x.id}>{[x.first_name, x.last_name].filter(Boolean).join(' ') || x.email}</option>)}
                  </select>
                </div>
              </div>
            </div>
          </div>

          <div className="card">
            <h3>From</h3>
            <div className="grid2">
              <Field label="From name"><input value={a.from_name || ''} onChange={(e) => update({ from_name: e.target.value })} /></Field>
              <Field label="From email"><input type="email" value={a.from_email || ''} onChange={(e) => update({ from_email: e.target.value })} /></Field>
            </div>
            <Field label="Reply-to email"><input type="email" value={a.reply_to || ''} onChange={(e) => update({ reply_to: e.target.value })} /></Field>
          </div>
        </div>

        <div>
          <div className="card">
            <div className="card-head"><h3>Performance</h3>{IS_DEMO && a.stats.recipients > 0 && <span className="muted tiny">simulated in demo</span>}</div>
            <div className="mini-kpis">
              <div><b>{a.stats.recipients}</b><span>Sent</span></div>
              <div><b>{a.stats.delivered ? pct(a.stats.open_rate) : '—'}</b><span>Opened</span></div>
              <div><b>{a.stats.delivered ? pct(a.stats.click_rate) : '—'}</b><span>Clicked</span></div>
            </div>
            {a.links?.length > 0 && (
              <div className="muted small" style={{ marginTop: 10 }}>
                Top link: <b>{a.links[0].url.split('?')[0]}</b> ({a.links[0].clicks} clicks)
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-head"><h3>Coming up (next 30 days)</h3><span className="count-pill">{a.upcoming_count}</span></div>
            {!active && <p className="muted small" style={{ marginTop: 0 }}>Paused: these will only send if the automation is on.</p>}
            {a.upcoming?.length ? (
              <div className="mini-list">
                {a.upcoming.map((u) => (
                  <div key={u.id} className="mini-row">
                    <div><b>{u.name}</b><div className="muted tiny">{u.service_type}</div></div>
                    <span className="muted small">{formatDate(u.date)}</span>
                  </div>
                ))}
                {a.upcoming_count > a.upcoming.length && <div className="muted tiny">and {a.upcoming_count - a.upcoming.length} more</div>}
              </div>
            ) : (
              <p className="muted small">Nobody is scheduled in the next 30 days. {describeTrigger(a)}, customers will appear here.</p>
            )}
          </div>

          <div className="card">
            <div className="card-head"><h3>Recently sent</h3></div>
            {a.recent?.length ? (
              <div className="mini-list">
                {a.recent.map((r) => (
                  <div key={r.id} className="mini-row">
                    <div className="ellipsis"><b>{[r.first_name, r.last_name].filter(Boolean).join(' ') || r.email}</b><div className="muted tiny ellipsis">{r.subject}</div></div>
                    <span className="row gap">
                      {r.clicked_at ? <span className="badge green">Clicked</span> : r.opened_at ? <span className="badge blue">Opened</span> : <span className="muted tiny">{fmtDateTime(r.created_at)}</span>}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted small">Nothing sent yet.</p>
            )}
          </div>
        </div>
      </div>

      {modal === 'designer' && (
        <EmailDesigner campaign={a} contacts={contacts} settings={settings} previewId={previewId} setPreviewId={setPreviewId} onChange={(blocks) => update({ blocks })} onMeta={(m) => update(m)} audience={a.segment || 'all customers'} onClose={() => setModal(null)} />
      )}
      {modal === 'activate' && <ActivateModal a={a} onClose={() => setModal(null)} onDone={(fresh) => { setA(fresh); setModal(null); }} />}
      {modal === 'test' && <TestModal a={a} contacts={contacts} previewId={previewId} onClose={() => setModal(null)} />}
    </div>
  );
}

function ActivateModal({ a, onClose, onDone }) {
  const [catchUp, setCatchUp] = useState(false);
  const [busy, setBusy] = useState(false);
  const now = a.catch_up?.d0 || 0;
  const extra = (a.catch_up?.d30 || 0) - now;
  const go2 = async () => {
    setBusy(true);
    try {
      const fresh = await api(`/automations/${a.id}/activate`, { body: { catch_up_days: catchUp ? 30 : 0 } });
      toast(fresh.stats.recipients ? `Automation is on. ${fresh.stats.recipients} ${fresh.stats.recipients === 1 ? 'email' : 'emails'} sent or on the way.` : 'Automation is on.');
      onDone(fresh);
    } catch (e) {
      toast(e.message, 'error');
      setBusy(false);
    }
  };
  return (
    <Modal title={`Turn on “${a.name}”?`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Not yet</button><button className="btn primary" disabled={busy} onClick={go2}>{busy ? 'Turning on…' : 'Turn on'}</button></>}>
      <p style={{ marginTop: 0 }}>
        From today, customers get this email <b>{describeTrigger(a).replace(/^The/, 'the')}</b>{a.segment ? <> (only “{a.segment}”)</> : null}. It checks every few minutes while the app is running.
      </p>
      <ul className="plain-list">
        <li><b>{now}</b> {now === 1 ? 'customer reaches' : 'customers reach'} that point today and will be emailed right away.</li>
        <li><b>{a.upcoming_count}</b> more are coming up in the next 30 days.</li>
      </ul>
      {extra > 0 && (
        <label className="check-card">
          <input type="checkbox" checked={catchUp} onChange={(e) => setCatchUp(e.target.checked)} />
          <span>
            <b>Also catch up on the last 30 days</b>
            <span className="muted small"> Send now to {extra} more {extra === 1 ? 'customer' : 'customers'} who passed that point recently. Older customers are never emailed by surprise.</span>
          </span>
        </label>
      )}
    </Modal>
  );
}

function TestModal({ a, contacts, previewId, onClose }) {
  const [to, setTo] = useState(localStorage.getItem('test-email') || '');
  const [cid, setCid] = useState(previewId);
  const send = async () => {
    try {
      localStorage.setItem('test-email', to);
      const r = await api(`/automations/${a.id}/test`, { body: { to, contact_id: cid } });
      toast(r.mode === 'dev' ? 'Test saved to the Outbox' : `Test sent to ${to}`);
      onClose();
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  return (
    <Modal title="Send a test email" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!to} onClick={send}>Send test</button></>}>
      <Field label="Send to"><input type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="you@yourcompany.com" autoFocus /></Field>
      <Field label="Personalize it as">
        <select value={cid ?? ''} onChange={(e) => setCid(Number(e.target.value))}>
          {contacts.map((x) => <option key={x.id} value={x.id}>{[x.first_name, x.last_name].filter(Boolean).join(' ') || x.email}</option>)}
        </select>
      </Field>
    </Modal>
  );
}
