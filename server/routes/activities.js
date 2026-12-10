const express = require('express');
const { getDb } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { hmacIndex } = require('../utils/crypto');
const { todayIST } = require('../utils/dates');
const { logAudit } = require('../services/auditService');
const { z, isoDateRegex, parseBody } = require('../utils/validation');

const router = express.Router();

const MODES = ['Phone', 'WhatsApp', 'In Person', 'Video', 'Email'];
const ACTIVITY_TYPES = ['Call', 'Meeting', 'Follow-up', 'Retention attempt', 'Service request', 'Pipeline update'];
const OUTCOMES = ['Interested', 'Not Interested', 'Needs more info', 'Will follow up', 'Converted', 'No response'];

// Quick Entry lookup by PAN, Client Code (CM_0001 / KP-1001), or Name
router.get('/lookup', requireAuth, (req, res) => {
  const db = getDb();
  const raw = String(req.query.q || '').trim();
  if (!raw) return res.json({ matches: [] });

  const upper = raw.toUpperCase();
  const panHash = /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(upper) ? hmacIndex(upper) : null;

  const matches = db
    .prepare(
      `SELECT id, client_code, full_name, pan_masked, family_tag, primary_rep_label, master_status, mobile
       FROM clients
       WHERE is_deleted = 0 AND (
         (? IS NOT NULL AND pan_hash = ?)
         OR UPPER(client_code) = ?
         OR full_name LIKE ?
         OR mobile LIKE ?
       )
       ORDER BY CASE WHEN UPPER(client_code) = ? THEN 0 ELSE 1 END, full_name ASC
       LIMIT 10`
    )
    .all(panHash, panHash, upper, `%${raw}%`, `%${raw}%`, upper);

  return res.json({ matches });
});

router.get('/', requireAuth, (req, res) => {
  const db = getDb();
  const today = todayIST();
  const { rep = '', mode = '', activityType = '', outcome = '', overdue = '', clientId = '', from = '', to = '', search = '' } = req.query;

  const where = ['c.is_deleted = 0'];
  const params = [];

  if (clientId) {
    where.push('act.client_id = ?');
    params.push(Number(clientId));
  }
  if (rep) {
    where.push('LOWER(act.rep_label) LIKE ?');
    params.push(`%${String(rep).trim().toLowerCase()}%`);
  }
  if (mode) {
    where.push('act.mode = ?');
    params.push(mode);
  }
  if (activityType) {
    where.push('act.activity_type = ?');
    params.push(activityType);
  }
  if (outcome) {
    where.push('act.outcome = ?');
    params.push(outcome);
  }
  if (overdue === '1') {
    where.push("act.next_follow_up_date IS NOT NULL AND act.next_follow_up_date < ? AND act.outcome NOT IN ('Converted', 'Not Interested')");
    params.push(today);
  }
  if (from) {
    where.push('act.activity_date >= ?');
    params.push(from);
  }
  if (to) {
    where.push('act.activity_date <= ?');
    params.push(to);
  }
  if (search) {
    const q = `%${String(search).trim()}%`;
    where.push('(act.activity_code LIKE ? OR c.full_name LIKE ? OR c.client_code LIKE ? OR COALESCE(act.notes, \'\') LIKE ?)');
    params.push(q, q, q, q);
  }

  const rows = db
    .prepare(
      `SELECT act.*, c.full_name AS client_name, c.client_code, c.family_tag
       FROM activities act
       JOIN clients c ON c.id = act.client_id
       WHERE ${where.join(' AND ')}
       ORDER BY act.activity_date DESC, act.id DESC`
    )
    .all(...params);

  const enriched = rows.map((r) => ({
    ...r,
    is_overdue: Boolean(r.next_follow_up_date && r.next_follow_up_date < today && r.outcome !== 'Converted' && r.outcome !== 'Not Interested')
  }));

  return res.json({ activities: enriched, refDate: today });
});

