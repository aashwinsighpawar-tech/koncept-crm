const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const multer = require('multer');
const config = require('../config');
const { getDb } = require('../db');
const { requireAuth, requireRole, hasClientAccess } = require('../middleware/auth');
const { todayIST } = require('../utils/dates');
const { logAudit } = require('../services/auditService');
const { notifyRuleRecipients } = require('../services/notificationService');
const { z, isoDateRegex, parseBody } = require('../utils/validation');

const router = express.Router();

const PHOTO_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const DOC_EXTS = new Set(['.pdf', '.doc', '.docx', '.xlsx', '.csv', '.txt']);
const ALL_EVIDENCE_EXTS = new Set([...PHOTO_EXTS, ...DOC_EXTS]);

const uploadEvidence = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 10 }
});

function hasTaskAccess(db, user, taskId) {
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(Number(taskId));
  if (!task) return { ok: false, reason: 'not_found', task: null };
  if (user.role === 'admin') return { ok: true, task };
  if (!user.employeeId) return { ok: false, reason: 'forbidden', task };

  if (task.assigned_employee_id === user.employeeId) return { ok: true, task };
  const extra = db
    .prepare('SELECT 1 FROM task_assignees WHERE task_id = ? AND employee_id = ?')
    .get(task.id, user.employeeId);
  if (extra) return { ok: true, task };
  return { ok: false, reason: 'forbidden', task };
}

function getTaskAssignees(db, taskIds) {
  if (!taskIds.length) return new Map();
  const placeholders = taskIds.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT ta.task_id, e.id AS employee_id, e.full_name, e.employee_code, e.designation
       FROM task_assignees ta
       JOIN employees e ON e.id = ta.employee_id
       WHERE ta.task_id IN (${placeholders})
       ORDER BY e.full_name ASC`
    )
    .all(...taskIds);

  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.task_id)) map.set(r.task_id, []);
    map.get(r.task_id).push({
      employee_id: r.employee_id,
      full_name: r.full_name,
      employee_code: r.employee_code,
      designation: r.designation
    });
  }
  return map;
}

function recordTaskHistory(db, user, taskId, eventType, fromStatus, toStatus, details) {
  db.prepare(
    `INSERT INTO task_history (task_id, actor_user_id, actor_email, actor_role, event_type, from_status, to_status, details)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(taskId, user.id, user.email, user.role, eventType, fromStatus || null, toStatus || null, details || null);
}

function isTaskOpenForDeadline(status) {
  return !['Completed', 'Cancelled'].includes(status);
}

