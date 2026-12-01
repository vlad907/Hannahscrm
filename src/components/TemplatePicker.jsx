import React from 'react';
import { Modal } from './ui.jsx';
import { TEMPLATES, templateById } from '../../shared/templates.js';
import { TokenText } from './Personalize.jsx';

export default function TemplatePicker({ onPick, onClose, title = 'Choose a template' }) {
  return (
    <Modal title={title} onClose={onClose} wide>
      <p className="muted" style={{ marginTop: 0 }}>
        Built for home-service businesses. Every template is already personalized with fallbacks, so you can edit the wording and send.
      </p>
      <div className="template-grid">
        {TEMPLATES.map((t) => (
          <button key={t.id} className="template-card" onClick={() => onPick(templateById(t.id))}>
            <div className="template-emoji">{t.emoji}</div>
            <div className="template-name">{t.name}</div>
            <div className="muted small">{t.description}</div>
            {t.subject && (
              <div className="template-subject small">
                <TokenText text={t.subject} />
              </div>
            )}
          </button>
        ))}
      </div>
    </Modal>
  );
}
