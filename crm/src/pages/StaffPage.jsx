import React, { useEffect, useState, useCallback } from 'react';
import { Plus, Activity, KeyRound, Eye, EyeOff, RefreshCw, X } from 'lucide-react';
import { apiRequest } from '../api';
import { StatusBadge } from '../components/StatusBadge';

function makeStrongPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
  let out = '';
  for (let i = 0; i < 12; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function StaffPage({ user }) {
  const [employees, setEmployees] = useState([]);
  const [showAdd, setShowAdd] = useState(false);
  const [editEmp, setEditEmp] = useState(null);
  const [activityData, setActivityData] = useState(null);
  const [showPw, setShowPw] = useState(false);
  const [showResetPw, setShowResetPw] = useState(false);
  const [confirmPw, setConfirmPw] = useState('');
  const [err, setErr] = useState('');
  const [okMsg, setOkMsg] = useState('');

  const [form, setForm] = useState({
    full_name: '',
    email: '',
    password: '',
    phone: '',
    designation: 'Relationship Manager',
    department: 'Wealth Advisory',
    arn_euin: '',
    role: 'staff',
    team_role: 'sales'
  });

  const load = useCallback(async () => {
    const res = await apiRequest('/employees');
    setEmployees(res.employees || []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function createEmployee(e) {
    e.preventDefault();
    setErr('');
    setOkMsg('');
    if (form.password !== confirmPw) {
      setErr('Password and Confirm Password do not match.');
      return;
    }
    try {
      await apiRequest('/employees', { method: 'POST', body: form });
      setShowAdd(false);
      setOkMsg(`Created account for ${form.full_name} (${form.email}).`);
      setForm({ full_name: '', email: '', password: '', phone: '', designation: 'Relationship Manager', department: 'Wealth Advisory', arn_euin: '', role: 'staff', team_role: 'sales' });
      setConfirmPw('');
      load();
    } catch (error) {
      setErr(error.message);
    }
  }

  async function saveEditEmployee(e) {
    e.preventDefault();
    setErr('');
    setOkMsg('');
    try {
      const payload = {
        full_name: editEmp.full_name,
        phone: editEmp.phone || null,
        designation: editEmp.designation,
        department: editEmp.department,
        arn_euin: editEmp.arn_euin || null,
        role: editEmp.role_name,
        team_role: editEmp.team_role || 'sales'
      };
      if (editEmp.newPassword && editEmp.newPassword.trim()) {
        if (editEmp.newPassword.trim().length < 8) {
          setErr('New password must be at least 8 characters.');
          return;
        }
        payload.resetPassword = editEmp.newPassword.trim();
      }
      await apiRequest(`/employees/${editEmp.id}`, { method: 'PATCH', body: payload });
      setOkMsg(`Updated ${editEmp.full_name}${payload.resetPassword ? ' and set new password' : ''}.`);
      setEditEmp(null);
      load();
    } catch (error) {
      setErr(error.message);
    }
  }

  async function toggleStatus(emp) {
    const next = emp.status === 'active' ? 'inactive' : 'active';
    try {
      await apiRequest(`/employees/${emp.id}`, { method: 'PATCH', body: { status: next } });
      load();
    } catch (error) {
      alert(error.message);
    }
  }

  async function openActivity(empId) {
    const res = await apiRequest(`/employees/${empId}/activity`);
    setActivityData(res);
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {okMsg && <div className="alert alert-pos">{okMsg}</div>}

      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Employee &amp; RM Management</h2>
            <p style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>Create staff logins with initial passwords, reset staff passwords, and monitor workload</p>
          </div>
          {user.role === 'admin' && (
            <button
              className="btn btn-primary"
              onClick={() => {
                setErr('');
                setConfirmPw('');
                setShowPw(false);
                setShowAdd(true);
              }}
            >
              <Plus size={14} /> Add Employee
            </button>
          )}
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Employee</th>
                <th>Role &amp; Designation</th>
                <th>EUIN / Code</th>
                <th>Status</th>
                <th>Clients</th>
                <th>Completed Follow-ups</th>
                <th>Pending Tasks</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {employees.map((emp) => (
                <tr key={emp.id}>
                  <td>
                    <strong>{emp.full_name}</strong>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{emp.email || emp.employee_code}</div>
                  </td>
                  <td>{emp.designation} <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>({emp.team_role || emp.role_name || 'staff'})</span></td>
                  <td className="num">{emp.arn_euin || emp.employee_code}</td>
                  <td><StatusBadge value={emp.status} /></td>
                  <td className="num">{emp.client_count ?? '—'}</td>
                  <td className="num">{emp.completed_followups ?? '—'}</td>
                  <td className="num">{emp.pending_tasks ?? '—'}</td>
                  <td>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button className="btn btn-sm" onClick={() => openActivity(emp.id)}><Activity size={13} /> Activity</button>
                      {user.role === 'admin' && (
                        <button
                          className="btn btn-sm"
                          onClick={() => {
                            setErr('');
                            setShowResetPw(false);
                            setEditEmp({ ...emp, newPassword: '' });
                          }}
                        >
                          <KeyRound size={13} /> Edit / Password
                        </button>
                      )}
                      {user.role === 'admin' && emp.user_id !== user.id && (
                        <button className="btn btn-sm" onClick={() => toggleStatus(emp)}>
                          {emp.status === 'active' ? 'Deactivate' : 'Activate'}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Employee Modal with Password Setting */}
      {showAdd && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-head"><h3>Create Employee Account</h3><button className="btn btn-sm" onClick={() => setShowAdd(false)}><X size={15} /></button></div>
            <form onSubmit={createEmployee} className="form-grid">
              <label className="field">Full Name *<input className="input" required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></label>
              <label className="field">Work / Gmail Address *<input className="input" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="employee@gmail.com" /></label>

              <div className="field">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Set Password * (min 8 chars)</span>
                  <button
                    type="button"
                    style={{ background: 'none', border: 0, color: 'var(--primary)', fontSize: 11.5, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                    onClick={() => {
                      const pw = makeStrongPassword();
                      setForm({ ...form, password: pw });
                      setConfirmPw(pw);
                      setShowPw(true);
                    }}
                  >
                    <RefreshCw size={11} /> Generate
                  </button>
                </div>
                <div style={{ position: 'relative', display: 'flex' }}>
                  <input
                    className="input"
                    style={{ flex: 1, paddingRight: 34 }}
                    type={showPw ? 'text' : 'password'}
                    minLength={8}
                    required
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw(!showPw)}
                    style={{ position: 'absolute', right: 8, top: 8, background: 'none', border: 0, color: 'var(--text-muted)' }}
                    aria-label="Toggle password visibility"
                  >
                    {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              <label className="field">Confirm Password *
                <input
                  className="input"
                  type={showPw ? 'text' : 'password'}
                  minLength={8}
                  required
                  value={confirmPw}
                  onChange={(e) => setConfirmPw(e.target.value)}
                />
              </label>

              <label className="field">Phone<input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
              <label className="field">Designation<input className="input" value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} /></label>
              <label className="field">EUIN / ARN Code<input className="input" value={form.arn_euin} onChange={(e) => setForm({ ...form, arn_euin: e.target.value })} /></label>
              <label className="field">Role
                <select className="select" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                  <option value="staff">Staff (Assigned Clients &amp; My Tasks)</option>
                  <option value="admin">Admin (Full CRM Access)</option>
                </select>
              </label>
              <label className="field">Team Role (Productivity Split)
                <select className="select" value={form.team_role} onChange={(e) => setForm({ ...form, team_role: e.target.value })}>
                  <option value="sales">Sales RM (Calls / Meetings / Follow-ups)</option>
                  <option value="ops">Operations (NSE / BSE / MF Central / RTA)</option>
                  <option value="director">Director (Escalation &amp; Oversight)</option>
                </select>
              </label>
              {err && <div className="alert alert-neg field full">{err}</div>}
              <div className="field full" style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn" onClick={() => setShowAdd(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Create Account</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Employee & Set/Reset Password Modal */}
      {editEmp && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-head"><h3>Edit Employee / Set Password: {editEmp.full_name}</h3><button className="btn btn-sm" onClick={() => setEditEmp(null)}><X size={15} /></button></div>
            <form onSubmit={saveEditEmployee} className="form-grid">
              <label className="field">Full Name *<input className="input" required value={editEmp.full_name} onChange={(e) => setEditEmp({ ...editEmp, full_name: e.target.value })} /></label>
              <label className="field">Phone<input className="input" value={editEmp.phone || ''} onChange={(e) => setEditEmp({ ...editEmp, phone: e.target.value })} /></label>
              <label className="field">Designation<input className="input" value={editEmp.designation || ''} onChange={(e) => setEditEmp({ ...editEmp, designation: e.target.value })} /></label>
              <label className="field">Role
                <select className="select" value={editEmp.role_name || 'staff'} onChange={(e) => setEditEmp({ ...editEmp, role_name: e.target.value })}>
                  <option value="staff">Staff</option>
                  <option value="admin">Admin</option>
                </select>
              </label>
              <label className="field">Team Role (Productivity Split)
                <select className="select" value={editEmp.team_role || 'sales'} onChange={(e) => setEditEmp({ ...editEmp, team_role: e.target.value })}>
                  <option value="sales">Sales RM</option>
                  <option value="ops">Operations</option>
                  <option value="director">Director</option>
                </select>
              </label>
              <div className="field full">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Set / Reset Password (leave blank to keep current)</span>
                  <button
                    type="button"
                    style={{ background: 'none', border: 0, color: 'var(--primary)', fontSize: 11.5, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                    onClick={() => {
                      setEditEmp({ ...editEmp, newPassword: makeStrongPassword() });
                      setShowResetPw(true);
                    }}
                  >
                    <RefreshCw size={11} /> Generate
                  </button>
                </div>
                <div style={{ position: 'relative', display: 'flex' }}>
                  <input
                    className="input"
                    style={{ flex: 1, paddingRight: 34 }}
                    type={showResetPw ? 'text' : 'password'}
                    placeholder="Enter new password (min 8 chars) to reset"
                    value={editEmp.newPassword}
                    onChange={(e) => setEditEmp({ ...editEmp, newPassword: e.target.value })}
                  />
                  <button
                    type="button"
                    onClick={() => setShowResetPw(!showResetPw)}
                    style={{ position: 'absolute', right: 8, top: 8, background: 'none', border: 0, color: 'var(--text-muted)' }}
                  >
                    {showResetPw ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>
              {err && <div className="alert alert-neg field full">{err}</div>}
              <div className="field full" style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn" onClick={() => setEditEmp(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Employee</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {activityData && (
        <div className="modal-backdrop">
          <div className="modal-card wide">
            <div className="modal-head">
              <h3>Employee Activity: {activityData.employee.full_name}</h3>
              <button className="btn btn-sm" onClick={() => setActivityData(null)}><X size={15} /></button>
            </div>
            <div className="grid-2">
              <div>
                <h4 className="section-heading">Assigned Clients ({activityData.clients.length})</h4>
                {activityData.clients.map((c) => (
                  <div key={c.id} style={{ padding: '6px 0', borderBottom: '1px solid var(--border)', fontSize: 13 }}>
                    <strong>{c.full_name}</strong> ({c.client_code}) · <StatusBadge value={c.client_status} />
                  </div>
                ))}
              </div>
              <div>
                <h4 className="section-heading">Recent Follow-ups ({activityData.followups.length})</h4>
                {activityData.followups.slice(0, 12).map((f) => (
                  <div key={f.id} style={{ padding: '6px 0', borderBottom: '1px solid var(--border)', fontSize: 13 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span><strong>{f.client_name}</strong>: {f.purpose}</span>
                      <StatusBadge value={f.status} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
