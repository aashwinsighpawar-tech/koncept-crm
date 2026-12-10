import React, { useEffect, useState, useCallback } from 'react';
import {
  Users,
  CalendarCheck,
  Repeat,
  UserCheck,
  AlertTriangle,
  RefreshCw,
  Plus,
  Calendar,
  ArrowUpRight,
  CheckCircle2
} from 'lucide-react';
import { apiRequest, formatINR } from '../api';
import { BarChart, DonutChart } from '../components/Charts';
import { StatusBadge } from '../components/StatusBadge';

function initials(name = '') {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((s) => s[0].toUpperCase()).join('') || 'RM';
}

export function AdminDashboard({ onNavigate }) {
  const today = new Date().toISOString().slice(0, 10);
  const monthStart = `${today.slice(0, 7)}-01`;
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(today);
  const [employeeId, setEmployeeId] = useState('');
  const [employees, setEmployees] = useState([]);
  const [data, setData] = useState(null);
  const [taskStats, setTaskStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ from, to });
      if (employeeId) qs.set('employeeId', employeeId);
      const [dash, empRes, tRes] = await Promise.all([
        apiRequest(`/dashboard/admin?${qs.toString()}`),
        apiRequest('/employees'),
        apiRequest('/tasks/analytics')
      ]);
      setData(dash);
      setEmployees(empRes.employees || []);
      setTaskStats(tRes.summary || null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [from, to, employeeId]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading && !data) return <div className="card">Loading Admin Analytics...</div>;
  if (error) return <div className="alert alert-neg">{error}</div>;
  if (!data) return null;

  const { clientAnalytics: ca, followUpAnalytics: fa, sipAnalytics: sa, staffAnalytics: sta, charts, recentActivity } = data;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Top Filter & Team Avatar Strip */}
      <div className="card" style={{ padding: '14px 20px' }}>
        <div className="filter-bar" style={{ justifyContent: 'space-between' }}>
          <div className="filter-bar">
            <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              From
              <input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              To
              <input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
            <select className="select" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
              <option value="">All Employees</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>{e.full_name}</option>
              ))}
            </select>
            <button className="circle-btn sm" onClick={load} title="Refresh Live Metrics"><RefreshCw size={14} /></button>
          </div>

          <div className="avatar-strip" title="Active Team Workload (Pending Tasks + Follow-ups)">
            {sta.staffBreakdown.map((emp) => {
              const badgeCount = Number(emp.pending_tasks || 0) + Number(emp.pending_followups || 0);
              return (
                <button
                  key={emp.id}
                  className="avatar-badge-item"
                  style={{ border: 0, background: 'transparent' }}
                  onClick={() => setEmployeeId(String(emp.id) === employeeId ? '' : String(emp.id))}
                  title={`${emp.full_name}: ${badgeCount} open items`}
                >
                  <span
                    className="avatar-circle lg"
                    style={{
                      outline: String(emp.id) === employeeId ? '3px solid var(--glow)' : 'none'
                    }}
                  >
                    {initials(emp.full_name)}
                  </span>
                  <span className={`avatar-badge-count ${badgeCount > 3 ? 'warn' : ''}`}>{badgeCount}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Sugar-inspired 4-Column Operations Journey Board */}
      <div className="card-soft">
        <div className="card-header">
          <h2 className="card-title">Business Operations Journey</h2>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="circle-btn sm" onClick={() => onNavigate('clients')} title="Add / View Clients"><Plus size={15} /></button>
            <button className="circle-btn sm" onClick={() => onNavigate('followups')} title="Schedule Calendar"><Calendar size={15} /></button>
            <button className="circle-btn sm" onClick={() => onNavigate('reports')} title="Export Reports"><ArrowUpRight size={15} /></button>
          </div>
        </div>

        <div className="stage-board">
          {/* Stage 1: Client Pulse */}
          <div className="stage-col">
            <div className="stage-col-head">
              <span>Client Allocation</span>
              <span className="badge badge-info">{ca.totalClients}</span>
            </div>
            <div className="stage-item">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>Active Client Profiles</strong>
                <CheckCircle2 size={15} color="var(--pos)" />
              </div>
              <div className="num" style={{ fontSize: 22, fontWeight: 700 }}>{ca.activeClients} <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-muted)' }}>of {ca.totalClients}</span></div>
              <div className="stage-meta">{ca.newClientsThisMonth} new in period · {ca.clientsContacted} contacted</div>
            </div>
            <div className="stage-item">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>Requiring Attention</strong>
                <AlertTriangle size={15} color="var(--neg)" />
              </div>
              <div className="num" style={{ fontSize: 22, fontWeight: 700, color: ca.clientsRequiringAttention > 0 ? 'var(--neg)' : 'inherit' }}>{ca.clientsRequiringAttention}</div>
              <div className="stage-meta">{ca.clientsNotContacted} not contacted yet</div>
            </div>
          </div>

          {/* Stage 2: Follow-up Execution */}
          <div className="stage-col">
            <div className="stage-col-head">
              <span>Follow-up Execution</span>
              <span className="badge badge-neutral">{fa.totalFollowUps}</span>
            </div>
            <div className="stage-item">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>Today&apos;s Scheduled</strong>
                <CalendarCheck size={15} color="var(--primary)" />
              </div>
              <div className="num" style={{ fontSize: 22, fontWeight: 700 }}>{fa.todaysScheduledFollowUps}</div>
              <div className="stage-meta">{fa.pendingFollowUps} pending · {fa.completedFollowUps} completed</div>
            </div>
            <div className="stage-item">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>Overdue Follow-ups</strong>
                <span className="badge badge-neg">{fa.overdueFollowUps}</span>
              </div>
              <div className="stage-meta">Requires RM outreach or rescheduling</div>
            </div>
          </div>

          {/* Stage 3: SIP Monitoring */}
          <div className="stage-col">
            <div className="stage-col-head">
              <span>SIP Lifecycle Monitor</span>
              <span className="badge badge-pos">{sa.totalActiveSips} Active</span>
            </div>
            <div className="stage-item">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>Monthly SIP Book</strong>
                <Repeat size={15} color="var(--primary)" />
              </div>
              <div className="num" style={{ fontSize: 21, fontWeight: 700, color: 'var(--primary)' }}>{formatINR(sa.totalMonthlySipAmount)}</div>
              <div className="stage-meta">
                Ending: Today {sa.endingToday} · ≤5d {sa.endingWithin5Days} · ≤15d {sa.endingWithin15Days} · ≤30d {sa.endingWithin30Days}
              </div>
            </div>
            <div className="stage-item">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>Failed / Ended SIPs</strong>
                <span className="badge badge-warn">{sa.failedOrBounced} / {sa.expiredOrDiscontinued}</span>
              </div>
              <div className="stage-meta">Ended SIPs retain units unless redeemed</div>
            </div>
          </div>

          {/* Stage 4: Task Verification (Featured Dark Ocean/Teal Card matching reference) */}
          <div className="stage-col">
            <div className="stage-col-head">
              <span>Task Allotment</span>
              <span className="badge badge-warn">{taskStats?.submittedForReview || 0} Review</span>
            </div>
            <div className="stage-item featured" style={{ cursor: 'pointer' }} onClick={() => onNavigate('tasks')}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>Verification Queue</strong>
                <ArrowUpRight size={16} />
              </div>
              <div className="num" style={{ fontSize: 24, fontWeight: 700 }}>
                {taskStats?.submittedForReview || 0} Submitted
              </div>
              <div className="stage-meta">
                Review uploaded completion photos &amp; PDFs →
              </div>
            </div>
            <div className="stage-item" style={{ cursor: 'pointer' }} onClick={() => onNavigate('tasks')}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>In Progress / Rework</strong>
                <span className="num" style={{ fontWeight: 700 }}>{(taskStats?.inProgress || 0)} / {(taskStats?.reworkRequired || 0)}</span>
              </div>
              <div className="stage-meta">{taskStats?.completed || 0} completed · {taskStats?.overdue || 0} overdue</div>
            </div>
          </div>
        </div>
      </div>

      {/* Detailed KPI Cards */}
      <section>
        <h2 className="section-heading">SIP End-Date Breakdown &amp; Client Counters</h2>
        <div className="kpi-grid">
          <div className="kpi-card highlight">
            <span className="kpi-label">Active Monthly SIP <Repeat size={15} /></span>
            <span className="kpi-value">{formatINR(sa.totalMonthlySipAmount)}</span>
            <span className="kpi-sub">{sa.totalActiveSips} running mandates</span>
          </div>
          <div className="kpi-card"><span className="kpi-label">Ending Today</span><span className="kpi-value" style={{ color: sa.endingToday > 0 ? 'var(--neg)' : 'inherit' }}>{sa.endingToday}</span></div>
          <div className="kpi-card"><span className="kpi-label">Ending ≤ 5 Days</span><span className="kpi-value" style={{ color: sa.endingWithin5Days > 0 ? 'var(--warn)' : 'inherit' }}>{sa.endingWithin5Days}</span></div>
          <div className="kpi-card"><span className="kpi-label">Ending ≤ 10 Days</span><span className="kpi-value">{sa.endingWithin10Days}</span></div>
          <div className="kpi-card"><span className="kpi-label">Ending ≤ 15 Days</span><span className="kpi-value">{sa.endingWithin15Days}</span></div>
          <div className="kpi-card"><span className="kpi-label">Ending ≤ 30 Days</span><span className="kpi-value">{sa.endingWithin30Days}</span></div>
        </div>
      </section>

      {/* Interactive Charts */}
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">SIP Allocation Journey</h3>
            <div style={{ display: 'flex', gap: 6 }}>
              <button className="circle-btn sm" onClick={() => onNavigate('sips')} title="Open SIPs"><ArrowUpRight size={14} /></button>
            </div>
          </div>
          <DonutChart
            centerLabel="SIP Book"
            segments={(charts.sipsByCategory || []).map((c) => ({ label: c.label, value: c.amount }))}
          />
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Client &amp; Lead Funnel</h3>
            <button className="circle-btn sm" onClick={() => onNavigate('leads')} title="Open Leads"><ArrowUpRight size={14} /></button>
          </div>
          <div className="grid-2">
            <div>
              <p className="section-heading">Clients by Status</p>
              <BarChart data={charts.clientsByStatus || []} />
            </div>
            <div>
              <p className="section-heading">Leads by Status</p>
              <BarChart data={charts.leadSummary || []} />
            </div>
          </div>
        </div>
      </div>

      {/* Staff Analytics & Upcoming SIP Endings */}
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title"><UserCheck size={17} /> Staff Performance ({sta.totalEmployees})</h3>
            <button className="circle-btn sm" onClick={() => onNavigate('staff')} title="Manage Staff"><Plus size={14} /></button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Clients</th>
                  <th>Follow-ups Done</th>
                  <th>Pending Tasks</th>
                  <th>Monthly SIP</th>
                </tr>
              </thead>
              <tbody>
                {sta.staffBreakdown.map((emp) => (
                  <tr key={emp.id}>
                    <td><strong>{emp.full_name}</strong><div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{emp.designation}</div></td>
                    <td className="num">{emp.clients_assigned}</td>
                    <td className="num" style={{ color: 'var(--pos)', fontWeight: 700 }}>{emp.followups_completed}</td>
                    <td className="num">{emp.pending_tasks}</td>
                    <td className="num" style={{ fontWeight: 700 }}>{formatINR(emp.monthly_sip_book)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title"><Users size={17} /> Upcoming SIP Endings (30 Days)</h3>
            <button className="circle-btn sm" onClick={() => onNavigate('sips')} title="View All SIPs"><ArrowUpRight size={14} /></button>
          </div>
          {sa.upcomingEndings.length === 0 ? (
            <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>No active SIPs ending in the next 30 days.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Client</th><th>Scheme</th><th>Amount</th><th>End Date</th></tr>
                </thead>
                <tbody>
                  {sa.upcomingEndings.slice(0, 6).map((s) => (
                    <tr key={s.id}>
                      <td><strong>{s.client_name}</strong></td>
                      <td style={{ fontSize: 12.5 }}>{s.scheme_name_snapshot}</td>
                      <td className="num">{formatINR(s.sip_amount)}</td>
                      <td>
                        <StatusBadge value={s.days_to_end === 0 ? 'Ending Soon' : 'Active'} />{' '}
                        <span className="num" style={{ fontSize: 11.5 }}>{s.sip_end_date} ({s.days_to_end}d)</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Recent Employee Activity</h3>
        </div>
        {recentActivity.length === 0 ? (
          <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>No communication logs recorded yet.</p>
        ) : (
          <div className="grid-2">
            {recentActivity.map((act) => (
              <div key={act.id} style={{ padding: 12, borderRadius: 14, background: 'var(--surface-alt)', border: '1px solid var(--border)', fontSize: 13 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <strong>{act.subject}</strong>
                  <span className="badge badge-neutral">{act.channel}</span>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                  {act.client_name || 'Client'} · by {act.employee_name || 'System'} · {act.occurred_at}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