router.get('/analytics', requireAuth, (req, res) => {
  const db = getDb();
  const today = todayIST();
  const { employeeId = '', status = '', priority = '', from = '', to = '' } = req.query;

  const isStaff = req.user.role !== 'admin';
  const scopedEmpId = isStaff ? req.user.employeeId : (employeeId ? Number(employeeId) : null);

  const where = ['1=1'];
  const params = [];

  if (scopedEmpId) {
    where.push('(t.assigned_employee_id = ? OR EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id AND ta.employee_id = ?))');
    params.push(scopedEmpId, scopedEmpId);
  }
  if (status) {
    where.push('t.status = ?');
    params.push(status);
  }
  if (priority) {
    where.push('t.priority = ?');
    params.push(priority);
  }
  if (from) {
    where.push('t.assigned_date >= ?');
    params.push(from);
  }
  if (to) {
    where.push('t.assigned_date <= ?');
    params.push(to);
  }

  const tasks = db.prepare(`SELECT * FROM tasks t WHERE ${where.join(' AND ')}`).all(...params);
  const taskIds = tasks.map((t) => t.id);
  const assigneeCounts = new Map();
  if (taskIds.length) {
    const ph = taskIds.map(() => '?').join(',');
    const aRows = db
      .prepare(`SELECT task_id, COUNT(*) AS cnt FROM task_assignees WHERE task_id IN (${ph}) GROUP BY task_id`)
      .all(...taskIds);
    for (const r of aRows) assigneeCounts.set(r.task_id, r.cnt);
  }

  let totalCreated = tasks.length;
  let totalAssigned = 0;
  let pending = 0;
  let inProgress = 0;
  let submittedForReview = 0;
  let completed = 0;
  let overdue = 0;
  let reworkRequired = 0;

  for (const t of tasks) {
    if (t.assigned_employee_id || (assigneeCounts.get(t.id) || 0) > 0) totalAssigned += 1;
    if (t.status === 'To Do' || t.status === 'Pending') pending += 1;
    else if (t.status === 'In Progress') inProgress += 1;
    else if (t.status === 'Submitted for Review') submittedForReview += 1;
    else if (t.status === 'Completed') completed += 1;
    else if (t.status === 'Rejected / Rework Required') reworkRequired += 1;

    if (t.due_date && t.due_date < today && isTaskOpenForDeadline(t.status)) {
      overdue += 1;
    }
  }

  let staffStats = [];
  if (!isStaff) {
    const emps = db
      .prepare(
        `SELECT e.id, e.employee_code, e.full_name, e.designation
         FROM employees e
         JOIN users u ON u.id = e.user_id
         JOIN roles r ON r.id = u.role_id
         WHERE e.status = 'active' AND r.name = 'staff'
         ORDER BY e.full_name ASC`
      )
      .all();
    staffStats = emps.map((emp) => {
      const empWhere = ['(t.assigned_employee_id = ? OR EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id AND ta.employee_id = ?))'];
      const empParams = [emp.id, emp.id];
      if (from) {
        empWhere.push('t.assigned_date >= ?');
        empParams.push(from);
      }
      if (to) {
        empWhere.push('t.assigned_date <= ?');
        empParams.push(to);
      }
      if (priority) {
        empWhere.push('t.priority = ?');
        empParams.push(priority);
      }
      const empTasks = db.prepare(`SELECT status, due_date FROM tasks t WHERE ${empWhere.join(' AND ')}`).all(...empParams);
      const assignedCount = empTasks.length;
      const toDoCount = empTasks.filter((x) => x.status === 'To Do' || x.status === 'Pending').length;
      const inProgressCount = empTasks.filter((x) => x.status === 'In Progress').length;
      const submittedCount = empTasks.filter((x) => x.status === 'Submitted for Review').length;
      const completedCount = empTasks.filter((x) => x.status === 'Completed').length;
      const reworkCount = empTasks.filter((x) => x.status === 'Rejected / Rework Required').length;
      const overdueCount = empTasks.filter((x) => x.due_date && x.due_date < today && isTaskOpenForDeadline(x.status)).length;
      return {
        ...emp,
        assignedCount,
        toDoCount,
        inProgressCount,
        submittedCount,
        completedCount,
        reworkCount,
        overdueCount,
        completionRatePct: assignedCount > 0 ? Math.round((completedCount / assignedCount) * 100) : 0
      };
    });
  }

  return res.json({
    summary: {
      totalCreated,
      totalAssigned,
      pending,
      inProgress,
      submittedForReview,
      completed,
      overdue,
      reworkRequired
    },
    staffStats,
    refDate: today
  });
});

