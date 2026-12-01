export const IS_DEMO = import.meta.env.VITE_DEMO === '1';

export async function api(path, opts = {}) {
  if (IS_DEMO) {
    const { demoApi } = await import('./demoApi.js');
    return demoApi(path, opts);
  }
  const res = await fetch('/api' + path, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json' },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && data.auth_required) window.dispatchEvent(new Event('auth-required'));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

export function toast(message, type = 'ok') {
  window.dispatchEvent(new CustomEvent('toast', { detail: { message, type } }));
}

export const go = (path) => (window.location.hash = '#/' + path);

export const pct = (x) => `${(Math.round((x || 0) * 1000) / 10).toFixed(1)}%`;

export function fmtDateTime(s) {
  if (!s) return '';
  const d = new Date(s.includes('T') ? s : s.replace(' ', 'T') + 'Z');
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
