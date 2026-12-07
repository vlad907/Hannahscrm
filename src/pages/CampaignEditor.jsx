import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api, go, toast } from '../api.js';
import { Loading, Icon, StatusBadge, Modal, Field, Toggle } from '../components/ui.jsx';
import { TokenField, TokenText } from '../components/Personalize.jsx';
import TemplatePicker from '../components/TemplatePicker.jsx';
import { AiSubjects } from '../components/Ai.jsx';
import EmailDesigner from './EmailDesigner.jsx';
import { contactVars, merge, slugify, unknownTokens } from '../../shared/personalize.js';

export default function CampaignEditor({ id }) {
  const [c, setC] = useState(null);
  const [segments, setSegments] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [settings, setSettings] = useState({});
  const [previewId, setPreviewId] = useState(null);
  const [audience, setAudience] = useState(null);
  const [open, setOpen] = useState(null);
  const [saveState, setSaveState] = useState('saved');
  const [modal, setModal] = useState(null); // 'test' | 'schedule' | 'send' | 'templates' | 'designer'
  const [previewHtml, setPreviewHtml] = useState('');
  const dirty = useRef(false);

  useEffect(() => {
    Promise.all([api(`/campaigns/${id}`), api('/segments'), api('/contacts?limit=100&status=subscribed'), api('/settings')]).then(([camp, segs, cons, s]) => {
      if (['sent', 'sending'].includes(camp.status)) return go(`campaigns/${id}/report`);
      setC(camp);
      setSegments(segs);
      setContacts(cons.rows);
      setSettings(s);
      setPreviewId(cons.rows.find((r) => r.first_name)?.id ?? cons.rows[0]?.id ?? null);
      if (!camp.subject) setOpen('subject');
    });
  }, [id]);

  const update = (patch) => {
    dirty.current = true;
    setSaveState('unsaved');
    setC((prev) => ({ ...prev, ...patch }));
  };

  // autosave
  useEffect(() => {
    if (!c || !dirty.current) return;
    const t = setTimeout(save, 900);
    return () => clearTimeout(t);
  }, [c]);

  async function save() {
    if (!dirty.current) return c;
    dirty.current = false;
    setSaveState('saving');
    try {
      const { status, ...body } = c;
      await api(`/campaigns/${id}`, { method: 'PUT', body });
      setSaveState('saved');
    } catch (e) {
      setSaveState('error');
      toast(e.message, 'error');
    }
  }

  // audience size
  useEffect(() => {
    if (!c) return;
    api('/audience', { body: { segment_id: c.segment_id, exclude_segment_id: c.exclude_segment_id } }).then(setAudience);
  }, [c?.segment_id, c?.exclude_segment_id]);

  // email thumbnail preview
  useEffect(() => {
    if (!c) return;
    const t = setTimeout(() => {
      api('/preview', { body: { ...c, contact_id: previewId } }).then((r) => setPreviewHtml(r.html));
    }, 400);
    return () => clearTimeout(t);
  }, [c?.blocks, c?.utm_enabled, c?.utm_source, c?.utm_medium, c?.utm_campaign, c?.utm_content, previewId]);

  const previewContact = contacts.find((x) => x.id === previewId) || {};
  const vars = useMemo(() => contactVars(previewContact, settings), [previewContact, settings]);

  if (!c) return <Loading />;

  const locked = c.status === 'scheduled';
  const segName = (sid) => segments.find((s) => s.id === Number(sid))?.name;
  const steps = {
    to: audience?.count > 0,
    from: !!(c.from_name && c.from_email),
    subject: !!c.subject?.trim() && unknownTokens(c.subject).length === 0,
    content: c.blocks.length > 0,
    tracking: true,
  };
  const ready = steps.to && steps.from && steps.subject && steps.content;

  const rename = (name) => {
    const patch = { name };
    if (!c.utm_campaign || c.utm_campaign === slugify(c.name)) patch.utm_campaign = slugify(name);
    update(patch);
  };


  const sectionCtx = { open, setOpen, steps, locked };

  const contactPicker = (
    <select className="inline-select" value={previewId ?? ''} onChange={(e) => setPreviewId(Number(e.target.value))}>
      {contacts.map((x) => (
        <option key={x.id} value={x.id}>
          {[x.first_name, x.last_name].filter(Boolean).join(' ') || x.email}
          {!x.first_name ? ' (no first name)' : ''}
        </option>
      ))}
    </select>
  );

  return (
    <div className="page narrow">
      <div className="editor-top">
        <button className="icon-btn" onClick={() => go('campaigns')} title="Back to campaigns"><Icon name="back" /></button>
        <input className="title-input" value={c.name} onChange={(e) => rename(e.target.value)} disabled={locked} />
        <StatusBadge status={c.status} />
        <span className={'save-state ' + saveState}>{{ saved: 'All changes saved', saving: 'Saving…', unsaved: 'Unsaved', error: 'Save failed' }[saveState]}</span>
        <div className="grow" />
        <button className="btn" onClick={async () => { await save(); setModal('test'); }}>Send test</button>
        {locked ? (
          <button className="btn" onClick={async () => setC({ ...(await api(`/campaigns/${id}/unschedule`, { method: 'POST' })) })}>Cancel schedule</button>
        ) : (
          <>
            <button className="btn" disabled={!ready} onClick={async () => { await save(); setModal('schedule'); }}>Schedule</button>
            <button className="btn primary" disabled={!ready} onClick={async () => { await save(); setModal('send'); }}>Send now</button>
          </>
        )}
      </div>

      {locked && (
        <div className="callout info">
          <div className="grow">
            This campaign is scheduled to send <b>{new Date(c.scheduled_at).toLocaleString()}</b>. Cancel the schedule to make changes.
          </div>
        </div>
      )}

      {/* ---------- TO ---------- */}
      <Section ctx={sectionCtx}
        k="to"
        title="To"
        summary={
          <>
            {c.segment_id ? <b>{segName(c.segment_id)}</b> : <b>All subscribed contacts</b>}
            {c.exclude_segment_id ? <> excluding <b>{segName(c.exclude_segment_id)}</b></> : null}
            {audience && <> · approximately <b>{audience.count}</b> contacts</>}
          </>
        }
      >
        <Field label="Who are you sending this campaign to?">
          <select value={c.segment_id ?? ''} onChange={(e) => update({ segment_id: e.target.value ? Number(e.target.value) : null })}>
            <option value="">All subscribed contacts</option>
            {segments.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.count})</option>)}
          </select>
        </Field>
        <Field label="Exclude (optional)" hint="e.g. exclude Members from a membership sales email.">
          <select value={c.exclude_segment_id ?? ''} onChange={(e) => update({ exclude_segment_id: e.target.value ? Number(e.target.value) : null })}>
            <option value="">Don't exclude anyone</option>
            {segments.filter((s) => s.id !== c.segment_id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        <div className="audience-box">
          Campaign will be sent to approximately <b>{audience?.count ?? '…'}</b> contacts. Unsubscribed contacts are always skipped.
          {audience?.sample?.length > 0 && <div className="muted small">Including {audience.sample.map((s) => s.name || s.email).join(', ')}{audience.count > audience.sample.length ? '…' : ''}</div>}
        </div>
        <a href="#/segments" className="small">+ Build a new segment</a>
      </Section>

      {/* ---------- FROM ---------- */}
      <Section ctx={sectionCtx} k="from" title="From" summary={c.from_email ? <><b>{c.from_name}</b> &lt;{c.from_email}&gt;{c.reply_to ? <> · replies to {c.reply_to}</> : null}</> : 'Who is sending this campaign?'}>
        <div className="grid2">
          <Field label="From name" hint="Customers recognize your business name best."><input value={c.from_name || ''} onChange={(e) => update({ from_name: e.target.value })} /></Field>
          <Field label="From email"><input type="email" value={c.from_email || ''} onChange={(e) => update({ from_email: e.target.value })} placeholder="hello@yourcompany.com" /></Field>
        </div>
        <Field label="Reply-to email" hint="Where customer replies go. Use an inbox your office actually checks.">
          <input type="email" value={c.reply_to || ''} onChange={(e) => update({ reply_to: e.target.value })} placeholder="office@yourcompany.com" />
        </Field>
      </Section>

      {/* ---------- SUBJECT ---------- */}
      <Section ctx={sectionCtx} k="subject" title="Subject" summary={c.subject ? <><TokenText text={c.subject} />{c.ab_enabled && c.subject_b?.trim() ? <> · <span className="badge blue">A/B test</span></> : null}</> : 'Write a subject line that gets opened'}>
        <PersonalizeHelp />
        <Field label="Subject line">
          <TokenField value={c.subject} onChange={(v) => update({ subject: v })} vars={vars} placeholder="e.g. {{first_name|Hi}}, your AC tune-up is due" />
        </Field>
        <AiSubjects
          source={c}
          audience={c.segment_id ? segName(c.segment_id) : 'all customers'}
          onUse={(o) => update({ subject: o.subject, preview_text: o.preview_text })}
          onUseB={c.subject?.trim() ? (o) => update({ ab_enabled: true, subject_b: o.subject }) : null}
        />
        <div className="ab-box">
          <Toggle checked={c.ab_enabled} onChange={(v) => update({ ab_enabled: v })} label="A/B test the subject line" />
          {c.ab_enabled && (
            <>
              <p className="muted small">Half your audience (picked at random) gets subject A above, the other half gets subject B. The report shows which one got more opens and clicks.</p>
              <Field label="Subject line B">
                <TokenField value={c.subject_b || ''} onChange={(v) => update({ subject_b: v })} vars={vars} placeholder="Try a different angle, e.g. a question or an offer" />
              </Field>
              {c.subject_b?.trim() && <div className="muted small">B preview: <b style={{ color: 'var(--text)' }}>{merge(c.subject_b, vars)}</b></div>}
            </>
          )}
        </div>
        <Field label="Preview text" hint="The grey line shown after the subject in most inboxes.">
          <TokenField value={c.preview_text} onChange={(v) => update({ preview_text: v })} vars={vars} placeholder="Book before the summer rush and save $30" />
        </Field>
        <div className="inbox-preview">
          <div className="inbox-label">
            Inbox preview for {contactPicker}
          </div>
          <div className="inbox-row">
            <div className="avatar">{(c.from_name || '?')[0]}</div>
            <div className="grow ellipsis">
              <div className="inbox-from">{c.from_name || 'Your company'}</div>
              <div className="ellipsis"><b>{merge(c.subject, vars) || 'Your subject line'}</b> <span className="muted">— {merge(c.preview_text, vars)}</span></div>
            </div>
            <div className="muted small">9:41 AM</div>
          </div>
        </div>
      </Section>

      {/* ---------- CONTENT ---------- */}
      <Section ctx={sectionCtx} k="content" title="Email content" summary={c.blocks.length ? `${c.blocks.length} blocks · personalized for each customer` : 'Design the content for your email'}>
        <div className="content-step">
          <div className="thumb">
            {previewHtml ? <iframe sandbox="allow-popups allow-popups-to-escape-sandbox" title="preview" srcDoc={previewHtml} /> : <div className="thumb-empty">No content yet</div>}
          </div>
          <div className="content-actions">
            <p className="muted">Drag-free block editor: headings, text, buttons, coupons, review stars and more. Personalize any text with customer info.</p>
            <button className="btn primary" onClick={() => setModal('designer')}>{c.blocks.length ? 'Edit design' : 'Design email'}</button>
            <button className="btn" onClick={() => setModal('templates')}>Choose a template</button>
            <div className="muted small" style={{ marginTop: 8 }}>Previewing as {contactPicker}</div>
          </div>
        </div>
      </Section>

      {/* ---------- TRACKING ---------- */}
      <Section ctx={sectionCtx} k="tracking" title="Tracking" summary={c.utm_enabled ? <>Opens &amp; clicks tracked · UTM: <code>utm_source={c.utm_source}</code> <code>utm_medium={c.utm_medium}</code> <code>utm_campaign={c.utm_campaign}</code></> : 'Opens & clicks tracked · UTM tags off'}>
        <Toggle checked={c.utm_enabled} onChange={(v) => update({ utm_enabled: v })} label="Add UTM tags to every link (built-in UTM tracker)" />
        <p className="muted small">UTM tags tell Google Analytics, your booking tool, or ServiceTitan's lead source reports that a booking came from <i>this</i> email. Opens and clicks are always tracked in your campaign report.</p>
        {c.utm_enabled && (
          <>
            <div className="grid2">
              <Field label="utm_source"><input value={c.utm_source || ''} onChange={(e) => update({ utm_source: slugify(e.target.value) })} /></Field>
              <Field label="utm_medium"><input value={c.utm_medium || ''} onChange={(e) => update({ utm_medium: slugify(e.target.value) })} /></Field>
              <Field label="utm_campaign"><input value={c.utm_campaign || ''} onChange={(e) => update({ utm_campaign: slugify(e.target.value) })} /></Field>
              <Field label="utm_content (optional)" hint="Use for A/B versions, e.g. version_a"><input value={c.utm_content || ''} onChange={(e) => update({ utm_content: slugify(e.target.value) })} /></Field>
            </div>
            <div className="utm-example">
              <div className="muted small">Example: your booking link will become</div>
              <code>{utmExample(settings.booking_url || 'https://yourcompany.com/book', c)}</code>
            </div>
          </>
        )}
      </Section>

      {!ready && !locked && (
        <p className="muted small center">Finish the steps without a green check to enable sending.</p>
      )}

      {modal === 'templates' && (
        <TemplatePicker
          onClose={() => setModal(null)}
          onPick={(t) => {
            if (c.blocks.length && !confirm('Replace your current email content with this template?')) return;
            update({ blocks: t.blocks, subject: c.subject || t.subject, preview_text: c.preview_text || t.preview_text });
            setModal(null);
          }}
        />
      )}
      {modal === 'designer' && (
        <EmailDesigner
          campaign={c}
          contacts={contacts}
          settings={settings}
          previewId={previewId}
          setPreviewId={setPreviewId}
          onChange={(blocks) => update({ blocks })}
          onMeta={(m) => update(m)}
          audience={c.segment_id ? segName(c.segment_id) : 'all customers'}
          onClose={() => setModal(null)}
        />
      )}
      {modal === 'test' && <TestModal c={c} contacts={contacts} previewId={previewId} onClose={() => setModal(null)} />}
      {modal === 'schedule' && <ScheduleModal c={c} audience={audience} onClose={() => setModal(null)} onDone={(camp) => { setC(camp); setModal(null); }} />}
      {modal === 'send' && <SendModal c={c} audience={audience} segName={segName} onClose={() => setModal(null)} />}
    </div>
  );
}