router.get('/', requireAuth, (req, res) => {
  const db = getDb();
  const today = todayIST();
  const { scope = '', status = '', priority = '', employeeId = '', clientId = '', from = '', to = '', search = '' } = req.query;

  const where = ['1=1'];
  const params = [];

  if (req.user.role !== 'admin') {
    if (!req.user.employeeId) return res.json({ tasks: [], refDate: today });
    where.push('(t.assigned_employee_id = ? OR EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id AND ta.employee_id = ?))');
    params.push(req.user.employeeId, req.user.employeeId);
  } else if (employeeId) {
    where.push('(t.assigned_employee_id = ? OR EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id AND ta.employee_id = ?))');
    params.push(Number(employeeId), Number(employeeId));
  }

  if (scope === 'review_queue') {
    where.push("t.status = 'Submitted for Review'");
  } else if (scope === 'completed') {
    where.push("t.status = 'Completed'");
  } else if (scope === 'overdue') {
    where.push("t.due_date IS NOT NULL AND t.due_date < ? AND t.status NOT IN ('Completed', 'Cancelled')");
    params.push(today);
  } else if (scope === 'active') {
    where.push("t.status NOT IN ('Completed', 'Cancelled')");
  }

  if (status) {
    if (status === 'To Do') {
      where.push("t.status IN ('To Do', 'Pending')");
    } else {
      where.push('t.status = ?');
      params.push(status);
    }
  }
  if (priority) {
    where.push('t.priority = ?');
    params.push(priority);
  }
  if (clientId) {
    where.push('t.client_id = ?');
    params.push(Number(clientId));
  }
  if (from) {
    where.push('t.assigned_date >= ?');
    params.push(from);
  }
  if (to) {
    where.push('t.assigned_date <= ?');
    params.push(to);
  }
  if (search) {
    const q = `%${String(search).trim()}%`;
    where.push('(t.title LIKE ? OR t.description LIKE ? OR COALESCE(c.full_name, \'\') LIKE ?)');
    params.push(q, q, q);
  }

  const rows = db
    .prepare(
      `SELECT t.*, c.full_name AS client_name, c.client_code,
              e.full_name AS employee_name,
              cu.email AS created_by_email,
              (SELECT COUNT(*) FROM task_evidence te WHERE te.task_id = t.id) AS evidence_count,
              (SELECT COUNT(*) FROM task_evidence te WHERE te.task_id = t.id AND te.file_kind = 'photo') AS photo_count,
              (SELECT COUNT(*) FROM task_evidence te WHERE te.task_id = t.id AND te.file_kind = 'document') AS doc_count,
              (SELECT COUNT(*) FROM task_comments tc WHERE tc.task_id = t.id) AS comment_count
       FROM tasks t
       LEFT JOIN clients c ON c.id = t.client_id
       LEFT JOIN employees e ON e.id = t.assigned_employee_id
       LEFT JOIN users cu ON cu.id = t.created_by_user_id
       WHERE ${where.join(' AND ')}
       ORDER BY
         CASE t.status
           WHEN 'Submitted for Review' THEN 0
           WHEN 'Rejected / Rework Required' THEN 1
           WHEN 'In Progress' THEN 2
           WHEN 'To Do' THEN 3
           WHEN 'Pending' THEN 3
           ELSE 4
         END,
         t.due_date ASC NULLS LAST,
         t.id DESC`
    )
    .all(...params);

  const assigneeMap = getTaskAssignees(db, rows.map((r) => r.id));
  const tasks = rows.map((r) => ({
    ...r,
    assignees: assigneeMap.get(r.id) || [],
    is_overdue: Boolean(r.due_date && r.due_date < today && isTaskOpenForDeadline(r.status))
  }));

  return res.json({ tasks, refDate: today });
});

router.get('/:id', requireAuth, (req, res) => {
  const db = getDb();
  const access = hasTaskAccess(db, req.user, req.params.id);
  if (!access.ok) {
    return res.status(access.reason === 'not_found' ? 404 : 403).json({
      error: access.reason === 'not_found' ? 'Task not found' : 'You are not authorized to access this task'
    });
  }

  const today = todayIST();
  const task = db
    .prepare(
      `SELECT t.*, c.full_name AS client_name, c.client_code,
              cu.email AS created_by_email,
              au.email AS assigned_by_email,
              su.email AS submitted_by_email,
              ru.email AS reviewed_by_email
       FROM tasks t
       LEFT JOIN clients c ON c.id = t.client_id
       LEFT JOIN users cu ON cu.id = t.created_by_user_id
       LEFT JOIN users au ON au.id = t.assigned_by_user_id
       LEFT JOIN users su ON su.id = t.submitted_by_user_id
       LEFT JOIN users ru ON ru.id = t.reviewed_by_user_id
       WHERE t.id = ?`
    )
    .get(access.task.id);

  const assigneeMap = getTaskAssignees(db, [task.id]);
  const evidence = db
    .prepare(
      `SELECT te.id, te.task_id, te.original_filename, te.mime_type, te.file_size, te.file_kind, te.caption, te.is_locked, te.created_at,
              u.email AS uploaded_by_email
       FROM task_evidence te
       LEFT JOIN users u ON u.id = te.uploaded_by_user_id
       WHERE te.task_id = ?
       ORDER BY te.created_at DESC`
    )
    .all(task.id);

  const comments = db
    .prepare('SELECT * FROM task_comments WHERE task_id = ? ORDER BY created_at ASC, id ASC')
    .all(task.id);

  const history = db
    .prepare('SELECT * FROM task_history WHERE task_id = ? ORDER BY created_at DESC, id DESC')
    .all(task.id);

  return res.json({
    task: {
      ...task,
      assignees: assigneeMap.get(task.id) || [],
      is_overdue: Boolean(task.due_date && task.due_date < today && isTaskOpenForDeadline(task.status))
    },
    evidence,
    comments,
    history
  });
});

