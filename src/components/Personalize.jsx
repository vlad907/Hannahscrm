import React, { useEffect, useRef, useState } from 'react';
import { TOKENS, unknownTokens } from '../../shared/personalize.js';

// "{ } Personalize" button: pick a field, set a fallback, insert the tag.
export function Personalize({ onPick, vars = {}, compact }) {
  const [open, setOpen] = useState(false);
  const [fallbacks, setFallbacks] = useState(() => Object.fromEntries(TOKENS.map((t) => [t.key, t.fallback])));
  const ref = useRef();

  useEffect(() => {
    if (!open) return;
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const groups = [...new Set(TOKENS.map((t) => t.group))];
  const pick = (t) => {
    const fb = (fallbacks[t.key] || '').trim();
    onPick(fb ? `{{${t.key}|${fb}}}` : `{{${t.key}}}`);
    setOpen(false);
  };

  return (
    <div className="personalize" ref={ref}>
      <button
        type="button"
        className={'btn personalize-btn' + (compact ? ' sm' : '')}
        onMouseDown={(e) => e.preventDefault() /* keep cursor position in the input */}
        onClick={() => setOpen((o) => !o)}
        title="Insert a personalized field"
      >
        <span className="braces">{'{ }'}</span> Personalize
      </button>
      {open && (
        <div className="personalize-pop">
          <div className="pop-head">
            <b>Insert a personalized field</b>
            <span className="muted small">Click a field to drop it in where your cursor is. The <b>fallback</b> is used if a customer doesn't have that info.</span>
          </div>
          <div className="pop-list">
            {groups.map((g) => (
              <div key={g}>
                <div className="pop-group">{g}</div>
                {TOKENS.filter((t) => t.group === g).map((t) => (
                  <div key={t.key} className="pop-item">
                    <button type="button" className="pop-main" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(t)}>
                      <span className="pop-label">{t.label}</span>
                      <span className="pop-sample">{vars[t.key] ? `e.g. “${vars[t.key]}”` : <i>empty for preview contact</i>}</span>
                    </button>
                    <input
                      className="pop-fb"
                      placeholder="fallback"
                      value={fallbacks[t.key]}
                      onChange={(e) => setFallbacks({ ...fallbacks, [t.key]: e.target.value })}
                      title="Used when the field is empty"
                    />
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// Input/textarea with a Personalize button that inserts at the cursor.
export function TokenField({ value = '', onChange, multiline, rows = 4, placeholder, vars, autoFocus }) {
  const ref = useRef();
  const insert = (tok) => {
    const el = ref.current;
    const s = el?.selectionStart ?? value.length;
    const e = el?.selectionEnd ?? value.length;
    const next = value.slice(0, s) + tok + value.slice(e);
    onChange(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(s + tok.length, s + tok.length);
    });
  };
  const bad = unknownTokens(value);
  const Tag = multiline ? 'textarea' : 'input';
  return (
    <div className="token-field">
      <div className={'token-input' + (multiline ? ' multi' : '')}>
        <Tag ref={ref} value={value} rows={multiline ? rows : undefined} placeholder={placeholder} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} />
        <Personalize onPick={insert} vars={vars} compact />
      </div>
      {bad.length > 0 && (
        <div className="field-error">
          Unknown field {bad.map((b) => `{{${b}}}`).join(', ')}. Use the Personalize button to insert a valid one.
        </div>
      )}
    </div>
  );
}

// Show text with tags highlighted as chips (used for read-only summaries)
export function TokenText({ text }) {
  const parts = String(text || '').split(/(\{\{[^}]*\}\})/g);
  return (
    <span>
      {parts.map((p, i) =>
        p.startsWith('{{') ? (
          <span key={i} className="chip">{p.slice(2, -2).split('|')[0].trim()}</span>
        ) : (
          <span key={i}>{p}</span>
        )
      )}
    </span>
  );
}
