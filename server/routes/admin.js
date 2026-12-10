const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const config = require('../config');
const { getDb } = require('../db');
const { requireRole } = require('../middleware/auth');
const { logAudit } = require('../services/auditService');
const { encryptText } = require('../utils/crypto');
const { getSmtpConfig, sendEmail } = require('../services/emailService');
const { getN8nConfig, saveN8nConfig, triggerN8nConsultationWebhook } = require('../services/n8nService');
const { todayIST } = require('../utils/dates');
const { z, parseBody } = require('../utils/validation');

const router = express.Router();

router.get('/audit-logs', requireRole('admin'), (req, res) => {
  const db = getDb();
  const limit = Math.min(200, Number(req.query.limit || 100));
  const action = req.query.action || '';
  const where = action ? 'WHERE action LIKE ?' : '';
  const params = action ? [`%${action}%`] : [];

  const logs = db
    .prepare(`SELECT * FROM audit_logs ${where} ORDER BY id DESC LIMIT ?`)
    .all(...params, limit);
  return res.json({ logs });
});

router.get('/settings', requireRole('admin'), (_req, res) => {
  const db = getDb();
  const rows = db.prepare("SELECT * FROM crm_settings WHERE key NOT IN ('smtp_config', 'n8n_config') ORDER BY key ASC").all();
  const settings = {};
  for (const r of rows) {
    settings[r.key] = JSON.parse(r.value_json);
  }
  return res.json({ settings });
});

router.put('/settings', requireRole('admin'), (req, res) => {
  const db = getDb();
  const updates = req.body || {};
  const upsert = db.prepare(
    `INSERT INTO crm_settings (key, value_json, updated_by_user_id, updated_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET
       value_json = excluded.value_json,
       updated_by_user_id = excluded.updated_by_user_id,
       updated_at = datetime('now')`
  );

  for (const [k, v] of Object.entries(updates)) {
    if (k === 'smtp_config' || k === 'n8n_config') continue;
    upsert.run(k, JSON.stringify(v), req.user.id);
  }
  logAudit(db, req.user, 'SETTINGS_UPDATED', 'settings', null, `Updated CRM settings: ${Object.keys(updates).join(', ')}`, null, req.clientIp);
  return res.json({ ok: true });
});

