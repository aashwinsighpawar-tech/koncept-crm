import React, { useEffect, useState, useCallback } from 'react';
import { RefreshCw, ArrowUpRight, ClipboardCheck, CheckCircle2, Clock } from 'lucide-react';
import { apiRequest } from '../api';
import { StatusBadge } from '../components/StatusBadge';

export function StaffDashboard({ onNavigate }) {
  const [data, setData] = useState(null);
  const [taskAnalytics, setTaskAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [dashRes, taskStatsRes] = await Promise.all([
        apiRequest('/dashboard/staff'),
        apiRequest('/tasks/analytics')
      ]);
      setData(dashRes);
      setTaskAnalytics(taskStatsRes.summary || null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading && !data) return <div className="card">Loading your dashboard...</div>;
  if (error) return <div className="alert alert-neg">{error}</div>;
  if (!data) return null;

  const { assignedTasks, dailyActivities } = data;
  const todoTasks = assignedTasks.filter((t) => t.status === 'To Do' || t.status === 'Pending');
  const inProgressTasks = assignedTasks.filter((t) => t.status === 'In Progress');
  const reviewTasks = assignedTasks.filter((t) => t.status === 'Submitted for Review');
  const reworkTasks = assignedTasks.filter((t) => t.status === 'Rejected / Rework Required');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="card" style={{ padding: '14px 20px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <p style={{ fontSize: 13.5, color: 'var(--text-muted)' }}>
            Personal performance window: <strong>{data.range.from}</strong> to <strong>{data.range.to}</strong>
          </p>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-primary btn-sm" onClick={() => onNavigate('tasks')}>
              <ClipboardCheck size={14} /> Open My Tasks
            </button>
            <button className="circle-btn sm" onClick={load} title="Refresh"><RefreshCw size={14} /></button>
          </div>
        </div>
      </div>

      {taskAnalytics && (
        <div className="kpi-grid">
          <div className="kpi-card highlight">
            <span className="kpi-label">Completed Tasks <CheckCircle2 size={15} /></span>
            <span className="kpi-value">{taskAnalytics.completed}</span>
            <span className="kpi-sub">Approved by Admin</span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">Pending (To Do)</span>
            <span className="kpi-value" style={{ color: 'var(--info)' }}>{taskAnalytics.pending}</span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">In Progress</span>
            <span className="kpi-value">{taskAnalytics.inProgress}</span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">Submitted for Review</span>
            <span className="kpi-value" style={{ color: 'var(--warn)' }}>{taskAnalytics.submittedForReview}</span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">Overdue / Rework</span>
            <span className="kpi-value" style={{ color: (taskAnalytics.overdue + taskAnalytics.reworkRequired) > 0 ? 'var(--neg)' : 'inherit' }}>
              {taskAnalytics.overdue + taskAnalytics.reworkRequired}
            </span>
          </div>
        </div>
      )}

      {/* Sugar-inspired Task Workflow Stage Board */}
      <div className="card-soft">
        <div className="card-header">
          <h3 className="card-title">My Task Workflow</h3>
          <button className="circle-btn sm" onClick={() => onNavigate('tasks')} title="Open My Tasks"><ArrowUpRight size={15} /></button>
        </div>
        <div className="stage-board">
          <div className="stage-col">
            <div className="stage-col-head"><span>To Do</span><span className="badge badge-info">{todoTasks.length}</span></div>
            {todoTasks.length === 0 ? <p className="stage-meta">No tasks waiting.</p> : todoTasks.slice(0, 3).map((t) => (
              <div key={t.id} className="stage-item" style={{ cursor: 'pointer' }} onClick={() => onNavigate('tasks')}>
                <strong>{t.title}</strong>
                <div className="stage-meta"><Clock size={11} style={{ display: 'inline' }} /> Due {t.due_date || '—'} · {t.priority}</div>
              </div>
            ))}
          </div>

          <div className="stage-col">
            <div className="stage-col-head"><span>In Progress</span><span className="badge badge-neutral">{inProgressTasks.length}</span></div>
            {inProgressTasks.length === 0 ? <p className="stage-meta">Nothing in progress.</p> : inProgressTasks.slice(0, 3).map((t) => (
              <div key={t.id} className="stage-item" style={{ cursor: 'pointer' }} onClick={() => onNavigate('tasks')}>
                <strong>{t.title}</strong>
                <div className="stage-meta">Due {t.due_date || '—'} · {t.priority}</div>
              </div>
            ))}
          </div>

          <div className="stage-col">
            <div className="stage-col-head"><span>Submitted for Review</span><span className="badge badge-warn">{reviewTasks.length}</span></div>
            {reviewTasks.length === 0 ? <p className="stage-meta">No tasks awaiting review.</p> : reviewTasks.slice(0, 3).map((t) => (
              <div key={t.id} className="stage-item featured" style={{ cursor: 'pointer' }} onClick={() => onNavigate('tasks')}>
                <strong>{t.title}</strong>
                <div className="stage-meta">Proof submitted · Awaiting Admin</div>
              </div>
            ))}
          </div>

          <div className="stage-col">
            <div className="stage-col-head"><span>Rework Required</span><span className="badge badge-neg">{reworkTasks.length}</span></div>
            {reworkTasks.length === 0 ? <p className="stage-meta">Zero rework items.</p> : reworkTasks.slice(0, 3).map((t) => (
              <div key={t.id} className="stage-item" style={{ cursor: 'pointer', borderColor: 'var(--neg)' }} onClick={() => onNavigate('tasks')}>
                <strong>{t.title}</strong>
                <div className="stage-meta" style={{ color: 'var(--neg)' }}>Open &amp; re-upload proof →</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Assigned Tasks &amp; Service Requests</h3>
          <button className="btn btn-sm" onClick={() => onNavigate('tasks')}>Open My Tasks</button>
        </div>
        {assignedTasks.length === 0 ? (
          <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>No pending tasks.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Task</th><th>Client</th><th>Due</th><th>Priority</th><th>Status</th><th>Action</th></tr>
              </thead>
              <tbody>
                {assignedTasks.map((t) => (
                  <tr key={t.id}>
                    <td><strong>{t.title}</strong><div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t.task_type}</div></td>
                    <td>{t.client_name || '—'}</td>
                    <td className="num">{t.due_date || '—'}</td>
                    <td><StatusBadge value={t.priority} /></td>
                    <td><StatusBadge value={t.status} /></td>
                    <td>
                      <button className="btn btn-sm btn-primary" onClick={() => onNavigate('tasks')}>Open &amp; Submit Proof</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-header"><h3 className="card-title">Daily Activities &amp; Interaction Log</h3></div>
        {dailyActivities.length === 0 ? (
          <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>No interactions logged yet.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {dailyActivities.map((a) => (
              <div key={a.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, paddingBottom: 8, borderBottom: '1px solid var(--border)' }}>
                <div>
                  <strong>{a.subject}</strong> — <span style={{ color: 'var(--text-muted)' }}>{a.client_name || 'General'}</span>
                </div>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{a.channel} · {a.occurred_at}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
