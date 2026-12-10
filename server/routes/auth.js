const express = require('express');
const crypto = require('node:crypto');
const rateLimit = require('express-rate-limit');
const config = require('../config');
const { getDb } = require('../db');
const { verifyPassword, hashPassword, generateToken, hashToken } = require('../utils/crypto');
const { SESSION_COOKIE, requireAuth } = require('../middleware/auth');
const { logAudit } = require('../services/auditService');
const { getSmtpConfig, resolveAdminOtpRecipients, maskEmail, sendPasswordResetOtp } = require('../services/emailService');
const { z, parseBody } = require('../utils/validation');

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Please wait 15 minutes and try again.' }
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6)
});

router.post('/login', loginLimiter, (req, res, next) => {
  try {
    const { email, password } = parseBody(loginSchema, req.body);
    const db = getDb();
    const normalizedEmail = email.trim().toLowerCase();

    const user = db
      .prepare(
        `SELECT u.*, r.name AS role_name, r.permissions_json,
                e.id AS employee_id, e.full_name, e.employee_code, e.status AS employee_status, e.designation
         FROM users u
         JOIN roles r ON r.id = u.role_id
         LEFT JOIN employees e ON e.user_id = u.id
         WHERE u.email = ?`
      )
      .get(normalizedEmail);

    if (!user) {
      logAudit(db, { email: normalizedEmail }, 'AUTH_LOGIN_FAILED', 'auth', null, 'Failed login (unknown email)', null, req.clientIp);
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    if (user.locked_until && new Date(user.locked_until) > new Date()) {
      return res.status(423).json({ error: 'Account temporarily locked due to repeated failed attempts. Try again later.' });
    }

    if (!user.is_active || (user.employee_status && user.employee_status !== 'active')) {
      logAudit(db, { id: user.id, email: user.email, role: user.role_name }, 'AUTH_LOGIN_BLOCKED', 'auth', user.id, 'Login blocked for deactivated account', null, req.clientIp);
      return res.status(403).json({ error: 'Account is deactivated. Contact administrator.' });
    }

    if (!verifyPassword(password, user.password_hash)) {
      const attempts = Number(user.failed_login_attempts || 0) + 1;
      const lockedUntil = attempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null;
      db.prepare('UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?').run(attempts, lockedUntil, user.id);
      logAudit(db, { id: user.id, email: user.email, role: user.role_name }, 'AUTH_LOGIN_FAILED', 'auth', user.id, 'Invalid password attempt', { attempts }, req.clientIp);
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const token = generateToken();
    const tokenHash = hashToken(token);
    const expiresAt = new Date(Date.now() + config.SESSION_TTL_HOURS * 3600 * 1000).toISOString();

    db.prepare(
      `UPDATE users SET failed_login_attempts = 0, locked_until = NULL, last_login_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
    ).run(user.id);

    db.prepare(
      `INSERT INTO sessions (user_id, token_hash, expires_at, ip_address, user_agent)
       VALUES (?, ?, ?, ?, ?)`
    ).run(user.id, tokenHash, expiresAt, req.clientIp, String(req.headers['user-agent'] || '').slice(0, 250));

    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.NODE_ENV === 'production',
      maxAge: config.SESSION_TTL_HOURS * 3600 * 1000,
      path: '/'
    });

    const actor = {
      id: user.id,
      email: user.email,
      role: user.role_name,
      permissions: JSON.parse(user.permissions_json || '[]'),
      employeeId: user.employee_id || null,
      fullName: user.full_name || user.email,
      employeeCode: user.employee_code || null,
      designation: user.designation || null
    };

    logAudit(db, actor, 'AUTH_LOGIN_SUCCESS', 'auth', user.id, `User ${user.email} signed in`, null, req.clientIp);
    return res.json({ user: actor });
  } catch (err) {
    return next(err);
  }
});

router.post('/logout', requireAuth, (req, res) => {
  const db = getDb();
  db.prepare("UPDATE sessions SET revoked_at = datetime('now') WHERE id = ?").run(req.user.sessionId);
  logAudit(db, req.user, 'AUTH_LOGOUT', 'auth', req.user.id, `User ${req.user.email} signed out`, null, req.clientIp);
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  return res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  return res.json({ user: req.user });
});

const changePwSchema = z.object({
  currentPassword: z.string().min(6),
  newPassword: z.string().min(8)
});

router.post('/change-password', requireAuth, (req, res, next) => {
  try {
    const { currentPassword, newPassword } = parseBody(changePwSchema, req.body);
    const db = getDb();
    const user = db.prepare('SELECT id, password_hash FROM users WHERE id = ?').get(req.user.id);
    if (!user || !verifyPassword(currentPassword, user.password_hash)) {
      return res.status(400).json({ error: 'Current password is incorrect' });
    }
    const newHash = hashPassword(newPassword);
    db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(newHash, req.user.id);
    db.prepare("UPDATE sessions SET revoked_at = datetime('now') WHERE user_id = ? AND id != ?").run(req.user.id, req.user.sessionId);
    logAudit(db, req.user, 'AUTH_PASSWORD_CHANGED', 'user', req.user.id, 'User changed own password', null, req.clientIp);
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many OTP requests. Please wait 15 minutes before trying again.' }
});

const forgotSchema = z.object({
  email: z.string().email()
});

router.post('/forgot-password', otpLimiter, async (req, res, next) => {
  try {
    const { email } = parseBody(forgotSchema, req.body);
    const db = getDb();
    const normalizedEmail = email.trim().toLowerCase();
    const smtp = getSmtpConfig(db);

    const user = db
      .prepare(
        `SELECT u.id, u.email, u.is_active, r.name AS role_name, e.full_name, e.status AS employee_status
         FROM users u
         JOIN roles r ON r.id = u.role_id
         LEFT JOIN employees e ON e.user_id = u.id
         WHERE u.email = ?`
      )
      .get(normalizedEmail);

    if (!user || !user.is_active || (user.employee_status && user.employee_status !== 'active')) {
      logAudit(db, { email: normalizedEmail }, 'AUTH_OTP_IGNORED', 'auth', null, 'OTP requested for unknown or inactive email', null, req.clientIp);
      return res.json({
        ok: true,
        otpRecipientScope: 'admin_only',
        smtpConfigured: smtp.configured,
        message: "If an active account exists for this email, a 6-digit OTP has been sent to the Admin's Gmail."
      });
    }

    const adminRecipients = resolveAdminOtpRecipients(db, smtp);
    const maskedAdmin = maskEmail(adminRecipients[0]);

    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = hashToken(`${normalizedEmail}:${otp}`);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    db.prepare("UPDATE password_reset_otps SET used_at = datetime('now') WHERE user_id = ? AND used_at IS NULL").run(user.id);
    db.prepare(
      `INSERT INTO password_reset_otps (user_id, email, otp_hash, expires_at, ip_address)
       VALUES (?, ?, ?, ?, ?)`
    ).run(user.id, normalizedEmail, otpHash, expiresAt, req.clientIp);

    let mailResult = { sent: false, reason: 'smtp_not_configured' };
    if (smtp.configured && adminRecipients.length > 0) {
      try {
        mailResult = await sendPasswordResetOtp(db, {
          to: adminRecipients.join(','),
          targetEmail: normalizedEmail,
          targetName: user.full_name,
          targetRole: user.role_name,
          otp
        });
      } catch (mailErr) {
        logAudit(db, { id: user.id, email: user.email, role: user.role_name }, 'AUTH_OTP_EMAIL_FAILED', 'auth', user.id, `Failed to send OTP email to Admin Gmail: ${mailErr.message}`, null, req.clientIp);
        return res.status(502).json({ error: `Unable to send OTP to Admin Gmail via SMTP: ${mailErr.message}` });
      }
    }

    logAudit(
      db,
      { id: user.id, email: user.email, role: user.role_name },
      'AUTH_OTP_SENT',
      'auth',
      user.id,
      `Password reset OTP generated for ${normalizedEmail} (${mailResult.sent ? `sent to Admin Gmail ${maskedAdmin}` : 'SMTP not configured'})`,
      { otpRecipientScope: 'admin_only', adminRecipients },
      req.clientIp
    );

    const payload = {
      ok: true,
      otpRecipientScope: 'admin_only',
      adminEmailMasked: maskedAdmin,
      smtpConfigured: smtp.configured,
      message: mailResult.sent
        ? `A 6-digit reset OTP for ${normalizedEmail} has been sent to the Admin's Gmail (${maskedAdmin}). Ask your Admin for the OTP to proceed.`
        : `Gmail SMTP is not configured yet. Once configured, OTPs are sent exclusively to the Admin's Gmail (${maskedAdmin}).`
    };

    if (!smtp.configured && config.NODE_ENV !== 'production') {
      payload.devPreviewOtp = otp;
      console.log(`[DEV OTP -> ADMIN GMAIL ONLY (${adminRecipients.join(',')})] Reset OTP for ${normalizedEmail}: ${otp}`);
    }

    return res.json(payload);
  } catch (err) {
    return next(err);
  }
});

const resetSchema = z.object({
  email: z.string().email(),
  otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be a 6-digit code'),
  newPassword: z.string().min(8)
});

router.post('/reset-password', otpLimiter, (req, res, next) => {
  try {
    const { email, otp, newPassword } = parseBody(resetSchema, req.body);
    const db = getDb();
    const normalizedEmail = email.trim().toLowerCase();

    const record = db
      .prepare(
        `SELECT o.*, u.id AS uid, u.is_active, r.name AS role_name
         FROM password_reset_otps o
         JOIN users u ON u.id = o.user_id
         JOIN roles r ON r.id = u.role_id
         WHERE o.email = ? AND o.used_at IS NULL
         ORDER BY o.id DESC
         LIMIT 1`
      )
      .get(normalizedEmail);

    if (!record || !record.is_active) {
      return res.status(400).json({ error: 'Invalid or expired OTP. Please request a new OTP.' });
    }

    if (new Date(record.expires_at) <= new Date()) {
      db.prepare("UPDATE password_reset_otps SET used_at = datetime('now') WHERE id = ?").run(record.id);
      return res.status(400).json({ error: 'OTP has expired. Please request a new OTP.' });
    }

    if (record.attempts >= 5) {
      db.prepare("UPDATE password_reset_otps SET used_at = datetime('now') WHERE id = ?").run(record.id);
      return res.status(429).json({ error: 'Too many invalid OTP attempts. Please request a new OTP.' });
    }

    const expectedBuf = Buffer.from(record.otp_hash, 'hex');
    const actualBuf = Buffer.from(hashToken(`${normalizedEmail}:${otp}`), 'hex');
    if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
      db.prepare('UPDATE password_reset_otps SET attempts = attempts + 1 WHERE id = ?').run(record.id);
      return res.status(400).json({ error: 'Incorrect OTP code. Please check and try again.' });
    }

    const newHash = hashPassword(newPassword);
    db.exec('BEGIN;');
    try {
      db.prepare("UPDATE password_reset_otps SET used_at = datetime('now') WHERE id = ?").run(record.id);
      db.prepare("UPDATE users SET password_hash = ?, failed_login_attempts = 0, locked_until = NULL, updated_at = datetime('now') WHERE id = ?").run(newHash, record.uid);
      db.prepare("UPDATE sessions SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL").run(record.uid);
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    logAudit(db, { id: record.uid, email: normalizedEmail, role: record.role_name }, 'AUTH_PASSWORD_RESET_OTP', 'user', record.uid, `Password reset completed via OTP for ${normalizedEmail}`, null, req.clientIp);
    return res.json({ ok: true, message: 'Password updated successfully. You can now sign in with your new password.' });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
