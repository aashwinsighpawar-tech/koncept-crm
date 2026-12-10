const express = require('express');
const { getDb } = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { runNotificationSweep } = require('../services/notificationService');
const { logAudit } = require('../services/auditService');
const { z, parseBody } = require('../utils/validation');

const router = express.Router();

router.get('/', requireAuth, (req, res) => {
  const db = getDb();
  const notifications = db
    .prepare(
      `SELECT n.*, c.full_name AS client_name
       FROM notifications n
       LEFT JOIN clients c ON c.id = n.client_id
       WHERE n.user_id = ?
       ORDER BY n.is_read ASC, n.created_at DESC
       LIMIT 100`
    )
    .all(req.user.id);

  const unreadCount = db
    .prepare('SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ? AND is_read = 0')
    .get(req.user.id).cnt;

  return res.json({ notifications, unreadCount });
});

router.patch('/:id/read', requireAuth, (req, res) => {
  const db = getDb();
  const row = db.prepare('SELECT id, user_id FROM notifications WHERE id = ?').get(Number(req.params.id));
  if (!row) return res.status(404).json({ error: 'Notification not found' });
  if (row.user_id !== req.user.id) return res.status(403).json({ error: 'Access denied' });

  db.prepare("UPDATE notifications SET is_read = 1, read_at = datetime('now') WHERE id = ?").run(row.id);
  return res.json({ ok: true });
});

router.post('/read-all', requireAuth, (req, res) => {
  const db = getDb();
  db.prepare("UPDATE notifications SET is_read = 1, read_at = datetime('now') WHERE user_id = ? AND is_read = 0").run(req.user.id);
  return res.json({ ok: true });
});

router.post('/sweep', requireRole('admin'), (req, res) => {
  const db = getDb();
  const created = runNotificationSweep(db);
  logAudit(db, req.user, 'NOTIFICATION_SWEEP', 'notifications', null, `Triggered notification sweep (${created} created)`, null, req.clientIp);
  return res.json({ ok: true, created });
});

router.get('/rules', requireRole('admin'), (_req, res) => {
  const db = getDb();
  const rules = db.prepare('SELECT * FROM notification_rules ORDER BY id ASC').all();
  return res.json({
    rules: rules.map((r) => ({ ...r, channels: JSON.parse(r.channels_json || '["in_app"]') }))
  });
});

router.patch('/rules/:id', requireRole('admin'), (req, res, next) => {
  try {
    const schema = z.object({
      is_enabled: z.boolean().optional(),
      channels: z.array(z.enum(['in_app', 'email', 'whatsapp'])).min(1).optional(),
      threshold_days: z.number().int().min(0).max(90).optional()
    });
    const data = parseBody(schema, req.body);
    const db = getDb();
    const rule = db.prepare('SELECT * FROM notification_rules WHERE id = ?').get(Number(req.params.id));
    if (!rule) return res.status(404).json({ error: 'Rule not found' });

    db.prepare(
      `UPDATE notification_rules SET
        is_enabled = ?,
        channels_json = ?,
        threshold_days = ?,
        updated_by_user_id = ?,
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      data.is_enabled !== undefined ? (data.is_enabled ? 1 : 0) : rule.is_enabled,
      data.channels ? JSON.stringify(data.channels) : rule.channels_json,
      data.threshold_days !== undefined ? data.threshold_days : rule.threshold_days,
      req.user.id,
      rule.id
    );

    const updated = db.prepare('SELECT * FROM notification_rules WHERE id = ?').get(rule.id);
    logAudit(db, req.user, 'NOTIFICATION_RULE_UPDATED', 'notification_rule', rule.id, `Updated rule ${rule.rule_key}`, data, req.clientIp);
    return res.json({ rule: { ...updated, channels: JSON.parse(updated.channels_json || '["in_app"]') } });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
