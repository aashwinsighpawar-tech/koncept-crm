import React, { useEffect, useState, useCallback } from 'react';
import { AlertTriangle, RefreshCw, TrendingUp, Users, Layers, FileSpreadsheet } from 'lucide-react';
import { apiRequest, formatINR } from '../api';
import { StatusBadge } from '../components/StatusBadge';

export function ProductivityPage({ onNavigate, onOpen360 }) {
  const [period, setPeriod] = useState('month');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest(`/productivity?period=${period}`);
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [period]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading && !data) return <div className="card">Loading Productivity Dashboard...</div>;
  if (!data) return null;

  const { firmOverview: fo, salesProductivity, opsProductivity, redFlags } = data;
  const totalBacklogVal = fo.pendingBacklog.valueAtStake;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Period Selector & Export */}
      <div className="card" style={{ padding: '14px 20px' }}>
        <div className="filter-bar" style={{ justifyContent: 'space-between' }}>
          <div className="pill-bar">
            {[
              ['today', 'Today'],
              ['week', 'This Week'],
              ['month', 'This Month'],
              ['quarter', 'This Quarter'],
              ['all', 'All-time']
            ].map(([val, lbl]) => (
              <button key={val} className={`pill ${period === val ? 'active' : ''}`} onClick={() => setPeriod(val)}>
                {lbl}
              </button>
            ))}
          </div>
          <div className="filter-bar">
            <a className="btn btn-sm" href="/api/reports/kp-crm-workbook">
              <FileSpreadsheet size={14} /> Export 5-Tab KP_CRM_v1.xlsx
            </a>
            <button className="circle-btn sm" onClick={load} title="Refresh"><RefreshCw size={14} /></button>
          </div>
        </div>
      </div>

      {/* Section C: Firm Overview */}
      <section>
        <h2 className="section-heading">Section C — Firm Overview (Partho&apos;s Morning Glance)</h2>
        <div className="stage-board">
          <div className="stage-col">
            <div className="stage-col-head"><span>Today</span><span className="badge badge-info">{fo.today.applicationsIn} apps</span></div>
            <div className="stage-item">
              <strong>Business In</strong>
              <div className="num" style={{ fontSize: 20, fontWeight: 700, color: 'var(--pos)' }}>{formatINR(fo.today.businessAmount)}</div>
              <div className="stage-meta">Redemptions: {formatINR(fo.today.redemptionsAmount)} · Net: {formatINR(fo.today.netFlow)}</div>
            </div>
          </div>

          <div className="stage-col">
            <div className="stage-col-head"><span>This Week</span><span className="badge badge-info">{fo.week.applicationsIn} apps</span></div>
            <div className="stage-item">
              <strong>Business In</strong>
              <div className="num" style={{ fontSize: 20, fontWeight: 700, color: 'var(--pos)' }}>{formatINR(fo.week.businessAmount)}</div>
              <div className="stage-meta">Redemptions: {formatINR(fo.week.redemptionsAmount)} · Net: {formatINR(fo.week.netFlow)}</div>
            </div>
          </div>

          <div className="stage-col">
            <div className="stage-col-head"><span>This Month</span><span className="badge badge-neutral">{fo.month.applicationsIn} apps</span></div>
            <div className="stage-item">
              <strong>Business In</strong>
              <div className="num" style={{ fontSize: 20, fontWeight: 700, color: fo.month.netFlow >= 0 ? 'var(--pos)' : 'var(--neg)' }}>{formatINR(fo.month.businessAmount)}</div>
              <div className="stage-meta">Redemptions: {formatINR(fo.month.redemptionsAmount)} · Net: {formatINR(fo.month.netFlow)} · +{fo.newClientsThisMonth} new clients</div>
            </div>
          </div>

          <div className="stage-col">
            <div className="stage-col-head"><span>Pending Backlog</span><span className="badge badge-warn">{fo.pendingBacklog.count} open</span></div>
            <div className="stage-item featured" style={{ cursor: 'pointer' }} onClick={() => onNavigate('applications')}>
              <strong>Value at Stake</strong>
              <div className="num" style={{ fontSize: 20, fontWeight: 700 }}>{formatINR(totalBacklogVal)}</div>
              <div className="stage-meta">Oldest pending: {fo.pendingBacklog.oldestDays} day(s) → Open Register</div>
            </div>
          </div>
        </div>
      </section>

      {/* Red Flags Panel */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title"><AlertTriangle size={17} color="var(--neg)" /> Firm Red Flags &amp; Intervention Queue</h3>
          <button className="btn btn-sm" onClick={() => onNavigate('applications')}>Open Applications</button>
        </div>
        <div className="grid-2">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <h4 className="section-heading">Applications Pending ≥ 7 Days ({redFlags.pendingOver7Days.length})</h4>
            {redFlags.pendingOver7Days.length === 0 ? (
              <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>No applications aging 7+ days.</p>
            ) : redFlags.pendingOver7Days.map((a) => (
              <div key={a.id} style={{ padding: 10, borderRadius: 12, background: 'var(--neg-bg)', color: 'var(--neg)', fontSize: 13, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <strong>{a.app_code} · {a.client_name}</strong> ({a.action_type} {formatINR(a.amount)})
                  <div style={{ fontSize: 11.5 }}>{a.age_days} days old · Executed by: {a.executed_by_label}</div>
                </div>
                <button className="btn btn-sm" onClick={() => onOpen360(a.client_id)}>360°</button>
              </div>
            ))}

            <h4 className="section-heading" style={{ marginTop: 8 }}>Negative Net Flow Families This Month ({redFlags.negativeFlowFamilies.length})</h4>
            {redFlags.negativeFlowFamilies.length === 0 ? (
              <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>No family groups with net negative flow this month.</p>
            ) : redFlags.negativeFlowFamilies.map((f) => (
              <div key={f.family_tag} style={{ padding: 10, borderRadius: 12, background: 'var(--warn-bg)', color: 'var(--warn)', fontSize: 13, display: 'flex', justifyContent: 'space-between' }}>
                <strong>{f.family_tag}</strong>
                <span className="num" style={{ fontWeight: 700 }}>{formatINR(f.net_flow)}</span>
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <h4 className="section-heading">Orphan Clients ≥ ₹1L Business ({redFlags.orphanHighValue.length})</h4>
            {redFlags.orphanHighValue.length === 0 ? (
              <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>No unassigned high-value orphan clients.</p>
            ) : redFlags.orphanHighValue.map((c) => (
              <div key={c.id} style={{ padding: 10, borderRadius: 12, background: 'var(--warn-bg)', color: 'var(--warn)', fontSize: 13, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <strong>{c.full_name}</strong> ({c.client_code}) — <span className="num">{formatINR(c.total_business)}</span>
                  <div style={{ fontSize: 11.5 }}>Primary Rep: {c.primary_rep_label || 'Direct'} · Assign owner immediately</div>
                </div>
                <button className="btn btn-sm" onClick={() => onOpen360(c.id)}>360°</button>
              </div>
            ))}

            <h4 className="section-heading" style={{ marginTop: 8 }}>Active Clients With No Activity 30+ Days ({redFlags.activeNoActivity30.length})</h4>
            {redFlags.activeNoActivity30.slice(0, 5).map((c) => (
              <div key={c.id} style={{ padding: 8, borderRadius: 10, background: 'var(--surface-alt)', border: '1px solid var(--border)', fontSize: 12.5, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span><strong>{c.full_name}</strong> ({c.client_code}) · Rep: {c.primary_rep_label || 'Direct'}</span>
                <button className="btn btn-sm" onClick={() => onOpen360(c.id)}>360°</button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Section A: Sales Productivity */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title"><TrendingUp size={17} /> Section A — Sales Productivity ({data.range.from} to {data.range.to})</h3>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Rep</th>
                <th>Clients Served</th>
                <th>SIPs Collected</th>
                <th>SIP ₹/mo Added</th>
                <th>Lumpsums</th>
                <th>Lumpsum ₹ Total</th>
                <th>Pipeline Added</th>
                <th>Conversions</th>
                <th>Overdue Follow-ups</th>
              </tr>
            </thead>
            <tbody>
              {salesProductivity.map((rep) => (
                <tr key={rep.employee_id}>
                  <td><strong>{rep.rep_name}</strong> <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>({rep.team_role})</span></td>
                  <td className="num">
                    <span className={`badge ${rep.clients_served === 0 ? 'badge-warn' : 'badge-neutral'}`}>{rep.clients_served}</span>
                  </td>
                  <td className="num">{rep.sips_collected_count}</td>
                  <td className="num" style={{ fontWeight: 700 }}>{formatINR(rep.sip_monthly_added)}</td>
                  <td className="num">{rep.lumpsums_collected_count}</td>
                  <td className="num" style={{ fontWeight: 700 }}>{formatINR(rep.lumpsum_total)}</td>
                  <td className="num">{rep.pipeline_items_added}</td>
                  <td className="num">
                    <span className={`badge ${rep.conversions >= 3 ? 'badge-pos' : 'badge-neutral'}`}>{rep.conversions}</span>
                  </td>
                  <td className="num">
                    <span className={`badge ${rep.overdue_followups > 5 ? 'badge-neg' : 'badge-neutral'}`}>{rep.overdue_followups}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Section B: Ops Executive Productivity */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title"><Layers size={17} /> Section B — Ops Executive Productivity (Shekhar / Meenal)</h3>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Ops Executive</th>
                <th>Assigned (Period)</th>
                <th>Completed (Done)</th>
                <th>Completion %</th>
                <th>Avg Age Pending (d)</th>
                <th>Oldest Pending (d)</th>
                <th>Still Pending</th>
                <th>Half Done</th>
                <th>Stuck</th>
              </tr>
            </thead>
            <tbody>
              {opsProductivity.map((exec) => (
                <tr key={exec.employee_id}>
                  <td><strong>{exec.exec_name}</strong></td>
                  <td className="num">{exec.applications_assigned}</td>
                  <td className="num">{exec.completed}</td>
                  <td className="num">
                    <span className={`badge ${exec.completion_pct >= 80 ? 'badge-pos' : exec.completion_pct < 50 && exec.applications_assigned > 0 ? 'badge-neg' : 'badge-warn'}`}>
                      {exec.completion_pct}%
                    </span>
                  </td>
                  <td className="num">{exec.avg_age_pending}</td>
                  <td className="num">
                    <span className={`badge ${exec.oldest_pending_days >= 10 ? 'badge-neg' : 'badge-neutral'}`}>{exec.oldest_pending_days}d</span>
                  </td>
                  <td className="num">{exec.still_pending}</td>
                  <td className="num">{exec.half_done}</td>
                  <td className="num">
                    <span className={`badge ${exec.stuck_count >= 3 ? 'badge-neg' : 'badge-neutral'}`}>{exec.stuck_count}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p style={{ marginTop: 12, fontSize: 13, fontWeight: 600, color: 'var(--text-muted)' }}>
          Total backlog across ops team: <strong>{fo.pendingBacklog.count}</strong> open application(s), oldest <strong>{fo.pendingBacklog.oldestDays}</strong> day(s), worth <strong>{formatINR(totalBacklogVal)}</strong> of pending business.
        </p>
      </div>
    </div>
  );
}