router.get('/backups', requireRole('admin'), (_req, res) => {
  const files = fs
    .readdirSync(config.BACKUPS_DIR)
    .filter((f) => f.endsWith('.sqlite'))
    .map((f) => {
      const stat = fs.statSync(path.join(config.BACKUPS_DIR, f));
      return { filename: f, size: stat.size, createdAt: stat.mtime.toISOString() };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return res.json({ backups: files });
});

router.post('/backups', requireRole('admin'), (req, res, next) => {
  try {
    if (config.DB_PATH === ':memory:') {
      return res.status(400).json({ error: 'Cannot snapshot in-memory database' });
    }
    const db = getDb();
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `crm-backup-${stamp}.sqlite`;
    const dest = path.join(config.BACKUPS_DIR, filename);
    const escapedDest = dest.replace(/'/g, "''");
    db.exec(`VACUUM INTO '${escapedDest}';`);
    logAudit(db, req.user, 'BACKUP_CREATED', 'backup', filename, `Created database backup ${filename}`, null, req.clientIp);
    return res.status(201).json({ filename });
  } catch (err) {
    return next(err);
  }
});

router.post('/retention/apply', requireRole('admin'), (req, res) => {
  const db = getDb();
  const today = todayIST();
  const expired = db
    .prepare('SELECT id, client_code FROM clients WHERE is_deleted = 1 AND data_retention_until IS NOT NULL AND data_retention_until <= ?')
    .all(today);

  for (const row of expired) {
    db.prepare('DELETE FROM clients WHERE id = ?').run(row.id);
  }

  logAudit(db, req.user, 'RETENTION_POLICY_APPLIED', 'compliance', null, `Retention sweep purged ${expired.length} expired archived client(s)`, null, req.clientIp);
  return res.json({ ok: true, purgedCount: expired.length });
});

router.get('/smtp', requireRole('admin'), (_req, res) => {
  const db = getDb();
  const smtp = getSmtpConfig(db);
  return res.json({
    configured: smtp.configured,
    source: smtp.source || 'none',
    host: smtp.host || 'smtp.gmail.com',
    port: smtp.port || 465,
    user: smtp.user || '',
    from: smtp.from || '',
    adminOtpEmail: smtp.adminOtpEmail || '',
    hasPassword: Boolean(smtp.configured)
  });
});

router.put('/smtp', requireRole('admin'), (req, res, next) => {
  try {
    const schema = z.object({
      host: z.string().min(3).default('smtp.gmail.com'),
      port: z.number().int().min(1).max(65535).default(465),
      user: z.string().email(),
      appPassword: z.string().min(4).optional(),
      from: z.string().max(160).optional(),
      adminOtpEmail: z.string().email().optional().or(z.literal(''))
    });
    const data = parseBody(schema, req.body);
    const db = getDb();

    let passEncrypted = null;
    const prevRow = db.prepare("SELECT value_json FROM crm_settings WHERE key = 'smtp_config'").get();
    if (data.appPassword && data.appPassword.trim()) {
      passEncrypted = encryptText(data.appPassword.trim());
    } else if (prevRow) {
      passEncrypted = JSON.parse(prevRow.value_json).passEncrypted || null;
    }

    if (!passEncrypted) {
      return res.status(400).json({ error: 'Gmail App Password is required' });
    }

    const payload = {
      host: data.host.trim(),
      port: data.port,
      user: data.user.trim().toLowerCase(),
      passEncrypted,
      from: data.from ? data.from.trim() : `${config.FIRM_NAME} CRM <${data.user.trim().toLowerCase()}>`,
      adminOtpEmail: data.adminOtpEmail && data.adminOtpEmail.trim()
        ? data.adminOtpEmail.trim().toLowerCase()
        : data.user.trim().toLowerCase()
    };

    db.prepare(
      `INSERT INTO crm_settings (key, value_json, updated_by_user_id, updated_at)
       VALUES ('smtp_config', ?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET
         value_json = excluded.value_json,
         updated_by_user_id = excluded.updated_by_user_id,
         updated_at = datetime('now')`
    ).run(JSON.stringify(payload), req.user.id);

    // Sync integration status flag
    const intRow = db.prepare("SELECT value_json FROM crm_settings WHERE key = 'integrations'").get();
    const intObj = intRow ? JSON.parse(intRow.value_json) : {};
    intObj.smtpEmailConfigured = true;
    db.prepare("UPDATE crm_settings SET value_json = ?, updated_at = datetime('now') WHERE key = 'integrations'").run(JSON.stringify(intObj));

    logAudit(db, req.user, 'SMTP_SETTINGS_UPDATED', 'settings', 'smtp_config', `Configured Gmail SMTP for ${payload.user}`, null, req.clientIp);
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

router.post('/smtp/test', requireRole('admin'), async (req, res, next) => {
  try {
    const schema = z.object({ to: z.string().email() });
    const { to } = parseBody(schema, req.body);
    const db = getDb();
    const result = await sendEmail(db, {
      to: to.trim().toLowerCase(),
      subject: `${config.FIRM_NAME} CRM — Gmail SMTP Test`,
      text: 'Your Koncept Philosophy CRM Gmail SMTP configuration is working correctly for Password Reset OTPs.',
      html: '<p>Your <strong>Koncept Philosophy CRM</strong> Gmail SMTP configuration is working correctly for Password Reset OTPs.</p>'
    });
    if (!result.sent) {
      return res.status(400).json({ error: 'Gmail SMTP is not configured yet' });
    }
    logAudit(db, req.user, 'SMTP_TEST_SENT', 'settings', 'smtp_config', `Sent test email to ${to}`, null, req.clientIp);
    return res.json({ ok: true, messageId: result.messageId });
  } catch (err) {
    return next(err);
  }
});

router.get('/n8n', requireRole('admin'), (_req, res) => {
  const db = getDb();
  const cfg = getN8nConfig(db);
  return res.json({
    enabled: cfg.enabled,
    webhookUrl: cfg.webhookUrl,
    webhookSecret: cfg.webhookSecret,
    inboundEndpoint: '/api/leads/webhook',
    lastTriggeredAt: cfg.lastTriggeredAt,
    lastStatus: cfg.lastStatus,
    source: cfg.source
  });
});

router.put('/n8n', requireRole('admin'), (req, res, next) => {
  try {
    const schema = z.object({
      enabled: z.boolean().default(true),
      webhookUrl: z.string().url().or(z.literal('')),
      webhookSecret: z.string().min(8).max(128).optional()
    });
    const data = parseBody(schema, req.body);
    const db = getDb();
    const updated = saveN8nConfig(db, data, req.user.id);
    logAudit(db, req.user, 'N8N_SETTINGS_UPDATED', 'settings', 'n8n_config', `Updated n8n consultation webhook (${updated.enabled ? 'enabled' : 'disabled'})`, null, req.clientIp);
    return res.json({
      ok: true,
      enabled: updated.enabled,
      webhookUrl: updated.webhookUrl,
      webhookSecret: updated.webhookSecret
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/n8n/test', requireRole('admin'), async (req, res, next) => {
  try {
    const db = getDb();
    const result = await triggerN8nConsultationWebhook(db, {
      name: 'Test Consultation Lead',
      email: 'test-consultation@konceptphilosophy.com',
      phone: '+91 98264 23145',
      goal: 'Start a SIP',
      is_adult: true,
      source: 'CRM Test Trigger',
      submittedAt: new Date().toISOString()
    });
    if (!result.ok) {
      return res.status(502).json({
        error: result.reason || `n8n webhook returned HTTP ${result.status}`,
        details: result.body || null
      });
    }
    logAudit(db, req.user, 'N8N_TEST_TRIGGERED', 'settings', 'n8n_config', 'Successfully triggered n8n consultation webhook test', null, req.clientIp);
    return res.json({ ok: true, response: result.data });
  } catch (err) {
    return next(err);
  }
});

router.get('/project-zip', requireRole('admin'), (req, res) => {
  const zipPath = path.resolve(config.ROOT_DIR, '..', 'Koncept_Philosophy_CRM.zip');
  if (!fs.existsSync(zipPath)) {
    return res.status(404).json({ error: 'Project zip archive not found' });
  }
  const db = getDb();
  logAudit(db, req.user, 'PROJECT_ZIP_DOWNLOADED', 'system', null, 'Downloaded Koncept_Philosophy_CRM.zip', null, req.clientIp);
  return res.download(zipPath, 'Koncept_Philosophy_CRM.zip');
});

module.exports = router;