function utmExample(url, c) {
  try {
    const u = new URL(url);
    for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content']) if (c[k] && !u.searchParams.has(k)) u.searchParams.set(k, c[k]);
    return u.toString();
  } catch {
    return url;
  }
}

function PersonalizeHelp() {
  const [show, setShow] = useState(() => localStorage.getItem('hide-pz-help') !== '1');
  if (!show) return <button className="link small" onClick={() => setShow(true)}>How do personalized names work?</button>;
  return (
    <div className="help-box">
      <div className="help-title">How personalization works</div>
      <ol>
        <li>Click where you want the name to go, then click <b>{'{ }'} Personalize</b> and pick <b>First name</b>.</li>
        <li>It inserts a tag like <code>{'{{first_name|there}}'}</code>. Each customer gets their own name in its place.</li>
        <li>The word after the <code>|</code> is the <b>fallback</b>: used when a customer has no first name, so nobody gets “Hi ,”.</li>
      </ol>
      <div className="help-example">
        <code>{'Hi {{first_name|there}}, your {{equipment|system}} is due'}</code>
        <span>→ “Hi Maria, your Carrier AC unit is due”</span>
        <span>→ “Hi there, your system is due” (no data)</span>
      </div>
      <button className="link small" onClick={() => { localStorage.setItem('hide-pz-help', '1'); setShow(false); }}>Got it, hide this</button>
    </div>
  );
}

