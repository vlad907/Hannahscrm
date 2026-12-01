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

  useEffect(() => {
    api('/meta').then(setMeta).catch(() => {});
    api('/settings').then((s) => setCompany(s.company_name)).catch(() => {});
  }, [section]);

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
          <div className="mode-pill demo" title="This is a demo hosted on GitHub Pages. Your data is saved in this browser only; sending and opens/clicks are simulated.">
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
        {meta && !IS_DEMO && (
          <div className={'mode-pill ' + meta.mode} title={meta.mode === 'dev' ? 'Emails are saved to the Outbox instead of being delivered. Add SMTP settings to .env to send for real.' : 'Sending through your SMTP server'}>
            <span className="dot" /> {meta.mode === 'dev' ? 'Dev mode: not sending' : 'Live: SMTP connected'}
          </div>
        )}
      </aside>
      <main className="main">{page}</main>
      <Toasts />
    </div>
  );
}
