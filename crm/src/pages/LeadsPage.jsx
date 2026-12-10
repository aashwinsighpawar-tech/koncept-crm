import React, { useEffect, useState, useCallback } from 'react';
import { Plus, UserCheck, Phone, X } from 'lucide-react';
import { apiRequest } from '../api';
import { StatusBadge } from '../components/StatusBadge';
import { BarChart } from '../components/Charts';

export function LeadsPage({ user, onOpenClient }) {
  const [leads, setLeads] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [employees, setEmployees] = useState([]);
  const [status, setStatus] = useState('');
  const [source, setSource] = useState('');
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [editLead, setEditLead] = useState(null);
  const [err, setErr] = useState('');

  const [form, setForm] = useState({
    name: '',
    phone: '',
    email: '',
    lead_source: 'Referral',
    interest_level: 'Warm',
    follow_up_date: new Date().toISOString().slice(0, 10),
    lead_status: 'New',
    goal: '',
    assigned_employee_id: '',
    notes: ''
  });

  const load = useCallback(async () => {
    const qs = new URLSearchParams();
    if (status) qs.set('status', status);
    if (source) qs.set('source', source);
    if (search) qs.set('search', search);

    const [lRes, aRes, eRes] = await Promise.all([
      apiRequest(`/leads?${qs.toString()}`),
      apiRequest('/leads/analytics'),
      apiRequest('/employees')
    ]);
    setLeads(lRes.leads || []);
    setAnalytics(aRes);
    setEmployees(eRes.employees || []);
  }, [status, source, search]);

  useEffect(() => {
    load();
  }, [load]);

  async function createLead(e) {
    e.preventDefault();
    setErr('');
    try {
      await apiRequest('/leads', {
        method: 'POST',
        body: {
          ...form,
          assigned_employee_id: form.assigned_employee_id ? Number(form.assigned_employee_id) : null
        }
      });
      setShowAdd(false);
      setForm({ name: '', phone: '', email: '', lead_source: 'Referral', interest_level: 'Warm', follow_up_date: new Date().toISOString().slice(0, 10), lead_status: 'New', goal: '', assigned_employee_id: '', notes: '' });
      load();
    } catch (error) {
      setErr(error.message);
    }
  }

  async function updateLead(e) {
    e.preventDefault();
    await apiRequest(`/leads/${editLead.id}`, {
      method: 'PATCH',
      body: {
        phone: editLead.phone || null,
        email: editLead.email || null,
        lead_status: editLead.lead_status,
        interest_level: editLead.interest_level,
        follow_up_date: editLead.follow_up_date || null,
        assigned_employee_id: editLead.assigned_employee_id ? Number(editLead.assigned_employee_id) : null,
        notes: editLead.notes
      }
    });
    setEditLead(null);
    load();
  }

  async function convertLead(lead) {
    let mobile = lead.phone;
    if (!mobile) {
      mobile = window.prompt('Enter client mobile number to complete conversion:');
      if (!mobile) return;
    }
    try {
      const res = await apiRequest(`/leads/${lead.id}/convert`, { method: 'POST', body: { mobile } });
      load();
      onOpenClient(res.client_id);
    } catch (error) {
      alert(error.message);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {analytics && (
        <div className="grid-2">
          <div className="card">
            <h3 className="card-title" style={{ marginBottom: 12 }}>Lead Conversion Analytics</h3>
            <div className="kpi-grid" style={{ marginBottom: 14 }}>
              <div className="kpi-card"><span className="kpi-label">Total Leads</span><span className="kpi-value">{analytics.totalLeads}</span></div>
              <div className="kpi-card"><span className="kpi-label">Converted</span><span className="kpi-value" style={{ color: 'var(--pos)' }}>{analytics.convertedLeads}</span></div>
              <div className="kpi-card"><span className="kpi-label">Conversion Rate</span><span className="kpi-value" style={{ color: 'var(--primary)' }}>{analytics.conversionRatePct}%</span></div>
            </div>
            <BarChart data={analytics.byStatus || []} />
          </div>
          <div className="card">
            <h3 className="card-title" style={{ marginBottom: 12 }}>Lead Source Analytics</h3>
            <BarChart data={(analytics.bySource || []).map((s) => ({ label: `${s.source} (${s.converted} converted)`, count: s.total }))} />
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Lead Pipeline ({leads.length})</h2>
          <button className="btn btn-primary" onClick={() => setShowAdd(true)}><Plus size={14} /> Add Lead</button>
        </div>

        <div className="filter-bar" style={{ marginBottom: 14 }}>
          <input className="input" placeholder="Search name, phone, email..." value={search} onChange={(e) => setSearch(e.target.value)} />
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All Statuses</option>
            <option>New</option><option>Contacted</option><option>Interested</option><option>Follow-up Required</option><option>Converted</option><option>Not Interested</option>
          </select>
          <select className="select" value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">All Sources</option>
            <option>Website</option><option>Referral</option><option>WhatsApp</option><option>Walk-in</option><option>LinkedIn</option><option>Seminar</option><option>Cold Call</option>
          </select>
        </div>

        <div className="table-wrap">
          <table>
            <thead><tr><th>Lead</th><th>Phone No.</th><th>Source &amp; Enquiry</th><th>Interest</th><th>Status</th><th>Follow-up</th><th>RM</th><th>Actions</th></tr></thead>
            <tbody>
              {leads.length === 0 ? <tr><td colSpan={8}>No leads recorded yet.</td></tr> : leads.map((l) => (
                <tr key={l.id}>
                  <td>
                    <strong>{l.name}</strong>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{l.email || 'No email'}</div>
                  </td>
                  <td className="num">
                    {l.phone ? (
                      <a href={`tel:${l.phone}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: 'var(--primary)', fontWeight: 600, textDecoration: 'none' }}>
                        <Phone size={13} /> {l.phone}
                      </a>
                    ) : (
                      <span style={{ color: 'var(--text-muted)' }}>Not added</span>
                    )}
                  </td>
                  <td>{l.lead_source}<div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{l.enquiry_date} · {l.goal || ''}</div></td>
                  <td><StatusBadge value={l.interest_level} /></td>
                  <td><StatusBadge value={l.lead_status} /></td>
                  <td className="num">{l.follow_up_date || '—'}</td>
                  <td>{l.employee_name || 'Unassigned'}</td>
                  <td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button className="btn btn-sm" onClick={() => setEditLead({ ...l })}>Edit</button>
                      {l.lead_status !== 'Converted' ? (
                        <button className="btn btn-sm btn-primary" onClick={() => convertLead(l)}><UserCheck size={13} /> Convert</button>
                      ) : l.converted_client_id ? (
                        <button className="btn btn-sm" onClick={() => onOpenClient(l.converted_client_id)}>View Client</button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {showAdd && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-head"><h3>Add New Lead</h3><button className="btn btn-sm" onClick={() => setShowAdd(false)}><X size={15} /></button></div>
            <form onSubmit={createLead} className="form-grid">
              <label className="field">Name *<input className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
              <label className="field">Phone No.<input className="input" type="tel" placeholder="+91 98..." value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
              <label className="field">Email<input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
              <label className="field">Lead Source
                <select className="select" value={form.lead_source} onChange={(e) => setForm({ ...form, lead_source: e.target.value })}>
                  <option>Referral</option><option>Website</option><option>WhatsApp</option><option>Walk-in</option><option>LinkedIn</option><option>Seminar</option><option>Cold Call</option>
                </select>
              </label>
              <label className="field">Interest Level
                <select className="select" value={form.interest_level} onChange={(e) => setForm({ ...form, interest_level: e.target.value })}>
                  <option>Hot</option><option>Warm</option><option>Cold</option>
                </select>
              </label>
              <label className="field">Follow-up Date<input className="input" type="date" value={form.follow_up_date} onChange={(e) => setForm({ ...form, follow_up_date: e.target.value })} /></label>
              <label className="field">Goal<input className="input" value={form.goal} onChange={(e) => setForm({ ...form, goal: e.target.value })} /></label>
              {user.role === 'admin' && (
                <label className="field">Assign RM
                  <select className="select" value={form.assigned_employee_id} onChange={(e) => setForm({ ...form, assigned_employee_id: e.target.value })}>
                    <option value="">Unassigned</option>
                    {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
                  </select>
                </label>
              )}
              <label className="field full">Notes<textarea className="textarea" rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
              {err && <div className="alert alert-neg field full">{err}</div>}
              <div className="field full" style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
                <button type="submit" className="btn btn-primary">Save Lead</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editLead && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-head"><h3>Update Lead: {editLead.name}</h3><button className="btn btn-sm" onClick={() => setEditLead(null)}><X size={15} /></button></div>
            <form onSubmit={updateLead} className="form-grid">
              <label className="field">Phone No.
                <input className="input" type="tel" placeholder="+91 98..." value={editLead.phone || ''} onChange={(e) => setEditLead({ ...editLead, phone: e.target.value })} />
              </label>
              <label className="field">Email
                <input className="input" type="email" value={editLead.email || ''} onChange={(e) => setEditLead({ ...editLead, email: e.target.value })} />
              </label>
              <label className="field">Status
                <select className="select" value={editLead.lead_status} onChange={(e) => setEditLead({ ...editLead, lead_status: e.target.value })}>
                  <option>New</option><option>Contacted</option><option>Interested</option><option>Follow-up Required</option><option>Converted</option><option>Not Interested</option>
                </select>
              </label>
              <label className="field">Interest
                <select className="select" value={editLead.interest_level} onChange={(e) => setEditLead({ ...editLead, interest_level: e.target.value })}>
                  <option>Hot</option><option>Warm</option><option>Cold</option>
                </select>
              </label>
              <label className="field">Follow-up Date<input className="input" type="date" value={editLead.follow_up_date || ''} onChange={(e) => setEditLead({ ...editLead, follow_up_date: e.target.value })} /></label>
              {user.role === 'admin' && (
                <label className="field">Assigned RM
                  <select className="select" value={editLead.assigned_employee_id || ''} onChange={(e) => setEditLead({ ...editLead, assigned_employee_id: e.target.value })}>
                    <option value="">Unassigned</option>
                    {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
                  </select>
                </label>
              )}
              <label className="field full">Notes<textarea className="textarea" rows={2} value={editLead.notes || ''} onChange={(e) => setEditLead({ ...editLead, notes: e.target.value })} /></label>
              <div className="field full" style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
                <button type="submit" className="btn btn-primary">Save Changes</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
