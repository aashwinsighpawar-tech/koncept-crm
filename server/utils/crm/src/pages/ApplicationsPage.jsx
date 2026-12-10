import React, { useEffect, useState, useCallback } from 'react';
import { Plus, X, AlertCircle } from 'lucide-react';
import { apiRequest, formatINR } from '../api';

const ACTION_TYPES = [
  'Purchase',
  'SIP - Start',
  'SIP - Modify',
  'SIP - Stop',
  'STP',
  'Redemption',
  'Switch',
  'Broker Change',
  'OTM Registration',
  'KYC Update',
  'Nominee Update',
  'Other Admin',
  'Other Admin — Rework'
];

const PLATFORMS = ['CAMS360', 'CAMS', 'KFintech', 'MFU', 'IRIS', 'BoI', 'Direct AMC', 'Cheque', 'Other'];
const STATUSES = ['Pending', 'In Progress', 'Half Done', 'Done', 'Stuck', 'Rejected'];

function statusStyle(app) {
  if (app.status === 'Done') return { background: 'var(--pos-bg)', color: 'var(--pos)' };
  if (app.status === 'Half Done') return { background: '#fff1e0', color: '#b45309' };
  if (app.status === 'In Progress') return { background: 'var(--info-bg)', color: 'var(--info)' };
  if (app.status === 'Stuck') return { background: '#991b1b', color: '#ffffff' };
  if (app.status === 'Rejected') return { background: 'var(--surface-alt)', color: 'var(--text-muted)', textDecoration: 'line-through' };
  if (app.status === 'Pending' && app.age_days >= 5) return { background: 'var(--neg-bg)', color: 'var(--neg)' };
  if (app.status === 'Pending' && app.age_days >= 3) return { background: 'var(--warn-bg)', color: 'var(--warn)' };
  return { background: 'var(--surface-alt)', color: 'var(--text)' };
}

function priorityBadgeClass(p) {
  if (p === 'CRITICAL' || p === 'HIGH') return 'badge-neg';
  if (p === 'MEDIUM') return 'badge-warn';
  return 'badge-neutral';
}

