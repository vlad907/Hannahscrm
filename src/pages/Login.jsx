import React, { useState } from 'react';
import { Icon } from '../components/ui.jsx';

export default function Login({ onDone }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const res = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
    if (res.ok) return onDone();
    const data = await res.json().catch(() => ({}));
    setError(data.error || 'Could not sign in');
    setBusy(false);
  };

  return (
    <div className="login">
      <form className="login-card" onSubmit={submit}>
        <div className="brand-mark"><Icon name="campaigns" size={18} /></div>
        <h2>Hannah Engage</h2>
        <p className="muted">Enter your password to continue.</p>
        <input type="password" autoFocus autoComplete="current-password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
        {error && <div className="field-error">{error}</div>}
        <button className="btn primary" disabled={!password || busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </div>
  );
}
