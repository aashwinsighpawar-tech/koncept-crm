const express = require('express');
const { getDb } = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { hashPassword } = require('../utils/crypto');
const { logAudit } = require('../services/auditService');
const { z, parseBody } = require('../utils/validation');

const router = express.Router();

router.get('/', requireAuth, (req, res) => {
  const db = getDb();
  if (req.user.role === 'admin') {
    const rows = db
      .prepare(
        `SELECT e.*, u.is_active, u.last_login_at, r.name AS role_name,
                (SELECT COUNT(*) FROM clients c WHERE c.assigned_employee_id = e.id AND c.is_deleted = 0) AS client_count,
                (SELECT COUNT(*) FROM follow_ups f WHERE f.assigned_employee_id = e.id AND f.status = 'Completed') AS completed_followups,
                (SELECT COUNT(*) FROM follow_ups f WHERE f.assigned_employee_id = e.id AND f.status IN ('Pending', 'Scheduled', 'Overdue', 'Not Contacted')) AS pending_followups,
                (SELECT COUNT(*) FROM tasks t WHERE (t.assigned_employee_id = e.id OR EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id AND ta.employee_id = e.id)) AND t.status IN ('To Do', 'Pending', 'In Progress', 'Rejected / Rework Required')) AS pending_tasks
         FROM employees e
         JOIN users u ON u.id = e.user_id
         JOIN roles r ON r.id = u.role_id
         WHERE r.name = 'staff'
         ORDER BY e.status = 'active' DESC, e.full_name ASC`
      )
      .all();
    return res.json({ employees: rows });
  }

  // Staff sees minimal active directory + own detail
  const rows = db
    .prepare(
      `SELECT e.id, e.employee_code, e.full_name, e.designation, e.department, e.status
       FROM employees e
       JOIN users u ON u.id = e.user_id
       JOIN roles r ON r.id = u.role_id
       WHERE e.status = 'active' AND r.name = 'staff'
       ORDER BY e.full_name ASC`
    )
    .all();
  return res.json({ employees: rows });
});

const createEmpSchema = z.object({
  full_name: z.string().min(2).max(120),
  email: z.string().email(),
  password: z.string().min(8),
  phone: z.string().min(8).max(20).optional().nullable(),
  designation: z.string().min(2).max(80).default('Relationship Manager'),
  department: z.string().min(2).max(80).default('Wealth Advisory'),
  arn_euin: z.string().max(40).optional().nullable(),
  joining_date: z.string().optional().nullable(),
  role: z.enum(['admin', 'staff']).default('staff'),
  team_role: z.enum(['director', 'sales', 'ops']).optional()
});

router.post('/', requireRole('admin'), (req, res, next) => {
  try {
    const data = parseBody(createEmpSchema, req.body);
    const db = getDb();
    const email = data.email.trim().toLowerCase();

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }

    const role = db.prepare('SELECT id FROM roles WHERE name = ?').get(data.role);
    const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM employees').get();
    const empCode = `EMP-${String(countRow.cnt + 1).padStart(3, '0')}`;

    let newEmployeeId;
    db.exec('BEGIN;');
    try {
      const userRes = db
        .prepare('INSERT INTO users (email, password_hash, role_id, is_active) VALUES (?, ?, ?, 1)')
        .run(email, hashPassword(data.password), role.id);

      const teamRole = data.team_role || (data.role === 'admin' ? 'director' : 'sales');
      const empRes = db
        .prepare(
          `INSERT INTO employees (user_id, employee_code, full_name, phone, email, designation, department, arn_euin, joining_date, status, team_role)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`
        )
        .run(
          userRes.lastInsertRowid,
          empCode,
          data.full_name.trim(),
          data.phone || null,
          email,
          data.designation,
          data.department,
          data.arn_euin || null,
          data.joining_date || new Date().toISOString().slice(0, 10),
          teamRole
        );
      newEmployeeId = empRes.lastInsertRowid;
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    const employee = db
      .prepare(
        `SELECT e.*, r.name AS role_name, u.is_active
         FROM employees e JOIN users u ON u.id = e.user_id JOIN roles r ON r.id = u.role_id
         WHERE e.id = ?`
      )
      .get(newEmployeeId);

    logAudit(db, req.user, 'EMPLOYEE_CREATED', 'employee', newEmployeeId, `Created ${data.role} account for ${data.full_name}`, { email, role: data.role }, req.clientIp);
    return res.status(201).json({ employee });
  } catch (err) {
    return next(err);
  }
});

