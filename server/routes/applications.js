const express = require('express');
const { getDb } = require('../db');
const { requireAuth, requireRole, hasClientAccess } = require('../middleware/auth');
const { todayIST } = require('../utils/dates');
const { logAudit } = require('../services/auditService');
const { computeApplicationAgeAndPriority, getClientMasterAudit } = require('../services/crmAnalyticsService');
const { z, isoDateRegex, parseBody } = require('../utils/validation');

const router = express.Router();

const ACTION_TYPES = [
  'Purchase',
  'SIP - Start',
  'SIP - Modify',
  'SIP - Stop',
  'STP',
  'Redemption',
  'Switch',
  'Broker Change',
  'OTM Registration',
  'KYC Update',
  'Nominee Update',
  'Other Admin',
  'Other Admin — Rework'
];

const PLATFORMS = ['CAMS360', 'CAMS', 'KFintech', 'MFU', 'IRIS', 'BoI', 'Direct AMC', 'Cheque', 'Other'];
const FREQUENCIES = ['Monthly', 'Weekly', 'Daily', 'One-time', 'N/A'];
const STATUSES = ['Pending', 'In Progress', 'Half Done', 'Done', 'Stuck', 'Rejected'];

router.get('/audit', requireRole('admin'), (_req, res) => {
  const db = getDb();
  const audit = getClientMasterAudit(db);
  return res.json(audit);
});

router.get('/', requireAuth, (req, res) => {
  const db = getDb();
  const refDate = todayIST();
  const {
    status = '',
    actionType = '',
    platform = '',
    collectedBy = '',
    executedBy = '',
    priority = '',
    clientId = '',
    from = '',
    to = '',
    search = ''
  } = req.query;

  const where = ['c.is_deleted = 0'];
  const params = [];

  if (clientId) {
    where.push('a.client_id = ?');
    params.push(Number(clientId));
  }
  if (status) {
    where.push('a.status = ?');
    params.push(status);
  }
  if (actionType) {
    where.push('a.action_type = ?');
    params.push(actionType);
  }
  if (platform) {
    where.push('a.platform = ?');
    params.push(platform);
  }
  if (collectedBy) {
    where.push('LOWER(a.collected_by_label) LIKE ?');
    params.push(`%${String(collectedBy).trim().toLowerCase()}%`);
  }
  if (executedBy) {
    where.push('LOWER(a.executed_by_label) LIKE ?');
    params.push(`%${String(executedBy).trim().toLowerCase()}%`);
  }
  if (from) {
    where.push('a.date_submitted >= ?');
    params.push(from);
  }
  if (to) {
    where.push('a.date_submitted <= ?');
    params.push(to);
  }
  if (search) {
    const q = `%${String(search).trim()}%`;
    where.push('(a.app_code LIKE ? OR c.full_name LIKE ? OR c.client_code LIKE ? OR COALESCE(a.scheme_name, \'\') LIKE ? OR COALESCE(a.folio_number, \'\') LIKE ?)');
    params.push(q, q, q, q, q);
  }

  const rows = db
    .prepare(
      `SELECT a.*, c.full_name AS client_name, c.client_code, c.family_tag
       FROM applications a
       JOIN clients c ON c.id = a.client_id
       WHERE ${where.join(' AND ')}
       ORDER BY CASE WHEN a.status = 'Done' THEN 2 ELSE 0 END, a.date_submitted DESC, a.id DESC`
    )
    .all(...params);

  let enriched = rows.map((r) => computeApplicationAgeAndPriority(r, refDate));
  if (priority) {
    enriched = enriched.filter((r) => r.priority === priority);
  }

  const priorityOrder = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
  enriched.sort((a, b) => {
    const aOpen = a.status !== 'Done' && a.status !== 'Rejected' ? 0 : 1;
    const bOpen = b.status !== 'Done' && b.status !== 'Rejected' ? 0 : 1;
    if (aOpen !== bOpen) return aOpen - bOpen;
    if (aOpen === 0 && priorityOrder[a.priority] !== priorityOrder[b.priority]) {
      return priorityOrder[a.priority] - priorityOrder[b.priority];
    }
    return b.date_submitted.localeCompare(a.date_submitted);
  });

  return res.json({ applications: enriched, refDate });
});

const createAppSchema = z.object({
  client_id: z.number().int().positive(),
  date_submitted: z.string().regex(isoDateRegex).optional().nullable(),
  action_type: z.enum(ACTION_TYPES),
  scheme_name: z.string().max(220).optional().nullable(),
  folio_number: z.string().max(80).optional().nullable(),
  amount: z.number().nonnegative().default(0),
  frequency: z.enum(FREQUENCIES).default('One-time'),
  platform: z.enum(PLATFORMS).default('CAMS360'),
  collected_by_employee_id: z.number().int().positive().optional().nullable(),
  collected_by_label: z.string().max(60).optional().nullable(),
  executed_by_employee_id: z.number().int().positive().optional().nullable(),
  executed_by_label: z.string().max(60).optional().nullable(),
  status: z.enum(STATUSES).default('Pending'),
  date_done: z.string().regex(isoDateRegex).optional().nullable(),
  notes: z.string().max(2000).optional().nullable()
});

