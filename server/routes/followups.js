const express = require('express');
const { getDb } = require('../db');
const { requireAuth, hasClientAccess } = require('../middleware/auth');
const { todayIST } = require('../utils/dates');
const { syncSipAndFollowupStatuses } = require('../services/sipMonitorService');
const { logAudit } = require('../services/auditService');
const { z, isoDateRegex, parseBody } = require('../utils/validation');

const router = express.Router();

router.get('/', requireAuth, (req, res) => {
  const db = getDb();
  syncSipAndFollowupStatuses(db);
  const refDate = todayIST();
  const { status = '', filter = '', employeeId = '', clientId = '', dateFrom = '', dateTo = '' } = req.query;

  const where = ['c.is_deleted = 0'];
  const params = [];

  if (req.user.role !== 'admin') {
    if (!req.user.employeeId) return res.json({ followUps: [], notContactedClients: [] });
    where.push('f.assigned_employee_id = ?');
    params.push(req.user.employeeId);
  } else if (employeeId) {
    where.push('f.assigned_employee_id = ?');
    params.push(Number(employeeId));
  }

  if (clientId) {
    where.push('f.client_id = ?');
    params.push(Number(clientId));
  }
  if (status) {
    where.push('f.status = ?');
    params.push(status);
  }
  if (filter === 'today') {
    where.push("f.follow_up_date = ? AND f.status != 'Completed'");
    params.push(refDate);
  } else if (filter === 'overdue') {
    where.push("f.status = 'Overdue'");
  } else if (filter === 'pending') {
    where.push("f.status IN ('Pending', 'Scheduled', 'Overdue', 'Not Contacted')");
  }
  if (dateFrom) {
    where.push('f.follow_up_date >= ?');
    params.push(dateFrom);
  }
  if (dateTo) {
    where.push('f.follow_up_date <= ?');
    params.push(dateTo);
  }

  const followUps = db
    .prepare(
      `SELECT f.*, c.full_name AS client_name, c.mobile AS client_mobile, c.client_code,
              e.full_name AS employee_name
       FROM follow_ups f
       JOIN clients c ON c.id = f.client_id
       LEFT JOIN employees e ON e.id = f.assigned_employee_id
       WHERE ${where.join(' AND ')}
       ORDER BY CASE WHEN f.status = 'Overdue' THEN 0 WHEN f.status = 'Completed' THEN 2 ELSE 1 END, f.follow_up_date ASC`
    )
    .all(...params);

  const notContactedWhere = ['c.is_deleted = 0', 'c.last_contacted_at IS NULL'];
  const ncParams = [];
  if (req.user.role !== 'admin') {
    notContactedWhere.push('c.assigned_employee_id = ?');
    ncParams.push(req.user.employeeId);
  } else if (employeeId) {
    notContactedWhere.push('c.assigned_employee_id = ?');
    ncParams.push(Number(employeeId));
  }

  const notContactedClients = db
    .prepare(
      `SELECT c.id, c.client_code, c.full_name, c.mobile, c.registration_date, e.full_name AS employee_name
       FROM clients c LEFT JOIN employees e ON e.id = c.assigned_employee_id
       WHERE ${notContactedWhere.join(' AND ')}
       ORDER BY c.registration_date ASC`
    )
    .all(...ncParams);

  return res.json({ followUps, notContactedClients, refDate });
});

const createFollowUpSchema = z.object({
  client_id: z.number().int().positive(),
  assigned_employee_id: z.number().int().positive().optional().nullable(),
  follow_up_date: z.string().regex(isoDateRegex),
  purpose: z.string().min(2).max(250),
  status: z.enum(['Pending', 'Completed', 'Overdue', 'Scheduled', 'Not Contacted']).default('Scheduled'),
  notes: z.string().max(2000).optional().nullable()
});