const updateEmpSchema = z.object({
  full_name: z.string().min(2).max(120).optional(),
  phone: z.string().max(20).optional().nullable(),
  designation: z.string().min(2).max(80).optional(),
  department: z.string().min(2).max(80).optional(),
  arn_euin: z.string().max(40).optional().nullable(),
  status: z.enum(['active', 'inactive']).optional(),
  role: z.enum(['admin', 'staff']).optional(),
  team_role: z.enum(['director', 'sales', 'ops']).optional(),
  resetPassword: z.string().min(8).optional()
});

router.patch('/:id', requireRole('admin'), (req, res, next) => {
  try {
    const empId = Number(req.params.id);
    const data = parseBody(updateEmpSchema, req.body);
    const db = getDb();

    const emp = db.prepare('SELECT * FROM employees WHERE id = ?').get(empId);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    if (emp.user_id === req.user.id && data.status === 'inactive') {
      return res.status(400).json({ error: 'You cannot deactivate your own admin account' });
    }

    db.exec('BEGIN;');
    try {
      db.prepare(
        `UPDATE employees
         SET full_name = COALESCE(?, full_name),
             phone = COALESCE(?, phone),
             designation = COALESCE(?, designation),
             department = COALESCE(?, department),
             arn_euin = COALESCE(?, arn_euin),
             status = COALESCE(?, status),
             team_role = COALESCE(?, team_role),
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        data.full_name ?? null,
        data.phone === undefined ? null : data.phone,
        data.designation ?? null,
        data.department ?? null,
        data.arn_euin === undefined ? null : data.arn_euin,
        data.status ?? null,
        data.team_role ?? null,
        empId
      );

      if (data.status) {
        const isActive = data.status === 'active' ? 1 : 0;
        db.prepare("UPDATE users SET is_active = ?, updated_at = datetime('now') WHERE id = ?").run(isActive, emp.user_id);
        if (!isActive) {
          db.prepare("UPDATE sessions SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL").run(emp.user_id);
        }
      }

      if (data.role) {
        const roleRow = db.prepare('SELECT id FROM roles WHERE name = ?').get(data.role);
        db.prepare("UPDATE users SET role_id = ?, updated_at = datetime('now') WHERE id = ?").run(roleRow.id, emp.user_id);
      }

      if (data.resetPassword) {
        db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(
          hashPassword(data.resetPassword),
          emp.user_id
        );
        db.prepare("UPDATE sessions SET revoked_at = datetime('now') WHERE user_id = ?").run(emp.user_id);
      }

      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    const updated = db
      .prepare(
        `SELECT e.*, u.is_active, r.name AS role_name
         FROM employees e JOIN users u ON u.id = e.user_id JOIN roles r ON r.id = u.role_id
         WHERE e.id = ?`
      )
      .get(empId);

    logAudit(db, req.user, 'EMPLOYEE_UPDATED', 'employee', empId, `Updated employee ${updated.full_name}`, { status: data.status, role: data.role }, req.clientIp);
    return res.json({ employee: updated });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/activity', requireAuth, (req, res) => {
  const empId = Number(req.params.id);
  if (req.user.role !== 'admin' && req.user.employeeId !== empId) {
    return res.status(403).json({ error: 'Cannot view another employee activity' });
  }
  const db = getDb();
  const employee = db.prepare('SELECT * FROM employees WHERE id = ?').get(empId);
  if (!employee) return res.status(404).json({ error: 'Employee not found' });

  const clients = db
    .prepare('SELECT id, client_code, full_name, client_status, kyc_status, last_contacted_at FROM clients WHERE assigned_employee_id = ? AND is_deleted = 0')
    .all(empId);
  const followups = db
    .prepare(
      `SELECT f.*, c.full_name AS client_name FROM follow_ups f JOIN clients c ON c.id = f.client_id
       WHERE f.assigned_employee_id = ? ORDER BY f.follow_up_date DESC LIMIT 50`
    )
    .all(empId);
  const tasks = db
    .prepare(
      `SELECT t.*, c.full_name AS client_name FROM tasks t LEFT JOIN clients c ON c.id = t.client_id
       WHERE (t.assigned_employee_id = ? OR EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id AND ta.employee_id = ?))
       ORDER BY t.due_date ASC LIMIT 50`
    )
    .all(empId, empId);
  const communications = db
    .prepare(
      `SELECT cl.*, c.full_name AS client_name FROM communication_logs cl LEFT JOIN clients c ON c.id = cl.client_id
       WHERE cl.employee_id = ? ORDER BY cl.occurred_at DESC LIMIT 50`
    )
    .all(empId);

  return res.json({ employee, clients, followups, tasks, communications });
});

module.exports = router;