const createActivitySchema = z.object({
  client_id: z.number().int().positive(),
  activity_date: z.string().regex(isoDateRegex).optional().nullable(),
  employee_id: z.number().int().positive().optional().nullable(),
  rep_label: z.string().max(60).optional().nullable(),
  mode: z.enum(MODES).default('Phone'),
  activity_type: z.enum(ACTIVITY_TYPES).default('Call'),
  outcome: z.enum(OUTCOMES).default('Will follow up'),
  next_follow_up_date: z.string().regex(isoDateRegex).optional().nullable().or(z.literal('')),
  notes: z.string().max(2000).optional().nullable()
});

router.post('/', requireAuth, (req, res, next) => {
  try {
    const data = parseBody(createActivitySchema, req.body);
    const db = getDb();
    const today = todayIST();

    const client = db.prepare('SELECT id, full_name, client_code, is_deleted FROM clients WHERE id = ? AND is_deleted = 0').get(data.client_id);
    if (!client) return res.status(404).json({ error: 'Client not found in Client Master' });

    let repLabel = data.rep_label?.trim() || req.user.fullName.split(' ')[0];
    if (data.employee_id) {
      const emp = db.prepare('SELECT full_name FROM employees WHERE id = ?').get(data.employee_id);
      if (emp) repLabel = emp.full_name.split(' ')[0];
    }

    const cnt = db.prepare('SELECT COUNT(*) AS cnt FROM activities').get().cnt;
    const actCode = `ACT_${String(cnt + 1).padStart(4, '0')}`;
    const actDate = data.activity_date || today;
    const nextDate = data.next_follow_up_date || null;

    const ins = db
      .prepare(
        `INSERT INTO activities (activity_code, activity_date, client_id, employee_id, rep_label, mode, activity_type, outcome, next_follow_up_date, notes, created_by_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        actCode,
        actDate,
        client.id,
        data.employee_id ?? (req.user.employeeId || null),
        repLabel,
        data.mode,
        data.activity_type,
        data.outcome,
        nextDate,
        data.notes || null,
        req.user.id
      );

    db.prepare("UPDATE clients SET last_contacted_at = ?, updated_at = datetime('now') WHERE id = ?").run(actDate, client.id);

    const created = db
      .prepare('SELECT act.*, c.full_name AS client_name, c.client_code FROM activities act JOIN clients c ON c.id = act.client_id WHERE act.id = ?')
      .get(ins.lastInsertRowid);

    logAudit(db, req.user, 'ACTIVITY_LOGGED', 'activity', created.id, `Logged ${actCode} (${data.mode} / ${data.activity_type} -> ${data.outcome}) for ${client.full_name}`, null, req.clientIp);
    return res.status(201).json({ activity: created });
  } catch (err) {
    return next(err);
  }
});

router.patch('/:id', requireAuth, (req, res, next) => {
  try {
    const schema = z.object({
      outcome: z.enum(OUTCOMES).optional(),
      next_follow_up_date: z.string().regex(isoDateRegex).optional().nullable().or(z.literal('')),
      notes: z.string().max(2000).optional().nullable()
    });
    const data = parseBody(schema, req.body);
    const db = getDb();
    const existing = db.prepare('SELECT * FROM activities WHERE id = ?').get(Number(req.params.id));
    if (!existing) return res.status(404).json({ error: 'Activity not found' });

    db.prepare(
      `UPDATE activities SET
        outcome = ?,
        next_follow_up_date = ?,
        notes = ?,
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      data.outcome ?? existing.outcome,
      data.next_follow_up_date === undefined ? existing.next_follow_up_date : (data.next_follow_up_date || null),
      data.notes === undefined ? existing.notes : data.notes,
      existing.id
    );

    const updated = db
      .prepare('SELECT act.*, c.full_name AS client_name, c.client_code FROM activities act JOIN clients c ON c.id = act.client_id WHERE act.id = ?')
      .get(existing.id);

    logAudit(db, req.user, 'ACTIVITY_UPDATED', 'activity', existing.id, `Updated ${existing.activity_code}`, data, req.clientIp);
    return res.json({ activity: updated });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
