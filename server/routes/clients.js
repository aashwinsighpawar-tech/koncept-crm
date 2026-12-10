const express = require('express');
const { getDb } = require('../db');
const { requireAuth, requireRole, hasClientAccess } = require('../middleware/auth');
const { encryptText, decryptText, hmacIndex, maskPan } = require('../utils/crypto');
const { logAudit } = require('../services/auditService');
const { notifyRuleRecipients } = require('../services/notificationService');
const { getPortfolioOverview } = require('../services/portfolioService');
const { getClientMasterAudit, getClient360Data } = require('../services/crmAnalyticsService');
const { z, panRegex, isoDateRegex, parseBody } = require('../utils/validation');

const router = express.Router();

function formatClientRow(row, { includeFullPan = false } = {}) {
  const { pan_encrypted, pan_hash, ...rest } = row;
  return {
    ...rest,
    pan_number: includeFullPan && pan_encrypted ? decryptText(pan_encrypted) : row.pan_masked || null
  };
}

router.get('/audit', requireRole('admin'), (_req, res) => {
  const db = getDb();
  return res.json(getClientMasterAudit(db));
});

router.get('/', requireAuth, (req, res) => {
  const db = getDb();
  const {
    search = '',
    status = '',
    masterStatus = '',
    familyTag = '',
    orphan = '',
    kycStatus = '',
    riskProfile = '',
    employeeId = '',
    contacted = '',
    sortBy = 'created_at',
    sortDir = 'desc',
    page = '1',
    limit = '50'
  } = req.query;

  const where = ['c.is_deleted = 0'];
  const params = [];

  if (req.user.role !== 'admin') {
    if (!req.user.employeeId) return res.json({ clients: [], total: 0 });
    where.push('c.assigned_employee_id = ?');
    params.push(req.user.employeeId);
  } else if (employeeId) {
    if (employeeId === 'unassigned') {
      where.push('c.assigned_employee_id IS NULL');
    } else {
      where.push('c.assigned_employee_id = ?');
      params.push(Number(employeeId));
    }
  }

  if (search) {
    const q = `%${String(search).trim()}%`;
    where.push('(c.full_name LIKE ? OR c.mobile LIKE ? OR c.email LIKE ? OR c.client_code LIKE ? OR c.pan_masked LIKE ? OR COALESCE(c.family_tag, \'\') LIKE ?)');
    params.push(q, q, q, q, q, q);
  }
  if (status) {
    where.push('c.client_status = ?');
    params.push(status);
  }
  if (masterStatus) {
    where.push('c.master_status = ?');
    params.push(masterStatus);
  }
  if (familyTag) {
    where.push('c.family_tag LIKE ?');
    params.push(`%${String(familyTag).trim()}%`);
  }
  if (orphan === '1') {
    where.push("c.assigned_employee_id IS NULL AND (c.primary_rep_label IS NULL OR c.primary_rep_label IN ('Direct', 'Walk-in', 'Unknown'))");
  }
  if (kycStatus) {
    where.push('c.kyc_status = ?');
    params.push(kycStatus);
  }
  if (riskProfile) {
    where.push('c.risk_profile = ?');
    params.push(riskProfile);
  }
  if (contacted === 'yes') {
    where.push('c.last_contacted_at IS NOT NULL');
  } else if (contacted === 'no') {
    where.push('c.last_contacted_at IS NULL');
  }

  const sortColumns = {
    full_name: 'c.full_name',
    client_code: 'c.client_code',
    registration_date: 'c.registration_date',
    created_at: 'c.created_at',
    last_contacted_at: 'c.last_contacted_at',
    monthly_sip: 'monthly_sip_amount',
    historical_sip: 'c.historical_sip_amount',
    invested: 'total_invested_amount'
  };
  const orderCol = sortColumns[sortBy] || 'c.created_at';
  const dir = String(sortDir).toLowerCase() === 'asc' ? 'ASC' : 'DESC';

  const pageNum = Math.max(1, Number(page) || 1);
  const pageSize = Math.min(200, Math.max(1, Number(limit) || 50));
  const offset = (pageNum - 1) * pageSize;

  const whereSql = where.join(' AND ');
  const totalRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM clients c WHERE ${whereSql}`)
    .get(...params);

  const rows = db
    .prepare(
      `SELECT c.*,
              e.full_name AS assigned_employee_name,
              e.employee_code AS assigned_employee_code,
              (SELECT COUNT(*) FROM applications a WHERE a.client_id = c.id) AS app_count,
              (SELECT COUNT(*) FROM sips s WHERE s.client_id = c.id AND s.sip_status IN ('Active', 'Ending Soon')) AS active_sip_count,
              (SELECT COALESCE(SUM(s.sip_amount), 0) FROM sips s WHERE s.client_id = c.id AND s.sip_status IN ('Active', 'Ending Soon')) AS monthly_sip_amount,
              (SELECT SUM(f.invested_amount) FROM folios f WHERE f.client_id = c.id) AS total_invested_amount,
              (SELECT SUM(f.current_value) FROM folios f WHERE f.client_id = c.id) AS current_portfolio_value
       FROM clients c
       LEFT JOIN employees e ON e.id = c.assigned_employee_id
       WHERE ${whereSql}
       ORDER BY ${orderCol} ${dir}
       LIMIT ? OFFSET ?`
    )
    .all(...params, pageSize, offset);

  return res.json({
    clients: rows.map((r) => formatClientRow(r, { includeFullPan: false })),
    total: totalRow.cnt,
    page: pageNum,
    limit: pageSize
  });
});

router.get('/:id/360', requireAuth, (req, res) => {
  const db = getDb();
  const access = hasClientAccess(db, req.user, req.params.id);
  if (!access.ok) {
    return res.status(access.reason === 'not_found' ? 404 : 403).json({
      error: access.reason === 'not_found' ? 'Client not found' : 'Access denied to this client'
    });
  }
  const data = getClient360Data(db, access.client.id, { includeFullPan: req.user.role === 'admin' });
  return res.json(data);
});

router.get('/:id', requireAuth, (req, res) => {
  const db = getDb();
  const access = hasClientAccess(db, req.user, req.params.id);
  if (!access.ok) {
    return res.status(access.reason === 'not_found' ? 404 : 403).json({
      error: access.reason === 'not_found' ? 'Client not found' : 'Access denied to this client'
    });
  }

  const clientRow = db
    .prepare(
      `SELECT c.*, e.full_name AS assigned_employee_name, e.employee_code AS assigned_employee_code, e.email AS assigned_employee_email
       FROM clients c
       LEFT JOIN employees e ON e.id = c.assigned_employee_id
       WHERE c.id = ?`
    )
    .get(access.client.id);

  const sips = db
    .prepare(
      `SELECT s.*, m.amc_name, m.category, e.full_name AS employee_name
       FROM sips s
       JOIN mutual_fund_schemes m ON m.id = s.scheme_id
       LEFT JOIN employees e ON e.id = s.assigned_employee_id
       WHERE s.client_id = ?
       ORDER BY s.sip_end_date ASC`
    )
    .all(access.client.id);

  const followUps = db
    .prepare(
      `SELECT f.*, e.full_name AS employee_name
       FROM follow_ups f
       LEFT JOIN employees e ON e.id = f.assigned_employee_id
       WHERE f.client_id = ?
       ORDER BY f.follow_up_date DESC, f.created_at DESC`
    )
    .all(access.client.id);

  const tasks = db
    .prepare(
      `SELECT t.*, e.full_name AS employee_name
       FROM tasks t
       LEFT JOIN employees e ON e.id = t.assigned_employee_id
       WHERE t.client_id = ?
       ORDER BY CASE WHEN t.status IN ('Pending', 'In Progress') THEN 0 ELSE 1 END, t.due_date ASC`
    )
    .all(access.client.id);

  const communications = db
    .prepare(
      `SELECT cl.*, e.full_name AS employee_name
       FROM communication_logs cl
       LEFT JOIN employees e ON e.id = cl.employee_id
       WHERE cl.client_id = ?
       ORDER BY cl.occurred_at DESC`
    )
    .all(access.client.id);

  const documents = db
    .prepare(
      `SELECT d.id, d.client_id, d.doc_type, d.original_filename, d.mime_type, d.file_size, d.access_level, d.created_at,
              u.email AS uploaded_by_email
       FROM documents d
       LEFT JOIN users u ON u.id = d.uploaded_by_user_id
       WHERE d.client_id = ? ${req.user.role === 'admin' ? '' : "AND d.access_level = 'assigned_staff'"}
       ORDER BY d.created_at DESC`
    )
    .all(access.client.id);

  const familyLinks = db
    .prepare(
      `SELECT fm.id, fm.family_group_id, fg.family_name, fm.relationship,
              c2.id AS member_client_id, c2.client_code AS member_client_code, c2.full_name AS member_name, fm2.relationship AS member_relationship
       FROM family_members fm
       JOIN family_groups fg ON fg.id = fm.family_group_id
       JOIN family_members fm2 ON fm2.family_group_id = fg.id
       JOIN clients c2 ON c2.id = fm2.client_id AND c2.is_deleted = 0
       WHERE fm.client_id = ?`
    )
    .all(access.client.id);

  const portfolio = getPortfolioOverview(db, { clientId: access.client.id });

  const activeSips = sips.filter((s) => s.sip_status === 'Active' || s.sip_status === 'Ending Soon');
  const activeSipCount = activeSips.length;
  const totalMonthlySipAmount = activeSips.reduce((sum, s) => sum + Number(s.sip_amount || 0), 0);

  logAudit(db, req.user, 'CLIENT_VIEWED', 'client', access.client.id, `Viewed profile of ${clientRow.full_name}`, null, req.clientIp);

  return res.json({
    client: formatClientRow(clientRow, { includeFullPan: req.user.role === 'admin' }),
    investmentSummary: {
      activeSipCount,
      totalMonthlySipAmount,
      totalInvestedAmount: portfolio.totalInvestedAmount,
      currentPortfolioValue: portfolio.currentPortfolioValue,
      absoluteReturns: portfolio.absoluteReturns,
      xirr: portfolio.xirr
    },
    portfolio,
    sips,
    followUps,
    tasks,
    communications,
    documents,
    familyLinks
  });
});

const createClientSchema = z.object({
  full_name: z.string().min(2).max(120),
  mobile: z.string().max(20).optional().nullable().or(z.literal('')),
  email: z.string().email().optional().nullable().or(z.literal('')),
  residential_address: z.string().max(400).optional().nullable(),
  date_of_birth: z.string().regex(isoDateRegex).optional().nullable().or(z.literal('')),
  pan_number: z.string().transform((v) => v.trim().toUpperCase()).refine((v) => !v || panRegex.test(v), 'Invalid PAN format (e.g. ABCDE1234F)').optional().nullable(),
  family_tag: z.string().max(120).optional().nullable(),
  primary_rep_label: z.string().max(60).optional().nullable(),
  master_status: z.enum(['Active', 'Dormant', 'Exited', 'Prospect']).optional(),
  historical_sip_amount: z.number().nonnegative().optional().nullable(),
  kyc_status: z.enum(['Verified', 'Pending', 'Under Review', 'Rejected', 'Not Started']).default('Pending'),
  registration_date: z.string().regex(isoDateRegex).optional().nullable(),
  assigned_employee_id: z.number().int().positive().optional().nullable(),
  client_status: z.enum(['Active', 'Inactive', 'Prospect', 'Dormant', 'Requires Attention']).default('Active'),
  investment_objectives: z.string().max(400).optional().nullable(),
  risk_profile: z.enum(['Conservative', 'Moderately Conservative', 'Moderate', 'Moderately Aggressive', 'Aggressive']).default('Moderate'),
  consent_whatsapp: z.boolean().default(false),
  consent_email: z.boolean().default(true),
  consent_sms: z.boolean().default(false),
  notes: z.string().max(2000).optional().nullable()
});

router.post('/', requireAuth, (req, res, next) => {
  try {
    const data = parseBody(createClientSchema, req.body);
    const db = getDb();

    const panClean = data.pan_number ? data.pan_number.trim().toUpperCase() : null;
    const panHash = panClean ? hmacIndex(panClean) : null;
    if (panHash) {
      const dup = db.prepare('SELECT id, full_name FROM clients WHERE pan_hash = ? AND is_deleted = 0').get(panHash);
      if (dup) {
        return res.status(409).json({ error: `A client with this PAN already exists (${dup.full_name})` });
      }
    }

    const assignedId =
      req.user.role === 'admin'
        ? (data.assigned_employee_id === undefined ? (data.primary_rep_label === 'Direct' ? null : (req.user.employeeId ?? null)) : data.assigned_employee_id)
        : req.user.employeeId;

    let repLabel = data.primary_rep_label || null;
    if (!repLabel && assignedId) {
      const empRow = db.prepare('SELECT full_name FROM employees WHERE id = ?').get(assignedId);
      repLabel = empRow ? empRow.full_name.split(' ')[0] : 'Direct';
    }
    if (!repLabel) repLabel = 'Direct';

    const masterStatus = data.master_status || (data.client_status === 'Inactive' ? 'Exited' : (['Active', 'Dormant', 'Prospect'].includes(data.client_status) ? data.client_status : 'Active'));

    const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM clients').get();
    const clientCode = `CM_${String(countRow.cnt + 1).padStart(4, '0')}`;

    const resInsert = db
      .prepare(
        `INSERT INTO clients (
          client_code, full_name, mobile, email, residential_address, date_of_birth,
          pan_encrypted, pan_masked, pan_hash, family_tag, primary_rep_label, master_status, historical_sip_amount,
          kyc_status, registration_date,
          assigned_employee_id, client_status, investment_objectives, risk_profile,
          consent_whatsapp, consent_email, consent_sms, consent_updated_at, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?)`
      )
      .run(
        clientCode,
        data.full_name.trim(),
        (data.mobile || '').trim(),
        data.email ? data.email.trim().toLowerCase() : null,
        data.residential_address || null,
        data.date_of_birth || null,
        panClean ? encryptText(panClean) : null,
        panClean ? maskPan(panClean) : null,
        panHash,
        data.family_tag ? data.family_tag.trim() : null,
        repLabel,
        masterStatus,
        data.historical_sip_amount || 0,
        data.kyc_status,
        data.registration_date || new Date().toISOString().slice(0, 10),
        assignedId,
        data.client_status,
        data.investment_objectives || null,
        data.risk_profile,
        data.consent_whatsapp ? 1 : 0,
        data.consent_email ? 1 : 0,
        data.consent_sms ? 1 : 0,
        data.notes || null
      );

    const newId = resInsert.lastInsertRowid;
    const created = db.prepare('SELECT * FROM clients WHERE id = ?').get(newId);

    if (assignedId) {
      notifyRuleRecipients(db, 'client_assigned', {
        employeeId: assignedId,
        includeAdmins: false,
        clientId: newId,
        title: `New Client Assigned: ${created.full_name}`,
        message: `${created.full_name} (${clientCode}) has been added and assigned to you.`,
        dedupeBase: `client_assign:${newId}:${assignedId}`
      });
    }

    logAudit(db, req.user, 'CLIENT_CREATED', 'client', newId, `Created client ${created.full_name} (${clientCode})`, null, req.clientIp);
    return res.status(201).json({ client: formatClientRow(created, { includeFullPan: req.user.role === 'admin' }) });
  } catch (err) {
    return next(err);
  }
});

const updateClientSchema = z.object({
  full_name: z.string().min(2).max(120).optional(),
  mobile: z.string().max(20).optional().nullable(),
  email: z.string().email().optional().nullable().or(z.literal('')),
  residential_address: z.string().max(400).optional().nullable(),
  date_of_birth: z.string().regex(isoDateRegex).optional().nullable().or(z.literal('')),
  pan_number: z.string().transform((v) => v.trim().toUpperCase()).refine((v) => !v || panRegex.test(v), 'Invalid PAN format').optional().nullable(),
  family_tag: z.string().max(120).optional().nullable(),
  primary_rep_label: z.string().max(60).optional().nullable(),
  master_status: z.enum(['Active', 'Dormant', 'Exited', 'Prospect']).optional(),
  historical_sip_amount: z.number().nonnegative().optional().nullable(),
  kyc_status: z.enum(['Verified', 'Pending', 'Under Review', 'Rejected', 'Not Started']).optional(),
  client_status: z.enum(['Active', 'Inactive', 'Prospect', 'Dormant', 'Requires Attention']).optional(),
  investment_objectives: z.string().max(400).optional().nullable(),
  risk_profile: z.enum(['Conservative', 'Moderately Conservative', 'Moderate', 'Moderately Aggressive', 'Aggressive']).optional(),
  consent_whatsapp: z.boolean().optional(),
  consent_email: z.boolean().optional(),
  consent_sms: z.boolean().optional(),
  notes: z.string().max(2000).optional().nullable(),
  assigned_employee_id: z.number().int().positive().optional().nullable()
});

router.patch('/:id', requireAuth, (req, res, next) => {
  try {
    const db = getDb();
    const access = hasClientAccess(db, req.user, req.params.id);
    if (!access.ok) {
      return res.status(access.reason === 'not_found' ? 404 : 403).json({
        error: access.reason === 'not_found' ? 'Client not found' : 'Access denied'
      });
    }

    const data = parseBody(updateClientSchema, req.body);
    if (req.user.role !== 'admin' && data.assigned_employee_id !== undefined) {
      return res.status(403).json({ error: 'Only Admin can assign or reassign clients' });
    }
    if (req.user.role !== 'admin' && data.pan_number !== undefined) {
      return res.status(403).json({ error: 'Only Admin can modify PAN details' });
    }

    let panEncrypted = undefined;
    let panMasked = undefined;
    let panHash = undefined;
    if (data.pan_number) {
      const clean = data.pan_number.trim().toUpperCase();
      panHash = hmacIndex(clean);
      const dup = db
        .prepare('SELECT id FROM clients WHERE pan_hash = ? AND id != ? AND is_deleted = 0')
        .get(panHash, access.client.id);
      if (dup) return res.status(409).json({ error: 'PAN already assigned to another client' });
      panEncrypted = encryptText(clean);
      panMasked = maskPan(clean);
    }

    const existing = db.prepare('SELECT * FROM clients WHERE id = ?').get(access.client.id);
    const consentChanged =
      data.consent_whatsapp !== undefined || data.consent_email !== undefined || data.consent_sms !== undefined;

    db.prepare(
      `UPDATE clients SET
        full_name = ?,
        mobile = ?,
        email = ?,
        residential_address = ?,
        date_of_birth = ?,
        pan_encrypted = ?,
        pan_masked = ?,
        pan_hash = ?,
        family_tag = ?,
        primary_rep_label = ?,
        master_status = ?,
        historical_sip_amount = ?,
        kyc_status = ?,
        client_status = ?,
        investment_objectives = ?,
        risk_profile = ?,
        consent_whatsapp = ?,
        consent_email = ?,
        consent_sms = ?,
        consent_updated_at = CASE WHEN ? = 1 THEN datetime('now') ELSE consent_updated_at END,
        notes = ?,
        assigned_employee_id = ?,
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      data.full_name ?? existing.full_name,
      data.mobile ?? existing.mobile,
      data.email === undefined ? existing.email : (data.email || null),
      data.residential_address === undefined ? existing.residential_address : data.residential_address,
      data.date_of_birth === undefined ? existing.date_of_birth : (data.date_of_birth || null),
      panEncrypted !== undefined ? panEncrypted : existing.pan_encrypted,
      panMasked !== undefined ? panMasked : existing.pan_masked,
      panHash !== undefined ? panHash : existing.pan_hash,
      data.family_tag === undefined ? existing.family_tag : (data.family_tag || null),
      data.primary_rep_label === undefined ? existing.primary_rep_label : (data.primary_rep_label || 'Direct'),
      data.master_status ?? existing.master_status,
      data.historical_sip_amount === undefined ? existing.historical_sip_amount : data.historical_sip_amount,
      data.kyc_status ?? existing.kyc_status,
      data.client_status ?? existing.client_status,
      data.investment_objectives === undefined ? existing.investment_objectives : data.investment_objectives,
      data.risk_profile ?? existing.risk_profile,
      data.consent_whatsapp !== undefined ? (data.consent_whatsapp ? 1 : 0) : existing.consent_whatsapp,
      data.consent_email !== undefined ? (data.consent_email ? 1 : 0) : existing.consent_email,
      data.consent_sms !== undefined ? (data.consent_sms ? 1 : 0) : existing.consent_sms,
      consentChanged ? 1 : 0,
      data.notes === undefined ? existing.notes : data.notes,
      data.assigned_employee_id !== undefined ? data.assigned_employee_id : existing.assigned_employee_id,
      existing.id
    );

    const updated = db.prepare('SELECT * FROM clients WHERE id = ?').get(existing.id);
    logAudit(db, req.user, 'CLIENT_UPDATED', 'client', existing.id, `Updated client ${updated.full_name}`, { fields: Object.keys(data) }, req.clientIp);
    return res.json({ client: formatClientRow(updated, { includeFullPan: req.user.role === 'admin' }) });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/assign', requireRole('admin'), (req, res, next) => {
  try {
    const schema = z.object({ assigned_employee_id: z.number().int().positive().nullable() });
    const { assigned_employee_id } = parseBody(schema, req.body);
    const db = getDb();
    const client = db.prepare('SELECT * FROM clients WHERE id = ? AND is_deleted = 0').get(Number(req.params.id));
    if (!client) return res.status(404).json({ error: 'Client not found' });

    if (assigned_employee_id) {
      const emp = db.prepare("SELECT id, full_name FROM employees WHERE id = ? AND status = 'active'").get(assigned_employee_id);
      if (!emp) return res.status(404).json({ error: 'Active employee not found' });
    }

    db.prepare("UPDATE clients SET assigned_employee_id = ?, updated_at = datetime('now') WHERE id = ?").run(
      assigned_employee_id,
      client.id
    );

    if (assigned_employee_id) {
      notifyRuleRecipients(db, 'client_assigned', {
        employeeId: assigned_employee_id,
        includeAdmins: false,
        clientId: client.id,
        title: `Client Assigned: ${client.full_name}`,
        message: `${client.full_name} (${client.client_code}) has been assigned to you.`,
        dedupeBase: `client_assign:${client.id}:${assigned_employee_id}:${Date.now()}`
      });
    }

    logAudit(db, req.user, 'CLIENT_REASSIGNED', 'client', client.id, `Reassigned client ${client.full_name} to employee ${assigned_employee_id}`, { from: client.assigned_employee_id, to: assigned_employee_id }, req.clientIp);
    return res.json({ ok: true, assigned_employee_id });
  } catch (err) {
    return next(err);
  }
});