router.post('/', requireAuth, (req, res, next) => {
  try {
    const data = parseBody(createFollowUpSchema, req.body);
    const db = getDb();
    const access = hasClientAccess(db, req.user, data.client_id);
    if (!access.ok) {
      return res.status(access.reason === 'not_found' ? 404 : 403).json({ error: 'Cannot create follow-up for this client' });
    }

    const assignedEmp =
      req.user.role === 'admin'
        ? data.assigned_employee_id ?? access.client.assigned_employee_id ?? req.user.employeeId
        : req.user.employeeId;

    const client = db.prepare('SELECT last_contacted_at FROM clients WHERE id = ?').get(access.client.id);

    const ins = db
      .prepare(
        `INSERT INTO follow_ups (client_id, assigned_employee_id, created_by_user_id, follow_up_date, purpose, status, last_contacted_date, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        access.client.id,
        assignedEmp,
        req.user.id,
        data.follow_up_date,
        data.purpose.trim(),
        data.status,
        client?.last_contacted_at || null,
        data.notes || null
      );

    syncSipAndFollowupStatuses(db);
    const created = db.prepare('SELECT * FROM follow_ups WHERE id = ?').get(ins.lastInsertRowid);
    logAudit(db, req.user, 'FOLLOWUP_CREATED', 'follow_up', created.id, `Scheduled follow-up for client ${access.client.id} on ${data.follow_up_date}`, null, req.clientIp);
    return res.status(201).json({ followUp: created });
  } catch (err) {
    return next(err);
  }
});

const updateFollowUpSchema = z.object({
  follow_up_date: z.string().regex(isoDateRegex).optional(),
  purpose: z.string().min(2).max(250).optional(),
  status: z.enum(['Pending', 'Completed', 'Overdue', 'Scheduled', 'Not Contacted']).optional(),
  next_follow_up_date: z.string().regex(isoDateRegex).optional().nullable().or(z.literal('')),
  notes: z.string().max(2000).optional().nullable(),
  contact_outcome: z.string().max(500).optional().nullable(),
  assigned_employee_id: z.number().int().positive().optional().nullable(),
  schedule_next: z.boolean().optional()
});

router.patch('/:id', requireAuth, (req, res, next) => {
  try {
    const data = parseBody(updateFollowUpSchema, req.body);
    const db = getDb();
    const existing = db.prepare('SELECT * FROM follow_ups WHERE id = ?').get(Number(req.params.id));
    if (!existing) return res.status(404).json({ error: 'Follow-up not found' });

    if (req.user.role !== 'admin' && existing.assigned_employee_id !== req.user.employeeId) {
      return res.status(403).json({ error: 'Access denied to this follow-up' });
    }
    if (req.user.role !== 'admin' && data.assigned_employee_id !== undefined && data.assigned_employee_id !== existing.assigned_employee_id) {
      return res.status(403).json({ error: 'Only Admin can reassign follow-ups' });
    }

    const today = todayIST();
    const nextStatus = data.status ?? existing.status;
    const isCompleting = nextStatus === 'Completed' && existing.status !== 'Completed';
    const nextDate = data.next_follow_up_date === '' ? null : (data.next_follow_up_date ?? existing.next_follow_up_date);

    db.exec('BEGIN;');
    try {
      db.prepare(
        `UPDATE follow_ups SET
          follow_up_date = ?,
          purpose = ?,
          status = ?,
          last_contacted_date = CASE WHEN ? = 1 THEN ? ELSE last_contacted_date END,
          next_follow_up_date = ?,
          notes = ?,
          contact_outcome = ?,
          assigned_employee_id = ?,
          completed_at = CASE WHEN ? = 1 THEN datetime('now') ELSE completed_at END,
          updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        data.follow_up_date ?? existing.follow_up_date,
        data.purpose ?? existing.purpose,
        nextStatus,
        isCompleting ? 1 : 0,
        today,
        nextDate,
        data.notes === undefined ? existing.notes : data.notes,
        data.contact_outcome === undefined ? existing.contact_outcome : data.contact_outcome,
        data.assigned_employee_id === undefined ? existing.assigned_employee_id : data.assigned_employee_id,
        isCompleting ? 1 : 0,
        existing.id
      );

      if (isCompleting) {
        db.prepare("UPDATE clients SET last_contacted_at = ?, updated_at = datetime('now') WHERE id = ?").run(
          today,
          existing.client_id
        );
        db.prepare(
          `INSERT INTO communication_logs (client_id, employee_id, channel, direction, subject, summary, occurred_at)
           VALUES (?, ?, 'Phone', 'Outbound', ?, ?, datetime('now'))`
        ).run(
          existing.client_id,
          req.user.employeeId || existing.assigned_employee_id,
          `Follow-up Completed: ${data.purpose || existing.purpose}`,
          data.contact_outcome || data.notes || 'Completed scheduled follow-up'
        );

        if (data.schedule_next && nextDate) {
          db.prepare(
            `INSERT INTO follow_ups (client_id, assigned_employee_id, created_by_user_id, follow_up_date, purpose, status, last_contacted_date, notes)
             VALUES (?, ?, ?, ?, ?, 'Scheduled', ?, ?)`
          ).run(
            existing.client_id,
            existing.assigned_employee_id,
            req.user.id,
            nextDate,
            `Follow-up: ${data.purpose || existing.purpose}`,
            today,
            data.notes || null
          );
        }
      }
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    syncSipAndFollowupStatuses(db);
    const updated = db.prepare('SELECT * FROM follow_ups WHERE id = ?').get(existing.id);
    logAudit(db, req.user, 'FOLLOWUP_UPDATED', 'follow_up', existing.id, `Updated follow-up status to ${updated.status}`, null, req.clientIp);
    return res.json({ followUp: updated });
  } catch (err) {
    return next(err);
  }
});

