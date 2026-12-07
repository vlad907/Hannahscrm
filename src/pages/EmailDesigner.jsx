import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { Icon, Field } from '../components/ui.jsx';
import { TokenField } from '../components/Personalize.jsx';
import { AiRewrite, AiHtml, AiWriteEmail } from '../components/Ai.jsx';
import { newBlock, uid } from '../../shared/templates.js';
import { contactVars } from '../../shared/personalize.js';

const PALETTE = [
  ['heading', 'Heading', 'H'],
  ['text', 'Text', '¶'],
  ['button', 'Button', '▭'],
  ['coupon', 'Coupon / offer', '%'],
  ['review', 'Review stars', '★'],
  ['image', 'Image', '▣'],
  ['html', 'HTML snippet', '</>'],
  ['divider', 'Divider', '—'],
  ['spacer', 'Spacer', '↕'],
  ['header', 'Logo header', '⌂'],
];
const LABEL = Object.fromEntries(PALETTE.map(([k, l]) => [k, l]));

export default function EmailDesigner({ campaign, contacts, settings, previewId, setPreviewId, onChange, onMeta, audience, onClose }) {
  const [blocks, setBlocks] = useState(campaign.blocks);
  const [selected, setSelected] = useState(campaign.blocks[1]?.id ?? campaign.blocks[0]?.id);
  const [device, setDevice] = useState('desktop');
  const [html, setHtml] = useState('');
  const [subject, setSubject] = useState('');
  const [writing, setWriting] = useState(false);

  const contact = contacts.find((x) => x.id === previewId) || {};
  const vars = useMemo(() => contactVars(contact, settings), [contact, settings]);

  const commit = (next) => {
    setBlocks(next);
    onChange(next);
  };
  const patch = (id, p) => commit(blocks.map((b) => (b.id === id ? { ...b, ...p } : b)));
  const move = (i, d) => {
    const j = i + d;
    if (j < 0 || j >= blocks.length) return;
    const next = [...blocks];
    [next[i], next[j]] = [next[j], next[i]];
    commit(next);
  };
  const remove = (id) => commit(blocks.filter((b) => b.id !== id));
  const duplicate = (i) => {
    const copy = { ...blocks[i], id: uid() };
    const next = [...blocks];
    next.splice(i + 1, 0, copy);
    commit(next);
    setSelected(copy.id);
  };
  const add = (type) => {
    const b = newBlock(type);
    const idx = blocks.findIndex((x) => x.id === selected);
    const next = [...blocks];
    next.splice(idx >= 0 ? idx + 1 : next.length, 0, b);
    commit(next);
    setSelected(b.id);
  };

  useEffect(() => {
    const t = setTimeout(() => {
      api('/preview', { body: { ...campaign, blocks, contact_id: previewId } }).then((r) => {
        setHtml(r.html);
        setSubject(r.subject);
      });
    }, 250);
    return () => clearTimeout(t);
  }, [blocks, previewId]);

  useEffect(() => {
    const k = (e) => e.key === 'Escape' && !document.querySelector('.modal-backdrop') && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  return (
    <div className="designer">
      <div className="designer-top">
        <div>
          <b>Email designer</b> <span className="muted">· {campaign.name}</span>
        </div>
        <div className="row gap">
          <span className="muted small">Changes save automatically</span>
          <button className="btn ai-btn" onClick={() => setWriting(true)}><span className="spark">✨</span> Write with AI</button>
          <button className="btn primary" onClick={onClose}>Done</button>
        </div>
      </div>
      <div className="designer-body">
        <div className="designer-left">
          <div className="palette">
            <div className="palette-title">Add a block</div>
            <div className="palette-grid">
              {PALETTE.map(([type, label, glyph]) => (
                <button key={type} className="palette-item" onClick={() => add(type)} title={`Add ${label}`}>
                  <span className="glyph">{glyph}</span>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="block-list">
            {blocks.length === 0 && <p className="muted center">Add your first block above.</p>}
            {blocks.map((b, i) => (
              <div key={b.id} className={'block-card' + (selected === b.id ? ' selected' : '')}>
                <div className="block-card-head" onClick={() => setSelected(selected === b.id ? null : b.id)}>
                  <span className="block-type">{LABEL[b.type]}</span>
                  <span className="block-snippet ellipsis">{snippet(b)}</span>
                  <span className="row" onClick={(e) => e.stopPropagation()}>
                    <button className="icon-btn" title="Move up" onClick={() => move(i, -1)}><Icon name="up" size={18} /></button>
                    <button className="icon-btn" title="Move down" onClick={() => move(i, 1)}><Icon name="down" size={18} /></button>
                    <button className="icon-btn" title="Duplicate block" onClick={() => duplicate(i)}><Icon name="copy" size={15} /></button>
                    <button className="icon-btn danger" title="Delete block" onClick={() => remove(b.id)}><Icon name="trash" size={15} /></button>
                  </span>
                </div>
                {selected === b.id && (
                  <div className="block-card-body">
                    <BlockFields b={b} set={(p) => patch(b.id, p)} vars={vars} settings={settings} />
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
        <div className="designer-right">
          <div className="preview-bar">
            <div>
              Preview as{' '}
              <select className="inline-select" value={previewId ?? ''} onChange={(e) => setPreviewId(Number(e.target.value))}>
                {contacts.map((x) => (
                  <option key={x.id} value={x.id}>
                    {[x.first_name, x.last_name].filter(Boolean).join(' ') || x.email}
                    {!x.first_name ? ' (no first name, shows fallback)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="seg-control">
              <button className={device === 'desktop' ? 'active' : ''} onClick={() => setDevice('desktop')} title="Desktop"><Icon name="desktop" size={16} /></button>
              <button className={device === 'mobile' ? 'active' : ''} onClick={() => setDevice('mobile')} title="Mobile"><Icon name="mobile" size={16} /></button>
            </div>
          </div>
          <div className="preview-subject">
            <span className="muted">Subject:</span> <b>{subject || '(no subject)'}</b>
          </div>
          <div className={'preview-frame ' + device}>
            <iframe sandbox="allow-popups allow-popups-to-escape-sandbox" title="Email preview" srcDoc={html} />
          </div>
        </div>
      </div>
      {writing && (
        <AiWriteEmail
          source={{ ...campaign, blocks }}
          settings={settings}
          audience={audience}
          onClose={() => setWriting(false)}
          onApply={(draft) => {
            commit(draft.blocks);
            setSelected(draft.blocks[1]?.id);
            onMeta?.({ subject: draft.subject, preview_text: draft.preview_text });
            setWriting(false);
          }}
        />
      )}
    </div>
  );
}

function snippet(b) {
  const t = b.text || b.label || b.title || b.prompt || b.src || (b.html || '').replace(/<[^>]+>/g, ' ') || '';
  return String(t).replace(/\n/g, ' ').slice(0, 60);
}

function AlignPicker({ value, onChange }) {
  return (
    <div className="seg-control">
      {['left', 'center', 'right'].map((a) => (
        <button key={a} className={(value || 'left') === a ? 'active' : ''} onClick={() => onChange(a)}>{a}</button>
      ))}
    </div>
  );
}

function BlockFields({ b, set, vars, settings }) {
  switch (b.type) {
    case 'heading':
      return (
        <>
          <Field label="Heading"><TokenField value={b.text} onChange={(v) => set({ text: v })} vars={vars} autoFocus /></Field>
          <AiRewrite kind="heading" text={b.text} onDone={(text) => set({ text })} />
          <div className="row gap"><AlignPicker value={b.align} onChange={(align) => set({ align })} />
            <div className="seg-control">
              {['large', 'small'].map((s) => <button key={s} className={(b.size || 'large') === s ? 'active' : ''} onClick={() => set({ size: s })}>{s}</button>)}
            </div>
          </div>
        </>
      );
    case 'text':
      return (
        <>
          <Field label="Text" hint="**bold**  ·  [link text](https://yoursite.com)  ·  blank line for a new paragraph">
            <TokenField multiline rows={6} value={b.text} onChange={(v) => set({ text: v })} vars={vars} autoFocus />
          </Field>
          <AiRewrite kind="text" text={b.text} onDone={(text) => set({ text })} />
          <AlignPicker value={b.align} onChange={(align) => set({ align })} />
        </>
      );
    case 'html':
      return (
        <>
          <Field label="HTML" hint="Paste a snippet, or a complete email exported from another tool. Merge tags work, links are tracked, scripts are removed. Use {{unsubscribe_url}} to place your own unsubscribe link.">
            <TokenField multiline rows={10} value={b.html} onChange={(v) => set({ html: v })} vars={vars} />
          </Field>
          <AiHtml brandColor={settings?.brand_color} onDone={(html) => set({ html })} />
          <label className="row gap small" style={{ marginTop: 10 }}>
            <input type="checkbox" checked={!!b.no_padding} onChange={(e) => set({ no_padding: e.target.checked })} /> Full width (no side padding)
          </label>
        </>
      );
    case 'button':
      return (
        <>
          <Field label="Button text"><TokenField value={b.label} onChange={(v) => set({ label: v })} vars={vars} /></Field>
          <Field label="Link" hint="Use {{booking_url}} to link to your online booking page (set in Settings).">
            <TokenField value={b.url} onChange={(v) => set({ url: v })} vars={vars} />
          </Field>
          <div className="row gap">
            <AlignPicker value={b.align || 'center'} onChange={(align) => set({ align })} />
            <label className="row gap small">Color <input type="color" value={b.color || '#0f766e'} onChange={(e) => set({ color: e.target.value })} /></label>
            {b.color && <button className="link small" onClick={() => set({ color: '' })}>use brand color</button>}
          </div>
        </>
      );
    case 'coupon':
      return (
        <>
          <Field label="Small label"><TokenField value={b.eyebrow} onChange={(v) => set({ eyebrow: v })} vars={vars} /></Field>
          <Field label="Offer"><TokenField value={b.title} onChange={(v) => set({ title: v })} vars={vars} /></Field>
          <Field label="Promo code (optional)"><input value={b.code || ''} onChange={(e) => set({ code: e.target.value.toUpperCase() })} /></Field>
          <Field label="Fine print"><TokenField value={b.note} onChange={(v) => set({ note: v })} vars={vars} /></Field>
        </>
      );
    case 'review':
      return (
        <>
          <Field label="Question"><TokenField value={b.prompt} onChange={(v) => set({ prompt: v })} vars={vars} /></Field>
          <Field label="Review link" hint="Defaults to the review link in Settings (Google Business, Yelp, etc.)"><TokenField value={b.url} onChange={(v) => set({ url: v })} vars={vars} /></Field>
        </>
      );
    case 'image':
      return (
        <>
          <Field label="Image URL" hint="Paste a link to a hosted image (job photo, team photo, promo graphic)."><input value={b.src || ''} onChange={(e) => set({ src: e.target.value })} placeholder="https://…" /></Field>
          <Field label="Alt text"><input value={b.alt || ''} onChange={(e) => set({ alt: e.target.value })} /></Field>
          <Field label="Link when clicked (optional)"><TokenField value={b.url} onChange={(v) => set({ url: v })} vars={vars} /></Field>
        </>
      );
    case 'spacer':
      return <Field label={`Height: ${b.height || 24}px`}><input type="range" min="8" max="96" value={b.height || 24} onChange={(e) => set({ height: Number(e.target.value) })} /></Field>;
    case 'header':
      return (
        <>
          <p className="muted small">Shows your logo (or company name) and brand color from Settings.</p>
          <label className="row gap small"><input type="checkbox" checked={b.show_phone !== false} onChange={(e) => set({ show_phone: e.target.checked })} /> Show phone number</label>
        </>
      );
    default:
      return <p className="muted small">No settings for this block.</p>;
  }
}
