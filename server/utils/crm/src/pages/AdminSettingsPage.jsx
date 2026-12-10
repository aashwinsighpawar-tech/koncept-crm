import React, { useEffect, useState, useCallback } from 'react';
import { Database, Shield, Save, Trash2, Mail, Send, Workflow, Copy } from 'lucide-react';
import { apiRequest } from '../api';
import { StatusBadge } from '../components/StatusBadge';

export function AdminSettingsPage() {
  const [settings, setSettings] = useState(null);
  const [backups, setBackups] = useState([]);
  const [logs, setLogs] = useState([]);
  const [smtp, setSmtp] = useState({ configured: false, host: 'smtp.gmail.com', port: 465, user: '', appPassword: '', from: '', adminOtpEmail: '', hasPassword: false });
  const [n8n, setN8n] = useState({ enabled: true, webhookUrl: 'http://localhost:5678/webhook/koncept-consultation', webhookSecret: '', inboundEndpoint: '/api/leads/webhook', lastTriggeredAt: null, lastStatus: null });
  const [testEmailTo, setTestEmailTo] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    const [sRes, bRes, lRes, smtpRes, n8nRes] = await Promise.all([
      apiRequest('/admin/settings'),
      apiRequest('/admin/backups'),
      apiRequest('/admin/audit-logs?limit=80'),
      apiRequest('/admin/smtp'),
      apiRequest('/admin/n8n')
    ]);
    setSettings(sRes.settings);
    setBackups(bRes.backups || []);
    setLogs(lRes.logs || []);
    setSmtp((prev) => ({
      ...prev,
      ...smtpRes,
      appPassword: ''
    }));
    setN8n((prev) => ({
      ...prev,
      ...n8nRes
    }));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function saveSettings(e) {
    e.preventDefault();
    setErr('');
    await apiRequest('/admin/settings', { method: 'PUT', body: settings });
    setMsg('CRM settings saved & audited.');
    load();
  }

  async function saveSmtp(e) {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      await apiRequest('/admin/smtp', {
        method: 'PUT',
        body: {
          host: smtp.host,
          port: Number(smtp.port),
          user: smtp.user,
          appPassword: smtp.appPassword || undefined,
          from: smtp.from || undefined,
          adminOtpEmail: smtp.adminOtpEmail || undefined
        }
      });
      setMsg('Gmail SMTP settings saved (App Password encrypted at rest).');
      load();
    } catch (error) {
      setErr(error.message);
    }
  }

  async function sendTestEmail(e) {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      await apiRequest('/admin/smtp/test', {
        method: 'POST',
        body: { to: testEmailTo }
      });
      setMsg(`Test email sent to ${testEmailTo}. Check inbox!`);
    } catch (error) {
      setErr(error.message);
    }
  }

  async function saveN8n(e) {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      await apiRequest('/admin/n8n', {
        method: 'PUT',
        body: {
          enabled: Boolean(n8n.enabled),
          webhookUrl: n8n.webhookUrl,
          webhookSecret: n8n.webhookSecret || undefined
        }
      });
      setMsg('n8n consultation webhook settings saved.');
      load();
    } catch (error) {
      setErr(error.message);
    }
  }

  async function testN8nWebhook() {
    setErr('');
    setMsg('');
    try {
      await apiRequest('/admin/n8n/test', { method: 'POST' });
      setMsg('n8n webhook triggered successfully!');
      load();
    } catch (error) {
      setErr(error.message);
    }
  }

  async function createBackup() {
    const res = await apiRequest('/admin/backups', { method: 'POST' });
    setMsg(`Backup snapshot created: ${res.filename}`);
    load();
  }

  async function applyRetention() {
    const res = await apiRequest('/admin/retention/apply', { method: 'POST' });
    setMsg(`Retention sweep finished (${res.purgedCount} expired records purged).`);
    load();
  }

  if (!settings) return <div className="card">Loading system settings...</div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {msg && <div className="alert alert-pos">{msg}</div>}
      {err && <div className="alert alert-neg">{err}</div>}

      <div className="grid-2">
        <form className="card" onSubmit={saveSettings} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 className="card-title"><Shield size={16} /> Firm &amp; Compliance Settings</h2>
          <label className="field">Firm Name
            <input className="input" value={settings.firm_profile?.firmName || ''} onChange={(e) => setSettings({ ...settings, firm_profile: { ...settings.firm_profile, firmName: e.target.value } })} />
          </label>
          <label className="field">AMFI ARN
            <input className="input" value={settings.firm_profile?.arn || ''} onChange={(e) => setSettings({ ...settings, firm_profile: { ...settings.firm_profile, arn: e.target.value } })} />
          </label>
          <label className="field">Client Data Retention (Years)
            <input className="input" type="number" min="1" max="20" value={settings.data_retention?.clientRetentionYears || 8} onChange={(e) => setSettings({ ...settings, data_retention: { ...settings.data_retention, clientRetentionYears: Number(e.target.value) } })} />
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
            <input
              type="checkbox"
              checked={Boolean(settings.data_retention?.requireConsentBeforeExternalMessage)}
              onChange={(e) => setSettings({ ...settings, data_retention: { ...settings.data_retention, requireConsentBeforeExternalMessage: e.target.checked } })}
            />
            Enforce client consent before queuing WhatsApp/Email communications
          </label>
          <button type="submit" className="btn btn-primary" style={{ alignSelf: 'flex-start' }}><Save size={14} /> Save Settings</button>
        </form>

        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="card-header">
            <h2 className="card-title"><Mail size={16} /> Gmail SMTP (Forgot Password OTP)</h2>
            <StatusBadge value={smtp.configured ? 'Active' : 'Pending'} />
          </div>
          <p style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
            Configure a Gmail address and a 16-character Google App Password. All Forgot Password OTPs (for both Admin and Staff) are delivered <strong>exclusively to the Admin Gmail</strong>.
          </p>
          <form onSubmit={saveSmtp} className="form-grid">
            <label className="field">Sender Gmail Address *
              <input className="input" type="email" required value={smtp.user} onChange={(e) => setSmtp({ ...smtp, user: e.target.value })} placeholder="konceptphilosophy@gmail.com" />
            </label>
            <label className="field">Gmail App Password {smtp.hasPassword ? '(Saved — enter to replace)' : '*'}
              <input className="input" type="password" required={!smtp.hasPassword} value={smtp.appPassword} onChange={(e) => setSmtp({ ...smtp, appPassword: e.target.value })} placeholder="16-char Google App Password" />
            </label>
            <label className="field full">Admin Gmail to Receive All OTPs (defaults to Sender Gmail)
              <input className="input" type="email" value={smtp.adminOtpEmail} onChange={(e) => setSmtp({ ...smtp, adminOtpEmail: e.target.value })} placeholder="admin-gmail@gmail.com" />
            </label>
            <label className="field">SMTP Host
              <input className="input" value={smtp.host} onChange={(e) => setSmtp({ ...smtp, host: e.target.value })} />
            </label>
            <label className="field">SMTP Port
              <input className="input" type="number" value={smtp.port} onChange={(e) => setSmtp({ ...smtp, port: e.target.value })} />
            </label>
            <div className="field full" style={{ flexDirection: 'row', justifyContent: 'flex-start', gap: 8 }}>
              <button type="submit" className="btn btn-primary btn-sm"><Save size={13} /> Save Gmail SMTP</button>
            </div>
          </form>

          <form onSubmit={sendTestEmail} style={{ display: 'flex', gap: 8, paddingTop: 8, borderTop: '1px solid var(--border)' }}>
            <input className="input" style={{ flex: 1 }} type="email" required placeholder="Send test email to..." value={testEmailTo} onChange={(e) => setTestEmailTo(e.target.value)} />
            <button type="submit" className="btn btn-sm"><Send size={13} /> Test Email</button>
          </form>
        </div>
      </div>

      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="card-header">
          <h2 className="card-title"><Workflow size={16} /> n8n Consultation → CRM Automation</h2>
          <StatusBadge value={n8n.enabled ? 'Active' : 'Paused'} />
        </div>
        <p style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
          Import <code>n8n/consultation-to-crm-workflow.json</code> into n8n so every consultation booked on the website automatically normalizes and adds a lead via <code>{n8n.inboundEndpoint}</code>.
          {n8n.lastStatus ? ` Last status: ${n8n.lastStatus}` : ''}
        </p>
        <form onSubmit={saveN8n} className="form-grid">
          <label className="field full">n8n Webhook Trigger URL (called by website consultation form)
            <input className="input" type="url" required value={n8n.webhookUrl} onChange={(e) => setN8n({ ...n8n, webhookUrl: e.target.value })} placeholder="http://localhost:5678/webhook/koncept-consultation" />
          </label>
          <label className="field full">CRM Inbound Webhook Secret (<code>x-n8n-webhook-secret</code>)
            <div style={{ display: 'flex', gap: 8 }}>
              <input className="input num" style={{ flex: 1 }} value={n8n.webhookSecret} onChange={(e) => setN8n({ ...n8n, webhookSecret: e.target.value })} minLength={8} />
              <button type="button" className="btn btn-sm" onClick={() => { navigator.clipboard?.writeText(n8n.webhookSecret); setMsg('Copied x-n8n-webhook-secret to clipboard.'); }}>
                <Copy size={13} /> Copy
              </button>
            </div>
          </label>
          <label className="field full" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, fontSize: 13 }}>
            <input type="checkbox" checked={Boolean(n8n.enabled)} onChange={(e) => setN8n({ ...n8n, enabled: e.target.checked })} />
            Enable n8n webhook routing on website consultation form (auto-falls back to direct CRM save if offline)
          </label>
          <div className="field full" style={{ flexDirection: 'row', justifyContent: 'flex-start', gap: 8 }}>
            <button type="submit" className="btn btn-primary btn-sm"><Save size={13} /> Save n8n Settings</button>
            <button type="button" className="btn btn-sm" onClick={testN8nWebhook}><Send size={13} /> Test n8n Webhook</button>
          </div>
        </form>
      </div>

      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="card-header">
          <h2 className="card-title"><Database size={16} /> Database Backups &amp; Retention</h2>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-sm" onClick={applyRetention}><Trash2 size={13} /> Run Retention Sweep</button>
            <button className="btn btn-sm btn-primary" onClick={createBackup}>Create Snapshot</button>
          </div>
        </div>
        {backups.length === 0 ? (
          <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>No backups taken yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Backup File</th><th>Size</th><th>Created</th></tr></thead>
              <tbody>
                {backups.map((b) => (
                  <tr key={b.filename}>
                    <td className="num">{b.filename}</td>
                    <td className="num">{Math.round(b.size / 1024)} KB</td>
                    <td className="num">{b.createdAt.slice(0, 19).replace('T', ' ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <h3 className="card-title" style={{ marginBottom: 12 }}>Security &amp; Compliance Audit Logs (Latest 80)</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Timestamp</th><th>Actor</th><th>Action</th><th>Entity</th><th>Summary</th><th>IP</th></tr></thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="num" style={{ fontSize: 12 }}>{l.created_at}</td>
                  <td>{l.user_email || 'system'} <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>({l.user_role || '—'})</span></td>
                  <td><span className="badge badge-neutral">{l.action}</span></td>
                  <td>{l.entity_type} {l.entity_id ? `#${l.entity_id}` : ''}</td>
                  <td>{l.summary}</td>
                  <td className="num" style={{ fontSize: 12 }}>{l.ip_address || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
