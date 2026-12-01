import React, { useEffect, useState } from 'react';
import Papa from 'papaparse';
import { api, toast, fmtDateTime } from '../api.js';
import { PageHeader, Loading, Modal, Field, Empty } from '../components/ui.jsx';
import { CONTACT_FIELDS } from '../../shared/segments.js';
import { formatDate } from '../../shared/personalize.js';

export default function Contacts() {
  const [data, setData] = useState(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState(null);
  const [importing, setImporting] = useState(false);
  const PER = 50;

  const load = () => api(`/contacts?q=${encodeURIComponent(q)}&status=${status}&limit=${PER}&offset=${page * PER}`).then(setData);
  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [q, status, page]);

  return (
    <div className="page">
      <PageHeader
        title="Contacts"
        subtitle="Your customers and their service history. Every field can be used to personalize emails."
        actions={
          <>
            <button className="btn" onClick={() => setImporting(true)}>Import CSV</button>
            <button className="btn primary" onClick={() => setEditing({})}>+ Add contact</button>
          </>
        }
      />
      <div className="toolbar">
        <input className="search" placeholder="Search name, email, city, tag, service…" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(0); }}>
          <option value="">All contacts</option>
          <option value="subscribed">Subscribed</option>
          <option value="unsubscribed">Unsubscribed</option>
        </select>
        {data && <span className="muted small">{data.total} contacts</span>}
      </div>
      <div className="card flush">
        {!data ? <Loading /> : data.rows.length === 0 ? (
          <Empty title="No contacts found">Import a CSV export from ServiceTitan, Housecall Pro, Jobber, or your spreadsheet.</Empty>
        ) : (
          <table className="table">
            <thead>
              <tr><th>Name</th><th>City</th><th>Last service</th><th>Equipment</th><th>Tech</th><th>Plan</th><th>Tags</th></tr>
            </thead>
            <tbody>
              {data.rows.map((c) => (
                <tr key={c.id} className="clickable" onClick={() => setEditing(c)}>
                  <td>
                    <b>{[c.first_name, c.last_name].filter(Boolean).join(' ') || <span className="muted">No name</span>}</b>
                    {c.unsubscribed ? <span className="badge red" style={{ marginLeft: 6 }}>Unsubscribed</span> : null}
                    <div className="muted small">{c.email}</div>
                  </td>
                  <td>{c.city}</td>
                  <td>{c.service_type}<div className="muted small">{formatDate(c.last_service_date)}</div></td>
                  <td className="small">{c.equipment}</td>
                  <td className="small">{c.technician}</td>
                  <td>{c.membership ? <span className="badge green">{c.membership}</span> : <span className="muted">—</span>}</td>
                  <td>{String(c.tags || '').split(',').filter((t) => t.trim()).map((t) => <span key={t} className="tag">{t.trim()}</span>)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {data && data.total > PER && (
        <div className="pager">
          <button className="btn sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
          <span className="muted small">Page {page + 1} of {Math.ceil(data.total / PER)}</span>
          <button className="btn sm" disabled={(page + 1) * PER >= data.total} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}
      {editing && <ContactModal contact={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
      {importing && <ImportModal onClose={() => setImporting(false)} onDone={() => { setImporting(false); load(); }} />}
    </div>
  );
}

function ContactModal({ contact, onClose, onSaved }) {
  const [c, setC] = useState({ ...contact });
  const isNew = !contact.id;
  const [activity, setActivity] = useState(null);
  useEffect(() => {
    if (contact.id) api(`/contacts/${contact.id}/activity`).then(setActivity);
  }, [contact.id]);
  const save = async () => {
    try {
      await api(isNew ? '/contacts' : `/contacts/${c.id}`, { method: isNew ? 'POST' : 'PUT', body: c });
      toast(isNew ? 'Contact added' : 'Contact saved');
      onSaved();
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const remove = async () => {
    if (!confirm('Delete this contact?')) return;
    await api(`/contacts/${c.id}`, { method: 'DELETE' });
    onSaved();
  };
  return (
    <Modal
      title={isNew ? 'Add contact' : 'Edit contact'}
      onClose={onClose}
      wide={!isNew}
      footer={
        <>
          {!isNew && <button className="btn danger-text" onClick={remove}>Delete</button>}
          <div className="grow" />
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" onClick={save}>Save</button>
        </>
      }
    >
      <div className="grid2">
        {CONTACT_FIELDS.map((f) => (
          <Field key={f.key} label={f.label}>
            <input type={f.type === 'date' ? 'date' : f.key === 'email' ? 'email' : 'text'} value={c[f.key] || ''} onChange={(e) => setC({ ...c, [f.key]: e.target.value })} />
          </Field>
        ))}
      </div>
      {!isNew && (
        <label className="row gap small" style={{ marginTop: 8 }}>
          <input type="checkbox" checked={!!c.unsubscribed} onChange={(e) => setC({ ...c, unsubscribed: e.target.checked ? 1 : 0 })} />
          Unsubscribed from marketing emails
        </label>
      )}
      {!isNew && (
        <div className="activity">
          <div className="field-label">Email history</div>
          {!activity ? null : activity.length === 0 ? (
            <p className="muted small">No emails sent to this customer yet.</p>
          ) : (
            <div className="mini-list">
              {activity.map((s) => (
                <div key={s.id} className="mini-row">
                  <div className="ellipsis">
                    <b>{s.subject}</b>
                    <div className="muted tiny">{s.automation_id ? 'Automation' : 'Campaign'}: {s.source} · {fmtDateTime(s.created_at)}</div>
                  </div>
                  <span className="row gap">
                    {s.unsubscribed_at ? <span className="badge red">Unsubscribed</span> : s.clicked_at ? <span className="badge green">Clicked</span> : s.opened_at ? <span className="badge blue">Opened</span> : <span className="badge gray">Sent</span>}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

// Header aliases for ServiceTitan / Housecall Pro / Jobber exports
const ALIASES = {
  first_name: ['firstname', 'first', 'fname', 'customerfirstname', 'givenname'],
  last_name: ['lastname', 'last', 'lname', 'customerlastname', 'surname', 'familyname'],
  __full_name: ['name', 'customername', 'fullname', 'customer', 'contactname'],
  email: ['email', 'emailaddress', 'customeremail', 'primaryemail', 'email1'],
  phone: ['phone', 'phonenumber', 'mobile', 'cell', 'mobilephone', 'primaryphone', 'customerphone'],
  address: ['address', 'street', 'serviceaddress', 'address1', 'streetaddress', 'locationaddress'],
  city: ['city', 'servicecity', 'locationcity'],
  zip: ['zip', 'zipcode', 'postalcode', 'postal', 'servicezip'],
  service_type: ['servicetype', 'jobtype', 'businessunit', 'service', 'lastjobtype', 'jobcategory'],
  equipment: ['equipment', 'system', 'unit', 'equipmenttype', 'installedequipment'],
  last_service_date: ['lastservicedate', 'lastjobdate', 'lastservice', 'completedon', 'jobcompletiondate', 'lastvisit', 'completiondate', 'lastjobcompleted'],
  technician: ['technician', 'tech', 'assignedtechnician', 'primarytechnician', 'technicianname'],
  membership: ['membership', 'membershiptype', 'plan', 'agreement', 'serviceagreement', 'membershipname'],
  tags: ['tags', 'tag', 'labels', 'customertags'],
};
const TARGETS = [['', "Don't import"], ['__full_name', 'Full name (split into first/last)'], ...CONTACT_FIELDS.map((f) => [f.key, f.label])];

function guess(header) {
  const h = header.toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const [k, list] of Object.entries(ALIASES)) if (list.includes(h)) return k;
  return '';
}

function normalizeDate(s) {
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  if (isNaN(d)) return s;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function ImportModal({ onClose, onDone }) {
  const [parsed, setParsed] = useState(null);
  const [map, setMap] = useState({});
  const [tag, setTag] = useState('');
  const [busy, setBusy] = useState(false);

  const onFile = (file) => {
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (res) => {
        setParsed(res);
        setMap(Object.fromEntries(res.meta.fields.map((f) => [f, guess(f)])));
      },
    });
  };

  const run = async () => {
    setBusy(true);
    const rows = parsed.data.map((r) => {
      const out = {};
      for (const [col, target] of Object.entries(map)) {
        if (!target) continue;
        const v = (r[col] ?? '').toString().trim();
        if (target === '__full_name') {
          const [first, ...rest] = v.split(/\s+/);
          out.first_name ||= first || '';
          out.last_name ||= rest.join(' ');
        } else out[target] = v;
      }
      if (out.last_service_date) out.last_service_date = normalizeDate(out.last_service_date);
      return out;
    });
    try {
      const r = await api('/contacts/import', { body: { rows, tag } });
      toast(`Imported: ${r.created} new, ${r.updated} updated${r.skipped ? `, ${r.skipped} skipped (no valid email)` : ''}`);
      onDone();
    } catch (e) {
      toast(e.message, 'error');
      setBusy(false);
    }
  };

  const hasEmail = Object.values(map).includes('email');
  return (
    <Modal
      title="Import contacts from CSV"
      onClose={onClose}
      wide
      footer={parsed && <><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!hasEmail || busy} onClick={run}>{busy ? 'Importing…' : `Import ${parsed.data.length} rows`}</button></>}
    >
      {!parsed ? (
        <label className="dropzone">
          <input type="file" accept=".csv,text/csv" onChange={(e) => e.target.files[0] && onFile(e.target.files[0])} hidden />
          <b>Choose a CSV file</b>
          <span className="muted small">Export your customer list from ServiceTitan (Reports → Customers), Housecall Pro, Jobber, or a spreadsheet. We match columns automatically; existing contacts are updated by email.</span>
        </label>
      ) : (
        <>
          <p className="muted small">Match your columns to contact fields. Matched {Object.values(map).filter(Boolean).length} of {parsed.meta.fields.length} columns.</p>
          {!hasEmail && <div className="field-error">Pick which column holds the email address.</div>}
          <table className="table compact">
            <thead><tr><th>Your column</th><th>Sample</th><th>Import as</th></tr></thead>
            <tbody>
              {parsed.meta.fields.map((f) => (
                <tr key={f}>
                  <td><b>{f}</b></td>
                  <td className="muted small ellipsis" style={{ maxWidth: 220 }}>{parsed.data.slice(0, 3).map((r) => r[f]).filter(Boolean).join(', ')}</td>
                  <td>
                    <select value={map[f]} onChange={(e) => setMap({ ...map, [f]: e.target.value })}>
                      {TARGETS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Field label="Add a tag to everyone in this import (optional)" hint="e.g. imported-nov, servicetitan">
            <input value={tag} onChange={(e) => setTag(e.target.value)} />
          </Field>
        </>
      )}
    </Modal>
  );
}
