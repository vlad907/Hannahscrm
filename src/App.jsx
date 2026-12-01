import React, { useEffect, useState } from 'react';
import { Icon, Toasts } from './components/ui.jsx';
import { api, IS_DEMO } from './api.js';
import Dashboard from './pages/Dashboard.jsx';
import Campaigns from './pages/Campaigns.jsx';
import CampaignEditor from './pages/CampaignEditor.jsx';
import CampaignReport from './pages/CampaignReport.jsx';
import Automations from './pages/Automations.jsx';
import AutomationEditor from './pages/AutomationEditor.jsx';
import Contacts from './pages/Contacts.jsx';
import Segments from './pages/Segments.jsx';
import Outbox from './pages/Outbox.jsx';
import Settings from './pages/Settings.jsx';
import Login from './pages/Login.jsx';

const NAV = [
  ['dashboard', 'Dashboard'],
  ['campaigns', 'Campaigns'],
  ['automations', 'Automations'],
  ['contacts', 'Contacts'],
  ['segments', 'Segments'],
  ['outbox', 'Outbox'],
  ['settings', 'Settings'],
];

function useRoute() {
  const read = () => (window.location.hash.replace(/^#\/?/, '') || 'dashboard').split('/');
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => {
      setRoute(read());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

export default function App() {
  const [section, id, sub] = useRoute();
  const [meta, setMeta] = useState(null);
  const [company, setCompany] = useState('');

  // null = checking, then { auth_required, signed_in }
  const [session, setSession] = useState(IS_DEMO ? { auth_required: false, signed_in: true } : null);

  useEffect(() => {
    if (IS_DEMO) return;
    fetch('/api/session').then((r) => r.json()).then(setSession).catch(() => setSession({ auth_required: false, signed_in: true }));
    const expired = () => setSession({ auth_required: true, signed_in: false });
    window.addEventListener('auth-required', expired);
    return () => window.removeEventListener('auth-required', expired);
  }, []);

  useEffect(() => {
    if (!session?.signed_in) return;
    api('/meta').then(setMeta).catch(() => {});
    api('/settings').then((s) => setCompany(s.company_name)).catch(() => {});
  }, [section, session?.signed_in]);

  if (!session) return null;
  if (!session.signed_in) return <Login setupNeeded={session.setup_needed} onDone={() => window.location.reload()} />;

  let page;
  if (section === 'campaigns' && id && sub === 'report') page = <CampaignReport id={id} />;
  else if (section === 'campaigns' && id) page = <CampaignEditor id={id} key={id} />;
  else if (section === 'campaigns') page = <Campaigns />;
  else if (section === 'automations' && id) page = <AutomationEditor id={id} key={id} />;
  else if (section === 'automations') page = <Automations />;
  else if (section === 'contacts') page = <Contacts />;
  else if (section === 'segments') page = <Segments />;
  else if (section === 'outbox') page = <Outbox mode={meta?.mode} />;
  else if (section === 'settings') page = <Settings meta={meta} />;
  else page = <Dashboard />;

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <Icon name="campaigns" size={18} />
          </div>
          <div>
            <div className="brand-name">Hannah Engage</div>
            <div className="brand-sub">{company || 'Email for service pros'}</div>
          </div>
        </div>
        <nav>
          {NAV.map(([key, label]) => (
            <a key={key} href={`#/${key}`} className={section === key || (!section && key === 'dashboard') ? 'active' : ''}>
              <Icon name={key} />
              <span>{label}</span>
            </a>
          ))}
        </nav>
        {IS_DEMO && (
          <div className="mode-pill demo push" title="This is a demo hosted on GitHub Pages. Your data is saved in this browser only; sending and opens/clicks are simulated.">
            <span className="dot" /> Demo: data stays in this browser
            <button
              className="link tiny"
              onClick={async () => {
                if (!confirm('Reset all demo data?')) return;
                (await import('./demoApi.js')).resetDemo();
                window.location.hash = '#/dashboard';
                window.location.reload();
              }}
            >
              Reset
            </button>
          </div>
        )}
        {session.auth_required && (
          <button
            className="link small signout"
            onClick={async () => {
              await fetch('/api/logout', { method: 'POST' });
              window.location.reload();
            }}
          >
            Sign out
          </button>
        )}
        {meta && !IS_DEMO && (
          <div className={'mode-pill ' + (meta.mode === 'live' ? 'smtp' : meta.mode) + (session.auth_required ? '' : ' push')} title={meta.mode === 'dev' ? 'Emails are saved to the Outbox instead of being delivered until an email provider is connected.' : `Sending through ${meta.provider}`}>
            <span className="dot" /> {meta.mode === 'dev' ? 'Dev mode: not sending' : `Live: ${meta.provider} connected`}
          </div>
        )}
      </aside>
      <main className="main">{page}</main>
      <Toasts />
    </div>
  );
}
