import React, { useEffect, useState, useCallback } from 'react';
import { Zap, Plus } from 'lucide-react';
import { apiRequest } from '../api';
import { StatusBadge } from '../components/StatusBadge';

const MODES = ['Phone', 'WhatsApp', 'In Person', 'Video', 'Email'];
const TYPES = ['Call', 'Meeting', 'Follow-up', 'Retention attempt', 'Service request', 'Pipeline update'];
const OUTCOMES = ['Interested', 'Not Interested', 'Needs more info', 'Will follow up', 'Converted', 'No response'];

export function ActivitiesPage({ user, onOpen360 }) {
  const today = new Date().toISOString().slice(0, 10);
  const [activities, setActivities] = useState([]);
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [search, setSearch] = useState('');

  // Quick Entry Bar (Prompt 3B: PAN or Client Code lookup)
  const [lookupQuery, setLookupQuery] = useState('');
  const [matches, setMatches] = useState([]);
  const [selectedClient, setSelectedClient] = useState(null);
  const [quickForm, setQuickForm] = useState({
    activity_date: today,
    mode: localStorage.getItem('kp_last_act_mode') || 'Phone',
    activity_type: 'Call',
    outcome: 'Will follow up',
    next_follow_up_date: '',
    notes: ''
  });
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    const qs = new URLSearchParams();
    if (overdueOnly) qs.set('overdue', '1');
    if (search) qs.set('search', search);
    const res = await apiRequest(`/activities?${qs.toString()}`);
    setActivities(res.activities || []);
  }, [overdueOnly, search]);

  useEffect(() => {
    load();
  }, [load]);

  async function runLookup(val) {
    setLookupQuery(val);
    setSelectedClient(null);
    if (!val.trim()) {
      setMatches([]);
      return;
    }
    const res = await apiRequest(`/activities/lookup?q=${encodeURIComponent(val.trim())}`);
    setMatches(res.matches || []);
    if (res.matches?.length === 1 && (val.trim().length === 10 || val.trim().toUpperCase().startsWith('CM_'))) {
      setSelectedClient(res.matches[0]);
      setMatches([]);
    }
  }

  async function saveQuickActivity(e) {
    e.preventDefault();
    setErr('');
    setMsg('');
    if (!selectedClient) {
      setErr('Select a client from the PAN / Client Code lookup first.');
      return;
    }
    try {
      localStorage.setItem('kp_last_act_mode', quickForm.mode);
      await apiRequest('/activities', {
        method: 'POST',
        body: {
          client_id: selectedClient.id,
          activity_date: quickForm.activity_date,
          rep_label: user.fullName.split(' ')[0],
          mode: quickForm.mode,
          activity_type: quickForm.activity_type,
          outcome: quickForm.outcome,
          next_follow_up_date: quickForm.next_follow_up_date || null,
          notes: quickForm.notes || null
        }
      });
      setMsg(`Logged activity for ${selectedClient.full_name} (${selectedClient.client_code}).`);
      setLookupQuery('');
      setSelectedClient(null);
      setQuickForm({ ...quickForm, next_follow_up_date: '', notes: '' });
      load();
    } catch (error) {
      setErr(error.message);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Prompt 3B: Quick Entry PAN / Client Code Lookup */}
      <div className="card-soft">
        <div className="card-header">
          <h2 className="card-title"><Zap size={17} color="var(--primary)" /> Quick Activity Entry (Type PAN or Client Code)</h2>
        </div>

        <form onSubmit={saveQuickActivity} className="form-grid">
          <div className="field full" style={{ position: 'relative' }}>
            Client PAN, Client Code (`CM_0001`), or Name *
            <input
              className="input"
              placeholder="e.g. AKPPA5013N or CM_0001 or Sati Anil"
              value={selectedClient ? `${selectedClient.client_code} — ${selectedClient.full_name} (${selectedClient.pan_masked || 'No PAN'})` : lookupQuery}
              onChange={(e) => runLookup(e.target.value)}
            />
            {matches.length > 0 && !selectedClient && (
              <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 30, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, boxShadow: 'var(--shadow)', marginTop: 4, maxHeight: 220, overflowY: 'auto' }}>
                {matches.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    style={{ width: '100%', textAlign: 'left', padding: '9px 12px', border: 0, borderBottom: '1px solid var(--border)', background: 'transparent', fontSize: 13 }}
                    onClick={() => {
                      setSelectedClient(m);
                      setMatches([]);
                    }}
                  >
                    <strong>{m.client_code}</strong> — {m.full_name} {m.pan_masked ? `(${m.pan_masked})` : ''} · <span style={{ color: 'var(--text-muted)' }}>{m.master_status} · Rep: {m.primary_rep_label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <label className="field">Date<input className="input" type="date" value={quickForm.activity_date} onChange={(e) => setQuickForm({ ...quickForm, activity_date: e.target.value })} /></label>
          <label className="field">Mode
            <select className="select" value={quickForm.mode} onChange={(e) => setQuickForm({ ...quickForm, mode: e.target.value })}>
              {MODES.map((m) => <option key={m}>{m}</option>)}
            </select>
          </label>
          <label className="field">Activity Type
            <select className="select" value={quickForm.activity_type} onChange={(e) => setQuickForm({ ...quickForm, activity_type: e.target.value })}>
              {TYPES.map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
          <label className="field">Outcome
            <select className="select" value={quickForm.outcome} onChange={(e) => setQuickForm({ ...quickForm, outcome: e.target.value })}>
              {OUTCOMES.map((o) => <option key={o}>{o}</option>)}
            </select>
          </label>
          <label className="field">Next Follow-up Date<input className="input" type="date" value={quickForm.next_follow_up_date} onChange={(e) => setQuickForm({ ...quickForm, next_follow_up_date: e.target.value })} /></label>
          <label className="field">Notes<input className="input" placeholder="20-second summary..." value={quickForm.notes} onChange={(e) => setQuickForm({ ...quickForm, notes: e.target.value })} /></label>

          {msg && <div className="alert alert-pos field full">{msg}</div>}
          {err && <div className="alert alert-neg field full">{err}</div>}

          <div className="field full" style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btn-primary"><Plus size={14} /> Save Activity</button>
          </div>
        </form>
      </div>

      {/* Activities Table */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Sales Activities Log ({activities.length})</h3>
          <div className="filter-bar">
            <input className="input" placeholder="Search ACT ID, client, notes..." value={search} onChange={(e) => setSearch(e.target.value)} />
            <button className={`pill ${overdueOnly ? 'active' : ''}`} onClick={() => setOverdueOnly(!overdueOnly)}>
              Overdue Follow-ups
            </button>
          </div>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>ID &amp; Date</th>
                <th>Client</th>
                <th>Rep</th>
                <th>Mode &amp; Type</th>
                <th>Outcome</th>
                <th>Next Follow-up</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {activities.length === 0 ? <tr><td colSpan={7}>No activities logged yet.</td></tr> : activities.map((a) => (
                <tr key={a.id}>
                  <td className="num"><strong>{a.activity_code}</strong><div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{a.activity_date}</div></td>
                  <td>
                    <button style={{ background: 'none', border: 0, textAlign: 'left', fontWeight: 700, color: 'var(--primary)' }} onClick={() => onOpen360(a.client_id)}>
                      {a.client_name}
                    </button>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{a.client_code}</div>
                  </td>
                  <td>{a.rep_label}</td>
                  <td>{a.mode} · <strong>{a.activity_type}</strong></td>
                  <td><StatusBadge value={a.outcome} /></td>
                  <td className="num" style={{ color: a.is_overdue ? 'var(--neg)' : 'inherit', fontWeight: a.is_overdue ? 700 : 400 }}>
                    {a.next_follow_up_date || '—'} {a.is_overdue ? '(Overdue)' : ''}
                  </td>
                  <td style={{ fontSize: 12.5 }}>{a.notes || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