router.delete('/:id', requireRole('admin'), (req, res) => {
  const db = getDb();
  const client = db.prepare('SELECT id, full_name FROM clients WHERE id = ? AND is_deleted = 0').get(Number(req.params.id));
  if (!client) return res.status(404).json({ error: 'Client not found' });

  const retentionSetting = db.prepare("SELECT value_json FROM crm_settings WHERE key = 'data_retention'").get();
  const years = retentionSetting ? JSON.parse(retentionSetting.value_json).clientRetentionYears || 8 : 8;
  const retentionDate = new Date();
  retentionDate.setFullYear(retentionDate.getFullYear() + years);

  db.prepare(
    `UPDATE clients SET is_deleted = 1, deleted_at = datetime('now'), data_retention_until = ?, updated_at = datetime('now') WHERE id = ?`
  ).run(retentionDate.toISOString().slice(0, 10), client.id);

  logAudit(db, req.user, 'CLIENT_ARCHIVED', 'client', client.id, `Soft-deleted client ${client.full_name} with retention until ${retentionDate.toISOString().slice(0, 10)}`, null, req.clientIp);
  return res.json({ ok: true });
});

// Family grouping
router.post('/:id/family', requireAuth, (req, res, next) => {
  try {
    const schema = z.object({
      family_group_id: z.number().int().positive().optional(),
      family_name: z.string().min(2).max(100).optional(),
      member_client_id: z.number().int().positive().optional(),
      relationship: z.enum(['Self', 'Spouse', 'Child', 'Parent', 'Sibling', 'HUF', 'Other'])
    });
    const data = parseBody(schema, req.body);
    const db = getDb();
    const access = hasClientAccess(db, req.user, req.params.id);
    if (!access.ok) return res.status(403).json({ error: 'Access denied' });

    let groupId = data.family_group_id;
    if (!groupId) {
      const client = db.prepare('SELECT full_name FROM clients WHERE id = ?').get(access.client.id);
      const grp = db
        .prepare('INSERT INTO family_groups (family_name, head_client_id) VALUES (?, ?)')
        .run(data.family_name || `${client.full_name} Family`, access.client.id);
      groupId = grp.lastInsertRowid;
      db.prepare('INSERT OR IGNORE INTO family_members (family_group_id, client_id, relationship) VALUES (?, ?, ?)').run(
        groupId,
        access.client.id,
        'Self'
      );
    }

    const targetClientId = data.member_client_id || access.client.id;
    db.prepare('INSERT OR REPLACE INTO family_members (family_group_id, client_id, relationship) VALUES (?, ?, ?)').run(
      groupId,
      targetClientId,
      data.relationship
    );

    logAudit(db, req.user, 'FAMILY_LINK_UPDATED', 'client', access.client.id, `Linked client ${targetClientId} to family group ${groupId} as ${data.relationship}`, null, req.clientIp);
    return res.status(201).json({ family_group_id: groupId });
  } catch (err) {
    return next(err);
  }
});