router.post('/', requireAuth, (req, res, next) => {
  try {
    const data = parseBody(createAppSchema, req.body);
    const db = getDb();
    const today = todayIST();

    const client = db.prepare('SELECT id, full_name, client_code, is_deleted FROM clients WHERE id = ? AND is_deleted = 0').get(data.client_id);
    if (!client) return res.status(404).json({ error: 'Unknown client — add client to Client Master first' });

    let collectedLabel = data.collected_by_label?.trim() || req.user.fullName.split(' ')[0];
    if (data.collected_by_employee_id) {
      const emp = db.prepare('SELECT full_name FROM employees WHERE id = ?').get(data.collected_by_employee_id);
      if (emp) collectedLabel = emp.full_name.split(' ')[0];
    }

    let executedLabel = data.executed_by_label?.trim() || '—';
    if (data.executed_by_employee_id) {
      const emp = db.prepare('SELECT full_name FROM employees WHERE id = ?').get(data.executed_by_employee_id);
      if (emp) executedLabel = emp.full_name.split(' ')[0];
    }

    const cnt = db.prepare('SELECT COUNT(*) AS cnt FROM applications').get().cnt;
    const appCode = `APP_${String(cnt + 1).padStart(4, '0')}`;
    const dateSub = data.date_submitted || today;
    const dateDone = data.status === 'Done' ? (data.date_done || dateSub) : null;

    const ins = db
      .prepare(
        `INSERT INTO applications (
          app_code, date_submitted, client_id, action_type, scheme_name, folio_number,
          amount, frequency, platform, collected_by_employee_id, collected_by_label,
          executed_by_employee_id, executed_by_label, status, date_done, notes, created_by_user_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        appCode,
        dateSub,
        client.id,
        data.action_type,
        data.scheme_name || null,
        data.folio_number || null,
        data.amount,
        data.frequency,
        data.platform,
        data.collected_by_employee_id ?? (req.user.employeeId || null),
        collectedLabel,
        data.executed_by_employee_id ?? null,
        executedLabel,
        data.status,
        dateDone,
        data.notes || null,
        req.user.id
      );

    // If client was Dormant/Prospect and submitted Purchase or SIP - Start, auto-activate master_status
    if (data.action_type === 'Purchase' || data.action_type === 'SIP - Start') {
      db.prepare("UPDATE clients SET master_status = 'Active', client_status = 'Active', updated_at = datetime('now') WHERE id = ? AND master_status IN ('Dormant', 'Prospect')").run(client.id);
    }

    const created = db
      .prepare('SELECT a.*, c.full_name AS client_name, c.client_code FROM applications a JOIN clients c ON c.id = a.client_id WHERE a.id = ?')
      .get(ins.lastInsertRowid);

    logAudit(db, req.user, 'APPLICATION_CREATED', 'application', created.id, `Created ${appCode} (${data.action_type} ₹${data.amount}) for ${client.full_name}`, null, req.clientIp);
    return res.status(201).json({ application: computeApplicationAgeAndPriority(created, today) });
  } catch (err) {
    return next(err);
  }
});

const updateAppSchema = z.object({
  status: z.enum(STATUSES).optional(),
  executed_by_employee_id: z.number().int().positive().optional().nullable(),
  executed_by_label: z.string().max(60).optional().nullable(),
  folio_number: z.string().max(80).optional().nullable(),
  platform: z.enum(PLATFORMS).optional(),
  date_done: z.string().regex(isoDateRegex).optional().nullable(),
  notes: z.string().max(2000).optional().nullable()
});

router.patch('/:id', requireAuth, (req, res, next) => {
  try {
    const data = parseBody(updateAppSchema, req.body);
    const db = getDb();
    const today = todayIST();
    const existing = db.prepare('SELECT * FROM applications WHERE id = ?').get(Number(req.params.id));
    if (!existing) return res.status(404).json({ error: 'Application not found' });

    // Enforce guide rule: Never allow Done -> Pending regression
    if (existing.status === 'Done' && data.status && data.status !== 'Done') {
      return res.status(400).json({
        error: 'Done applications cannot revert to Pending or In Progress. Create a new "Other Admin — Rework" row instead.'
      });
    }

    let execLabel = data.executed_by_label !== undefined ? data.executed_by_label : existing.executed_by_label;
    if (data.executed_by_employee_id) {
      const emp = db.prepare('SELECT full_name FROM employees WHERE id = ?').get(data.executed_by_employee_id);
      if (emp) execLabel = emp.full_name.split(' ')[0];
    }

    const nextStatus = data.status ?? existing.status;
    const nextDateDone =
      nextStatus === 'Done'
        ? (data.date_done || existing.date_done || today)
        : existing.date_done;

    db.prepare(
      `UPDATE applications SET
        status = ?,
        executed_by_employee_id = ?,
        executed_by_label = ?,
        folio_number = ?,
        platform = ?,
        date_done = ?,
        notes = ?,
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      nextStatus,
      data.executed_by_employee_id === undefined ? existing.executed_by_employee_id : data.executed_by_employee_id,
      execLabel,
      data.folio_number === undefined ? existing.folio_number : data.folio_number,
      data.platform ?? existing.platform,
      nextDateDone,
      data.notes === undefined ? existing.notes : data.notes,
      existing.id
    );

    const updated = db
      .prepare('SELECT a.*, c.full_name AS client_name, c.client_code FROM applications a JOIN clients c ON c.id = a.client_id WHERE a.id = ?')
      .get(existing.id);

    logAudit(db, req.user, 'APPLICATION_UPDATED', 'application', existing.id, `Updated ${existing.app_code} status to ${nextStatus}`, data, req.clientIp);
    return res.json({ application: computeApplicationAgeAndPriority(updated, today) });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
