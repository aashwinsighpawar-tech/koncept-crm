import React, { useEffect, useState, useCallback } from 'react';
import { Plus, RefreshCw, Info, X } from 'lucide-react';
import { apiRequest, formatINR } from '../api';
import { StatusBadge } from '../components/StatusBadge';

export function SipsPage({ user, onOpenClient }) {
  const [sips, setSips] = useState([]);
  const [summary, setSummary] = useState(null);
  const [clients, setClients] = useState([]);
  const [schemes, setSchemes] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [endingWithin, setEndingWithin] = useState('');
  const [status, setStatus] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [search, setSearch] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [showAddSip, setShowAddSip] = useState(false);
  const [showAddScheme, setShowAddScheme] = useState(false);
  const [editSip, setEditSip] = useState(null);
  const [err, setErr] = useState('');

  const [sipForm, setSipForm] = useState({
    client_id: '',
    scheme_id: '',
    folio_reference: '',
    sip_amount: '',
    sip_start_date: new Date().toISOString().slice(0, 10),
    sip_end_date: '',
    sip_frequency: 'Monthly',
    next_installment_date: '',
    assigned_employee_id: ''
  });

  const [schemeForm, setSchemeForm] = useState({
    scheme_code: '',
    amc_name: '',
    scheme_name: '',
    category: 'Equity',
    sub_category: '',
    risk_level: 'High'
  });

  const load = useCallback(async () => {
    const qs = new URLSearchParams();
    if (endingWithin !== '') qs.set('endingWithin', endingWithin);
    if (status) qs.set('status', status);
    if (employeeId) qs.set('employeeId', employeeId);
    if (search) qs.set('search', search);
    if (minAmount) qs.set('minAmount', minAmount);
    if (dateFrom) qs.set('dateFrom', dateFrom);
    if (dateTo) qs.set('dateTo', dateTo);

    const [sipsRes, sumRes, cliRes, schRes, empRes] = await Promise.all([
      apiRequest(`/sips?${qs.toString()}`),
      apiRequest('/sips/summary'),
      apiRequest('/clients?limit=200'),
      apiRequest('/sips/schemes'),
      apiRequest('/employees')
    ]);
    setSips(sipsRes.sips || []);
    setSummary(sumRes);
    setClients(cliRes.clients || []);
    setSchemes(schRes.schemes || []);
    setEmployees(empRes.employees || []);
  }, [endingWithin, status, employeeId, search, minAmount, dateFrom, dateTo]);

  useEffect(() => {
    load();
  }, [load]);

  async function runSync() {
    await apiRequest('/sips/sync', { method: 'POST' });
    load();
  }

  async function createSip(e) {
    e.preventDefault();
    setErr('');
    try {
      await apiRequest('/sips', {
        method: 'POST',
        body: {
          ...sipForm,
          client_id: Number(sipForm.client_id),
          scheme_id: Number(sipForm.scheme_id),
          sip_amount: Number(sipForm.sip_amount),
          assigned_employee_id: sipForm.assigned_employee_id ? Number(sipForm.assigned_employee_id) : null
        }
      });
      setShowAddSip(false);
      load();
    } catch (error) {
      setErr(error.message);
    }
  }

  async function createScheme(e) {
    e.preventDefault();
    setErr('');
    try {
      await apiRequest('/sips/schemes', { method: 'POST', body: schemeForm });
      setShowAddScheme(false);
      setSchemeForm({ scheme_code: '', amc_name: '', scheme_name: '', category: 'Equity', sub_category: '', risk_level: 'High' });
      load();
    } catch (error) {
      setErr(error.message);
    }
  }

  async function updateSip(e) {
    e.preventDefault();
    await apiRequest(`/sips/${editSip.id}`, {
      method: 'PATCH',
      body: {
        sip_status: editSip.sip_status,
        sip_end_date: editSip.sip_end_date,
        sip_amount: Number(editSip.sip_amount),
        end_holding_status: editSip.end_holding_status,
        failure_reason: editSip.failure_reason || null
      }
    });
    setEditSip(null);
    load();
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="alert alert-info">
        <Info size={16} />
        <span>
          <strong>Compliance Note:</strong> An SIP reaching its scheduled <em>Ended</em> date means the automated installment mandate has completed — units remain invested in the folio unless a separate redemption is confirmed.
        </span>
      </div>

      {summary && (
        <div className="kpi-grid">
          <div className="kpi-card"><span className="kpi-label">Active SIPs</span><span className="kpi-value">{summary.totalActiveSips}</span><span className="kpi-sub">{formatINR(summary.totalMonthlySipAmount)} / mo</span></div>
          <div className="kpi-card"><span className="kpi-label">Ending Today</span><span className="kpi-value" style={{ color: summary.endingToday > 0 ? 'var(--neg)' : 'inherit' }}>{summary.endingToday}</span></div>
          <div className="kpi-card"><span className="kpi-label">Ending ≤ 5 Days</span><span className="kpi-value" style={{ color: summary.endingWithin5Days > 0 ? 'var(--warn)' : 'inherit' }}>{summary.endingWithin5Days}</span></div>
          <div className="kpi-card"><span className="kpi-label">Ending ≤ 10 Days</span><span className="kpi-value">{summary.endingWithin10Days}</span></div>
          <div className="kpi-card"><span className="kpi-label">Ending ≤ 15 Days</span><span className="kpi-value">{summary.endingWithin15Days}</span></div>
          <div className="kpi-card"><span className="kpi-label">Ending ≤ 30 Days</span><span className="kpi-value">{summary.endingWithin30Days}</span></div>
          <div className="kpi-card"><span className="kpi-label">Failed / Bounced</span><span className="kpi-value" style={{ color: summary.failedOrBounced > 0 ? 'var(--neg)' : 'inherit' }}>{summary.failedOrBounced}</span></div>
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">SIP Monitoring &amp; Records ({sips.length})</h2>
          <div className="filter-bar">
            <button className="btn" onClick={runSync}><RefreshCw size={14} /> Run End-Date Check</button>
            {user.role === 'admin' && (
              <>
                <button className="btn" onClick={() => setShowAddScheme(true)}>+ Scheme</button>
                <button className="btn btn-primary" onClick={() => setShowAddSip(true)}><Plus size={14} /> Add SIP</button>
              </>
            )}
          </div>
        </div>

        <div className="pill-bar" style={{ marginBottom: 12 }}>
          {[
            ['', 'All SIPs'],
            ['0', 'Ending Today'],
            ['5', '≤ 5 Days'],
            ['10', '≤ 10 Days'],
            ['15', '≤ 15 Days'],
            ['30', '≤ 30 Days']
          ].map(([val, lbl]) => (
            <button key={lbl} className={`pill ${endingWithin === val ? 'active' : ''}`} onClick={() => setEndingWithin(val)}>
              {lbl}
            </button>
          ))}
        </div>

        <div className="filter-bar" style={{ marginBottom: 14 }}>
          <input className="input" placeholder="Search client, scheme, folio..." value={search} onChange={(e) => setSearch(e.target.value)} />
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All Statuses</option>
            <option>Active</option>
            <option>Ending Soon</option>
            <option>Ended</option>
            <option>Stopped</option>
            <option>Paused</option>
            <option>Failed/Bounced</option>
          </select>
          {user.role === 'admin' && (
            <select className="select" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
              <option value="">All RMs</option>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
            </select>
          )}
          <input className="input" type="number" placeholder="Min ₹/mo" style={{ width: 110 }} value={minAmount} onChange={(e) => setMinAmount(e.target.value)} />
          <input className="input" type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} title="End date from" />
          <input className="input" type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} title="End date to" />
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Client</th>
                <th>Scheme &amp; Folio</th>
                <th>Amount</th>
                <th>Start / Next / End</th>
                <th>Status</th>
                <th>Holding Status</th>
                <th>RM</th>
                {user.role === 'admin' && <th>Manage</th>}
              </tr>
            </thead>
            <tbody>
              {sips.length === 0 ? (
                <tr><td colSpan={user.role === 'admin' ? 8 : 7}>No SIP records match the filters.</td></tr>
              ) : sips.map((s) => (
                <tr key={s.id}>
                  <td>
                    <button style={{ background: 'none', border: 0, fontWeight: 700, color: 'var(--primary)' }} onClick={() => onOpenClient(s.client_id)}>
                      {s.client_name}
                    </button>
                  </td>
                  <td>
                    <strong>{s.scheme_name_snapshot}</strong>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Folio: {s.folio_reference} · {s.sip_frequency}</div>
                  </td>
                  <td className="num" style={{ fontWeight: 700 }}>{formatINR(s.sip_amount)}</td>
                  <td className="num" style={{ fontSize: 12 }}>
                    <div>Start: {s.sip_start_date}</div>
                    <div>Next: {s.next_installment_date || '—'}</div>
                    <div><strong>End: {s.sip_end_date}</strong> ({s.days_to_end >= 0 ? `${s.days_to_end}d` : 'past'})</div>
                  </td>
                  <td>
                    <StatusBadge value={s.sip_status} />
                    {s.failure_reason && <div style={{ fontSize: 11, color: 'var(--neg)', marginTop: 3 }}>{s.failure_reason}</div>}
                  </td>
                  <td style={{ fontSize: 12 }}>{s.end_holding_status}</td>
                  <td>{s.employee_name || '—'}</td>
                  {user.role === 'admin' && (
                    <td>
                      <button className="btn btn-sm" onClick={() => setEditSip({ ...s })}>Update</button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {showAddSip && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-head">
              <h3>Add SIP Record</h3>
              <button className="btn btn-sm" onClick={() => setShowAddSip(false)}><X size={15} /></button>
            </div>
            <form onSubmit={createSip} className="form-grid">
              <label className="field full">Client *
                <select className="select" required value={sipForm.client_id} onChange={(e) => setSipForm({ ...sipForm, client_id: e.target.value })}>
                  <option value="">Select client...</option>
                  {clients.map((c) => <option key={c.id} value={c.id}>{c.full_name} ({c.client_code})</option>)}
                </select>
              </label>
              <label className="field full">Mutual Fund Scheme *
                <select className="select" required value={sipForm.scheme_id} onChange={(e) => setSipForm({ ...sipForm, scheme_id: e.target.value })}>
                  <option value="">Select scheme...</option>
                  {schemes.map((sc) => <option key={sc.id} value={sc.id}>{sc.scheme_name} ({sc.category})</option>)}
                </select>
              </label>
              <label className="field">Folio Reference *<input className="input" required value={sipForm.folio_reference} onChange={(e) => setSipForm({ ...sipForm, folio_reference: e.target.value })} /></label>
              <label className="field">Monthly / Installment Amount (INR) *<input className="input" type="number" min="100" required value={sipForm.sip_amount} onChange={(e) => setSipForm({ ...sipForm, sip_amount: e.target.value })} /></label>
              <label className="field">Frequency
                <select className="select" value={sipForm.sip_frequency} onChange={(e) => setSipForm({ ...sipForm, sip_frequency: e.target.value })}>
                  <option>Monthly</option><option>Weekly</option><option>Quarterly</option><option>Fortnightly</option><option>Daily</option>
                </select>
              </label>
              <label className="field">Assigned RM
                <select className="select" value={sipForm.assigned_employee_id} onChange={(e) => setSipForm({ ...sipForm, assigned_employee_id: e.target.value })}>
                  <option value="">Client&apos;s Default RM</option>
                  {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
                </select>
              </label>
              <label className="field">Start Date *<input className="input" type="date" required value={sipForm.sip_start_date} onChange={(e) => setSipForm({ ...sipForm, sip_start_date: e.target.value })} /></label>
              <label className="field">End Date *<input className="input" type="date" required value={sipForm.sip_end_date} onChange={(e) => setSipForm({ ...sipForm, sip_end_date: e.target.value })} /></label>
              {err && <div className="alert alert-neg field full">{err}</div>}
              <div className="field full" style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn" onClick={() => setShowAddSip(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save SIP</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showAddScheme && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-head">
              <h3>Add Mutual Fund Scheme</h3>
              <button className="btn btn-sm" onClick={() => setShowAddScheme(false)}><X size={15} /></button>
            </div>
            <form onSubmit={createScheme} className="form-grid">
              <label className="field">Scheme Code *<input className="input" required value={schemeForm.scheme_code} onChange={(e) => setSchemeForm({ ...schemeForm, scheme_code: e.target.value })} /></label>
              <label className="field">AMC Name *<input className="input" required value={schemeForm.amc_name} onChange={(e) => setSchemeForm({ ...schemeForm, amc_name: e.target.value })} /></label>
              <label className="field full">Scheme Name *<input className="input" required value={schemeForm.scheme_name} onChange={(e) => setSchemeForm({ ...schemeForm, scheme_name: e.target.value })} /></label>
              <label className="field">Category
                <select className="select" value={schemeForm.category} onChange={(e) => setSchemeForm({ ...schemeForm, category: e.target.value })}>
                  <option>Equity</option><option>Debt</option><option>Hybrid</option><option>Solution Oriented</option><option>Index/ETF</option><option>Liquid</option>
                </select>
              </label>
              <label className="field">Risk Level
                <select className="select" value={schemeForm.risk_level} onChange={(e) => setSchemeForm({ ...schemeForm, risk_level: e.target.value })}>
                  <option>Low</option><option>Low to Moderate</option><option>Moderate</option><option>Moderately High</option><option>High</option><option>Very High</option>
                </select>
              </label>
              {err && <div className="alert alert-neg field full">{err}</div>}
              <div className="field full" style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
                <button type="submit" className="btn btn-primary">Save Scheme</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editSip && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-head">
              <h3>Update SIP: {editSip.client_name}</h3>
              <button className="btn btn-sm" onClick={() => setEditSip(null)}><X size={15} /></button>
            </div>
            <form onSubmit={updateSip} className="form-grid">
              <label className="field">SIP Status
                <select className="select" value={editSip.sip_status} onChange={(e) => setEditSip({ ...editSip, sip_status: e.target.value })}>
                  <option>Active</option><option>Ending Soon</option><option>Ended</option><option>Stopped</option><option>Paused</option><option>Failed/Bounced</option>
                </select>
              </label>
              <label className="field">Amount (INR)
                <input className="input" type="number" value={editSip.sip_amount} onChange={(e) => setEditSip({ ...editSip, sip_amount: e.target.value })} />
              </label>
              <label className="field">End Date
                <input className="input" type="date" value={editSip.sip_end_date} onChange={(e) => setEditSip({ ...editSip, sip_end_date: e.target.value })} />
              </label>
              <label className="field">Holding / Redemption Status
                <select className="select" value={editSip.end_holding_status} onChange={(e) => setEditSip({ ...editSip, end_holding_status: e.target.value })}>
                  <option>Units Retained (Not Redeemed)</option>
                  <option>Renewal In Progress</option>
                  <option>Redemption Confirmed</option>
                </select>
              </label>
              <label className="field full">Failure / Bounce Reason (if applicable)
                <input className="input" value={editSip.failure_reason || ''} onChange={(e) => setEditSip({ ...editSip, failure_reason: e.target.value })} />
              </label>
              <div className="field full" style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn" onClick={() => setEditSip(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Update</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
