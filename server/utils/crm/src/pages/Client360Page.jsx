import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { ShieldAlert, Users, ArrowUpRight, Search, X } from 'lucide-react';
import { apiRequest, formatINR } from '../api';
import { StatusBadge } from '../components/StatusBadge';

export function Client360Page({ initialClientId, onOpenFullProfile }) {
  const [clients, setClients] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [panMatches, setPanMatches] = useState([]);
  const [selectedId, setSelectedId] = useState(initialClientId ? String(initialClientId) : '');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    apiRequest('/clients?limit=200&sortBy=client_code&sortDir=asc').then((res) => {
      const list = res.clients || [];
      setClients(list);
      setSelectedId((prev) => prev || (list.length > 0 ? String(list[0].id) : ''));
    });
  }, []);

  useEffect(() => {
    if (initialClientId) setSelectedId(String(initialClientId));
  }, [initialClientId]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (/^[A-Za-z]{5}[0-9]{4}[A-Za-z]$/.test(q) || q.length >= 3) {
      let cancelled = false;
      const timer = setTimeout(() => {
        apiRequest(`/activities/lookup?q=${encodeURIComponent(q)}`)
          .then((res) => {
            if (!cancelled) setPanMatches(res.matches || []);
          })
          .catch(() => {
            if (!cancelled) setPanMatches([]);
          });
      }, 180);
      return () => {
        cancelled = true;
        clearTimeout(timer);
      };
    }
    setPanMatches([]);
    return undefined;
  }, [searchQuery]);

  const filteredClients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return clients;
    const matchedIds = new Set(panMatches.map((m) => m.id));
    const local = clients.filter((c) => {
      if (matchedIds.has(c.id)) return true;
      return [c.full_name, c.client_code, c.family_tag, c.pan_number, c.mobile, c.primary_rep_label]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
    // Include any server lookup matches beyond initial 200 limit
    const existingIds = new Set(local.map((c) => c.id));
    const extra = panMatches.filter((m) => !existingIds.has(m.id));
    return [...local, ...extra];
  }, [clients, searchQuery, panMatches]);

  const load360 = useCallback(async () => {
    if (!selectedId) return;
    setLoading(true);
    try {
      const res = await apiRequest(`/clients/${selectedId}/360`);
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  useEffect(() => {
    load360();
  }, [load360]);

  function handleSearchKeyDown(e) {
    if (e.key === 'Enter' && filteredClients.length > 0) {
      e.preventDefault();
      setSelectedId(String(filteredClients[0].id));
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Section A — Selector with Client Search */}
      <div className="card">
        <div className="filter-bar" style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <label className="field" style={{ flex: '1 1 240px' }}>
            Search Client
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <Search size={14} style={{ position: 'absolute', left: 10, color: 'var(--text-muted)', pointerEvents: 'none' }} />
              <input
                className="input"
                style={{ width: '100%', paddingLeft: 30, paddingRight: searchQuery ? 28 : 10 }}
                placeholder="Name, PAN, CM_code, mobile, family..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  title="Clear search"
                  style={{ position: 'absolute', right: 6, background: 'none', border: 0, color: 'var(--text-muted)', cursor: 'pointer', display: 'flex' }}
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </label>
          <label className="field" style={{ flex: '1.2 1 300px' }}>
            Select Client ({filteredClients.length} {filteredClients.length === 1 ? 'match' : 'matches'})
            <select
              className="select"
              value={filteredClients.some((c) => String(c.id) === selectedId) ? selectedId : ''}
              onChange={(e) => {
                if (e.target.value) setSelectedId(e.target.value);
              }}
            >
              {filteredClients.length === 0 ? (
                <option value="">No matching clients found</option>
              ) : (
                <>
                  {!filteredClients.some((c) => String(c.id) === selectedId) && (
                    <option value="">Choose from {filteredClients.length} matches...</option>
                  )}
                  {filteredClients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.client_code} — {c.full_name} {c.family_tag ? `[${c.family_tag}]` : ''}
                    </option>
                  ))}
                </>
              )}
            </select>
          </label>
          {data?.client && (
            <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
              <div><span style={{ fontSize: 11.5, color: 'var(--text-muted)', display: 'block' }}>PAN</span><strong className="num">{data.client.pan_number || 'Missing PAN'}</strong></div>
              <div><span style={{ fontSize: 11.5, color: 'var(--text-muted)', display: 'block' }}>Family Tag</span><strong>{data.client.family_tag || 'Solo'}</strong></div>
              <div><span style={{ fontSize: 11.5, color: 'var(--text-muted)', display: 'block' }}>Primary Rep</span><strong>{data.client.primary_rep_label || 'Direct'}</strong></div>
              <StatusBadge value={data.client.master_status || data.client.client_status} />
              <button className="btn btn-sm" onClick={() => onOpenFullProfile(data.client.id)}>
                Full KYC / Docs <ArrowUpRight size={13} />
              </button>
            </div>
          )}
        </div>
        {searchQuery.trim() && filteredClients.length > 0 && filteredClients.length <= 8 && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
            {filteredClients.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`btn btn-sm ${String(c.id) === selectedId ? 'btn-primary' : ''}`}
                onClick={() => setSelectedId(String(c.id))}
              >
                {c.client_code} · {c.full_name}
              </button>
            ))}
          </div>
        )}
      </div>

      {loading && !data && <div className="card">Loading Client 360°...</div>}

      {data && (
        <>
          {/* Section B — Client Summary Card */}
          <div className="kpi-grid">
            <div className="kpi-card">
              <span className="kpi-label">Applications</span>
              <span className="kpi-value">{data.summary.totalApplications}</span>
              <span className="kpi-sub">Done: {data.summary.doneApps} · Pending: {data.summary.pendingApps} · Stuck: {data.summary.stuckApps}</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Total ₹ Invested</span>
              <span className="kpi-value" style={{ color: 'var(--pos)' }}>{formatINR(data.summary.totalInvested)}</span>
              <span className="kpi-sub">Purchases + SIP-Starts</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Total ₹ Redeemed</span>
              <span className="kpi-value" style={{ color: data.summary.totalRedeemed > 0 ? 'var(--neg)' : 'inherit' }}>{formatINR(data.summary.totalRedeemed)}</span>
            </div>
            <div className="kpi-card highlight">
              <span className="kpi-label">Net Position</span>
              <span className="kpi-value">{formatINR(data.summary.netPosition)}</span>
              <span className="kpi-sub">Last touch: {data.summary.daysSinceLastTouch !== null ? `${data.summary.daysSinceLastTouch}d ago` : 'Never'}</span>
            </div>
          </div>

          {/* Risk Signals (Phase 5B) */}
          <div className="card">
            <h3 className="card-title" style={{ marginBottom: 12 }}><ShieldAlert size={17} color={data.riskSignals.length ? 'var(--neg)' : 'var(--pos)'} /> Risk Signals ({data.riskSignals.length})</h3>
            {data.riskSignals.length === 0 ? (
              <div className="alert alert-pos">No risk signals triggered for this client.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {data.riskSignals.map((rs, idx) => (
                  <div key={idx} className="alert alert-neg" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
                    <div>
                      <strong>[{rs.severity}] {rs.title}:</strong> {rs.explanation}
                    </div>
                    <span className="badge badge-neutral">Suggested action: {rs.suggestedAction}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Section C & D — Applications Timeline & Activities Timeline */}
          <div className="grid-2">
            <div className="card">
              <h3 className="card-title" style={{ marginBottom: 12 }}>Applications Timeline ({data.applicationsTimeline.length})</h3>
              {data.applicationsTimeline.length === 0 ? (
                <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>No applications recorded yet.</p>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Date</th><th>Action &amp; Fund</th><th>Amount</th><th>Status</th><th>Age</th></tr></thead>
                    <tbody>
                      {data.applicationsTimeline.map((a) => (
                        <tr key={a.id}>
                          <td className="num">{a.date_submitted}</td>
                          <td><strong>{a.action_type}</strong><div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{a.scheme_name || '—'} · {a.platform}</div></td>
                          <td className="num">{formatINR(a.amount)}</td>
                          <td><StatusBadge value={a.status} /></td>
                          <td className="num">{a.age_days}d</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="card">
              <h3 className="card-title" style={{ marginBottom: 12 }}>Activities Timeline ({data.activitiesTimeline.length})</h3>
              {data.activitiesTimeline.length === 0 ? (
                <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>No sales activities recorded yet.</p>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Date</th><th>Rep / Mode</th><th>Type &amp; Outcome</th><th>Next Follow-up</th></tr></thead>
                    <tbody>
                      {data.activitiesTimeline.map((ac) => (
                        <tr key={ac.id}>
                          <td className="num">{ac.activity_date}</td>
                          <td><strong>{ac.rep_label}</strong><div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{ac.mode}</div></td>
                          <td><strong>{ac.activity_type}</strong> · <StatusBadge value={ac.outcome} /><div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{ac.notes || ''}</div></td>
                          <td className="num">{ac.next_follow_up_date || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Section E — Family Overview */}
          <div className="card">
            <h3 className="card-title" style={{ marginBottom: 12 }}>
              <Users size={16} /> Family Overview {data.client.family_tag ? `— ${data.client.family_tag}` : '(Solo Client)'}
            </h3>
            {data.familyOverview.length === 0 ? (
              <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>No Family Tag assigned. Add a Family Tag in Client Master to group household members together.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Client Code</th><th>Client Name</th><th>Status</th><th>Primary Rep</th><th>Net Position</th><th>Last Touch</th></tr></thead>
                  <tbody>
                    {data.familyOverview.map((m) => (
                      <tr key={m.id} style={{ cursor: 'pointer' }} onClick={() => setSelectedId(String(m.id))}>
                        <td className="num"><strong>{m.client_code}</strong></td>
                        <td><strong>{m.full_name}</strong></td>
                        <td><StatusBadge value={m.master_status} /></td>
                        <td>{m.primary_rep}</td>
                        <td className="num" style={{ fontWeight: 700 }}>{formatINR(m.net_position)}</td>
                        <td className="num">{m.last_touch || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