function TestModal({ c, contacts, previewId, onClose }) {
  const [to, setTo] = useState(localStorage.getItem('test-email') || '');
  const [cid, setCid] = useState(previewId);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      localStorage.setItem('test-email', to);
      const r = await api(`/campaigns/${c.id}/test`, { body: { to, contact_id: cid } });
      toast(r.mode === 'dev' ? 'Test saved to the Outbox (dev mode: no SMTP configured)' : `Test sent to ${to}`);
      onClose();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Send a test email" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!to || busy} onClick={send}>{busy ? 'Sending…' : 'Send test'}</button></>}>
      <Field label="Send to"><input type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="you@yourcompany.com" autoFocus /></Field>
      <Field label="Personalize it as" hint="See exactly what this customer will get, including their name and service history.">
        <select value={cid ?? ''} onChange={(e) => setCid(Number(e.target.value))}>
          {contacts.map((x) => <option key={x.id} value={x.id}>{[x.first_name, x.last_name].filter(Boolean).join(' ') || x.email}</option>)}
        </select>
      </Field>
    </Modal>
  );
}

function ScheduleModal({ c, audience, onClose, onDone }) {
  const def = new Date(Date.now() + 86400000);
  def.setHours(9, 0, 0, 0);
  const local = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const [when, setWhen] = useState(local(def));
  const go2 = async () => {
    try {
      const camp = await api(`/campaigns/${c.id}/schedule`, { body: { scheduled_at: new Date(when).toISOString() } });
      toast('Campaign scheduled');
      onDone(camp);
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  return (
    <Modal title="Schedule campaign" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={go2}>Schedule</button></>}>
      <Field label="Send at" hint="Tip: Tuesday–Thursday mornings get the best open rates for home services.">
        <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
      </Field>
      <p className="muted small">Will send to approximately {audience?.count} contacts. The app must be running at that time.</p>
    </Modal>
  );
}

function SendModal({ c, audience, segName, onClose }) {
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      await api(`/campaigns/${c.id}/send`, { method: 'POST' });
      toast('Sending! Watch the results come in.');
      go(`campaigns/${c.id}/report`);
    } catch (e) {
      toast(e.message, 'error');
      setBusy(false);
    }
  };
  return (
    <Modal title="Ready to send?" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Not yet</button><button className="btn primary" disabled={busy} onClick={send}>{busy ? 'Sending…' : `Send to ${audience?.count} contacts`}</button></>}>
      <dl className="review-list">
        <dt>To</dt><dd>{c.segment_id ? segName(c.segment_id) : 'All subscribed contacts'} ({audience?.count})</dd>
        <dt>From</dt><dd>{c.from_name} &lt;{c.from_email}&gt;</dd>
        <dt>Subject</dt><dd><TokenText text={c.subject} /></dd>
        {c.ab_enabled && c.subject_b?.trim() && <><dt>Subject B</dt><dd><TokenText text={c.subject_b} /> <span className="muted small">(50/50 split)</span></dd></>}
        <dt>Tracking</dt><dd>Opens, clicks{c.utm_enabled ? ', UTM tags' : ''}</dd>
      </dl>
      <p className="muted small">Once sent, a campaign can't be edited. Send yourself a test first if you haven't.</p>
    </Modal>
  );
}

function Section({ ctx, k, title, summary, children }) {
  const { open, setOpen, steps, locked } = ctx;
  return (
    <section className={'step' + (open === k ? ' open' : '')}>
      <div className="step-head" onClick={() => !locked && setOpen(open === k ? null : k)}>
        <span className={'step-check' + (steps[k] ? ' done' : '')}>{steps[k] ? <Icon name="check" size={16} /> : null}</span>
        <div className="grow">
          <div className="step-title">{title}</div>
          {open !== k && <div className="step-summary">{summary}</div>}
        </div>
        {!locked && <button className="btn sm">{open === k ? 'Done' : 'Edit'}</button>}
      </div>
      {open === k && <div className="step-body">{children}</div>}
    </section>
  );
}
