import React, { useEffect, useState, useCallback } from 'react';
import { Plus, Search, Download, UserPlus, X, FileSpreadsheet, AlertTriangle, Users } from 'lucide-react';
import { apiRequest, formatINR } from '../api';
import { StatusBadge } from '../components/StatusBadge';

export function ClientsPage({ user, onOpenClient, onOpen360 }) {
  const [clients, setClients] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [total, setTotal] = useState(0);
  const [viewTab, setViewTab] = useState('master');
  const [audit, setAudit] = useState(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [masterStatus, setMasterStatus] = useState('');
  const [familyTag, setFamilyTag] = useState('');
  const [orphanOnly, setOrphanOnly] = useState(false);
  const [kycStatus, setKycStatus] = useState('');
  const [riskProfile, setRiskProfile] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [contacted, setContacted] = useState('');
  const [sortBy, setSortBy] = useState('created_at');
  const [sortDir, setSortDir] = useState('desc');
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [assignModal, setAssignModal] = useState(null);
  const [newAssignEmpId, setNewAssignEmpId] = useState('');
  const [formErr, setFormErr] = useState('');

  const [form, setForm] = useState({
    full_name: '',
    mobile: '',
    email: '',
    residential_address: '',
    date_of_birth: '',
    pan_number: '',
    kyc_status: 'Pending',
    assigned_employee_id: '',
    client_status: 'Active',
    family_tag: '',
    primary_rep_label: 'Sandeep',
    master_status: 'Active',
    historical_sip_amount: '',
    investment_objectives: '',
    risk_profile: 'Moderate',
    consent_whatsapp: false,
    consent_email: true,
    consent_sms: false,
    notes: ''
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ sortBy, sortDir });
      if (search) qs.set('search', search);
      if (status) qs.set('status', status);
      if (masterStatus) qs.set('masterStatus', masterStatus);
      if (familyTag) qs.set('familyTag', familyTag);
      if (orphanOnly) qs.set('orphan', '1');
      if (kycStatus) qs.set('kycStatus', kycStatus);
      if (riskProfile) qs.set('riskProfile', riskProfile);
      if (employeeId) qs.set('employeeId', employeeId);
      if (contacted) qs.set('contacted', contacted);

      const requests = [
        apiRequest(`/clients?${qs.toString()}`),
        apiRequest('/employees')
      ];
      if (user.role === 'admin') {
        requests.push(apiRequest('/clients/audit').catch(() => null));
      }

      const [cliRes, empRes, auditRes] = await Promise.all(requests);
      setClients(cliRes.clients || []);
      setTotal(cliRes.total || 0);
      setEmployees(empRes.employees || []);
      if (auditRes) setAudit(auditRes);
    } finally {
      setLoading(false);
    }
  }, [search, status, masterStatus, familyTag, orphanOnly, kycStatus, riskProfile, employeeId, contacted, sortBy, sortDir, user.role]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleCreate(e) {
    e.preventDefault();
    setFormErr('');
    try {
      await apiRequest('/clients', {
        method: 'POST',
        body: {
          ...form,
          assigned_employee_id: form.assigned_employee_id ? Number(form.assigned_employee_id) : null,
          historical_sip_amount: form.historical_sip_amount ? Number(form.historical_sip_amount) : 0
        }
      });
      setShowAdd(false);
      setForm({
        full_name: '',
        mobile: '',
        email: '',
        residential_address: '',
        date_of_birth: '',
        pan_number: '',
        kyc_status: 'Pending',
        assigned_employee_id: '',
        client_status: 'Active',
        family_tag: '',
        primary_rep_label: 'Sandeep',
        master_status: 'Active',
        historical_sip_amount: '',
        investment_objectives: '',
        risk_profile: 'Moderate',
        consent_whatsapp: false,
        consent_email: true,
        consent_sms: false,
        notes: ''
      });
      load();
    } catch (err) {
      setFormErr(err.message);
    }
  }

  async function handleReassign(e) {
    e.preventDefault();
    if (!assignModal) return;
    await apiRequest(`/clients/${assignModal.id}/assign`, {
      method: 'POST',
      body: { assigned_employee_id: newAssignEmpId ? Number(newAssignEmpId) : null }
    });
    setAssignModal(null);
    load();
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Client Master ({total})</h2>
            <p style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
              {user.role === 'admin'
                ? 'Canonical names (CM_XXXX), encrypted PANs, Family Tags, Primary Reps, and Master Status'
                : 'Clients assigned to you'}
            </p>
          </div>
          <div className="filter-bar">
            {user.role === 'admin' && (
              <a className="btn" href="/api/reports/kp-crm-workbook">
                <FileSpreadsheet size={14} /> KP_CRM_v1.xlsx
              </a>
            )}
            <a className="btn" href="/api/reports/clients?format=xlsx">
              <Download size={14} /> Excel
            </a>
            <a className="btn" href="/api/reports/clients?format=pdf">
              <Download size={14} /> PDF
            </a>
            <button className="btn btn-primary" onClick={() => setShowAdd(true)}>
              <Plus size={15} /> Add Client
            </button>
          </div>
        </div>

        {user.role === 'admin' && (
          <div className="pill-bar" style={{ marginBottom: 14 }}>
            <button
              className={`pill ${viewTab === 'master' ? 'active' : ''}`}
              onClick={() => setViewTab('master')}
            >
              <Users size={13} style={{ marginRight: 4, verticalAlign: -2 }} /> Client Master ({total})
            </button>
            <button
              className={`pill ${viewTab === 'audit' ? 'active' : ''}`}
              onClick={() => setViewTab('audit')}
            >
              <AlertTriangle size={13} style={{ marginRight: 4, verticalAlign: -2 }} /> Classification &amp; Orphan Audit
              {audit ? ` (${audit.orphanCount} orphan / ${audit.missingPanCount} missing PAN)` : ''}
            </button>
          </div>
        )}

        {viewTab === 'audit' && user.role === 'admin' && audit ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="stats-grid">
              <div className="stat-card">
                <div className="stat-label">Total Master Clients</div>
                <div className="stat-value">{audit.totalClients}</div>
              </div>
              <div className="stat-card">
                <div className="stat-label">Families / Solo</div>
                <div className="stat-value">{audit.familyCount} / {audit.soloCount}</div>
              </div>
              <div className="stat-card">
                <div className="stat-label">Missing PAN</div>
                <div className="stat-value" style={{ color: audit.missingPanCount > 0 ? 'var(--warn)' : 'var(--pos)' }}>{audit.missingPanCount}</div>
              </div>
              <div className="stat-card">
                <div className="stat-label">Orphan Clients (No Rep)</div>
                <div className="stat-value" style={{ color: audit.orphanCount > 0 ? 'var(--neg)' : 'var(--pos)' }}>{audit.orphanCount}</div>
              </div>
            </div>

            <div className="grid-2">
              <div style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 14 }}>
                <h4 className="section-heading">By Master Status</h4>
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Master Status</th><th className="num">Clients</th></tr></thead>
                    <tbody>
                      {(audit.byStatus || []).map((r) => (
                        <tr key={r.label || 'Unset'}>
                          <td><StatusBadge value={r.label || 'Unset'} /></td>
                          <td className="num">{r.count}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <div style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 14 }}>
                <h4 className="section-heading">By Primary Rep Label</h4>
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Primary Rep</th><th className="num">Clients</th></tr></thead>
                    <tbody>
                      {(audit.byPrimaryRep || []).map((r) => (
                        <tr key={r.label || 'Unassigned'}>
                          <td>{r.label}</td>
                          <td className="num">{r.count}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="grid-2">
              <div style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 14 }}>
                <h4 className="section-heading">Orphan Clients ({audit.orphanCount})</h4>
                {audit.orphanClients.length === 0 ? (
                  <p style={{ fontSize: 13, color: 'var(--pos)' }}>All clients have an assigned Primary Rep.</p>
                ) : (
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>Code</th><th>Name</th><th>Master Status</th><th>Action</th></tr></thead>
                      <tbody>
                        {audit.orphanClients.map((c) => (
                          <tr key={c.id}>
                            <td className="num">{c.client_code}</td>
                            <td>{c.full_name}</td>
                            <td><StatusBadge value={c.master_status || c.client_status} /></td>
                            <td>
                              <button className="btn btn-sm" onClick={() => onOpen360 && onOpen360(c.id)}>360°</button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 14 }}>
                <h4 className="section-heading">Clients Missing PAN ({audit.missingPanCount})</h4>
                {audit.missingPan.length === 0 ? (
                  <p style={{ fontSize: 13, color: 'var(--pos)' }}>Every client has a PAN stored.</p>
                ) : (
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>Code</th><th>Name</th><th>Rep</th><th>Action</th></tr></thead>
                      <tbody>
                        {audit.missingPan.slice(0, 20).map((c) => (
                          <tr key={c.id}>
                            <td className="num">{c.client_code}</td>
                            <td>{c.full_name}</td>
                            <td>{c.primary_rep || 'Direct'}</td>
                            <td>
                              <button className="btn btn-sm" onClick={() => onOpen360 && onOpen360(c.id)}>360°</button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="filter-bar" style={{ marginBottom: 14 }}>
              <div style={{ position: 'relative', flex: '1 1 220px' }}>
                <Search size={14} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--text-muted)' }} />
                <input
                  className="input"
                  style={{ width: '100%', paddingLeft: 30 }}
                  placeholder="Search name, mobile, email, CM_code, PAN, Family Tag..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <select className="select" value={masterStatus} onChange={(e) => setMasterStatus(e.target.value)}>
                <option value="">Master Status: All</option>
                <option value="Active">Active</option>
                <option value="Dormant">Dormant (Revival)</option>
                <option value="Exited">Exited</option>
                <option value="Prospect">Prospect</option>
              </select>
              <input
                className="input"
                style={{ width: 150 }}
                placeholder="Family Tag (e.g. Solo)"
                value={familyTag}
                onChange={(e) => setFamilyTag(e.target.value)}
              />
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, padding: '0 6px' }}>
                <input type="checkbox" checked={orphanOnly} onChange={(e) => setOrphanOnly(e.target.checked)} />
                Orphan Only
              </label>
              <select className="select" value={kycStatus} onChange={(e) => setKycStatus(e.target.value)}>
                <option value="">All KYC</option>
                <option>Verified</option>
                <option>Pending</option>
                <option>Under Review</option>
                <option>Rejected</option>
                <option>Not Started</option>
              </select>
              {user.role === 'admin' && (
                <select className="select" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
                  <option value="">All RMs</option>
                  <option value="unassigned">Unassigned</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>{e.full_name}</option>
                  ))}
                </select>
              )}
              <select className="select" value={`${sortBy}:${sortDir}`} onChange={(e) => {
                const [col, d] = e.target.value.split(':');
                setSortBy(col);
                setSortDir(d);
              }}>
                <option value="created_at:desc">Newest First</option>
                <option value="full_name:asc">Name (A-Z)</option>
                <option value="monthly_sip:desc">Monthly SIP (High-Low)</option>
                <option value="last_contacted_at:asc">Oldest Contacted</option>
              </select>
            </div>

            {loading ? (
              <p style={{ padding: 20, color: 'var(--text-muted)' }}>Loading clients...</p>
            ) : clients.length === 0 ? (
              <p style={{ padding: 20, color: 'var(--text-muted)' }}>No matching clients found.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Code &amp; Client</th>
                      <th>PAN &amp; Contact</th>
                      <th>Family Tag</th>
                      <th>Primary Rep</th>
                      <th>Master Status</th>
                      <th className="num">Apps</th>
                      <th className="num">SIP / Hist. ₹</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {clients.map((c) => (
                      <tr key={c.id}>
                        <td>
                          <button
                            style={{ background: 'none', border: 0, textAlign: 'left', fontWeight: 700, color: 'var(--primary)' }}
                            onClick={() => (onOpen360 ? onOpen360(c.id) : onOpenClient(c.id))}
                          >
                            {c.full_name}
                          </button>
                          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{c.client_code} · Reg {c.registration_date}</div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 600, fontSize: 12.5 }}>{c.pan_number || <span style={{ color: 'var(--warn)' }}>PAN missing</span>}</div>
                          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{c.mobile || '—'}</div>
                        </td>
                        <td>{c.family_tag || 'Solo'}</td>
                        <td>{c.primary_rep_label || c.assigned_employee_name || <span style={{ color: 'var(--neg)' }}>Orphan</span>}</td>
                        <td>
                          <StatusBadge value={c.master_status || c.client_status} />
                          <div style={{ marginTop: 4 }}><StatusBadge value={c.kyc_status} /></div>
                        </td>
                        <td className="num">{c.app_count ?? 0}</td>
                        <td className="num">
                          <div style={{ fontWeight: 700 }}>{formatINR(c.monthly_sip_amount)}</div>
                          {Number(c.historical_sip_amount || 0) > 0 && (
                            <div style={{ fontSize: 11, color: 'var(--warn)' }}>Hist {formatINR(c.historical_sip_amount)}/mo</div>
                          )}
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            {onOpen360 && (
                              <button className="btn btn-sm btn-primary" onClick={() => onOpen360(c.id)}>360°</button>
                            )}
                            <button className="btn btn-sm" onClick={() => onOpenClient(c.id)}>Profile</button>
                            {user.role === 'admin' && (
                              <button
                                className="btn btn-sm"
                                title="Assign / Reassign RM"
                                onClick={() => {
                                  setAssignModal(c);
                                  setNewAssignEmpId(c.assigned_employee_id ? String(c.assigned_employee_id) : '');
                                }}
                              >
                                <UserPlus size={13} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>

      {/* Add Client Modal */}
      {showAdd && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-head">
              <h3>Add New Client</h3>
              <button className="btn btn-sm" onClick={() => setShowAdd(false)}><X size={15} /></button>
            </div>
            <form onSubmit={handleCreate} className="form-grid">
              <label className="field">Full Name *
                <input className="input" required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
              </label>
              <label className="field">Mobile Number (optional)
                <input className="input" value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} placeholder="+91 98..." />
              </label>
              <label className="field">Family Tag (e.g. Solo, Chopra)
                <input className="input" value={form.family_tag} onChange={(e) => setForm({ ...form, family_tag: e.target.value })} placeholder="Solo" />
              </label>
              <label className="field">Primary Rep Label
                <select className="select" value={form.primary_rep_label} onChange={(e) => setForm({ ...form, primary_rep_label: e.target.value })}>
                  <option value="Sandeep">Sandeep</option>
                  <option value="Aman">Aman</option>
                  <option value="Mansi">Mansi</option>
                  <option value="Partho">Partho</option>
                  <option value="Direct">Direct</option>
                  <option value="Walk-in">Walk-in</option>
                </select>
              </label>
              <label className="field">Master Status
                <select className="select" value={form.master_status} onChange={(e) => setForm({ ...form, master_status: e.target.value })}>
                  <option value="Active">Active</option>
                  <option value="Dormant">Dormant</option>
                  <option value="Exited">Exited</option>
                  <option value="Prospect">Prospect</option>
                </select>
              </label>
              <label className="field">Historical SIP ₹/mo (if Dormant)
                <input className="input" type="number" min="0" value={form.historical_sip_amount} onChange={(e) => setForm({ ...form, historical_sip_amount: e.target.value })} placeholder="e.g. 50000" />
              </label>
              <label className="field">Email Address
                <input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </label>
              <label className="field">Date of Birth
                <input className="input" type="date" value={form.date_of_birth} onChange={(e) => setForm({ ...form, date_of_birth: e.target.value })} />
              </label>
              <label className="field">PAN Number (Encrypted at rest)
                <input className="input" maxLength={10} placeholder="ABCDE1234F" value={form.pan_number} onChange={(e) => setForm({ ...form, pan_number: e.target.value.toUpperCase() })} />
              </label>
              <label className="field">KYC Status
                <select className="select" value={form.kyc_status} onChange={(e) => setForm({ ...form, kyc_status: e.target.value })}>
                  <option>Pending</option><option>Verified</option><option>Under Review</option><option>Rejected</option><option>Not Started</option>
                </select>
              </label>
              <label className="field">Client Status
                <select className="select" value={form.client_status} onChange={(e) => setForm({ ...form, client_status: e.target.value })}>
                  <option>Active</option><option>Prospect</option><option>Requires Attention</option><option>Dormant</option><option>Inactive</option>
                </select>
              </label>
              <label className="field">Risk Profile
                <select className="select" value={form.risk_profile} onChange={(e) => setForm({ ...form, risk_profile: e.target.value })}>
                  <option>Conservative</option><option>Moderately Conservative</option><option>Moderate</option><option>Moderately Aggressive</option><option>Aggressive</option>
                </select>
              </label>
              {user.role === 'admin' && (
                <label className="field full">Assigned Relationship Manager
                  <select className="select" value={form.assigned_employee_id} onChange={(e) => setForm({ ...form, assigned_employee_id: e.target.value })}>
                    <option value="">Default (Self / Unassigned)</option>
                    {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
                  </select>
                </label>
              )}
              <label className="field full">Residential Address
                <input className="input" value={form.residential_address} onChange={(e) => setForm({ ...form, residential_address: e.target.value })} />
              </label>
              <label className="field full">Investment Objectives
                <input className="input" value={form.investment_objectives} onChange={(e) => setForm({ ...form, investment_objectives: e.target.value })} placeholder="e.g., Retirement corpus, child education, tax planning" />
              </label>
              <div className="field full" style={{ flexDirection: 'row', gap: 16, flexWrap: 'wrap', paddingTop: 4 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input type="checkbox" checked={form.consent_email} onChange={(e) => setForm({ ...form, consent_email: e.target.checked })} />
                  Email Consent
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input type="checkbox" checked={form.consent_whatsapp} onChange={(e) => setForm({ ...form, consent_whatsapp: e.target.checked })} />
                  WhatsApp Consent
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input type="checkbox" checked={form.consent_sms} onChange={(e) => setForm({ ...form, consent_sms: e.target.checked })} />
                  SMS Consent
                </label>
              </div>
              <label className="field full">Notes
                <textarea className="textarea" rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
              </label>
              {formErr && <div className="alert alert-neg field full">{formErr}</div>}
              <div className="field full" style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10 }}>
                <button type="button" className="btn" onClick={() => setShowAdd(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Client</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Assign RM Modal */}
      {assignModal && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ width: 'min(420px, 100%)' }}>
            <div className="modal-head">
              <h3>Assign Client: {assignModal.full_name}</h3>
              <button className="btn btn-sm" onClick={() => setAssignModal(null)}><X size={15} /></button>
            </div>
            <form onSubmit={handleReassign} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <label className="field">Relationship Manager
                <select className="select" value={newAssignEmpId} onChange={(e) => setNewAssignEmpId(e.target.value)}>
                  <option value="">Unassigned</option>
                  {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name} ({e.employee_code})</option>)}
                </select>
              </label>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn" onClick={() => setAssignModal(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Update Assignment</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
