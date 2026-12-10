import React, { useEffect, useState, useCallback } from 'react';
import { ArrowLeft, Upload, Download, Trash2, MessageSquare, Users, Shield, Plus } from 'lucide-react';
import { apiRequest, formatINR } from '../api';
import { StatusBadge } from '../components/StatusBadge';
import { DonutChart, GrowthLineChart } from '../components/Charts';

export function ClientProfilePage({ clientId, user, onBack, onOpenClient }) {
  const [data, setData] = useState(null);
  const [schemes, setSchemes] = useState([]);
  const [allClients, setAllClients] = useState([]);
  const [tab, setTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editMode, setEditMode] = useState(false);
  const [editForm, setEditForm] = useState({});

  const [commForm, setCommForm] = useState({ channel: 'Phone', direction: 'Outbound', subject: '', summary: '', meeting_location: '' });
  const [docType, setDocType] = useState('KYC');
  const [docAccess, setDocAccess] = useState('assigned_staff');
  const [docFile, setDocFile] = useState(null);

  const [famForm, setFamForm] = useState({ family_name: '', member_client_id: '', relationship: 'Spouse' });
  const [folioForm, setFolioForm] = useState({ scheme_id: '', folio_number: '', holding_mode: 'Single', invested_amount: '', current_value: '', valuation_date: new Date().toISOString().slice(0, 10) });
  const [txForm, setTxForm] = useState({ folio_id: '', tx_type: 'Lumpsum', tx_date: new Date().toISOString().slice(0, 10), amount: '' });

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [profile, schemeRes, cliRes] = await Promise.all([
        apiRequest(`/clients/${clientId}`),
        apiRequest('/sips/schemes'),
        apiRequest('/clients?limit=100')
      ]);
      setData(profile);
      setSchemes(schemeRes.schemes || []);
      setAllClients((cliRes.clients || []).filter((c) => c.id !== Number(clientId)));
      setEditForm({
        full_name: profile.client.full_name,
        mobile: profile.client.mobile,
        email: profile.client.email || '',
        residential_address: profile.client.residential_address || '',
        kyc_status: profile.client.kyc_status,
        client_status: profile.client.client_status,
        risk_profile: profile.client.risk_profile,
        investment_objectives: profile.client.investment_objectives || '',
        consent_whatsapp: Boolean(profile.client.consent_whatsapp),
        consent_email: Boolean(profile.client.consent_email),
        consent_sms: Boolean(profile.client.consent_sms),
        notes: profile.client.notes || ''
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [clientId]);

  useEffect(() => {
    load();
  }, [load]);

  async function saveProfile(e) {
    e.preventDefault();
    await apiRequest(`/clients/${clientId}`, { method: 'PATCH', body: editForm });
    setEditMode(false);
    load();
  }

  async function addCommunication(e) {
    e.preventDefault();
    await apiRequest(`/clients/${clientId}/communications`, { method: 'POST', body: commForm });
    setCommForm({ channel: 'Phone', direction: 'Outbound', subject: '', summary: '', meeting_location: '' });
    load();
  }

  async function uploadDocument(e) {
    e.preventDefault();
    if (!docFile) return;
    const fd = new FormData();
    fd.append('file', docFile);
    fd.append('doc_type', docType);
    fd.append('access_level', docAccess);
    await apiRequest(`/documents/client/${clientId}`, { method: 'POST', body: fd, isFormData: true });
    setDocFile(null);
    load();
  }

  async function deleteDocument(docId) {
    await apiRequest(`/documents/${docId}`, { method: 'DELETE' });
    load();
  }

  async function linkFamily(e) {
    e.preventDefault();
    await apiRequest(`/clients/${clientId}/family`, {
      method: 'POST',
      body: {
        family_group_id: data.familyLinks[0]?.family_group_id,
        family_name: famForm.family_name || `${data.client.full_name} Family`,
        member_client_id: famForm.member_client_id ? Number(famForm.member_client_id) : Number(clientId),
        relationship: famForm.relationship
      }
    });
    setFamForm({ family_name: '', member_client_id: '', relationship: 'Spouse' });
    load();
  }

  async function addFolio(e) {
    e.preventDefault();
    await apiRequest(`/clients/${clientId}/folios`, {
      method: 'POST',
      body: {
        scheme_id: Number(folioForm.scheme_id),
        folio_number: folioForm.folio_number,
        holding_mode: folioForm.holding_mode,
        invested_amount: folioForm.invested_amount ? Number(folioForm.invested_amount) : null,
        current_value: folioForm.current_value ? Number(folioForm.current_value) : null,
        valuation_date: folioForm.valuation_date || null
      }
    });
    setFolioForm({ scheme_id: '', folio_number: '', holding_mode: 'Single', invested_amount: '', current_value: '', valuation_date: new Date().toISOString().slice(0, 10) });
    load();
  }

  async function addTransaction(e) {
    e.preventDefault();
    await apiRequest(`/clients/${clientId}/transactions`, {
      method: 'POST',
      body: {
        folio_id: Number(txForm.folio_id),
        tx_type: txForm.tx_type,
        tx_date: txForm.tx_date,
        amount: Number(txForm.amount)
      }
    });
    setTxForm({ folio_id: '', tx_type: 'Lumpsum', tx_date: new Date().toISOString().slice(0, 10), amount: '' });
    load();
  }

  if (loading && !data) return <div className="card">Loading client profile...</div>;
  if (error) return <div className="alert alert-neg">{error}</div>;
  if (!data) return null;

  const { client: c, investmentSummary: inv, portfolio, sips, followUps, tasks, communications, documents, familyLinks } = data;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <button className="btn" onClick={onBack}><ArrowLeft size={15} /> Back to Clients</button>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-primary" onClick={() => setEditMode(!editMode)}>
            {editMode ? 'Cancel Edit' : 'Edit Client Info'}
          </button>
        </div>
      </div>

      {/* Header Summary */}
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 14 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h2 style={{ fontSize: 22, fontWeight: 800 }}>{c.full_name}</h2>
              <StatusBadge value={c.client_status} />
              <StatusBadge value={`KYC: ${c.kyc_status}`} />
            </div>
            <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>
              Code: <strong>{c.client_code}</strong> · PAN: <strong className="num">{c.pan_number || 'Not recorded'}</strong> · RM: <strong>{c.assigned_employee_name || 'Unassigned'}</strong> · Registered: {c.registration_date}
            </p>
          </div>
          <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
            <div><span style={{ fontSize: 11.5, color: 'var(--text-muted)', display: 'block' }}>Active SIPs</span><strong className="num" style={{ fontSize: 18 }}>{inv.activeSipCount} ({formatINR(inv.totalMonthlySipAmount)}/mo)</strong></div>
            <div><span style={{ fontSize: 11.5, color: 'var(--text-muted)', display: 'block' }}>Verified Invested</span><strong className="num" style={{ fontSize: 18 }}>{formatINR(inv.totalInvestedAmount)}</strong></div>
            <div><span style={{ fontSize: 11.5, color: 'var(--text-muted)', display: 'block' }}>Current Portfolio</span><strong className="num" style={{ fontSize: 18, color: 'var(--primary)' }}>{formatINR(inv.currentPortfolioValue)}</strong></div>
          </div>
        </div>
      </div>

      {editMode && (
        <div className="card">
          <h3 className="card-title" style={{ marginBottom: 12 }}>Edit Client Information</h3>
          <form onSubmit={saveProfile} className="form-grid">
            <label className="field">Full Name<input className="input" value={editForm.full_name} onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })} /></label>
            <label className="field">Mobile<input className="input" value={editForm.mobile} onChange={(e) => setEditForm({ ...editForm, mobile: e.target.value })} /></label>
            <label className="field">Email<input className="input" value={editForm.email} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} /></label>
            <label className="field">KYC Status
              <select className="select" value={editForm.kyc_status} onChange={(e) => setEditForm({ ...editForm, kyc_status: e.target.value })}>
                <option>Verified</option><option>Pending</option><option>Under Review</option><option>Rejected</option><option>Not Started</option>
              </select>
            </label>
            <label className="field">Client Status
              <select className="select" value={editForm.client_status} onChange={(e) => setEditForm({ ...editForm, client_status: e.target.value })}>
                <option>Active</option><option>Requires Attention</option><option>Prospect</option><option>Dormant</option><option>Inactive</option>
              </select>
            </label>
            <label className="field">Risk Profile
              <select className="select" value={editForm.risk_profile} onChange={(e) => setEditForm({ ...editForm, risk_profile: e.target.value })}>
                <option>Conservative</option><option>Moderately Conservative</option><option>Moderate</option><option>Moderately Aggressive</option><option>Aggressive</option>
              </select>
            </label>
            <label className="field full">Residential Address<input className="input" value={editForm.residential_address} onChange={(e) => setEditForm({ ...editForm, residential_address: e.target.value })} /></label>
            <label className="field full">Investment Objectives<input className="input" value={editForm.investment_objectives} onChange={(e) => setEditForm({ ...editForm, investment_objectives: e.target.value })} /></label>
            <div className="field full" style={{ flexDirection: 'row', gap: 16 }}>
              <label><input type="checkbox" checked={editForm.consent_email} onChange={(e) => setEditForm({ ...editForm, consent_email: e.target.checked })} /> Email Consent</label>
              <label><input type="checkbox" checked={editForm.consent_whatsapp} onChange={(e) => setEditForm({ ...editForm, consent_whatsapp: e.target.checked })} /> WhatsApp Consent</label>
              <label><input type="checkbox" checked={editForm.consent_sms} onChange={(e) => setEditForm({ ...editForm, consent_sms: e.target.checked })} /> SMS Consent</label>
            </div>
            <label className="field full">Notes<textarea className="textarea" rows={2} value={editForm.notes} onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })} /></label>
            <div className="field full" style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
              <button type="submit" className="btn btn-primary">Save Changes</button>
            </div>
          </form>
        </div>
      )}

      {/* Tabs */}
      <div className="card">
        <div className="tabs">
          {[
            ['overview', 'Overview & Family'],
            ['portfolio', 'Portfolio & Folios'],
            ['sips', `SIPs (${sips.length})`],
            ['activity', `Follow-ups, Tasks & Comms (${followUps.length + tasks.length + communications.length})`],
            ['documents', `Documents Vault (${documents.length})`]
          ].map(([key, label]) => (
            <button key={key} className={`tab-btn ${tab === key ? 'active' : ''}`} onClick={() => setTab(key)}>
              {label}
            </button>
          ))}
        </div>

        {tab === 'overview' && (
          <div className="grid-2">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13.5 }}>
              <h3 className="card-title">Personal &amp; Compliance Details</h3>
              <div><strong>Mobile:</strong> {c.mobile}</div>
              <div><strong>Email:</strong> {c.email || '—'}</div>
              <div><strong>DOB:</strong> {c.date_of_birth || '—'}</div>
              <div><strong>Address:</strong> {c.residential_address || '—'}</div>
              <div><strong>Risk Profile:</strong> {c.risk_profile}</div>
              <div><strong>Objectives:</strong> {c.investment_objectives || '—'}</div>
              <div><strong>Last Contacted:</strong> {c.last_contacted_at || 'Not Contacted Yet'}</div>
              <div>
                <strong>Communication Consent:</strong>{' '}
                <span className="badge badge-neutral">Email: {c.consent_email ? 'Yes' : 'No'}</span>{' '}
                <span className="badge badge-neutral">WhatsApp: {c.consent_whatsapp ? 'Yes' : 'No'}</span>{' '}
                <span className="badge badge-neutral">SMS: {c.consent_sms ? 'Yes' : 'No'}</span>
              </div>
              <div><strong>Notes:</strong> {c.notes || '—'}</div>
            </div>

            <div>
              <h3 className="card-title" style={{ marginBottom: 10 }}><Users size={16} /> Family Relationships</h3>
              {familyLinks.length === 0 ? (
                <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 12 }}>No family members linked yet.</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}>
                  {familyLinks.map((fm) => (
                    <div key={`${fm.family_group_id}-${fm.member_client_id}`} style={{ padding: '8px 12px', borderRadius: 8, background: 'var(--surface-alt)', border: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <strong>{fm.member_name}</strong> ({fm.member_client_code}) · <span className="badge badge-info">{fm.member_relationship}</span>
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Household: {fm.family_name}</div>
                      </div>
                      {fm.member_client_id !== c.id && (
                        <button className="btn btn-sm" onClick={() => onOpenClient(fm.member_client_id)}>View</button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={linkFamily} className="form-grid" style={{ paddingTop: 8, borderTop: '1px solid var(--border)' }}>
                {familyLinks.length === 0 && (
                  <label className="field full">Family / Household Name
                    <input className="input" placeholder={`${c.full_name} Family`} value={famForm.family_name} onChange={(e) => setFamForm({ ...famForm, family_name: e.target.value })} />
                  </label>
                )}
                <label className="field">Link Existing Client
                  <select className="select" required value={famForm.member_client_id} onChange={(e) => setFamForm({ ...famForm, member_client_id: e.target.value })}>
                    <option value="">Select client...</option>
                    {allClients.map((cl) => <option key={cl.id} value={cl.id}>{cl.full_name} ({cl.client_code})</option>)}
                  </select>
                </label>
                <label className="field">Relationship
                  <select className="select" value={famForm.relationship} onChange={(e) => setFamForm({ ...famForm, relationship: e.target.value })}>
                    <option>Spouse</option><option>Child</option><option>Parent</option><option>Sibling</option><option>HUF</option><option>Other</option>
                  </select>
                </label>
                <div className="field full"><button type="submit" className="btn btn-sm btn-primary"><Plus size={13} /> Link Family Member</button></div>
              </form>
            </div>
          </div>
        )}

        {tab === 'portfolio' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="alert alert-info">{portfolio.valuationNote}</div>
            <div className="kpi-grid">
              <div className="kpi-card"><span className="kpi-label">Invested Amount</span><span className="kpi-value">{formatINR(portfolio.totalInvestedAmount)}</span></div>
              <div className="kpi-card"><span className="kpi-label">Current Value</span><span className="kpi-value">{formatINR(portfolio.currentPortfolioValue)}</span></div>
              <div className="kpi-card"><span className="kpi-label">Absolute Returns</span><span className="kpi-value" style={{ color: portfolio.absoluteReturns >= 0 ? 'var(--pos)' : 'var(--neg)' }}>{portfolio.absoluteReturns !== null ? `${formatINR(portfolio.absoluteReturns)} (${portfolio.absoluteReturnPct}%)` : '—'}</span></div>
              <div className="kpi-card"><span className="kpi-label">XIRR</span><span className="kpi-value">{portfolio.xirr !== null ? `${portfolio.xirr}%` : '—'}</span></div>
            </div>

            <div className="grid-2">
              <div>
                <h4 className="section-heading">Asset Allocation</h4>
                <DonutChart
                  centerLabel="Value"
                  segments={portfolio.allocation ? [
                    { label: 'Equity', value: portfolio.allocation.values.Equity, color: '#087F8C' },
                    { label: 'Debt', value: portfolio.allocation.values.Debt, color: '#0E8A62' },
                    { label: 'Hybrid', value: portfolio.allocation.values.Hybrid, color: '#E59500' },
                    { label: 'Other', value: portfolio.allocation.values.Other, color: '#5A67D8' }
                  ] : []}
                />
              </div>
              <div>
                <h4 className="section-heading">Cumulative Net Invested Cashflow</h4>
                <GrowthLineChart series={portfolio.growthSeries} />
              </div>
            </div>

            <h4 className="section-heading">Fund-wise Folios</h4>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Scheme</th><th>Folio</th><th>Category</th><th>Invested</th><th>Current Value</th><th>Valuation Date</th></tr></thead>
                <tbody>
                  {portfolio.folios.length === 0 ? (
                    <tr><td colSpan={6} style={{ color: 'var(--text-muted)' }}>No folios recorded yet.</td></tr>
                  ) : portfolio.folios.map((f) => (
                    <tr key={f.id}>
                      <td><strong>{f.scheme_name}</strong><div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{f.amc_name}</div></td>
                      <td className="num">{f.folio_number}</td>
                      <td>{f.category}</td>
                      <td className="num">{formatINR(f.invested_amount)}</td>
                      <td className="num">{formatINR(f.current_value)}</td>
                      <td className="num">{f.valuation_date || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {user.role === 'admin' && (
              <div className="grid-2" style={{ paddingTop: 12, borderTop: '1px solid var(--border)' }}>
                <form onSubmit={addFolio} className="form-grid">
                  <h4 className="field full">Add Verified Folio (Admin)</h4>
                  <label className="field full">Scheme
                    <select className="select" required value={folioForm.scheme_id} onChange={(e) => setFolioForm({ ...folioForm, scheme_id: e.target.value })}>
                      <option value="">Select scheme...</option>
                      {schemes.map((s) => <option key={s.id} value={s.id}>{s.scheme_name}</option>)}
                    </select>
                  </label>
                  <label className="field">Folio Number<input className="input" required value={folioForm.folio_number} onChange={(e) => setFolioForm({ ...folioForm, folio_number: e.target.value })} /></label>
                  <label className="field">Invested (INR)<input className="input" type="number" value={folioForm.invested_amount} onChange={(e) => setFolioForm({ ...folioForm, invested_amount: e.target.value })} /></label>
                  <label className="field">Current Value (INR)<input className="input" type="number" value={folioForm.current_value} onChange={(e) => setFolioForm({ ...folioForm, current_value: e.target.value })} /></label>
                  <label className="field">Valuation Date<input className="input" type="date" value={folioForm.valuation_date} onChange={(e) => setFolioForm({ ...folioForm, valuation_date: e.target.value })} /></label>
                  <div className="field full"><button type="submit" className="btn btn-sm btn-primary">Save Folio</button></div>
                </form>

                <form onSubmit={addTransaction} className="form-grid">
                  <h4 className="field full">Record Verified Transaction (for XIRR)</h4>
                  <label className="field full">Folio
                    <select className="select" required value={txForm.folio_id} onChange={(e) => setTxForm({ ...txForm, folio_id: e.target.value })}>
                      <option value="">Select folio...</option>
                      {portfolio.folios.map((f) => <option key={f.id} value={f.id}>{f.folio_number} — {f.scheme_name}</option>)}
                    </select>
                  </label>
                  <label className="field">Type
                    <select className="select" value={txForm.tx_type} onChange={(e) => setTxForm({ ...txForm, tx_type: e.target.value })}>
                      <option>Lumpsum</option><option>SIP</option><option>Additional Purchase</option><option>Switch In</option><option>Redemption</option><option>Dividend Payout</option>
                    </select>
                  </label>
                  <label className="field">Date<input className="input" type="date" required value={txForm.tx_date} onChange={(e) => setTxForm({ ...txForm, tx_date: e.target.value })} /></label>
                  <label className="field full">Amount (INR)<input className="input" type="number" required min="1" value={txForm.amount} onChange={(e) => setTxForm({ ...txForm, amount: e.target.value })} /></label>
                  <div className="field full"><button type="submit" className="btn btn-sm btn-primary">Add Transaction</button></div>
                </form>
              </div>
            )}
          </div>
        )}

        {tab === 'sips' && (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Scheme</th><th>Folio</th><th>Amount</th><th>Frequency</th><th>Start → End</th><th>Status</th><th>Holding Status</th></tr></thead>
              <tbody>
                {sips.length === 0 ? <tr><td colSpan={7}>No SIPs for this client.</td></tr> : sips.map((s) => (
                  <tr key={s.id}>
                    <td><strong>{s.scheme_name_snapshot}</strong></td>
                    <td className="num">{s.folio_reference}</td>
                    <td className="num">{formatINR(s.sip_amount)}</td>
                    <td>{s.sip_frequency}</td>
                    <td className="num">{s.sip_start_date} → {s.sip_end_date}</td>
                    <td><StatusBadge value={s.sip_status} /></td>
                    <td>{s.end_holding_status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'activity' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <form onSubmit={addCommunication} className="form-grid" style={{ padding: 14, borderRadius: 10, background: 'var(--surface-alt)', border: '1px solid var(--border)' }}>
              <h4 className="field full" style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <MessageSquare size={15} /> Log Call / Meeting / Communication
              </h4>
              <label className="field">Channel
                <select className="select" value={commForm.channel} onChange={(e) => setCommForm({ ...commForm, channel: e.target.value })}>
                  <option>Phone</option><option>In-Person Meeting</option><option>Video Call</option><option>Email</option><option>WhatsApp</option>
                </select>
              </label>
              <label className="field">Direction
                <select className="select" value={commForm.direction} onChange={(e) => setCommForm({ ...commForm, direction: e.target.value })}>
                  <option>Outbound</option><option>Inbound</option>
                </select>
              </label>
              <label className="field full">Subject / Purpose *
                <input className="input" required value={commForm.subject} onChange={(e) => setCommForm({ ...commForm, subject: e.target.value })} />
              </label>
              <label className="field full">Summary / Meeting Notes
                <textarea className="textarea" rows={2} value={commForm.summary} onChange={(e) => setCommForm({ ...commForm, summary: e.target.value })} />
              </label>
              <div className="field full"><button type="submit" className="btn btn-sm btn-primary">Record Interaction</button></div>
            </form>

            <div className="grid-2">
              <div>
                <h4 className="section-heading">Follow-ups ({followUps.length})</h4>
                {followUps.map((f) => (
                  <div key={f.id} style={{ padding: '10px 0', borderBottom: '1px solid var(--border)', fontSize: 13 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <strong>{f.purpose}</strong>
                      <StatusBadge value={f.status} />
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Date: {f.follow_up_date} · Outcome: {f.contact_outcome || '—'}</div>
                  </div>
                ))}
              </div>
              <div>
                <h4 className="section-heading">Tasks &amp; Service Requests ({tasks.length})</h4>
                {tasks.map((t) => (
                  <div key={t.id} style={{ padding: '10px 0', borderBottom: '1px solid var(--border)', fontSize: 13 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <strong>{t.title}</strong>
                      <StatusBadge value={t.status} />
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t.task_type} · Due {t.due_date || '—'}</div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h4 className="section-heading">Communication &amp; Meeting History</h4>
              {communications.map((cm) => (
                <div key={cm.id} style={{ padding: '10px 0', borderBottom: '1px solid var(--border)', fontSize: 13 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <strong>{cm.subject}</strong>
                    <span className="badge badge-neutral">{cm.channel} · {cm.delivery_status}</span>
                  </div>
                  <p style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{cm.summary || 'No notes'} ({cm.occurred_at})</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'documents' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="alert alert-info"><Shield size={16} /> Documents are stored outside webroot with SHA-256 checksums and access audit logs.</div>
            <form onSubmit={uploadDocument} className="filter-bar">
              <select className="select" value={docType} onChange={(e) => setDocType(e.target.value)}>
                <option>KYC</option><option>PAN</option><option>Aadhaar Masked</option><option>Bank Proof</option><option>CAS Statement</option><option>SIP Mandate</option><option>Application Form</option><option>Risk Profile</option><option>Consent</option><option>Other</option>
              </select>
              {user.role === 'admin' && (
                <select className="select" value={docAccess} onChange={(e) => setDocAccess(e.target.value)}>
                  <option value="assigned_staff">Admin + Assigned RM</option>
                  <option value="admin_only">Admin Only</option>
                </select>
              )}
              <input type="file" onChange={(e) => setDocFile(e.target.files?.[0] || null)} required />
              <button type="submit" className="btn btn-primary btn-sm"><Upload size={14} /> Upload Document</button>
            </form>

            <div className="table-wrap">
              <table>
                <thead><tr><th>Document</th><th>Type</th><th>Access</th><th>Uploaded By</th><th>Actions</th></tr></thead>
                <tbody>
                  {documents.length === 0 ? <tr><td colSpan={5}>No documents uploaded yet.</td></tr> : documents.map((d) => (
                    <tr key={d.id}>
                      <td><strong>{d.original_filename}</strong></td>
                      <td>{d.doc_type}</td>
                      <td><span className="badge badge-neutral">{d.access_level}</span></td>
                      <td>{d.uploaded_by_email || '—'}</td>
                      <td>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <a className="btn btn-sm" href={`/api/documents/${d.id}/download`}><Download size={13} /> Download</a>
                          {user.role === 'admin' && (
                            <button className="btn btn-sm btn-danger" onClick={() => deleteDocument(d.id)}><Trash2 size={13} /></button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