const createTaskSchema = z.object({
  title: z.string().min(2).max(180),
  description: z.string().max(3000).optional().nullable(),
  instructions: z.string().max(3000).optional().nullable(),
  task_type: z.enum(['General', 'Follow-up', 'Service Request', 'SIP Renewal', 'KYC Update', 'Onboarding', 'Review', 'Field Visit', 'Compliance']).default('General'),
  priority: z.enum(['Low', 'Medium', 'High', 'Urgent']).default('Medium'),
  assigned_date: z.string().regex(isoDateRegex).optional().nullable(),
  due_date: z.string().regex(isoDateRegex).optional().nullable(),
  client_id: z.number().int().positive().optional().nullable(),
  assigned_employee_id: z.number().int().positive().optional().nullable(),
  assignee_ids: z.array(z.number().int().positive()).optional()
});

router.post('/', requireRole('admin'), (req, res, next) => {
  try {
    const data = parseBody(createTaskSchema, req.body);
    const db = getDb();
    const today = todayIST();

    if (data.client_id) {
      const access = hasClientAccess(db, req.user, data.client_id);
      if (!access.ok) return res.status(404).json({ error: 'Client not found' });
    }

    const assigneeSet = new Set(data.assignee_ids || []);
    if (data.assigned_employee_id) assigneeSet.add(data.assigned_employee_id);
    const assigneeIds = Array.from(assigneeSet);

    if (assigneeIds.length === 0) {
      return res.status(400).json({ error: 'Please assign the task to at least one active staff member' });
    }

    const placeholders = assigneeIds.map(() => '?').join(',');
    const validEmps = db
      .prepare(`SELECT id, full_name FROM employees WHERE id IN (${placeholders}) AND status = 'active'`)
      .all(...assigneeIds);
    if (validEmps.length !== assigneeIds.length) {
      return res.status(400).json({ error: 'One or more selected employees are invalid or inactive' });
    }

    const primaryEmpId = assigneeIds[0];
    const assignedDate = data.assigned_date || today;
    const dueDate = data.due_date || today;

    let taskId;
    db.exec('BEGIN;');
    try {
      const ins = db
        .prepare(
          `INSERT INTO tasks (
            client_id, assigned_employee_id, created_by_user_id, assigned_by_user_id,
            title, description, instructions, task_type, priority, status, assigned_date, due_date
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'To Do', ?, ?)`
        )
        .run(
          data.client_id ?? null,
          primaryEmpId,
          req.user.id,
          req.user.id,
          data.title.trim(),
          data.description || null,
          data.instructions || null,
          data.task_type,
          data.priority,
          assignedDate,
          dueDate
        );
      taskId = ins.lastInsertRowid;

      const insAssignee = db.prepare('INSERT INTO task_assignees (task_id, employee_id) VALUES (?, ?)');
      for (const empId of assigneeIds) {
        insAssignee.run(taskId, empId);
      }

      recordTaskHistory(
        db,
        req.user,
        taskId,
        'TASK_CREATED',
        null,
        'To Do',
        `Created & allotted to ${validEmps.map((e) => e.full_name).join(', ')} (Priority: ${data.priority}, Deadline: ${dueDate})`
      );
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    for (const emp of validEmps) {
      notifyRuleRecipients(db, 'task_assigned', {
        employeeId: emp.id,
        includeAdmins: false,
        clientId: data.client_id || null,
        title: `New Task Assigned: ${data.title.trim()}`,
        message: `Priority: ${data.priority} · Deadline: ${dueDate}. ${data.instructions || data.description || ''}`.trim(),
        dedupeBase: `task_assign:${taskId}:${emp.id}:${assignedDate}`
      });
    }

    logAudit(db, req.user, 'TASK_ALLOTTED', 'task', taskId, `Allotted task "${data.title.trim()}" to ${validEmps.map((e) => e.full_name).join(', ')}`, { assigneeIds, priority: data.priority, dueDate }, req.clientIp);
    const created = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
    const assignees = getTaskAssignees(db, [taskId]).get(taskId) || [];
    return res.status(201).json({ task: { ...created, assignees } });
  } catch (err) {
    return next(err);
  }
});

const adminUpdateTaskSchema = z.object({
  title: z.string().min(2).max(180).optional(),
  description: z.string().max(3000).optional().nullable(),
  instructions: z.string().max(3000).optional().nullable(),
  task_type: z.enum(['General', 'Follow-up', 'Service Request', 'SIP Renewal', 'KYC Update', 'Onboarding', 'Review', 'Field Visit', 'Compliance']).optional(),
  priority: z.enum(['Low', 'Medium', 'High', 'Urgent']).optional(),
  assigned_date: z.string().regex(isoDateRegex).optional(),
  due_date: z.string().regex(isoDateRegex).optional().nullable(),
  client_id: z.number().int().positive().optional().nullable(),
  assignee_ids: z.array(z.number().int().positive()).min(1).optional(),
  status: z.enum(['To Do', 'In Progress', 'Cancelled']).optional()
});

const staffUpdateTaskSchema = z.object({
  status: z.enum(['To Do', 'In Progress'])
});

router.patch('/:id', requireAuth, (req, res, next) => {
  try {
    const db = getDb();
    const access = hasTaskAccess(db, req.user, req.params.id);
    if (!access.ok) {
      return res.status(access.reason === 'not_found' ? 404 : 403).json({ error: 'Access denied to this task' });
    }

    const existing = access.task;

    if (req.user.role !== 'admin') {
      const data = parseBody(staffUpdateTaskSchema, req.body);
      if (['Completed', 'Cancelled'].includes(existing.status)) {
        return res.status(400).json({ error: 'Completed or cancelled tasks cannot be modified by staff' });
      }
      db.prepare("UPDATE tasks SET status = ?, updated_at = datetime('now') WHERE id = ?").run(data.status, existing.id);
      recordTaskHistory(db, req.user, existing.id, 'STATUS_UPDATED', existing.status, data.status, `Staff updated status to ${data.status}`);
      logAudit(db, req.user, 'TASK_STATUS_UPDATED', 'task', existing.id, `Updated task "${existing.title}" from ${existing.status} to ${data.status}`, null, req.clientIp);
      const updated = db.prepare('SELECT * FROM tasks WHERE id = ?').get(existing.id);
      return res.json({ task: updated });
    }

    const data = parseBody(adminUpdateTaskSchema, req.body);
    let newAssignees = null;
    if (data.assignee_ids) {
      const ph = data.assignee_ids.map(() => '?').join(',');
      const valid = db.prepare(`SELECT id, full_name FROM employees WHERE id IN (${ph}) AND status = 'active'`).all(...data.assignee_ids);
      if (valid.length !== data.assignee_ids.length) {
        return res.status(400).json({ error: 'Invalid or inactive employee in assignee_ids' });
      }
      newAssignees = valid;
    }

    const prevAssignees = new Set(
      db.prepare('SELECT employee_id FROM task_assignees WHERE task_id = ?').all(existing.id).map((r) => r.employee_id)
    );

    db.exec('BEGIN;');
    try {
      db.prepare(
        `UPDATE tasks SET
          title = ?,
          description = ?,
          instructions = ?,
          task_type = ?,
          priority = ?,
          assigned_date = ?,
          due_date = ?,
          client_id = ?,
          assigned_employee_id = ?,
          status = ?,
          updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        data.title ?? existing.title,
        data.description === undefined ? existing.description : data.description,
        data.instructions === undefined ? existing.instructions : data.instructions,
        data.task_type ?? existing.task_type,
        data.priority ?? existing.priority,
        data.assigned_date ?? existing.assigned_date,
        data.due_date === undefined ? existing.due_date : data.due_date,
        data.client_id === undefined ? existing.client_id : data.client_id,
        newAssignees ? newAssignees[0].id : existing.assigned_employee_id,
        data.status ?? existing.status,
        existing.id
      );

      if (newAssignees) {
        db.prepare('DELETE FROM task_assignees WHERE task_id = ?').run(existing.id);
        const ins = db.prepare('INSERT INTO task_assignees (task_id, employee_id) VALUES (?, ?)');
        for (const emp of newAssignees) ins.run(existing.id, emp.id);
      }

      recordTaskHistory(
        db,
        req.user,
        existing.id,
        data.status === 'Cancelled' ? 'TASK_CANCELLED' : 'TASK_EDITED',
        existing.status,
        data.status ?? existing.status,
        `Admin updated task details${newAssignees ? ` (assignees: ${newAssignees.map((e) => e.full_name).join(', ')})` : ''}`
      );
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    if (newAssignees) {
      for (const emp of newAssignees) {
        if (!prevAssignees.has(emp.id)) {
          notifyRuleRecipients(db, 'task_assigned', {
            employeeId: emp.id,
            includeAdmins: false,
            clientId: data.client_id ?? existing.client_id ?? null,
            title: `Task Assigned: ${data.title ?? existing.title}`,
            message: `You have been added to task "${data.title ?? existing.title}" (Deadline: ${data.due_date ?? existing.due_date}).`,
            dedupeBase: `task_reassign:${existing.id}:${emp.id}:${Date.now()}`
          });
        }
      }
    }

    logAudit(db, req.user, 'TASK_UPDATED', 'task', existing.id, `Admin updated task "${data.title ?? existing.title}"`, data, req.clientIp);
    const updated = db.prepare('SELECT * FROM tasks WHERE id = ?').get(existing.id);
    const assignees = getTaskAssignees(db, [existing.id]).get(existing.id) || [];
    return res.json({ task: { ...updated, assignees } });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/comments', requireAuth, (req, res, next) => {
  try {
    const schema = z.object({ body: z.string().min(1).max(2000) });
    const data = parseBody(schema, req.body);
    const db = getDb();
    const access = hasTaskAccess(db, req.user, req.params.id);
    if (!access.ok) {
      return res.status(access.reason === 'not_found' ? 404 : 403).json({ error: 'Access denied' });
    }

    const ins = db
      .prepare(
        `INSERT INTO task_comments (task_id, user_id, author_name, author_role, comment_type, body)
         VALUES (?, ?, ?, ?, 'note', ?)`
      )
      .run(access.task.id, req.user.id, req.user.fullName, req.user.role, data.body.trim());

    recordTaskHistory(db, req.user, access.task.id, 'COMMENT_ADDED', access.task.status, access.task.status, data.body.trim().slice(0, 120));
    logAudit(db, req.user, 'TASK_COMMENT_ADDED', 'task', access.task.id, `Added comment on task "${access.task.title}"`, null, req.clientIp);
    const comment = db.prepare('SELECT * FROM task_comments WHERE id = ?').get(ins.lastInsertRowid);
    return res.status(201).json({ comment });
  } catch (err) {
    return next(err);
  }
});

// Upload multiple completion proof photos & supporting documents
router.post('/:id/evidence', requireAuth, uploadEvidence.array('files', 10), (req, res, next) => {
  try {
    const db = getDb();
    const access = hasTaskAccess(db, req.user, req.params.id);
    if (!access.ok) {
      return res.status(access.reason === 'not_found' ? 404 : 403).json({ error: 'Access denied to this task' });
    }

    if (['Completed', 'Cancelled'].includes(access.task.status) && req.user.role !== 'admin') {
      return res.status(400).json({ error: 'Cannot upload evidence to a completed or cancelled task' });
    }

    const files = req.files || [];
    if (!files.length) {
      return res.status(400).json({ error: 'Please select at least one photo or supporting document to upload' });
    }

    for (const file of files) {
      const ext = path.extname(file.originalname || '').toLowerCase();
      if (!ALL_EVIDENCE_EXTS.has(ext)) {
        return res.status(400).json({
          error: `Unsupported file type (${ext}). Allowed photos: JPG, PNG, WEBP, GIF; documents: PDF, DOC, DOCX, XLSX, CSV, TXT.`
        });
      }
    }

    const caption = req.body?.caption ? String(req.body.caption).slice(0, 300) : null;
    const uploaded = [];

    db.exec('BEGIN;');
    try {
      for (const file of files) {
        const ext = path.extname(file.originalname || '').toLowerCase();
        const fileKind = PHOTO_EXTS.has(ext) ? 'photo' : 'document';
        const storedFilename = `task_${access.task.id}_${Date.now()}_${crypto.randomBytes(6).toString('hex')}${ext}`;
        const destPath = path.join(config.TASK_EVIDENCE_DIR, storedFilename);
        const checksum = crypto.createHash('sha256').update(file.buffer).digest('hex');

        fs.writeFileSync(destPath, file.buffer, { mode: 0o600 });

        const ins = db
          .prepare(
            `INSERT INTO task_evidence (task_id, uploaded_by_user_id, original_filename, stored_filename, mime_type, file_size, file_kind, sha256_checksum, caption, is_locked)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
          )
          .run(
            access.task.id,
            req.user.id,
            path.basename(file.originalname).slice(0, 200),
            storedFilename,
            file.mimetype || 'application/octet-stream',
            file.size,
            fileKind,
            checksum,
            caption
          );

        uploaded.push(
          db
            .prepare('SELECT id, task_id, original_filename, mime_type, file_size, file_kind, caption, is_locked, created_at FROM task_evidence WHERE id = ?')
            .get(ins.lastInsertRowid)
        );
      }

      recordTaskHistory(
        db,
        req.user,
        access.task.id,
        'EVIDENCE_UPLOADED',
        access.task.status,
        access.task.status,
        `Uploaded ${uploaded.length} proof file(s): ${uploaded.map((u) => u.original_filename).join(', ')}`
      );
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    logAudit(
      db,
      req.user,
      'TASK_EVIDENCE_UPLOADED',
      'task',
      access.task.id,
      `Uploaded ${uploaded.length} evidence file(s) for task "${access.task.title}"`,
      { files: uploaded.map((u) => ({ id: u.id, name: u.original_filename, kind: u.file_kind })) },
      req.clientIp
    );

    return res.status(201).json({ evidence: uploaded });
  } catch (err) {
    return next(err);
  }
});

// Preview / Download task evidence (RBAC protected)
router.get('/:id/evidence/:evidenceId/file', requireAuth, (req, res) => {
  const db = getDb();
  const access = hasTaskAccess(db, req.user, req.params.id);
  if (!access.ok) {
    return res.status(access.reason === 'not_found' ? 404 : 403).json({ error: 'Access denied' });
  }

  const ev = db
    .prepare('SELECT * FROM task_evidence WHERE id = ? AND task_id = ?')
    .get(Number(req.params.evidenceId), access.task.id);
  if (!ev) return res.status(404).json({ error: 'Evidence file not found' });

  const filePath = path.join(config.TASK_EVIDENCE_DIR, path.basename(ev.stored_filename));
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Evidence file missing from disk' });

  logAudit(db, req.user, 'TASK_EVIDENCE_ACCESSED', 'task_evidence', ev.id, `Accessed evidence ${ev.original_filename} for task #${access.task.id}`, null, req.clientIp);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', ev.mime_type || 'application/octet-stream');
  const disp = req.query.inline === '1' ? 'inline' : 'attachment';
  res.setHeader('Content-Disposition', `${disp}; filename="${ev.original_filename.replace(/"/g, '')}"`);
  return fs.createReadStream(filePath).pipe(res);
});

// Only Admin can delete evidence (staff cannot delete/modify submitted proof)
router.delete('/:id/evidence/:evidenceId', requireRole('admin'), (req, res) => {
  const db = getDb();
  const ev = db
    .prepare('SELECT * FROM task_evidence WHERE id = ? AND task_id = ?')
    .get(Number(req.params.evidenceId), Number(req.params.id));
  if (!ev) return res.status(404).json({ error: 'Evidence file not found' });

  const filePath = path.join(config.TASK_EVIDENCE_DIR, path.basename(ev.stored_filename));
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  db.prepare('DELETE FROM task_evidence WHERE id = ?').run(ev.id);

  recordTaskHistory(db, req.user, Number(req.params.id), 'EVIDENCE_REMOVED', null, null, `Admin removed evidence ${ev.original_filename}`);
  logAudit(db, req.user, 'TASK_EVIDENCE_DELETED', 'task_evidence', ev.id, `Admin deleted evidence ${ev.original_filename}`, null, req.clientIp);
  return res.json({ ok: true });
});

// Staff submits completed task + remarks for Admin verification
router.post('/:id/submit', requireAuth, (req, res, next) => {
  try {
    const schema = z.object({
      completion_remarks: z.string().min(2).max(2000)
    });
    const data = parseBody(schema, req.body);
    const db = getDb();
    const access = hasTaskAccess(db, req.user, req.params.id);
    if (!access.ok) {
      return res.status(access.reason === 'not_found' ? 404 : 403).json({ error: 'Access denied to this task' });
    }

    const existing = access.task;
    if (['Completed', 'Cancelled'].includes(existing.status)) {
      return res.status(400).json({ error: 'Cannot submit a completed or cancelled task' });
    }

    const evCount = db.prepare('SELECT COUNT(*) AS cnt FROM task_evidence WHERE task_id = ?').get(existing.id).cnt;

    db.exec('BEGIN;');
    try {
      db.prepare(
        `UPDATE tasks SET
          status = 'Submitted for Review',
          completion_remarks = ?,
          submitted_by_user_id = ?,
          submitted_at = datetime('now'),
          updated_at = datetime('now')
         WHERE id = ?`
      ).run(data.completion_remarks.trim(), req.user.id, existing.id);

      db.prepare(
        `INSERT INTO task_comments (task_id, user_id, author_name, author_role, comment_type, body)
         VALUES (?, ?, ?, ?, 'submission', ?)`
      ).run(
        existing.id,
        req.user.id,
        req.user.fullName,
        req.user.role,
        `Submitted for review (${evCount} proof file(s) attached): ${data.completion_remarks.trim()}`
      );

      recordTaskHistory(
        db,
        req.user,
        existing.id,
        'TASK_SUBMITTED',
        existing.status,
        'Submitted for Review',
        `Submitted with ${evCount} evidence file(s)`
      );
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    notifyRuleRecipients(db, 'task_submitted', {
      includeAdmins: true,
      clientId: existing.client_id || null,
      title: `Task Submitted for Review: ${existing.title}`,
      message: `${req.user.fullName} submitted "${existing.title}" with ${evCount} proof file(s). Remarks: ${data.completion_remarks.trim()}`,
      dedupeBase: `task_submit:${existing.id}:${Date.now()}`
    });

    logAudit(db, req.user, 'TASK_SUBMITTED', 'task', existing.id, `Submitted task "${existing.title}" for review (${evCount} proof files)`, null, req.clientIp);
    const updated = db.prepare('SELECT * FROM tasks WHERE id = ?').get(existing.id);
    return res.json({ task: updated });
  } catch (err) {
    return next(err);
  }
});

// Admin verification: Approve -> Completed, or Reject / Request Proof -> Rejected / Rework Required
router.post('/:id/review', requireRole('admin'), (req, res, next) => {
  try {
    const schema = z.object({
      decision: z.enum(['approve', 'reject', 'request_proof']),
      review_comments: z.string().max(2000).optional().nullable()
    });
    const data = parseBody(schema, req.body);
    const db = getDb();
    const existing = db.prepare('SELECT * FROM tasks WHERE id = ?').get(Number(req.params.id));
    if (!existing) return res.status(404).json({ error: 'Task not found' });

    if (data.decision !== 'approve' && (!data.review_comments || !data.review_comments.trim())) {
      return res.status(400).json({ error: 'Review comments are required when rejecting or requesting additional proof' });
    }

    const nextStatus = data.decision === 'approve' ? 'Completed' : 'Rejected / Rework Required';
    const commentType =
      data.decision === 'approve'
        ? 'review_approved'
        : data.decision === 'request_proof'
          ? 'rework_requested'
          : 'review_rejected';

    const commentText =
      data.decision === 'approve'
        ? `Approved by Admin${data.review_comments ? `: ${data.review_comments.trim()}` : ''}`
        : data.decision === 'request_proof'
          ? `Additional Proof / Corrections Requested: ${data.review_comments.trim()}`
          : `Rejected / Rework Required: ${data.review_comments.trim()}`;

    db.exec('BEGIN;');
    try {
      db.prepare(
        `UPDATE tasks SET
          status = ?,
          reviewed_by_user_id = ?,
          reviewed_at = datetime('now'),
          review_comments = ?,
          rework_count = CASE WHEN ? = 'Rejected / Rework Required' THEN rework_count + 1 ELSE rework_count END,
          completed_at = CASE WHEN ? = 'Completed' THEN datetime('now') ELSE NULL END,
          updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        nextStatus,
        req.user.id,
        data.review_comments ? data.review_comments.trim() : null,
        nextStatus,
        nextStatus,
        existing.id
      );

      db.prepare(
        `INSERT INTO task_comments (task_id, user_id, author_name, author_role, comment_type, body)
         VALUES (?, ?, ?, 'admin', ?, ?)`
      ).run(existing.id, req.user.id, req.user.fullName, commentType, commentText);

      recordTaskHistory(db, req.user, existing.id, `TASK_${data.decision.toUpperCase()}`, existing.status, nextStatus, commentText);
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    const assignees = getTaskAssignees(db, [existing.id]).get(existing.id) || [];
    const targetEmpIds = assignees.length
      ? assignees.map((a) => a.employee_id)
      : existing.assigned_employee_id
        ? [existing.assigned_employee_id]
        : [];

    for (const empId of targetEmpIds) {
      notifyRuleRecipients(db, 'task_reviewed', {
        employeeId: empId,
        includeAdmins: false,
        clientId: existing.client_id || null,
        title:
          data.decision === 'approve'
            ? `Task Approved: ${existing.title}`
            : `Rework Required: ${existing.title}`,
        message: commentText,
        dedupeBase: `task_review:${existing.id}:${empId}:${Date.now()}`
      });
    }

    logAudit(db, req.user, `TASK_${data.decision.toUpperCase()}`, 'task', existing.id, commentText, null, req.clientIp);
    const updated = db.prepare('SELECT * FROM tasks WHERE id = ?').get(existing.id);
    return res.json({ task: updated });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
