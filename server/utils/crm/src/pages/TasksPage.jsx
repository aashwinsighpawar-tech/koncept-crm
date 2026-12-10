import React, { useEffect, useState, useCallback } from 'react';
import {
  Plus,
  ClipboardCheck,
  Upload,
  CheckCircle2,
  XCircle,
  RotateCcw,
  FileText,
  Image as ImageIcon,
  MessageSquare,
  Clock,
  Edit3,
  Ban,
  Download,
  X
} from 'lucide-react';
import { apiRequest } from '../api';
import { StatusBadge } from '../components/StatusBadge';

export function TasksPage({ user, onOpenClient, onChanged }) {
  const isAdmin = user.role === 'admin';
  const today = new Date().toISOString().slice(0, 10);

  const [tasks, setTasks] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [employees, setEmployees] = useState([]);
  const [clients, setClients] = useState([]);

  const [tab, setTab] = useState(isAdmin ? 'all' : 'active');
  const [employeeId, setEmployeeId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [search, setSearch] = useState('');

  const [showAllotModal, setShowAllotModal] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState(null);
  const [taskForm, setTaskForm] = useState({
    title: '',
    description: '',
    instructions: '',
    task_type: 'General',
    priority: 'Medium',
    assigned_date: today,
    due_date: today,
    client_id: '',
    assignee_ids: []
  });
  const [formErr, setFormErr] = useState('');

  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailErr, setDetailErr] = useState('');
  const [commentBody, setCommentBody] = useState('');
  const [uploadFiles, setUploadFiles] = useState([]);
  const [uploadCaption, setUploadCaption] = useState('');
  const [uploading, setUploading] = useState(false);
  const [completionRemarks, setCompletionRemarks] = useState('');
  const [reviewComments, setReviewComments] = useState('');

  const loadList = useCallback(async () => {
    const qs = new URLSearchParams();
    if (tab === 'review_queue') qs.set('scope', 'review_queue');
    else if (tab === 'completed') qs.set('scope', 'completed');
    else if (tab === 'overdue') qs.set('scope', 'overdue');
    else if (tab === 'active') qs.set('scope', 'active');

    if (employeeId) qs.set('employeeId', employeeId);
    if (statusFilter) qs.set('status', statusFilter);
    if (priorityFilter) qs.set('priority', priorityFilter);
    if (fromDate) qs.set('from', fromDate);
    if (toDate) qs.set('to', toDate);
    if (search) qs.set('search', search);

    const aQs = new URLSearchParams();
    if (employeeId) aQs.set('employeeId', employeeId);
    if (statusFilter) aQs.set('status', statusFilter);
    if (priorityFilter) aQs.set('priority', priorityFilter);
    if (fromDate) aQs.set('from', fromDate);
    if (toDate) aQs.set('to', toDate);

    const [tRes, aRes, eRes, cRes] = await Promise.all([
      apiRequest(`/tasks?${qs.toString()}`),
      apiRequest(`/tasks/analytics?${aQs.toString()}`),
      apiRequest('/employees'),
      apiRequest('/clients?limit=200')
    ]);
    setTasks(tRes.tasks || []);
    setAnalytics(aRes);
    setEmployees(eRes.employees || []);
    setClients(cRes.clients || []);
    if (onChanged) onChanged();
  }, [tab, employeeId, statusFilter, priorityFilter, fromDate, toDate, search, onChanged]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  const loadDetail = useCallback(async (id) => {
    setDetailErr('');
    try {
      const res = await apiRequest(`/tasks/${id}`);
      setDetail(res);
      setCompletionRemarks(res.task.completion_remarks || '');
    } catch (err) {
      setDetailErr(err.message);
    }
  }, []);

  function openTask(id) {
    setSelectedTaskId(id);
    setReviewComments('');
    setCommentBody('');
    setUploadFiles([]);
    setUploadCaption('');
    loadDetail(id);
  }

  function openCreateModal() {
    setEditingTaskId(null);
    setFormErr('');
    setTaskForm({
      title: '',
      description: '',
      instructions: '',
      task_type: 'General',
      priority: 'Medium',
      assigned_date: today,
      due_date: today,
      client_id: '',
      assignee_ids: []
    });
    setShowAllotModal(true);
  }

  function openEditModal(task) {
    setEditingTaskId(task.id);
    setFormErr('');
    setTaskForm({
      title: task.title || '',
      description: task.description || '',
      instructions: task.instructions || '',
      task_type: task.task_type || 'General',
      priority: task.priority || 'Medium',
      assigned_date: task.assigned_date || today,
      due_date: task.due_date || today,
      client_id: task.client_id ? String(task.client_id) : '',
      assignee_ids: (task.assignees || []).map((a) => a.employee_id)
    });
    setShowAllotModal(true);
  }

  function toggleAssignee(empId) {
    setTaskForm((prev) => {
      const exists = prev.assignee_ids.includes(empId);
      return {
        ...prev,
        assignee_ids: exists
          ? prev.assignee_ids.filter((id) => id !== empId)
          : [...prev.assignee_ids, empId]
      };
    });
  }

  async function saveTask(e) {
    e.preventDefault();
    setFormErr('');
    if (!taskForm.assignee_ids.length) {
      setFormErr('Please select at least one staff member.');
      return;
    }
    try {
      const payload = {
        ...taskForm,
        client_id: taskForm.client_id ? Number(taskForm.client_id) : null
      };
      if (editingTaskId) {
        await apiRequest(`/tasks/${editingTaskId}`, { method: 'PATCH', body: payload });
      } else {
        await apiRequest('/tasks', { method: 'POST', body: payload });
      }
      setShowAllotModal(false);
      loadList();
      if (selectedTaskId && editingTaskId === selectedTaskId) {
        loadDetail(selectedTaskId);
      }
    } catch (err) {
      setFormErr(err.message);
    }
  }

  async function cancelTask(taskId) {
    await apiRequest(`/tasks/${taskId}`, { method: 'PATCH', body: { status: 'Cancelled' } });
    loadList();
    if (selectedTaskId === taskId) loadDetail(taskId);
  }

  async function updateWorkingStatus(taskId, nextStatus) {
    setDetailErr('');
    try {
      await apiRequest(`/tasks/${taskId}`, { method: 'PATCH', body: { status: nextStatus } });
      await Promise.all([loadList(), loadDetail(taskId)]);
    } catch (err) {
      setDetailErr(err.message);
    }
  }

  async function addComment(e) {
    e.preventDefault();
    if (!commentBody.trim()) return;
    await apiRequest(`/tasks/${selectedTaskId}/comments`, {
      method: 'POST',
      body: { body: commentBody }
    });
    setCommentBody('');
    loadDetail(selectedTaskId);
    loadList();
  }

  async function handleUploadEvidence(e) {
    e.preventDefault();
    if (!uploadFiles.length) return;
    setDetailErr('');
    setUploading(true);
    try {
      const fd = new FormData();
      for (const f of uploadFiles) {
        fd.append('files', f);
      }
      if (uploadCaption.trim()) fd.append('caption', uploadCaption.trim());
      await apiRequest(`/tasks/${selectedTaskId}/evidence`, {
        method: 'POST',
        body: fd,
        isFormData: true
      });
      setUploadFiles([]);
      setUploadCaption('');
      await Promise.all([loadDetail(selectedTaskId), loadList()]);
    } catch (err) {
      setDetailErr(err.message);
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmitForReview(e) {
    e.preventDefault();
    setDetailErr('');
    try {
      if (uploadFiles.length > 0) {
        const fd = new FormData();
        for (const f of uploadFiles) fd.append('files', f);
        if (uploadCaption.trim()) fd.append('caption', uploadCaption.trim());
        await apiRequest(`/tasks/${selectedTaskId}/evidence`, { method: 'POST', body: fd, isFormData: true });
        setUploadFiles([]);
        setUploadCaption('');
      }
      await apiRequest(`/tasks/${selectedTaskId}/submit`, {
        method: 'POST',
        body: { completion_remarks: completionRemarks }
      });
      await Promise.all([loadDetail(selectedTaskId), loadList()]);
    } catch (err) {
      setDetailErr(err.message);
    }
  }

  async function handleReviewDecision(decision) {
    setDetailErr('');
    try {
      await apiRequest(`/tasks/${selectedTaskId}/review`, {
        method: 'POST',
        body: { decision, review_comments: reviewComments }
      });
      setReviewComments('');
      await Promise.all([loadDetail(selectedTaskId), loadList()]);
    } catch (err) {
      setDetailErr(err.message);
    }
  }

  const s = analytics?.summary;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Analytics Overview */}
      {s && (
        <div className="kpi-grid">
          <div className="kpi-card"><span className="kpi-label">{isAdmin ? 'Total Tasks Created' : 'My Total Tasks'}</span><span className="kpi-value">{s.totalCreated}</span></div>
          {isAdmin && <div className="kpi-card"><span className="kpi-label">Total Assigned</span><span className="kpi-value">{s.totalAssigned}</span></div>}
          <div className="kpi-card"><span className="kpi-label">Pending (To Do)</span><span className="kpi-value" style={{ color: 'var(--info)' }}>{s.pending}</span></div>
          <div className="kpi-card"><span className="kpi-label">In Progress</span><span className="kpi-value">{s.inProgress}</span></div>
          <div className="kpi-card"><span className="kpi-label">Submitted for Review</span><span className="kpi-value" style={{ color: 'var(--warn)' }}>{s.submittedForReview}</span></div>
          <div className="kpi-card"><span className="kpi-label">Completed</span><span className="kpi-value" style={{ color: 'var(--pos)' }}>{s.completed}</span></div>
          <div className="kpi-card"><span className="kpi-label">Overdue</span><span className="kpi-value" style={{ color: s.overdue > 0 ? 'var(--neg)' : 'inherit' }}>{s.overdue}</span></div>
          <div className="kpi-card"><span className="kpi-label">Rework Required</span><span className="kpi-value" style={{ color: s.reworkRequired > 0 ? 'var(--neg)' : 'inherit' }}>{s.reworkRequired}</span></div>
        </div>
      )}

      {/* Main Card */}
      <div className="card">
        <div className="card-header">
          <div className="pill-bar">
            {isAdmin ? (
              <>
                <button className={`pill ${tab === 'all' ? 'active' : ''}`} onClick={() => setTab('all')}>All Tasks</button>
                <button className={`pill ${tab === 'review_queue' ? 'active' : ''}`} onClick={() => setTab('review_queue')}>
                  Task Review Queue {s?.submittedForReview ? `(${s.submittedForReview})` : ''}
                </button>
                <button className={`pill ${tab === 'overdue' ? 'active' : ''}`} onClick={() => setTab('overdue')}>Overdue</button>
                <button className={`pill ${tab === 'completed' ? 'active' : ''}`} onClick={() => setTab('completed')}>Completed</button>
                <button className={`pill ${tab === 'staff_stats' ? 'active' : ''}`} onClick={() => setTab('staff_stats')}>Staff Completion Stats</button>
              </>
            ) : (
              <>
                <button className={`pill ${tab === 'active' ? 'active' : ''}`} onClick={() => setTab('active')}>My Active Tasks</button>
                <button className={`pill ${tab === 'completed' ? 'active' : ''}`} onClick={() => setTab('completed')}>Completed Tasks</button>
                <button className={`pill ${tab === 'all' ? 'active' : ''}`} onClick={() => setTab('all')}>All Assigned</button>
              </>
            )}
          </div>
          {isAdmin && (
            <button className="btn btn-primary" onClick={openCreateModal}>
              <Plus size={15} /> Create &amp; Allot Task
            </button>
          )}
        </div>

        {tab !== 'staff_stats' && (
          <>
            <div className="filter-bar" style={{ marginBottom: 14 }}>
              <input className="input" placeholder="Search task title, description, client..." value={search} onChange={(e) => setSearch(e.target.value)} />
              {isAdmin && (
                <select className="select" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
                  <option value="">All Staff Members</option>
                  {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
                </select>
              )}
              <select className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="">All Statuses</option>
                <option>To Do</option>
                <option>In Progress</option>
                <option>Submitted for Review</option>
                <option>Rejected / Rework Required</option>
                <option>Completed</option>
                <option>Cancelled</option>
              </select>
              <select className="select" value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)}>
                <option value="">All Priorities</option>
                <option>Urgent</option><option>High</option><option>Medium</option><option>Low</option>
              </select>
              <input className="input" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} title="Assigned from" />
              <input className="input" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} title="Assigned to" />
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Task</th>
                    <th>Assigned To</th>
                    <th>Priority</th>
                    <th>Dates</th>
                    <th>Status</th>
                    <th>Proof / Notes</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {tasks.length === 0 ? (
                    <tr><td colSpan={7} style={{ color: 'var(--text-muted)' }}>No tasks found in this view.</td></tr>
                  ) : tasks.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <button style={{ background: 'none', border: 0, textAlign: 'left', fontWeight: 700, color: 'var(--primary)' }} onClick={() => openTask(t.id)}>
                          {t.title}
                        </button>
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                          {t.task_type}{t.client_name ? ` · Client: ${t.client_name}` : ''}
                        </div>
                      </td>
                      <td>
                        {t.assignees?.length ? (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                            {t.assignees.map((a) => (
                              <span key={a.employee_id} className="badge badge-neutral">{a.full_name}</span>
                            ))}
                          </div>
                        ) : (t.employee_name || 'Unassigned')}
                      </td>
                      <td><StatusBadge value={t.priority} /></td>
                      <td className="num" style={{ fontSize: 12 }}>
                        <div>Assigned: {t.assigned_date || '—'}</div>
                        <div style={{ color: t.is_overdue ? 'var(--neg)' : 'inherit', fontWeight: t.is_overdue ? 700 : 400 }}>
                          Due: {t.due_date || '—'} {t.is_overdue ? '(Overdue)' : ''}
                        </div>
                      </td>
                      <td><StatusBadge value={t.status} /></td>
                      <td className="num" style={{ fontSize: 12 }}>
                        <span>{t.photo_count || 0} photo(s) · {t.doc_count || 0} doc(s) · {t.comment_count || 0} note(s)</span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button className="btn btn-sm btn-primary" onClick={() => openTask(t.id)}>
                            {isAdmin && t.status === 'Submitted for Review' ? 'Review Proof' : 'Open'}
                          </button>
                          {isAdmin && t.status !== 'Completed' && t.status !== 'Cancelled' && (
                            <>
                              <button className="btn btn-sm" title="Edit / Reassign" onClick={() => openEditModal(t)}><Edit3 size={13} /></button>
                              <button className="btn btn-sm" title="Cancel Task" onClick={() => cancelTask(t.id)}><Ban size={13} /></button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {tab === 'staff_stats' && isAdmin && analytics && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Staff Member</th>
                  <th>Assigned</th>
                  <th>To Do</th>
                  <th>In Progress</th>
                  <th>In Review</th>
                  <th>Rework</th>
                  <th>Overdue</th>
                  <th>Completed</th>
                  <th>Completion Rate</th>
                </tr>
              </thead>
              <tbody>
                {analytics.staffStats.map((st) => (
                  <tr key={st.id}>
                    <td><strong>{st.full_name}</strong> <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>({st.employee_code})</span></td>
                    <td className="num">{st.assignedCount}</td>
                    <td className="num">{st.toDoCount}</td>
                    <td className="num">{st.inProgressCount}</td>
                    <td className="num">{st.submittedCount}</td>
                    <td className="num" style={{ color: st.reworkCount > 0 ? 'var(--neg)' : 'inherit' }}>{st.reworkCount}</td>
                    <td className="num" style={{ color: st.overdueCount > 0 ? 'var(--neg)' : 'inherit' }}>{st.overdueCount}</td>
                    <td className="num" style={{ color: 'var(--pos)', fontWeight: 700 }}>{st.completedCount}</td>
                    <td className="num" style={{ fontWeight: 700 }}>{st.completionRatePct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Admin Create / Edit / Reassign Task Modal */}
      {showAllotModal && (
        <div className="modal-backdrop">
          <div className="modal-card wide">
            <div className="modal-head">
              <h3>{editingTaskId ? 'Edit / Reassign Task' : 'Create & Allot New Task'}</h3>
              <button className="btn btn-sm" onClick={() => setShowAllotModal(false)}><X size={15} /></button>
            </div>
            <form onSubmit={saveTask} className="form-grid">
              <label className="field full">Task Title *
                <input className="input" required value={taskForm.title} onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })} placeholder="e.g., Visit client for KRA KYC verification & signed mandate" />
              </label>
              <label className="field">Task Type
                <select className="select" value={taskForm.task_type} onChange={(e) => setTaskForm({ ...taskForm, task_type: e.target.value })}>
                  <option>General</option><option>Field Visit</option><option>KYC Update</option><option>SIP Renewal</option><option>Service Request</option><option>Onboarding</option><option>Compliance</option><option>Review</option><option>Follow-up</option>
                </select>
              </label>
              <label className="field">Priority *
                <select className="select" value={taskForm.priority} onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value })}>
                  <option>Low</option><option>Medium</option><option>High</option><option>Urgent</option>
                </select>
              </label>
              <label className="field">Creation / Allotment Date *
                <input className="input" type="date" required value={taskForm.assigned_date} onChange={(e) => setTaskForm({ ...taskForm, assigned_date: e.target.value })} />
              </label>
              <label className="field">Deadline *
                <input className="input" type="date" required value={taskForm.due_date} onChange={(e) => setTaskForm({ ...taskForm, due_date: e.target.value })} />
              </label>
              <label className="field full">Related Client (Optional)
                <select className="select" value={taskForm.client_id} onChange={(e) => setTaskForm({ ...taskForm, client_id: e.target.value })}>
                  <option value="">Internal / Non-client specific</option>
                  {clients.map((c) => <option key={c.id} value={c.id}>{c.full_name} ({c.client_code})</option>)}
                </select>
              </label>
              <div className="field full">
                Assign to Staff Member(s) * <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>(Select one or multiple employees)</span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface-alt)' }}>
                  {employees.filter((e) => e.status === 'active').map((emp) => (
                    <label key={emp.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
                      <input
                        type="checkbox"
                        checked={taskForm.assignee_ids.includes(emp.id)}
                        onChange={() => toggleAssignee(emp.id)}
                      />
                      {emp.full_name} ({emp.employee_code})
                    </label>
                  ))}
                </div>
              </div>
              <label className="field full">Detailed Description
                <textarea className="textarea" rows={3} value={taskForm.description} onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })} placeholder="Describe scope and deliverables..." />
              </label>
              <label className="field full">Specific Instructions &amp; Required Proof
                <textarea className="textarea" rows={2} value={taskForm.instructions} onChange={(e) => setTaskForm({ ...taskForm, instructions: e.target.value })} placeholder="e.g., Upload photo of signed form and scanned PDF acknowledgement" />
              </label>
              {formErr && <div className="alert alert-neg field full">{formErr}</div>}
              <div className="field full" style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn" onClick={() => setShowAllotModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">{editingTaskId ? 'Save Changes' : 'Allot Task'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Task Detail, Proof Upload & Admin Verification Modal */}
      {selectedTaskId && detail && (
        <div className="modal-backdrop">
          <div className="modal-card wide">
            <div className="modal-head">
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <h3 style={{ fontSize: 18 }}>{detail.task.title}</h3>
                  <StatusBadge value={detail.task.status} />
                  <StatusBadge value={detail.task.priority} />
                </div>
                <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>
                  Assigned: {detail.task.assigned_date} · Deadline: {detail.task.due_date || '—'} · Assignees: {(detail.task.assignees || []).map((a) => a.full_name).join(', ') || '—'}
                </p>
              </div>
              <button className="btn btn-sm" onClick={() => { setSelectedTaskId(null); setDetail(null); }}><X size={15} /></button>
            </div>

            {detailErr && <div className="alert alert-neg" style={{ marginBottom: 12 }}>{detailErr}</div>}

            {detail.task.status === 'Rejected / Rework Required' && detail.task.review_comments && (
              <div className="alert alert-neg" style={{ marginBottom: 14 }}>
                <RotateCcw size={16} />
                <div>
                  <strong>Admin Feedback / Rework Required:</strong> {detail.task.review_comments}
                </div>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {/* Instructions & Description */}
              <div style={{ padding: 12, borderRadius: 10, background: 'var(--surface-alt)', border: '1px solid var(--border)', fontSize: 13 }}>
                <div><strong>Description:</strong> {detail.task.description || '—'}</div>
                <div style={{ marginTop: 6 }}><strong>Admin Instructions:</strong> {detail.task.instructions || '—'}</div>
                {detail.task.client_name && (
                  <div style={{ marginTop: 6 }}>
                    <strong>Linked Client:</strong>{' '}
                    <button style={{ background: 'none', border: 0, color: 'var(--primary)', fontWeight: 700 }} onClick={() => { setSelectedTaskId(null); onOpenClient(detail.task.client_id); }}>
                      {detail.task.client_name} ({detail.task.client_code})
                    </button>
                  </div>
                )}
              </div>

              {/* Staff Working Status Controls */}
              {!isAdmin && !['Completed', 'Cancelled'].includes(detail.task.status) && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: 13 }}>Update Progress:</strong>
                  <button className={`pill ${detail.task.status === 'To Do' ? 'active' : ''}`} onClick={() => updateWorkingStatus(detail.task.id, 'To Do')}>To Do</button>
                  <button className={`pill ${detail.task.status === 'In Progress' ? 'active' : ''}`} onClick={() => updateWorkingStatus(detail.task.id, 'In Progress')}>In Progress</button>
                </div>
              )}

              {/* Completion Proof Gallery & Documents */}
              <div>
                <h4 className="section-heading">Uploaded Completion Proof &amp; Documents ({detail.evidence.length})</h4>
                {detail.evidence.length === 0 ? (
                  <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>No photos or supporting documents uploaded yet.</p>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 12 }}>
                    {detail.evidence.map((ev) => (
                      <div key={ev.id} style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 10, background: 'var(--surface-alt)' }}>
                        {ev.file_kind === 'photo' ? (
                          <a href={`/api/tasks/${detail.task.id}/evidence/${ev.id}/file?inline=1`} target="_blank" rel="noreferrer">
                            <img
                              src={`/api/tasks/${detail.task.id}/evidence/${ev.id}/file?inline=1`}
                              alt={ev.original_filename}
                              style={{ width: '100%', height: 120, objectFit: 'cover', borderRadius: 7, marginBottom: 8 }}
                            />
                          </a>
                        ) : (
                          <div style={{ height: 120, display: 'grid', placeItems: 'center', background: 'var(--surface)', borderRadius: 7, marginBottom: 8 }}>
                            <FileText size={32} color="var(--primary)" />
                          </div>
                        )}
                        <div style={{ fontSize: 12, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={ev.original_filename}>
                          {ev.file_kind === 'photo' ? <ImageIcon size={12} style={{ display: 'inline', marginRight: 4 }} /> : <FileText size={12} style={{ display: 'inline', marginRight: 4 }} />}
                          {ev.original_filename}
                        </div>
                        {ev.caption && <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>{ev.caption}</div>}
                        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>
                          {ev.created_at} · {Math.round(ev.file_size / 1024)} KB
                        </div>
                        <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                          <a className="btn btn-sm" href={`/api/tasks/${detail.task.id}/evidence/${ev.id}/file?inline=1`} target="_blank" rel="noreferrer">Preview</a>
                          <a className="btn btn-sm" href={`/api/tasks/${detail.task.id}/evidence/${ev.id}/file`}><Download size={12} /></a>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Staff Upload Proof & Submit for Review */}
              {!['Completed', 'Cancelled'].includes(detail.task.status) && !isAdmin && (
                <div style={{ padding: 14, borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface-alt)', display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <h4 className="card-title"><Upload size={15} /> Upload Proof &amp; Submit for Admin Verification</h4>
                  <div className="form-grid">
                    <label className="field full">Select Photos (JPG/PNG/WEBP) or Supporting PDFs/Docs (Multiple allowed)
                      <input
                        type="file"
                        multiple
                        accept=".jpg,.jpeg,.png,.webp,.gif,.pdf,.doc,.docx,.xlsx,.csv,.txt"
                        onChange={(e) => setUploadFiles(Array.from(e.target.files || []))}
                      />
                    </label>
                    <label className="field full">Proof Caption / Note (Optional)
                      <input className="input" value={uploadCaption} onChange={(e) => setUploadCaption(e.target.value)} placeholder="e.g., Signed KYC acknowledgement photo" />
                    </label>
                  </div>
                  {uploadFiles.length > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5 }}>
                      <span>{uploadFiles.length} file(s) selected: {uploadFiles.map((f) => f.name).join(', ')}</span>
                      <button type="button" className="btn btn-sm" disabled={uploading} onClick={handleUploadEvidence}>
                        {uploading ? 'Uploading...' : 'Upload Files Now'}
                      </button>
                    </div>
                  )}
                  <form onSubmit={handleSubmitForReview} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <label className="field">Completion Remarks / Summary *
                      <textarea
                        className="textarea"
                        rows={2}
                        required
                        value={completionRemarks}
                        onChange={(e) => setCompletionRemarks(e.target.value)}
                        placeholder="Describe what was completed and what proof is attached..."
                      />
                    </label>
                    <button type="submit" className="btn btn-primary" style={{ alignSelf: 'flex-start' }}>
                      <ClipboardCheck size={15} /> Submit Task for Admin Review
                    </button>
                  </form>
                </div>
              )}

              {/* Admin Verification Panel */}
              {isAdmin && (detail.task.status === 'Submitted for Review' || detail.task.completion_remarks) && (
                <div style={{ padding: 14, borderRadius: 10, border: '1px solid var(--primary)', background: 'var(--aqua)', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <h4 className="card-title"><ClipboardCheck size={16} /> Admin Verification &amp; Review</h4>
                  <div style={{ fontSize: 13 }}>
                    <strong>Staff Completion Remarks:</strong> {detail.task.completion_remarks || '—'}
                    {detail.task.submitted_at && (
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        Submitted by {detail.task.submitted_by_email} on {detail.task.submitted_at}
                      </div>
                    )}
                  </div>
                  {detail.task.status !== 'Completed' && detail.task.status !== 'Cancelled' && (
                    <>
                      <label className="field">Admin Review Comments (Required for Reject / Request Proof)
                        <textarea className="textarea" rows={2} value={reviewComments} onChange={(e) => setReviewComments(e.target.value)} placeholder="Add verification feedback or corrections required..." />
                      </label>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <button className="btn btn-primary" onClick={() => handleReviewDecision('approve')}>
                          <CheckCircle2 size={14} /> Approve &amp; Mark Completed
                        </button>
                        <button className="btn" onClick={() => handleReviewDecision('request_proof')}>
                          <RotateCcw size={14} /> Request Additional Proof
                        </button>
                        <button className="btn btn-danger" onClick={() => handleReviewDecision('reject')}>
                          <XCircle size={14} /> Reject (Rework Required)
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* Comments & Task History */}
              <div className="grid-2">
                <div>
                  <h4 className="section-heading"><MessageSquare size={12} style={{ display: 'inline' }} /> Progress Notes &amp; Comments</h4>
                  <form onSubmit={addComment} style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
                    <input className="input" style={{ flex: 1 }} placeholder="Add progress note..." value={commentBody} onChange={(e) => setCommentBody(e.target.value)} />
                    <button className="btn btn-sm btn-primary" type="submit">Post</button>
                  </form>
                  <div style={{ maxHeight: 200, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {detail.comments.length === 0 ? <p style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>No comments yet.</p> : detail.comments.map((cm) => (
                      <div key={cm.id} style={{ padding: 8, borderRadius: 8, background: 'var(--surface-alt)', border: '1px solid var(--border)', fontSize: 12.5 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <strong>{cm.author_name} ({cm.author_role})</strong>
                          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{cm.created_at}</span>
                        </div>
                        <p style={{ marginTop: 3 }}>{cm.body}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <h4 className="section-heading"><Clock size={12} style={{ display: 'inline' }} /> Audit History &amp; Timestamps</h4>
                  <div style={{ maxHeight: 235, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {detail.history.map((h) => (
                      <div key={h.id} style={{ padding: '6px 8px', borderLeft: '3px solid var(--primary)', background: 'var(--surface-alt)', fontSize: 12 }}>
                        <div><strong>{h.event_type}</strong> {h.to_status ? `→ ${h.to_status}` : ''}</div>
                        {h.details && <div style={{ color: 'var(--text-muted)' }}>{h.details}</div>}
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{h.actor_email || 'system'} · {h.created_at}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
