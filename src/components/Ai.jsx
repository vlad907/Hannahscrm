import React, { useState } from 'react';
import { api, toast } from '../api.js';
import { Modal } from './ui.jsx';
import { TokenText } from './Personalize.jsx';

// Plain-text gist of an email's blocks, given to the AI as context
export const emailText = (blocks = []) =>
  blocks
    .map((b) => [b.text, b.label, b.title, b.code, b.note, b.prompt].filter(Boolean).join(' / '))
    .filter(Boolean)
    .join('\n');

export const businessSummary = (s = {}) =>
  [s.company_name && `Name: ${s.company_name}`, s.company_phone && `Phone: ${s.company_phone}`, s.company_address && `Address: ${s.company_address}`, s.website_url && `Website: ${s.website_url}`]
    .filter(Boolean)
    .join('\n');

async function ask(body) {
  try {
    return await api('/ai', { body });
  } catch (e) {
    toast(e.message, 'error');
    return null;
  }
}

const Spark = () => <span className="spark" aria-hidden="true">✨</span>;

// Subject + preview text ideas for a campaign or automation
export function AiSubjects({ source, audience, onUse, onUseB }) {
  const [busy, setBusy] = useState(false);
  const [options, setOptions] = useState(null);
  const run = async () => {
    setBusy(true);
    const r = await ask({ action: 'subjects', name: source.name, subject: source.subject, audience, email_text: emailText(source.blocks) });
    setBusy(false);
    if (r) setOptions(r.options);
  };
  return (
    <div className="ai-subjects">
      <button type="button" className="btn ai-btn sm" disabled={busy} onClick={run}>
        <Spark /> {busy ? 'Thinking…' : options ? 'Suggest more' : 'Suggest subject lines'}
      </button>
      {options && (
        <div className="ai-options">
          {options.map((o, i) => (
            <div key={i} className="ai-option">
              <div className="grow">
                <div className="ai-option-subject"><TokenText text={o.subject} /></div>
                <div className="muted small"><TokenText text={o.preview_text} /></div>
                {o.angle && <span className="badge gray">{o.angle}</span>}
              </div>
              <div className="ai-option-actions">
                <button type="button" className="btn sm" onClick={() => onUse(o)}>Use</button>
                {onUseB && <button type="button" className="btn sm" onClick={() => onUseB(o)} title="Test this one against your current subject">Use as B</button>}
              </div>
            </div>
          ))}
          <button type="button" className="link small" onClick={() => setOptions(null)}>Hide suggestions</button>
        </div>
      )}
    </div>
  );
}

const REWRITES = [
  ['Shorter', 'Make it shorter and tighter without losing the point.'],
  ['Friendlier', 'Make it warmer and more personal, like a neighbor wrote it.'],
  ['More urgent', 'Give the reader a clearer reason to act soon, without sounding pushy or inventing a deadline.'],
  ['Fix grammar', 'Fix spelling, grammar and awkward phrasing. Change as little as possible.'],
];

// Rewrite one heading or text block
export function AiRewrite({ text, kind, onDone }) {
  const [busy, setBusy] = useState(null);
  const [custom, setCustom] = useState('');
  const run = async (label, instruction) => {
    if (!text?.trim()) return toast('Write something first, then ask for a rewrite.', 'error');
    setBusy(label);
    const r = await ask({ action: 'rewrite', kind, text, instruction });
    setBusy(null);
    if (r?.text) onDone(r.text);
  };
  return (
    <div className="ai-rewrite">
      <span className="muted tiny"><Spark /> Rewrite:</span>
      {REWRITES.map(([label, instruction]) => (
        <button key={label} type="button" className="chip-btn" disabled={!!busy} onClick={() => run(label, instruction)}>
          {busy === label ? '…' : label}
        </button>
      ))}
      <input
        className="ai-custom"
        placeholder="or say how, e.g. mention the warranty"
        value={custom}
        disabled={!!busy}
        onChange={(e) => setCustom(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && custom.trim() && run('custom', custom)}
      />
      {busy === 'custom' && <span className="muted tiny">…</span>}
    </div>
  );
}

// Generate an email-safe HTML snippet from a description
export function AiHtml({ brandColor, onDone }) {
  const [desc, setDesc] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    const r = await ask({ action: 'html', description: desc, brand_color: brandColor });
    setBusy(false);
    if (r?.html) onDone(r.html);
  };
  return (
    <div className="ai-html">
      <input placeholder="Describe a section, e.g. 3-column list of our services with prices" value={desc} disabled={busy} onChange={(e) => setDesc(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && desc.trim() && run()} />
      <button type="button" className="btn ai-btn sm" disabled={busy || !desc.trim()} onClick={run}>
        <Spark /> {busy ? 'Writing…' : 'Generate HTML'}
      </button>
    </div>
  );
}

const IDEAS = [
  'Spring AC tune-up reminder. $89 tune-up, book by April 30.',
  'Thank customers for a great year and ask for a Google review.',
  'Announce our new maintenance membership: 2 visits a year, 15% off repairs, $15/month.',
];

// Write the whole email from a short brief
export function AiWriteEmail({ source, settings, audience, onApply, onClose }) {
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState(null);
  const run = async () => {
    setBusy(true);
    const r = await ask({ action: 'email', prompt, business: businessSummary(settings), audience });
    setBusy(false);
    if (r) setDraft(r);
  };
  const hasContent = (source.blocks || []).length > 0;
  return (
    <Modal
      title="Write this email with AI"
      onClose={onClose}
      footer={
        draft ? (
          <>
            <button className="btn" disabled={busy} onClick={run}>{busy ? 'Writing…' : 'Try again'}</button>
            <button className="btn primary" onClick={() => onApply(draft)}>{hasContent ? 'Replace my email with this' : 'Use this email'}</button>
          </>
        ) : (
          <>
            <button className="btn" onClick={onClose}>Cancel</button>
            <button className="btn primary" disabled={busy || !prompt.trim()} onClick={run}><Spark /> {busy ? 'Writing… (10-20 seconds)' : 'Write it'}</button>
          </>
        )
      }
    >
      {!draft ? (
        <>
          <p className="muted" style={{ marginTop: 0 }}>Say what the email is for. Include any price, offer or deadline: the AI only uses facts you give it and won't make up a discount.</p>
          <textarea rows={4} autoFocus value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="e.g. Remind customers to book a furnace check before winter. $79 until Oct 31." />
          <div className="ai-ideas">
            {IDEAS.map((t) => <button key={t} type="button" className="link small" onClick={() => setPrompt(t)}>{t}</button>)}
          </div>
        </>
      ) : (
        <div className="ai-draft">
          <div className="muted tiny upper">Subject</div>
          <div className="ai-option-subject"><TokenText text={draft.subject} /></div>
          <div className="muted small" style={{ marginBottom: 12 }}><TokenText text={draft.preview_text} /></div>
          <div className="muted tiny upper">Email</div>
          {draft.blocks.filter((b) => b.type !== 'header').map((b) => (
            <div key={b.id} className={'ai-draft-block ' + b.type}>
              {b.type === 'divider' ? <hr /> : <TokenText text={b.text || b.label || [b.title, b.code && `Code: ${b.code}`, b.note].filter(Boolean).join(' · ') || b.prompt} />}
            </div>
          ))}
          <p className="muted small">Read it before sending: check every price, date and promise. You can edit anything afterwards.</p>
        </div>
      )}
    </Modal>
  );
}
