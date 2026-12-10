import React, { useEffect, useState, useCallback } from 'react';
import { Bell, CheckCheck, RefreshCw } from 'lucide-react';
import { apiRequest } from '../api';
import { StatusBadge } from '../components/StatusBadge';

export function NotificationsPage({ user, onChanged }) {
  const [notifications, setNotifications] = useState([]);
  const [rules, setRules] = useState([]);

  const load = useCallback(async () => {
    const nRes = await apiRequest('/notifications');
    setNotifications(nRes.notifications || []);
    if (user.role === 'admin') {
      const rRes = await apiRequest('/notifications/rules');
      setRules(rRes.rules || []);
    }
    if (onChanged) onChanged();
  }, [user.role, onChanged]);

  useEffect(() => {
    load();
  }, [load]);

  async function markRead(id) {
    await apiRequest(`/notifications/${id}/read`, { method: 'PATCH' });
    load();
  }

  async function markAllRead() {
    await apiRequest('/notifications/read-all', { method: 'POST' });
    load();
  }

  async function runSweep() {
    await apiRequest('/notifications/sweep', { method: 'POST' });
    load();
  }

  async function toggleRule(rule) {
    await apiRequest(`/notifications/rules/${rule.id}`, {
      method: 'PATCH',
      body: { is_enabled: !rule.is_enabled }
    });
    load();
  }

  async function toggleChannel(rule, channel) {
    const has = rule.channels.includes(channel);
    const next = has ? rule.channels.filter((c) => c !== channel) : [...rule.channels, channel];
    if (next.length === 0) return;
    await apiRequest(`/notifications/rules/${rule.id}`, {
      method: 'PATCH',
      body: { channels: next }
    });
    load();
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="alert alert-info">
        External WhatsApp Business API &amp; Email channels automatically verify client communication consent before queuing messages and never send automated investment advice or initiate transactions.
      </div>

      <div className="card">
        <div className="card-header">
          <h2 className="card-title"><Bell size={16} /> Notification Inbox ({notifications.length})</h2>
          <div className="filter-bar">
            {user.role === 'admin' && (
              <button className="btn" onClick={runSweep}><RefreshCw size={14} /> Run Rule Sweep</button>
            )}
            <button className="btn btn-primary" onClick={markAllRead}><CheckCheck size={14} /> Mark All Read</button>
          </div>
        </div>

        {notifications.length === 0 ? (
          <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>No notifications yet.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {notifications.map((n) => (
              <div
                key={n.id}
                style={{
                  padding: '12px 14px',
                  borderRadius: 10,
                  border: '1px solid var(--border)',
                  background: n.is_read ? 'var(--surface)' : 'var(--aqua)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 12,
                  alignItems: 'center'
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong>{n.title}</strong>
                    <span className="badge badge-neutral">{n.channel}</span>
                    <StatusBadge value={n.delivery_status} />
                  </div>
                  <p style={{ fontSize: 13, marginTop: 4 }}>{n.message}</p>
                  <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{n.created_at}</span>
                </div>
                {!n.is_read && (
                  <button className="btn btn-sm" onClick={() => markRead(n.id)}>Mark Read</button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {user.role === 'admin' && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Automation &amp; Notification Rules</h3>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Rule</th><th>Channels</th><th>Threshold (Days)</th><th>Status</th><th>Toggle</th></tr></thead>
              <tbody>
                {rules.map((r) => (
                  <tr key={r.id}>
                    <td><strong>{r.name}</strong><div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{r.description}</div></td>
                    <td>
                      <div style={{ display: 'flex', gap: 8 }}>
                        {['in_app', 'email', 'whatsapp'].map((ch) => (
                          <label key={ch} style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 4 }}>
                            <input type="checkbox" checked={r.channels.includes(ch)} onChange={() => toggleChannel(r, ch)} />
                            {ch}
                          </label>
                        ))}
                      </div>
                    </td>
                    <td className="num">{r.threshold_days}</td>
                    <td><StatusBadge value={r.is_enabled ? 'Active' : 'Inactive'} /></td>
                    <td>
                      <button className="btn btn-sm" onClick={() => toggleRule(r)}>
                        {r.is_enabled ? 'Disable' : 'Enable'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