export function ApplicationsPage({ user, onOpen360 }) {
  const today = new Date().toISOString().slice(0, 10);
  const [apps, setApps] = useState([]);
  const [clients, setClients] = useState([]);
  const [employees, setEmployees] = useState([]);

  const [status, setStatus] = useState('');
  const [actionType, setActionType] = useState('');
  const [platform, setPlatform] = useState('');
  const [priority, setPriority] = useState('');
  const [search, setSearch] = useState('');

  const [showAdd, setShowAdd] = useState(false);
  const [editApp, setEditApp] = useState(null);
  const [err, setErr] = useState('');

  const [form, setForm] = useState({
    client_id: '',
    date_submitted: today,
    action_type: 'SIP - Start',
    scheme_name: '',
    folio_number: '',
    amount: '',
    frequency: 'Monthly',
    platform: 'CAMS360',
    collected_by_employee_id: '',
    collected_by_label: '',
    executed_by_employee_id: '',
    executed_by_label: '',
    status: 'Pending',
    notes: ''
  });

  const load = useCallback(async () => {
    const qs = new URLSearchParams();
    if (status) qs.set('status', status);
    if (actionType) qs.set('actionType', actionType);
    if (platform) qs.set('platform', platform);
    if (priority) qs.set('priority', priority);
    if (search) qs.set('search', search);

    const [aRes, cRes, eRes] = await Promise.all([
      apiRequest(`/applications?${qs.toString()}`),
      apiRequest('/clients?limit=200'),
      apiRequest('/employees')
    ]);
    setApps(aRes.applications || []);
    setClients(cRes.clients || []);
    setEmployees(eRes.employees || []);
  }, [status, actionType, platform, priority, search]);

  useEffect(() => {
    load();
  }, [load]);

  async function createApp(e) {
    e.preventDefault();
    setErr('');
    try {
      await apiRequest('/applications', {
        method: 'POST',
        body: {
          ...form,
          client_id: Number(form.client_id),
          amount: Number(form.amount || 0),
          collected_by_employee_id: form.collected_by_employee_id ? Number(form.collected_by_employee_id) : null,
          executed_by_employee_id: form.executed_by_employee_id ? Number(form.executed_by_employee_id) : null
        }
      });
      setShowAdd(false);
      setForm({
        client_id: '',
        date_submitted: today,
        action_type: 'SIP - Start',
        scheme_name: '',
        folio_number: '',
        amount: '',
        frequency: 'Monthly',
        platform: 'CAMS360',
        collected_by_employee_id: '',
        collected_by_label: '',
        executed_by_employee_id: '',
        executed_by_label: '',
        status: 'Pending',
        notes: ''
      });
      load();
    } catch (error) {
      setErr(error.message);
    }
  }

  async function saveEdit(e) {
    e.preventDefault();
    setErr('');
    try {
      await apiRequest(`/applications/${editApp.id}`, {
        method: 'PATCH',
        body: {
          status: editApp.status,
          executed_by_employee_id: editApp.executed_by_employee_id ? Number(editApp.executed_by_employee_id) : null,
          executed_by_label: editApp.executed_by_label,
          folio_number: editApp.folio_number || null,
          platform: editApp.platform,
          notes: editApp.notes || null
        }
      });
      setEditApp(null);
      load();
    } catch (error) {
      setErr(error.message);
    }
  }

  const salesReps = employees.filter((e) => e.team_role === 'sales' || e.team_role === 'director');
  const opsExecs = employees.filter((e) => e.team_role === 'ops');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="alert alert-info">
        <AlertCircle size={16} />
        <span>
          <strong>Workflow Guard:</strong> Applications progress from <em>Pending → In Progress / Half Done → Done</em> (or <em>Stuck / Rejected</em>). Completed (<em>Done</em>) rows cannot revert to Pending — log a new <strong>Other Admin — Rework</strong> application if corrections are needed.
        </span>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Applications Register ({apps.length})</h2>
            <p style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>End-to-end submission-to-execution tracking across CAMS360, KFintech, MFU &amp; IRIS</p>
          </div>
          <button className="btn btn-primary" onClick={() => { setErr(''); setShowAdd(true); }}><Plus size={14} /> Log Application</button>
        </div>

        <div className="filter-bar" style={{ marginBottom: 14 }}>
          <input className="input" placeholder="Search APP ID, client, scheme, folio..." value={search} onChange={(e) => setSearch(e.target.value)} />
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All Statuses</option>
            {STATUSES.map((s) => <option key={s}>{s}</option>)}
          </select>
          <select className="select" value={actionType} onChange={(e) => setActionType(e.target.value)}>
            <option value="">All Action Types</option>
            {ACTION_TYPES.map((a) => <option key={a}>{a}</option>)}
          </select>
          <select className="select" value={platform} onChange={(e) => setPlatform(e.target.value)}>
            <option value="">All Platforms</option>
            {PLATFORMS.map((p) => <option key={p}>{p}</option>)}
          </select>
          <select className="select" value={priority} onChange={(e) => setPriority(e.target.value)}>
            <option value="">All Priorities</option>
            <option>CRITICAL</option><option>HIGH</option><option>MEDIUM</option><option>LOW</option>
          </select>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>App ID &amp; Date</th>
                <th>Client</th>
                <th>Action &amp; Scheme</th>
                <th>Amount / Freq</th>
                <th>Platform</th>
                <th>Collected / Executed</th>
                <th>Status</th>
                <th>Age</th>
                <th>Priority</th>
                <th>Manage</th>
              </tr>
            </thead>
            <tbody>
              {apps.length === 0 ? <tr><td colSpan={10}>No applications recorded yet.</td></tr> : apps.map((a) => (
                <tr key={a.id}>
                  <td className="num">
                    <strong>{a.app_code}</strong>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{a.date_submitted}</div>
                  </td>
                  <td>
                    <button style={{ background: 'none', border: 0, textAlign: 'left', fontWeight: 700, color: 'var(--primary)' }} onClick={() => onOpen360(a.client_id)}>
                      {a.client_name}
                    </button>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{a.client_code}</div>
                  </td>
                  <td>
                    <strong>{a.action_type}</strong>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{a.scheme_name || '—'} {a.folio_number ? `(${a.folio_number})` : ''}</div>
                  </td>
                  <td className="num">
                    <strong>{formatINR(a.amount)}</strong>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{a.frequency}</div>
                  </td>
                  <td><span className="badge badge-neutral">{a.platform}</span></td>
                  <td style={{ fontSize: 12 }}>
                    <div>In: <strong>{a.collected_by_label}</strong></div>
                    <div>Ops: <strong>{a.executed_by_label || '—'}</strong></div>
                  </td>
                  <td>
                    <span className="badge" style={statusStyle(a)}>{a.status}</span>
                    {a.date_done && <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>Done: {a.date_done}</div>}
                  </td>
                  <td className="num">{a.age_days}d</td>
                  <td><span className={`badge ${priorityBadgeClass(a.priority)}`}>{a.priority}</span></td>
                  <td>
                    <button className="btn btn-sm" onClick={() => { setErr(''); setEditApp({ ...a }); }}>Update</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Application Modal */}
      {showAdd && (
        <div className="modal-backdrop">
          <div className="modal-card wide">
            <div className="modal-head"><h3>Log New Application</h3><button className="btn btn-sm" onClick={() => setShowAdd(false)}><X size={15} /></button></div>
            <form onSubmit={createApp} className="form-grid">
              <label className="field full">Client (Client Master) *
                <select className="select" required value={form.client_id} onChange={(e) => setForm({ ...form, client_id: e.target.value })}>
                  <option value="">Select canonical client...</option>
                  {clients.map((c) => <option key={c.id} value={c.id}>{c.client_code} — {c.full_name} {c.pan_masked ? `(${c.pan_masked})` : ''}</option>)}
                </select>
              </label>
              <label className="field">Date Submitted *<input className="input" type="date" required value={form.date_submitted} onChange={(e) => setForm({ ...form, date_submitted: e.target.value })} /></label>
              <label className="field">Action Type *
                <select className="select" value={form.action_type} onChange={(e) => setForm({ ...form, action_type: e.target.value })}>
                  {ACTION_TYPES.map((a) => <option key={a}>{a}</option>)}
                </select>
              </label>
              <label className="field">Fund / Scheme<input className="input" value={form.scheme_name} onChange={(e) => setForm({ ...form, scheme_name: e.target.value })} /></label>
              <label className="field">Folio<input className="input" value={form.folio_number} onChange={(e) => setForm({ ...form, folio_number: e.target.value })} /></label>
              <label className="field">Amount (₹)<input className="input" type="number" min="0" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></label>
              <label className="field">Frequency
                <select className="select" value={form.frequency} onChange={(e) => setForm({ ...form, frequency: e.target.value })}>
                  <option>Monthly</option><option>Weekly</option><option>Daily</option><option>One-time</option><option>N/A</option>
                </select>
              </label>
              <label className="field">Platform
                <select className="select" value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })}>
                  {PLATFORMS.map((p) => <option key={p}>{p}</option>)}
                </select>
              </label>
              <label className="field">Collected By
                <select className="select" value={form.collected_by_employee_id} onChange={(e) => setForm({ ...form, collected_by_employee_id: e.target.value })}>
                  <option value="">{user.fullName.split(' ')[0]} (Current User)</option>
                  {salesReps.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
                </select>
              </label>
              <label className="field">Executed By (Ops)
                <select className="select" value={form.executed_by_employee_id} onChange={(e) => setForm({ ...form, executed_by_employee_id: e.target.value })}>
                  <option value="">Unassigned / N/A</option>
                  {opsExecs.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
                </select>
              </label>
              <label className="field">Initial Status
                <select className="select" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                  {STATUSES.map((s) => <option key={s}>{s}</option>)}
                </select>
              </label>
              <label className="field full">Notes<textarea className="textarea" rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
              {err && <div className="alert alert-neg field full">{err}</div>}
              <div className="field full" style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
                <button type="submit" className="btn btn-primary">Save Application</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Update Application Modal */}
      {editApp && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-head"><h3>Update {editApp.app_code} — {editApp.client_name}</h3><button className="btn btn-sm" onClick={() => setEditApp(null)}><X size={15} /></button></div>
            <form onSubmit={saveEdit} className="form-grid">
              <label className="field">Status
                <select className="select" value={editApp.status} onChange={(e) => setEditApp({ ...editApp, status: e.target.value })}>
                  {STATUSES.map((s) => <option key={s}>{s}</option>)}
                </select>
              </label>
              <label className="field">Executed By (Ops)
                <select className="select" value={editApp.executed_by_employee_id || ''} onChange={(e) => setEditApp({ ...editApp, executed_by_employee_id: e.target.value })}>
                  <option value="">—</option>
                  {opsExecs.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
                </select>
              </label>
              <label className="field">Platform
                <select className="select" value={editApp.platform} onChange={(e) => setEditApp({ ...editApp, platform: e.target.value })}>
                  {PLATFORMS.map((p) => <option key={p}>{p}</option>)}
                </select>
              </label>
              <label className="field">Folio<input className="input" value={editApp.folio_number || ''} onChange={(e) => setEditApp({ ...editApp, folio_number: e.target.value })} /></label>
              <label className="field full">Notes<textarea className="textarea" rows={2} value={editApp.notes || ''} onChange={(e) => setEditApp({ ...editApp, notes: e.target.value })} /></label>
              {err && <div className="alert alert-neg field full">{err}</div>}
              <div className="field full" style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
                <button type="submit" className="btn btn-primary">Save Status</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