// Communication / Meeting Logs
router.post('/:id/communications', requireAuth, (req, res, next) => {
  try {
    const schema = z.object({
      channel: z.enum(['Phone', 'Email', 'WhatsApp', 'In-Person Meeting', 'Video Call', 'In-App']),
      direction: z.enum(['Outbound', 'Inbound']).default('Outbound'),
      subject: z.string().min(2).max(160),
      summary: z.string().max(2000).optional().nullable(),
      meeting_location: z.string().max(160).optional().nullable(),
      occurred_at: z.string().optional().nullable()
    });
    const data = parseBody(schema, req.body);
    const db = getDb();
    const access = hasClientAccess(db, req.user, req.params.id);
    if (!access.ok) return res.status(403).json({ error: 'Access denied' });

    const client = db.prepare('SELECT * FROM clients WHERE id = ?').get(access.client.id);
    const consentOk =
      data.channel === 'WhatsApp'
        ? Boolean(client.consent_whatsapp)
        : data.channel === 'Email'
          ? Boolean(client.consent_email)
          : true;

    const occurredAt = data.occurred_at || new Date().toISOString().replace('T', ' ').slice(0, 19);
    const resIns = db
      .prepare(
        `INSERT INTO communication_logs (client_id, employee_id, channel, direction, subject, summary, meeting_location, consent_verified, delivery_status, occurred_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        client.id,
        req.user.employeeId,
        data.channel,
        data.direction,
        data.subject,
        data.summary || null,
        data.meeting_location || null,
        consentOk ? 1 : 0,
        consentOk ? 'Logged' : 'Opted Out',
        occurredAt
      );

    db.prepare("UPDATE clients SET last_contacted_at = ?, updated_at = datetime('now') WHERE id = ?").run(
      occurredAt.slice(0, 10),
      client.id
    );

    logAudit(db, req.user, 'COMMUNICATION_LOGGED', 'client', client.id, `Logged ${data.channel} communication: ${data.subject}`, null, req.clientIp);
    const created = db.prepare('SELECT * FROM communication_logs WHERE id = ?').get(resIns.lastInsertRowid);
    return res.status(201).json({ communication: created });
  } catch (err) {
    return next(err);
  }
});

// Folios & Verified Portfolio Transactions
router.get('/:id/portfolio', requireAuth, (req, res) => {
  const db = getDb();
  const access = hasClientAccess(db, req.user, req.params.id);
  if (!access.ok) return res.status(403).json({ error: 'Access denied' });
  const portfolio = getPortfolioOverview(db, { clientId: access.client.id });
  return res.json(portfolio);
});

router.post('/:id/folios', requireRole('admin'), (req, res, next) => {
  try {
    const schema = z.object({
      scheme_id: z.number().int().positive(),
      folio_number: z.string().min(3).max(60),
      holding_mode: z.enum(['Single', 'Joint', 'Anyone or Survivor']).default('Single'),
      units: z.number().nonnegative().optional().nullable(),
      invested_amount: z.number().nonnegative().optional().nullable(),
      current_value: z.number().nonnegative().optional().nullable(),
      valuation_date: z.string().regex(isoDateRegex).optional().nullable(),
      valuation_source: z.string().max(100).optional().nullable()
    });
    const data = parseBody(schema, req.body);
    const db = getDb();
    const client = db.prepare('SELECT id FROM clients WHERE id = ? AND is_deleted = 0').get(Number(req.params.id));
    if (!client) return res.status(404).json({ error: 'Client not found' });

    const ins = db
      .prepare(
        `INSERT INTO folios (client_id, scheme_id, folio_number, holding_mode, units, invested_amount, current_value, valuation_date, valuation_source)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        client.id,
        data.scheme_id,
        data.folio_number.trim(),
        data.holding_mode,
        data.units ?? null,
        data.invested_amount ?? null,
        data.current_value ?? null,
        data.valuation_date ?? null,
        data.valuation_source ?? 'Manual/CAS Verified'
      );

    logAudit(db, req.user, 'FOLIO_ADDED', 'folio', ins.lastInsertRowid, `Added folio ${data.folio_number} for client ${client.id}`, null, req.clientIp);
    const folio = db.prepare('SELECT * FROM folios WHERE id = ?').get(ins.lastInsertRowid);
    return res.status(201).json({ folio });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/transactions', requireRole('admin'), (req, res, next) => {
  try {
    const schema = z.object({
      folio_id: z.number().int().positive(),
      tx_type: z.enum(['SIP', 'Lumpsum', 'Additional Purchase', 'Switch In', 'Switch Out', 'Redemption', 'Dividend Payout']),
      tx_date: z.string().regex(isoDateRegex),
      amount: z.number().positive(),
      units: z.number().optional().nullable(),
      nav: z.number().positive().optional().nullable(),
      source: z.string().max(80).default('Verified CAS / RTA Feed')
    });
    const data = parseBody(schema, req.body);
    const db = getDb();
    const folio = db.prepare('SELECT * FROM folios WHERE id = ? AND client_id = ?').get(data.folio_id, Number(req.params.id));
    if (!folio) return res.status(404).json({ error: 'Folio not found for this client' });

    const ins = db
      .prepare(
        `INSERT INTO portfolio_transactions (folio_id, client_id, tx_type, tx_date, amount, units, nav, source)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(folio.id, folio.client_id, data.tx_type, data.tx_date, data.amount, data.units ?? null, data.nav ?? null, data.source);

    logAudit(db, req.user, 'PORTFOLIO_TX_ADDED', 'portfolio_transaction', ins.lastInsertRowid, `Recorded ${data.tx_type} of ₹${data.amount} on ${data.tx_date}`, null, req.clientIp);
    return res.status(201).json({ id: ins.lastInsertRowid });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
