import React, { useEffect, useState, useCallback } from 'react';
import { Calendar as CalIcon, List, Plus, CheckCircle2, Clock, X } from 'lucide-react';
import { apiRequest } from '../api';
import { StatusBadge } from '../components/StatusBadge';

export function FollowUpsPage({ user, onOpenClient }) {
  const [followUps, setFollowUps] = useState([]);
  const [notContacted, setNotContacted] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [clients, setClients] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [view, setView] = useState('table'); // table | calendar | tasks | uncontacted
  const [filter, setFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [calMonth, setCalMonth] = useState(new Date().toISOString().slice(0, 7));

  const [showAddFu, setShowAddFu] = useState(false);
  const [showAddTask, setShowAddTask] = useState(false);
  const [completeModal, setCompleteModal] = useState(null);
  const [rescheduleModal, setRescheduleModal] = useState(null);

  const [fuForm, setFuForm] = useState({ client_id: '', assigned_employee_id: '', follow_up_date: new Date().toISOString().slice(0, 10), purpose: '', notes: '' });
  const [taskForm, setTaskForm] = useState({ client_id: '', assigned_employee_id: '', title: '', task_type: 'Service Request', priority: 'Medium', due_date: new Date().toISOString().slice(0, 10), description: '' });
  const [outcomeForm, setOutcomeForm] = useState({ contact_outcome: '', notes: '', schedule_next: false, next_follow_up_date: '' });
  const [reschedDate, setReschedDate] = useState('');

  const load = useCallback(async () => {
    const qs = new URLSearchParams();
    if (filter) qs.set('filter', filter);
    if (statusFilter) qs.set('status', statusFilter);

    const [fuRes, taskRes, cliRes, empRes] = await Promise.all([
      apiRequest(`/followups?${qs.toString()}`),
      apiRequest('/followups/tasks'),
      apiRequest('/clients?limit=200'),
      apiRequest('/employees')
    ]);
    setFollowUps(fuRes.followUps || []);
    setNotContacted(fuRes.notContactedClients || []);
    setTasks(taskRes.tasks || []);
    setClients(cliRes.clients || []);
    setEmployees(empRes.employees || []);
  }, [filter, statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  async function createFollowUp(e) {
    e.preventDefault();
    await apiRequest('/followups', {
      method: 'POST',
      body: {
        ...fuForm,
        client_id: Number(fuForm.client_id),
        assigned_employee_id: fuForm.assigned_employee_id ? Number(fuForm.assigned_employee_id) : null
      }
    });
    setShowAddFu(false);
    setFuForm({ client_id: '', assigned_employee_id: '', follow_up_date: new Date().toISOString().slice(0, 10), purpose: '', notes: '' });
    load();
  }

  async function createTask(e) {
    e.preventDefault();
    await apiRequest('/followups/tasks', {
      method: 'POST',
      body: {
        ...taskForm,
        client_id: taskForm.client_id ? Number(taskForm.client_id) : null,
        assigned_employee_id: taskForm.assigned_employee_id ? Number(taskForm.assigned_employee_id) : null
      }
    });
    setShowAddTask(false);
    load();
  }

  async function submitComplete(e) {
    e.preventDefault();
    await apiRequest(`/followups/${completeModal.id}`, {
      method: 'PATCH',
      body: {
        status: 'Completed',
        contact_outcome: outcomeForm.contact_outcome,
        notes: outcomeForm.notes,
        schedule_next: outcomeForm.schedule_next,
        next_follow_up_date: outcomeForm.next_follow_up_date || null
      }
    });
    setCompleteModal(null);
    setOutcomeForm({ contact_outcome: '', notes: '', schedule_next: false, next_follow_up_date: '' });
    load();
  }

  async function submitReschedule(e) {
    e.preventDefault();
    await apiRequest(`/followups/${rescheduleModal.id}`, {
      method: 'PATCH',
      body: { follow_up_date: reschedDate, status: 'Scheduled' }
    });
    setRescheduleModal(null);
    load();
  }

  async function toggleTaskStatus(t) {
    await apiRequest(`/followups/tasks/${t.id}`, {
      method: 'PATCH',
      body: { status: t.status === 'Completed' ? 'Pending' : 'Completed' }
    });
    load();
  }

  // Build monthly calendar cells
  const [yr, mo] = calMonth.split('-').map(Number);
  const firstDow = new Date(Date.UTC(yr, mo - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(yr, mo, 0)).getUTCDate();
  const todayStr = new Date().toISOString().slice(0, 10);
  const calCells = [];
  for (let i = 0; i < firstDow; i++) calCells.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${calMonth}-${String(d).padStart(2, '0')}`;
    const items = followUps.filter((f) => f.follow_up_date === dateStr);
    calCells.push({ day: d, dateStr, items });
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="card">
        <div className="card-header">
          <div className="pill-bar">
            <button className={`pill ${view === 'table' ? 'active' : ''}`} onClick={() => setView('table')}><List size={13} /> Table View</button>
            <button className={`pill ${view === 'calendar' ? 'active' : ''}`} onClick={() => setView('calendar')}><CalIcon size={13} /> Calendar View</button>
            <button className={`pill ${view === 'tasks' ? 'active' : ''}`} onClick={() => setView('tasks')}>Tasks &amp; Service Requests ({tasks.length})</button>
            <button className={`pill ${view === 'uncontacted' ? 'active' : ''}`} onClick={() => setView('uncontacted')}>Not Contacted ({notContacted.length})</button>
          </div>
          <div className="filter-bar">
            <button className="btn" onClick={() => setShowAddTask(true)}><Plus size={14} /> New Task</button>
            <button className="btn btn-primary" onClick={() => setShowAddFu(true)}><Plus size={14} /> Schedule Follow-up</button>
          </div>
        </div>

        {(view === 'table' || view === 'calendar') && (
          <div className="filter-bar" style={{ marginBottom: 14 }}>
            <button className={`pill ${filter === '' && !statusFilter ? 'active' : ''}`} onClick={() => { setFilter(''); setStatusFilter(''); }}>All</button>
            <button className={`pill ${filter === 'today' ? 'active' : ''}`} onClick={() => { setFilter('today'); setStatusFilter(''); }}>Today&apos;s</button>
            <button className={`pill ${filter === 'overdue' ? 'active' : ''}`} onClick={() => { setFilter('overdue'); setStatusFilter(''); }}>Overdue</button>
            <button className={`pill ${filter === 'pending' ? 'active' : ''}`} onClick={() => { setFilter('pending'); setStatusFilter(''); }}>Pending / Scheduled</button>
            <button className={`pill ${statusFilter === 'Completed' ? 'active' : ''}`} onClick={() => { setFilter(''); setStatusFilter('Completed'); }}>Completed</button>
          </div>
        )}

        {view === 'table' && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Client</th><th>Purpose</th><th>Date</th><th>Last Contact</th><th>Status</th><th>Outcome</th><th>RM</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {followUps.length === 0 ? <tr><td colSpan={8}>No follow-ups match the selected filter.</td></tr> : followUps.map((f) => (
                  <tr key={f.id}>
                    <td>
                      <button style={{ background: 'none', border: 0, fontWeight: 700, color: 'var(--primary)' }} onClick={() => onOpenClient(f.client_id)}>
                        {f.client_name}
                      </button>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{f.client_mobile}</div>
                    </td>
                    <td><strong>{f.purpose}</strong><div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{f.notes || ''}</div></td>
                    <td className="num">{f.follow_up_date}</td>
                    <td className="num">{f.last_contacted_date || 'Never'}</td>
                    <td><StatusBadge value={f.status} /></td>
                    <td style={{ fontSize: 12 }}>{f.contact_outcome || '—'}</td>
                    <td>{f.employee_name || '—'}</td>
                    <td>
                      {f.status !== 'Completed' && (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button className="btn btn-sm btn-primary" onClick={() => setCompleteModal(f)}><CheckCircle2 size={13} /> Complete</button>
                          <button className="btn btn-sm" onClick={() => { setRescheduleModal(f); setReschedDate(f.follow_up_date); }}><Clock size={13} /></button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {view === 'calendar' && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <input className="input" type="month" value={calMonth} onChange={(e) => setCalMonth(e.target.value)} />
              <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>Showing {followUps.length} follow-up(s)</span>
            </div>
            <div className="calendar-grid">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d} className="calendar-dow">{d}</div>)}
              {calCells.map((cell, i) => cell ? (
                <div key={cell.dateStr} className={`calendar-cell ${cell.dateStr === todayStr ? 'today' : ''}`}>
                  <span className="calendar-day">{cell.day}</span>
                  {cell.items.slice(0, 3).map((item) => (
                    <div
                      key={item.id}
                      className={`cal-item ${item.status === 'Overdue' ? 'overdue' : ''}`}
                      title={`${item.client_name}: ${item.purpose}`}
                      onClick={() => item.status !== 'Completed' && setCompleteModal(item)}
                      style={{ cursor: 'pointer' }}
                    >
                      {item.client_name}
                    </div>
                  ))}
                  {cell.items.length > 3 && <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>+{cell.items.length - 3} more</span>}
                </div>
              ) : <div key={`empty-${i}`} />)}
            </div>
          </div>
        )}

        {view === 'tasks' && (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Title</th><th>Type</th><th>Client</th><th>Priority</th><th>Due Date</th><th>Status</th><th>RM</th><th>Action</th></tr></thead>
              <tbody>
                {tasks.map((t) => (
                  <tr key={t.id}>
                    <td><strong>{t.title}</strong><div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t.description || ''}</div></td>
                    <td>{t.task_type}</td>
                    <td>{t.client_name || '—'}</td>
                    <td><StatusBadge value={t.priority} /></td>
                    <td className="num">{t.due_date || '—'}</td>
                    <td><StatusBadge value={t.status} /></td>
                    <td>{t.employee_name || '—'}</td>
                    <td>
                      <button className="btn btn-sm" onClick={() => toggleTaskStatus(t)}>
                        {t.status === 'Completed' ? 'Reopen' : 'Complete'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {view === 'uncontacted' && (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Client</th><th>Mobile</th><th>Registered</th><th>RM</th><th>Action</th></tr></thead>
              <tbody>
                {notContacted.length === 0 ? <tr><td colSpan={5}>All clients have at least one recorded outreach.</td></tr> : notContacted.map((c) => (
                  <tr key={c.id}>
                    <td><strong>{c.full_name}</strong> ({c.client_code})</td>
                    <td>{c.mobile}</td>
                    <td className="num">{c.registration_date}</td>
                    <td>{c.employee_name || '—'}</td>
                    <td><button className="btn btn-sm btn-primary" onClick={() => { setFuForm({ ...fuForm, client_id: String(c.id), purpose: 'Initial outreach call' }); setShowAddFu(true); }}>Schedule Follow-up</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Follow-up Modal */}
      {showAddFu && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-head"><h3>Schedule Follow-up</h3><button className="btn btn-sm" onClick={() => setShowAddFu(false)}><X size={15} /></button></div>
            <form onSubmit={createFollowUp} className="form-grid">
              <label className="field full">Client *
                <select className="select" required value={fuForm.client_id} onChange={(e) => setFuForm({ ...fuForm, client_id: e.target.value })}>
                  <option value="">Select client...</option>
                  {clients.map((c) => <option key={c.id} value={c.id}>{c.full_name} ({c.client_code})</option>)}
                </select>
              </label>
              <label className="field">Follow-up Date *<input className="input" type="date" required value={fuForm.follow_up_date} onChange={(e) => setFuForm({ ...fuForm, follow_up_date: e.target.value })} /></label>
              {user.role === 'admin' && (
                <label className="field">Assign RM
                  <select className="select" value={fuForm.assigned_employee_id} onChange={(e) => setFuForm({ ...fuForm, assigned_employee_id: e.target.value })}>
                    <option value="">Client&apos;s Assigned RM</option>
                    {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
                  </select>
                </label>
              )}
              <label className="field full">Purpose *<input className="input" required value={fuForm.purpose} onChange={(e) => setFuForm({ ...fuForm, purpose: e.target.value })} /></label>
              <label className="field full">Notes<textarea className="textarea" rows={2} value={fuForm.notes} onChange={(e) => setFuForm({ ...fuForm, notes: e.target.value })} /></label>
              <div className="field full" style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
                <button type="submit" className="btn btn-primary">Save Follow-up</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Task Modal */}
      {showAddTask && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-head"><h3>Create Task / Service Request</h3><button className="btn btn-sm" onClick={() => setShowAddTask(false)}><X size={15} /></button></div>
            <form onSubmit={createTask} className="form-grid">
              <label className="field full">Title *<input className="input" required value={taskForm.title} onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })} /></label>
              <label className="field">Type
                <select className="select" value={taskForm.task_type} onChange={(e) => setTaskForm({ ...taskForm, task_type: e.target.value })}>
                  <option>Service Request</option><option>SIP Renewal</option><option>KYC Update</option><option>Follow-up</option><option>Onboarding</option><option>Review</option>
                </select>
              </label>
              <label className="field">Priority
                <select className="select" value={taskForm.priority} onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value })}>
                  <option>Low</option><option>Medium</option><option>High</option><option>Urgent</option>
                </select>
              </label>
              <label className="field">Client (Optional)
                <select className="select" value={taskForm.client_id} onChange={(e) => setTaskForm({ ...taskForm, client_id: e.target.value })}>
                  <option value="">General</option>
                  {clients.map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}
                </select>
              </label>
              <label className="field">Due Date<input className="input" type="date" value={taskForm.due_date} onChange={(e) => setTaskForm({ ...taskForm, due_date: e.target.value })} /></label>
              <label className="field full">Description<textarea className="textarea" rows={2} value={taskForm.description} onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })} /></label>
              <div className="field full" style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
                <button type="submit" className="btn btn-primary">Create Task</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Complete Modal */}
      {completeModal && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-head"><h3>Complete Follow-up: {completeModal.client_name}</h3><button className="btn btn-sm" onClick={() => setCompleteModal(null)}><X size={15} /></button></div>
            <form onSubmit={submitComplete} className="form-grid">
              <label className="field full">Contact Outcome *<input className="input" required placeholder="e.g., Agreed to renew SIP for 3 more years" value={outcomeForm.contact_outcome} onChange={(e) => setOutcomeForm({ ...outcomeForm, contact_outcome: e.target.value })} /></label>
              <label className="field full">Notes<textarea className="textarea" rows={2} value={outcomeForm.notes} onChange={(e) => setOutcomeForm({ ...outcomeForm, notes: e.target.value })} /></label>
              <label className="field full" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <input type="checkbox" checked={outcomeForm.schedule_next} onChange={(e) => setOutcomeForm({ ...outcomeForm, schedule_next: e.target.checked })} />
                Schedule next follow-up automatically
              </label>
              {outcomeForm.schedule_next && (
                <label className="field full">Next Follow-up Date *<input className="input" type="date" required value={outcomeForm.next_follow_up_date} onChange={(e) => setOutcomeForm({ ...outcomeForm, next_follow_up_date: e.target.value })} /></label>
              )}
              <div className="field full" style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
                <button type="submit" className="btn btn-primary">Mark Completed</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reschedule Modal */}
      {rescheduleModal && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ width: 'min(400px, 100%)' }}>
            <div className="modal-head"><h3>Reschedule Follow-up</h3><button className="btn btn-sm" onClick={() => setRescheduleModal(null)}><X size={15} /></button></div>
            <form onSubmit={submitReschedule} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <label className="field">New Date<input className="input" type="date" required value={reschedDate} onChange={(e) => setReschedDate(e.target.value)} /></label>
              <button type="submit" className="btn btn-primary">Update Date</button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
