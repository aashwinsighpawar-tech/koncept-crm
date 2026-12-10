const express = require('express');
const rateLimit = require('express-rate-limit');
const { getDb } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { logAudit } = require('../services/auditService');
const { notifyRuleRecipients } = require('../services/notificationService');
const { todayIST } = require('../utils/dates');
const { z, isoDateRegex, parseBody } = require('../utils/validation');
const { getN8nConfig, verifyN8nSecret, recordN8nDispatchStatus } = require('../services/n8nService');

const router = express.Router();

function applyPublicCors(req, res, next) {
  const origin = req.headers.origin;
  res.setHeader('Access-Control-Allow-Origin', origin || '*');
  if (origin) res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (typeof next === 'function') return next();
}

const publicLeadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many consultation requests. Please call +91 98264 23145 directly.' }
});

const mobileField = z
  .string({ required_error: 'Mobile number is required' })
  .trim()
  .min(10, 'Please enter a valid 10-digit mobile number')
  .max(40)
  .refine((v) => {
    const digits = v.replace(/\D/g, '');
    return digits.length >= 10 && digits.length <= 15;
  }, 'Please enter a valid 10-digit mobile number');

function normalizePhone(raw) {
  const trimmed = String(raw || '').trim();
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `+91${digits.slice(1)}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  return trimmed.startsWith('+') ? `+${digits}` : trimmed;
}

const adultField = z
  .boolean({ required_error: 'You must confirm you are 18 years or older' })
  .refine((v) => v === true, 'You must be 18 years or older to book a consultation');

const publicLeadSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email(),
  phone: mobileField,
  goal: z.string().trim().max(120).optional().nullable(),
  is_adult: adultField
});

router.options('/n8n-config', (req, res) => {
  applyPublicCors(req, res);
  return res.status(204).end();
});

router.get('/n8n-config', applyPublicCors, (req, res) => {
  const db = getDb();
  const cfg = getN8nConfig(db);
  return res.json({
    enabled: cfg.enabled,
    webhookUrl: cfg.enabled ? cfg.webhookUrl : null
  });
});

router.options('/public', (req, res) => {
  applyPublicCors(req, res);
  return res.status(204).end();
});

// Public endpoint connected to index.html consultation form (also acts as resilient fallback when n8n is offline)
router.post('/public', applyPublicCors, publicLeadLimiter, (req, res, next) => {
  try {
    const data = parseBody(publicLeadSchema, req.body);
    const db = getDb();
    const today = todayIST();
    const baseNote = req.body && req.body.fallbackReason
      ? `Submitted from Koncept Philosophy website consultation form (direct fallback: ${String(req.body.fallbackReason).slice(0, 80)})`
      : 'Submitted from Koncept Philosophy website consultation form';
    const viaNote = `${baseNote} · Age 18+ confirmed`;

    const normalizedPhone = normalizePhone(data.phone);

    const ins = db
      .prepare(
        `INSERT INTO leads (name, phone, email, lead_source, enquiry_date, interest_level, follow_up_date, lead_status, goal, notes)
         VALUES (?, ?, ?, 'Website', ?, 'Warm', ?, 'New', ?, ?)`
      )
      .run(data.name.trim(), normalizedPhone, data.email.trim().toLowerCase(), today, today, data.goal || 'Start a SIP', viaNote);

    notifyRuleRecipients(db, 'lead_new', {
      includeAdmins: true,
      leadId: ins.lastInsertRowid,
      title: `New Website Lead: ${data.name.trim()}`,
      message: `${data.name.trim()} (${normalizedPhone} · ${data.email}) requested a consultation for "${data.goal || 'Start a SIP'}".`,
      dedupeBase: `lead_new:${ins.lastInsertRowid}`
    });

    logAudit(db, { email: data.email, role: 'public' }, 'PUBLIC_LEAD_CAPTURED', 'lead', ins.lastInsertRowid, `Captured website consultation lead for ${data.name.trim()}`, { phone: normalizedPhone, goal: data.goal }, req.clientIp);
    return res.status(201).json({ ok: true, id: ins.lastInsertRowid, phone: normalizedPhone, via: 'crm-direct', message: 'Consultation request saved. Our advisor will contact you shortly.' });
  } catch (err) {
    return next(err);
  }
});

const n8nWebhookLeadSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().optional().nullable().or(z.literal('')),
  phone: mobileField,
  goal: z.string().trim().max(160).optional().nullable(),
  is_adult: adultField,
  lead_source: z.enum(['Website', 'Referral', 'Walk-in', 'WhatsApp', 'LinkedIn', 'Seminar', 'Cold Call', 'Existing Client']).default('Website'),
  interest_level: z.enum(['Hot', 'Warm', 'Cold']).default('Warm'),
  follow_up_date: z.string().regex(isoDateRegex).optional().nullable().or(z.literal('')),
  notes: z.string().max(2000).optional().nullable(),
  n8n_execution_id: z.string().max(80).optional().nullable()
});

// Authenticated inbound webhook endpoint called by n8n workflow
router.post('/webhook', (req, res, next) => {
  try {
    const db = getDb();
    const providedSecret = req.headers['x-n8n-webhook-secret'];
    if (!verifyN8nSecret(db, typeof providedSecret === 'string' ? providedSecret : '')) {
      return res.status(401).json({ error: 'Invalid or missing x-n8n-webhook-secret header' });
    }

    const data = parseBody(n8nWebhookLeadSchema, req.body);
    const today = todayIST();
    const noteText = data.notes
      || `Captured via n8n consultation automation${data.n8n_execution_id ? ` (execution #${data.n8n_execution_id})` : ''}`;

    const normalizedPhone = normalizePhone(data.phone);

    const ins = db
      .prepare(
        `INSERT INTO leads (name, phone, email, lead_source, enquiry_date, interest_level, follow_up_date, lead_status, goal, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'New', ?, ?)`
      )
      .run(
        data.name.trim(),
        normalizedPhone,
        data.email ? data.email.trim().toLowerCase() : null,
        data.lead_source,
        today,
        data.interest_level,
        data.follow_up_date || today,
        data.goal || 'Start a SIP',
        noteText
      );

    const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(ins.lastInsertRowid);
    recordN8nDispatchStatus(db, `Lead #${lead.id} added via n8n`);

    notifyRuleRecipients(db, 'lead_new', {
      includeAdmins: true,
      leadId: lead.id,
      title: `New Website Lead (n8n): ${lead.name}`,
      message: `${lead.name} (${lead.phone}${lead.email ? ` · ${lead.email}` : ''}) booked a consultation for "${lead.goal || 'Start a SIP'}".`,
      dedupeBase: `lead_new:${lead.id}`
    });

    logAudit(
      db,
      { email: lead.email || 'n8n@konceptphilosophy.local', role: 'automation' },
      'N8N_LEAD_INGESTED',
      'lead',
      lead.id,
      `n8n added consultation lead ${lead.name}`,
      { phone: lead.phone, goal: lead.goal, n8n_execution_id: data.n8n_execution_id || null },
      req.clientIp
    );

    return res.status(201).json({
      ok: true,
      via: 'n8n',
      id: lead.id,
      lead,
      message: 'Consultation request added to Koncept Philosophy CRM via n8n.'
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/analytics', requireAuth, (req, res) => {
  const db = getDb();
  const isStaff = req.user.role !== 'admin';
  const where = isStaff ? "WHERE (assigned_employee_id = ? OR (assigned_employee_id IS NULL AND lead_source = 'Website'))" : '';
  const params = isStaff ? [req.user.employeeId] : [];

  const total = db.prepare(`SELECT COUNT(*) AS cnt FROM leads ${where}`).get(...params).cnt;
  const converted = db.prepare(`SELECT COUNT(*) AS cnt FROM leads ${where ? where + ' AND' : 'WHERE'} lead_status = 'Converted'`).get(...params).cnt;

  const byStatus = db
    .prepare(`SELECT lead_status AS label, COUNT(*) AS count FROM leads ${where} GROUP BY lead_status ORDER BY count DESC`)
    .all(...params);

  const bySource = db
    .prepare(
      `SELECT lead_source AS source,
              COUNT(*) AS total,
              SUM(CASE WHEN lead_status = 'Converted' THEN 1 ELSE 0 END) AS converted
       FROM leads ${where}
       GROUP BY lead_source
       ORDER BY total DESC`
    )
    .all(...params);

  const byInterest = db
    .prepare(`SELECT interest_level AS label, COUNT(*) AS count FROM leads ${where} GROUP BY interest_level`)
    .all(...params);

  return res.json({
    totalLeads: total,
    convertedLeads: converted,
    conversionRatePct: total > 0 ? Number(((converted / total) * 100).toFixed(1)) : 0,
    byStatus,
    bySource,
    byInterest
  });
});

router.get('/', requireAuth, (req, res) => {
  const db = getDb();
  const { status = '', source = '', interestLevel = '', employeeId = '', search = '' } = req.query;
  const where = ['1=1'];
  const params = [];

  if (req.user.role !== 'admin') {
    where.push("(l.assigned_employee_id = ? OR (l.assigned_employee_id IS NULL AND l.lead_source = 'Website'))");
    params.push(req.user.employeeId);
  } else if (employeeId) {
    where.push('l.assigned_employee_id = ?');
    params.push(Number(employeeId));
  }

  if (status) {
    where.push('l.lead_status = ?');
    params.push(status);
  }
  if (source) {
    where.push('l.lead_source = ?');
    params.push(source);
  }
  if (interestLevel) {
    where.push('l.interest_level = ?');
    params.push(interestLevel);
  }
  if (search) {
    const q = `%${String(search).trim()}%`;
    where.push('(l.name LIKE ? OR l.phone LIKE ? OR l.email LIKE ?)');
    params.push(q, q, q);
  }

  const leads = db
    .prepare(
      `SELECT l.*, e.full_name AS employee_name
       FROM leads l
       LEFT JOIN employees e ON e.id = l.assigned_employee_id
       WHERE ${where.join(' AND ')}
       ORDER BY l.enquiry_date DESC, l.id DESC`
    )
    .all(...params);

  return res.json({ leads });
});

const createLeadSchema = z.object({
  name: z.string().min(2).max(120),
  phone: z.string().max(20).optional().nullable(),
  email: z.string().email().optional().nullable().or(z.literal('')),
  lead_source: z.enum(['Website', 'Referral', 'Walk-in', 'WhatsApp', 'LinkedIn', 'Seminar', 'Cold Call', 'Existing Client']).default('Referral'),
  enquiry_date: z.string().regex(isoDateRegex).optional().nullable(),
  assigned_employee_id: z.number().int().positive().optional().nullable(),
  interest_level: z.enum(['Hot', 'Warm', 'Cold']).default('Warm'),
  follow_up_date: z.string().regex(isoDateRegex).optional().nullable().or(z.literal('')),
  lead_status: z.enum(['New', 'Contacted', 'Interested', 'Follow-up Required', 'Converted', 'Not Interested']).default('New'),
  goal: z.string().max(160).optional().nullable(),
  notes: z.string().max(2000).optional().nullable()
});

router.post('/', requireAuth, (req, res, next) => {
  try {
    const data = parseBody(createLeadSchema, req.body);
    const db = getDb();
    const assignedEmp = req.user.role === 'admin' ? (data.assigned_employee_id ?? req.user.employeeId) : req.user.employeeId;

    const ins = db
      .prepare(
        `INSERT INTO leads (name, phone, email, lead_source, enquiry_date, assigned_employee_id, interest_level, follow_up_date, lead_status, goal, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        data.name.trim(),
        data.phone || null,
        data.email ? data.email.trim().toLowerCase() : null,
        data.lead_source,
        data.enquiry_date || todayIST(),
        assignedEmp,
        data.interest_level,
        data.follow_up_date || null,
        data.lead_status,
        data.goal || null,
        data.notes || null
      );

    notifyRuleRecipients(db, 'lead_new', {
      employeeId: assignedEmp,
      includeAdmins: true,
      leadId: ins.lastInsertRowid,
      title: `New Lead: ${data.name.trim()}`,
      message: `Source: ${data.lead_source} · Interest: ${data.interest_level}`,
      dedupeBase: `lead_new:${ins.lastInsertRowid}`
    });

    const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(ins.lastInsertRowid);
    logAudit(db, req.user, 'LEAD_CREATED', 'lead', lead.id, `Created lead ${lead.name}`, null, req.clientIp);
    return res.status(201).json({ lead });
  } catch (err) {
    return next(err);
  }
});

const updateLeadSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  phone: z.string().max(20).optional().nullable(),
  email: z.string().email().optional().nullable().or(z.literal('')),
  lead_source: z.enum(['Website', 'Referral', 'Walk-in', 'WhatsApp', 'LinkedIn', 'Seminar', 'Cold Call', 'Existing Client']).optional(),
  assigned_employee_id: z.number().int().positive().optional().nullable(),
  interest_level: z.enum(['Hot', 'Warm', 'Cold']).optional(),
  follow_up_date: z.string().regex(isoDateRegex).optional().nullable().or(z.literal('')),
  lead_status: z.enum(['New', 'Contacted', 'Interested', 'Follow-up Required', 'Converted', 'Not Interested']).optional(),
  goal: z.string().max(160).optional().nullable(),
  notes: z.string().max(2000).optional().nullable()
});

router.patch('/:id', requireAuth, (req, res, next) => {
  try {
    const data = parseBody(updateLeadSchema, req.body);
    const db = getDb();
    const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(Number(req.params.id));
    if (!lead) return res.status(404).json({ error: 'Lead not found' });
    const staffCanAccess = lead.assigned_employee_id === req.user.employeeId || (lead.assigned_employee_id === null && lead.lead_source === 'Website');
    if (req.user.role !== 'admin' && !staffCanAccess) {
      return res.status(403).json({ error: 'Access denied' });
    }
    if (req.user.role !== 'admin' && data.assigned_employee_id !== undefined && data.assigned_employee_id !== lead.assigned_employee_id) {
      return res.status(403).json({ error: 'Only Admin can reassign leads' });
    }

    db.prepare(
      `UPDATE leads SET
        name = ?,
        phone = ?,
        email = ?,
        lead_source = ?,
        assigned_employee_id = ?,
        interest_level = ?,
        follow_up_date = ?,
        lead_status = ?,
        goal = ?,
        notes = ?,
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      data.name ?? lead.name,
      data.phone === undefined ? lead.phone : data.phone,
      data.email === undefined ? lead.email : (data.email || null),
      data.lead_source ?? lead.lead_source,
      data.assigned_employee_id === undefined ? lead.assigned_employee_id : data.assigned_employee_id,
      data.interest_level ?? lead.interest_level,
      data.follow_up_date === undefined ? lead.follow_up_date : (data.follow_up_date || null),
      data.lead_status ?? lead.lead_status,
      data.goal === undefined ? lead.goal : data.goal,
      data.notes === undefined ? lead.notes : data.notes,
      lead.id
    );

    const updated = db.prepare('SELECT * FROM leads WHERE id = ?').get(lead.id);
    logAudit(db, req.user, 'LEAD_UPDATED', 'lead', lead.id, `Updated lead ${updated.name} (${updated.lead_status})`, null, req.clientIp);
    return res.json({ lead: updated });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/convert', requireAuth, (req, res, next) => {
  try {
    const db = getDb();
    const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(Number(req.params.id));
    if (!lead) return res.status(404).json({ error: 'Lead not found' });
    const staffCanConvert = lead.assigned_employee_id === req.user.employeeId || (lead.assigned_employee_id === null && lead.lead_source === 'Website');
    if (req.user.role !== 'admin' && !staffCanConvert) {
      return res.status(403).json({ error: 'Access denied' });
    }
    if (lead.converted_client_id) {
      return res.status(409).json({ error: 'Lead is already converted', client_id: lead.converted_client_id });
    }
    if (!lead.phone && !req.body?.mobile) {
      return res.status(400).json({ error: 'Mobile number is required to convert lead into client' });
    }

    const mobile = (req.body?.mobile || lead.phone).trim();
    const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM clients').get();
    const clientCode = `KP-${String(countRow.cnt + 1001)}`;
    const assignedEmp = lead.assigned_employee_id || req.user.employeeId || null;

    let newClientId;
    db.exec('BEGIN;');
    try {
      const cliIns = db
        .prepare(
          `INSERT INTO clients (client_code, full_name, mobile, email, registration_date, assigned_employee_id, client_status, investment_objectives, notes)
           VALUES (?, ?, ?, ?, ?, ?, 'Active', ?, ?)`
        )
        .run(
          clientCode,
          lead.name,
          mobile,
          lead.email,
          todayIST(),
          assignedEmp,
          lead.goal || null,
          lead.notes || `Converted from ${lead.lead_source} lead`
        );
      newClientId = cliIns.lastInsertRowid;

      db.prepare("UPDATE leads SET lead_status = 'Converted', converted_client_id = ?, updated_at = datetime('now') WHERE id = ?").run(
        newClientId,
        lead.id
      );
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    logAudit(db, req.user, 'LEAD_CONVERTED', 'lead', lead.id, `Converted lead ${lead.name} to client ${clientCode}`, { client_id: newClientId }, req.clientIp);
    return res.status(201).json({ client_id: newClientId, client_code: clientCode });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