// Tasks & Service Requests
router.get('/tasks', requireAuth, (req, res) => {
  const db = getDb();
  const { status = '', employeeId = '', clientId = '' } = req.query;
  const where = ['1=1'];
  const params = [];

  if (req.user.role !== 'admin') {
    where.push('(t.assigned_employee_id = ? OR EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id AND ta.employee_id = ?))');
    params.push(req.user.employeeId, req.user.employeeId);
  } else if (employeeId) {
    where.push('(t.assigned_employee_id = ? OR EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id AND ta.employee_id = ?))');
    params.push(Number(employeeId), Number(employeeId));
  }
  if (status) {
    where.push('t.status = ?');
    params.push(status);
  }
  if (clientId) {
    where.push('t.client_id = ?');
    params.push(Number(clientId));
  }

  const tasks = db
    .prepare(
      `SELECT t.*, c.full_name AS client_name, e.full_name AS employee_name
       FROM tasks t
       LEFT JOIN clients c ON c.id = t.client_id
       LEFT JOIN employees e ON e.id = t.assigned_employee_id
       WHERE ${where.join(' AND ')}
       ORDER BY CASE WHEN t.status IN ('To Do', 'Pending', 'In Progress', 'Rejected / Rework Required') THEN 0 ELSE 1 END, t.due_date ASC`
    )
    .all(...params);
  return res.json({ tasks });
});

router.post('/tasks', requireAuth, (req, res, next) => {
  try {
    const schema = z.object({
      client_id: z.number().int().positive().optional().nullable(),
      assigned_employee_id: z.number().int().positive().optional().nullable(),
      title: z.string().min(2).max(180),
      description: z.string().max(1500).optional().nullable(),
      task_type: z.enum(['Follow-up', 'Service Request', 'SIP Renewal', 'KYC Update', 'Onboarding', 'Review']).default('Follow-up'),
      priority: z.enum(['Low', 'Medium', 'High', 'Urgent']).default('Medium'),
      due_date: z.string().regex(isoDateRegex).optional().nullable()
    });
    const data = parseBody(schema, req.body);
    const db = getDb();

    if (data.client_id) {
      const access = hasClientAccess(db, req.user, data.client_id);
      if (!access.ok) return res.status(403).json({ error: 'Access denied to client' });
    }

    const assignedEmp = req.user.role === 'admin' ? (data.assigned_employee_id ?? req.user.employeeId) : req.user.employeeId;

    const ins = db
      .prepare(
        `INSERT INTO tasks (client_id, assigned_employee_id, created_by_user_id, assigned_by_user_id, title, description, task_type, priority, status, due_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'To Do', ?)`
      )
      .run(
        data.client_id ?? null,
        assignedEmp,
        req.user.id,
        req.user.id,
        data.title.trim(),
        data.description || null,
        data.task_type,
        data.priority,
        data.due_date || todayIST()
      );
    if (assignedEmp) {
      db.prepare('INSERT OR IGNORE INTO task_assignees (task_id, employee_id) VALUES (?, ?)').run(ins.lastInsertRowid, assignedEmp);
    }

    const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(ins.lastInsertRowid);
    logAudit(db, req.user, 'TASK_CREATED', 'task', task.id, `Created ${task.task_type}: ${task.title}`, null, req.clientIp);
    return res.status(201).json({ task });
  } catch (err) {
    return next(err);
  }
});

router.patch('/tasks/:id', requireAuth, (req, res, next) => {
  try {
    const schema = z.object({
      status: z.enum(['Pending', 'In Progress', 'Completed', 'Cancelled']).optional(),
      priority: z.enum(['Low', 'Medium', 'High', 'Urgent']).optional(),
      due_date: z.string().regex(isoDateRegex).optional().nullable(),
      description: z.string().max(1500).optional().nullable()
    });
    const data = parseBody(schema, req.body);
    const db = getDb();
    const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(Number(req.params.id));
    if (!task) return res.status(404).json({ error: 'Task not found' });
    if (req.user.role !== 'admin' && task.assigned_employee_id !== req.user.employeeId) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const nextStatus = data.status ?? task.status;
    db.prepare(
      `UPDATE tasks SET
        status = ?,
        priority = ?,
        due_date = ?,
        description = ?,
        completed_at = CASE WHEN ? = 'Completed' THEN COALESCE(completed_at, datetime('now')) ELSE completed_at END,
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      nextStatus,
      data.priority ?? task.priority,
      data.due_date === undefined ? task.due_date : data.due_date,
      data.description === undefined ? task.description : data.description,
      nextStatus,
      task.id
    );

    const updated = db.prepare('SELECT * FROM tasks WHERE id = ?').get(task.id);
    logAudit(db, req.user, 'TASK_UPDATED', 'task', task.id, `Updated task "${task.title}" to ${updated.status}`, null, req.clientIp);
    return res.json({ task: updated });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
