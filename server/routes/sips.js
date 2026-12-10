const express = require('express');
const { getDb } = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { todayIST, addDays, daysBetween } = require('../utils/dates');
const { syncSipAndFollowupStatuses, getSipMonitoringSummary } = require('../services/sipMonitorService');
const { logAudit } = require('../services/auditService');
const { z, isoDateRegex, parseBody } = require('../utils/validation');

const router = express.Router();

router.get('/schemes', requireAuth, (_req, res) => {
  const db = getDb();
  const schemes = db.prepare('SELECT * FROM mutual_fund_schemes WHERE is_active = 1 ORDER BY amc_name, scheme_name').all();
  return res.json({ schemes });
});

router.post('/schemes', requireRole('admin'), (req, res, next) => {
  try {
    const schema = z.object({
      scheme_code: z.string().min(2).max(40),
      amc_name: z.string().min(2).max(120),
      scheme_name: z.string().min(2).max(200),
      category: z.enum(['Equity', 'Debt', 'Hybrid', 'Solution Oriented', 'Index/ETF', 'Liquid']),
      sub_category: z.string().max(80).optional().nullable(),
      risk_level: z.enum(['Low', 'Low to Moderate', 'Moderate', 'Moderately High', 'High', 'Very High']).default('High'),
      isin: z.string().max(20).optional().nullable(),
      latest_nav: z.number().positive().optional().nullable(),
      nav_date: z.string().regex(isoDateRegex).optional().nullable()
    });
    const data = parseBody(schema, req.body);
    const db = getDb();
    const resIns = db
      .prepare(
        `INSERT INTO mutual_fund_schemes (scheme_code, amc_name, scheme_name, category, sub_category, risk_level, isin, latest_nav, nav_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        data.scheme_code.trim(),
        data.amc_name.trim(),
        data.scheme_name.trim(),
        data.category,
        data.sub_category || null,
        data.risk_level,
        data.isin || null,
        data.latest_nav ?? null,
        data.nav_date || null
      );
    const scheme = db.prepare('SELECT * FROM mutual_fund_schemes WHERE id = ?').get(resIns.lastInsertRowid);
    logAudit(db, req.user, 'SCHEME_CREATED', 'scheme', scheme.id, `Added scheme ${scheme.scheme_name}`, null, req.clientIp);
    return res.status(201).json({ scheme });
  } catch (err) {
    return next(err);
  }
});

router.get('/summary', requireAuth, (req, res) => {
  const db = getDb();
  syncSipAndFollowupStatuses(db);
  const employeeId = req.user.role === 'admin' ? (req.query.employeeId ? Number(req.query.employeeId) : null) : req.user.employeeId;
  const summary = getSipMonitoringSummary(db, { employeeId });
  return res.json(summary);
});

router.post('/sync', requireAuth, (_req, res) => {
  const db = getDb();
  syncSipAndFollowupStatuses(db);
  return res.json({ ok: true, refDate: todayIST() });
});

router.get('/', requireAuth, (req, res) => {
  const db = getDb();
  const refDate = todayIST();
  const {
    search = '',
    status = '',
    clientId = '',
    employeeId = '',
    endingWithin = '',
    dateFrom = '',
    dateTo = '',
    minAmount = '',
    maxAmount = ''
  } = req.query;

  const where = ['c.is_deleted = 0'];
  const params = [];

  if (req.user.role !== 'admin') {
    if (!req.user.employeeId) return res.json({ sips: [] });
    where.push('(s.assigned_employee_id = ? OR c.assigned_employee_id = ?)');
    params.push(req.user.employeeId, req.user.employeeId);
  } else if (employeeId) {
    where.push('s.assigned_employee_id = ?');
    params.push(Number(employeeId));
  }

  if (clientId) {
    where.push('s.client_id = ?');
    params.push(Number(clientId));
  }
  if (status) {
    where.push('s.sip_status = ?');
    params.push(status);
  }
  if (endingWithin !== '') {
    const days = Number(endingWithin);
    if (!Number.isNaN(days) && days >= 0) {
      where.push("s.sip_status IN ('Active', 'Ending Soon') AND s.sip_end_date >= ? AND s.sip_end_date <= ?");
      params.push(refDate, addDays(refDate, days));
    }
  }
  if (dateFrom) {
    where.push('s.sip_end_date >= ?');
    params.push(dateFrom);
  }
  if (dateTo) {
    where.push('s.sip_end_date <= ?');
    params.push(dateTo);
  }
  if (minAmount !== '') {
    where.push('s.sip_amount >= ?');
    params.push(Number(minAmount));
  }
  if (maxAmount !== '') {
    where.push('s.sip_amount <= ?');
    params.push(Number(maxAmount));
  }
  if (search) {
    const q = `%${String(search).trim()}%`;
    where.push('(c.full_name LIKE ? OR s.scheme_name_snapshot LIKE ? OR s.folio_reference LIKE ?)');
    params.push(q, q, q);
  }

  const rows = db
    .prepare(
      `SELECT s.*, c.full_name AS client_name, c.client_code, c.mobile AS client_mobile,
              e.full_name AS employee_name, m.amc_name, m.category
       FROM sips s
       JOIN clients c ON c.id = s.client_id
       JOIN mutual_fund_schemes m ON m.id = s.scheme_id
       LEFT JOIN employees e ON e.id = s.assigned_employee_id
       WHERE ${where.join(' AND ')}
       ORDER BY s.sip_end_date ASC`
    )
    .all(...params);

  const enriched = rows.map((r) => ({
    ...r,
    days_to_end: daysBetween(refDate, r.sip_end_date)
  }));

  return res.json({ sips: enriched, refDate });
});

const createSipSchema = z.object({
  client_id: z.number().int().positive(),
  scheme_id: z.number().int().positive(),
  folio_id: z.number().int().positive().optional().nullable(),
  folio_reference: z.string().min(2).max(60),
  sip_amount: z.number().positive(),
  sip_start_date: z.string().regex(isoDateRegex),
  sip_end_date: z.string().regex(isoDateRegex),
  sip_frequency: z.enum(['Monthly', 'Weekly', 'Quarterly', 'Fortnightly', 'Daily']).default('Monthly'),
  next_installment_date: z.string().regex(isoDateRegex).optional().nullable(),
  sip_status: z.enum(['Active', 'Ending Soon', 'Ended', 'Stopped', 'Paused', 'Failed/Bounced']).default('Active'),
  assigned_employee_id: z.number().int().positive().optional().nullable(),
  mandate_reference: z.string().max(60).optional().nullable(),
  notes: z.string().max(1000).optional().nullable()
});

router.post('/', requireRole('admin'), (req, res, next) => {
  try {
    const data = parseBody(createSipSchema, req.body);
    if (data.sip_end_date < data.sip_start_date) {
      return res.status(400).json({ error: 'SIP end date cannot be before start date' });
    }
    const db = getDb();
    const client = db.prepare('SELECT id, full_name, assigned_employee_id FROM clients WHERE id = ? AND is_deleted = 0').get(data.client_id);
    if (!client) return res.status(404).json({ error: 'Client not found' });

    const scheme = db.prepare('SELECT id, scheme_name FROM mutual_fund_schemes WHERE id = ?').get(data.scheme_id);
    if (!scheme) return res.status(404).json({ error: 'Mutual fund scheme not found' });

    const assignedEmpId = data.assigned_employee_id ?? client.assigned_employee_id ?? null;

    const ins = db
      .prepare(
        `INSERT INTO sips (
          client_id, folio_id, scheme_id, assigned_employee_id, folio_reference,
          scheme_name_snapshot, sip_amount, sip_start_date, sip_end_date, sip_frequency,
          next_installment_date, sip_status, mandate_reference, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        client.id,
        data.folio_id ?? null,
        scheme.id,
        assignedEmpId,
        data.folio_reference.trim(),
        scheme.scheme_name,
        data.sip_amount,
        data.sip_start_date,
        data.sip_end_date,
        data.sip_frequency,
        data.next_installment_date || data.sip_start_date,
        data.sip_status,
        data.mandate_reference || null,
        data.notes || null
      );

    syncSipAndFollowupStatuses(db);
    const created = db.prepare('SELECT * FROM sips WHERE id = ?').get(ins.lastInsertRowid);
    logAudit(db, req.user, 'SIP_CREATED', 'sip', created.id, `Created SIP ₹${created.sip_amount} for ${client.full_name} (${scheme.scheme_name})`, null, req.clientIp);
    return res.status(201).json({ sip: created });
  } catch (err) {
    return next(err);
  }
});

const updateSipSchema = z.object({
  sip_amount: z.number().positive().optional(),
  sip_end_date: z.string().regex(isoDateRegex).optional(),
  next_installment_date: z.string().regex(isoDateRegex).optional().nullable(),
  sip_status: z.enum(['Active', 'Ending Soon', 'Ended', 'Stopped', 'Paused', 'Failed/Bounced']).optional(),
  assigned_employee_id: z.number().int().positive().optional().nullable(),
  end_holding_status: z.enum(['Units Retained (Not Redeemed)', 'Renewal In Progress', 'Redemption Confirmed']).optional(),
  failure_reason: z.string().max(300).optional().nullable(),
  last_installment_status: z.string().max(60).optional().nullable(),
  notes: z.string().max(1000).optional().nullable()
});

router.patch('/:id', requireRole('admin'), (req, res, next) => {
  try {
    const data = parseBody(updateSipSchema, req.body);
    const db = getDb();
    const sip = db.prepare('SELECT * FROM sips WHERE id = ?').get(Number(req.params.id));
    if (!sip) return res.status(404).json({ error: 'SIP record not found' });

    db.prepare(
      `UPDATE sips SET
        sip_amount = ?,
        sip_end_date = ?,
        next_installment_date = ?,
        sip_status = ?,
        assigned_employee_id = ?,
        end_holding_status = ?,
        failure_reason = ?,
        last_installment_status = ?,
        notes = ?,
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      data.sip_amount ?? sip.sip_amount,
      data.sip_end_date ?? sip.sip_end_date,
      data.next_installment_date === undefined ? sip.next_installment_date : data.next_installment_date,
      data.sip_status ?? sip.sip_status,
      data.assigned_employee_id === undefined ? sip.assigned_employee_id : data.assigned_employee_id,
      data.end_holding_status ?? sip.end_holding_status,
      data.failure_reason === undefined ? sip.failure_reason : data.failure_reason,
      data.last_installment_status === undefined ? sip.last_installment_status : data.last_installment_status,
      data.notes === undefined ? sip.notes : data.notes,
      sip.id
    );

    syncSipAndFollowupStatuses(db);
    const updated = db.prepare('SELECT * FROM sips WHERE id = ?').get(sip.id);
    logAudit(db, req.user, 'SIP_UPDATED', 'sip', sip.id, `Updated SIP ${sip.folio_reference} (status: ${updated.sip_status})`, data, req.clientIp);
    return res.json({ sip: updated });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
