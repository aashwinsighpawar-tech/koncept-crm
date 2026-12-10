const { getDb } = require('../db');
const { hashToken } = require('../utils/crypto');

const SESSION_COOKIE = 'kp_session';

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function attachUser(req, _res, next) {
  req.user = null;
  req.clientIp = getClientIp(req);
  const rawToken =
    req.cookies?.[SESSION_COOKIE] ||
    (req.headers.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.slice(7).trim()
      : null);

  if (!rawToken) return next();

  const db = getDb();
  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(
      `SELECT s.id AS session_id, s.expires_at, s.revoked_at,
              u.id AS user_id, u.email, u.is_active,
              r.name AS role_name, r.permissions_json,
              e.id AS employee_id, e.full_name, e.employee_code, e.status AS employee_status, e.designation
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       JOIN roles r ON r.id = u.role_id
       LEFT JOIN employees e ON e.user_id = u.id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash);

  if (!row || row.revoked_at || !row.is_active || (row.employee_status && row.employee_status !== 'active')) {
    return next();
  }

  if (new Date(row.expires_at.replace(' ', 'T') + (row.expires_at.endsWith('Z') ? '' : 'Z')) <= new Date()) {
    return next();
  }

  req.user = {
    id: row.user_id,
    sessionId: row.session_id,
    email: row.email,
    role: row.role_name,
    permissions: JSON.parse(row.permissions_json || '[]'),
    employeeId: row.employee_id || null,
    fullName: row.full_name || row.email,
    employeeCode: row.employee_code || null,
    designation: row.designation || null
  };
  return next();
}

function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  return next();
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient role permissions' });
    }
    return next();
  };
}

function hasClientAccess(db, user, clientId) {
  const client = db
    .prepare('SELECT id, assigned_employee_id, is_deleted FROM clients WHERE id = ?')
    .get(Number(clientId));
  if (!client || client.is_deleted) return { ok: false, reason: 'not_found', client: null };
  if (user.role === 'admin') return { ok: true, client };
  if (user.employeeId && client.assigned_employee_id === user.employeeId) {
    return { ok: true, client };
  }
  return { ok: false, reason: 'forbidden', client };
}

module.exports = {
  SESSION_COOKIE,
  attachUser,
  requireAuth,
  requireRole,
  hasClientAccess,
  getClientIp
};
