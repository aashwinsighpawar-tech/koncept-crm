const nodemailer = require('nodemailer');
const config = require('../config');
const { decryptText } = require('../utils/crypto');

function getSmtpConfig(db) {
  if (process.env.SMTP_USER && process.env.SMTP_PASS) {
    return {
      configured: true,
      source: 'env',
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port: Number(process.env.SMTP_PORT || 465),
      secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : true,
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
      from: process.env.SMTP_FROM || `${config.FIRM_NAME} CRM <${process.env.SMTP_USER}>`,
      adminOtpEmail: process.env.ADMIN_OTP_EMAIL || process.env.SMTP_USER
    };
  }

  if (db) {
    const row = db.prepare("SELECT value_json FROM crm_settings WHERE key = 'smtp_config'").get();
    if (row) {
      try {
        const parsed = JSON.parse(row.value_json);
        const pass = parsed.passEncrypted ? decryptText(parsed.passEncrypted) : null;
        if (parsed.user && pass) {
          return {
            configured: true,
            source: 'settings',
            host: parsed.host || 'smtp.gmail.com',
            port: Number(parsed.port || 465),
            secure: parsed.port ? Number(parsed.port) === 465 : true,
            user: parsed.user,
            pass,
            from: parsed.from || `${config.FIRM_NAME} CRM <${parsed.user}>`,
            adminOtpEmail: parsed.adminOtpEmail || parsed.user
          };
        }
      } catch {
        // ignore invalid json
      }
    }
  }

  return {
    configured: false,
    adminOtpEmail: process.env.ADMIN_OTP_EMAIL || null
  };
}

function resolveAdminOtpRecipients(db, smtp = getSmtpConfig(db)) {
  if (smtp.adminOtpEmail) {
    return [String(smtp.adminOtpEmail).trim().toLowerCase()];
  }

  const adminRows = db
    .prepare(
      `SELECT u.email FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE r.name = 'admin' AND u.is_active = 1
       ORDER BY u.id ASC`
    )
    .all();

  const gmailAdmins = adminRows
    .map((r) => r.email.toLowerCase())
    .filter((e) => e.endsWith('@gmail.com'));
  if (gmailAdmins.length > 0) return gmailAdmins;

  if (smtp.user) return [String(smtp.user).trim().toLowerCase()];
  return adminRows.map((r) => r.email.toLowerCase());
}

function maskEmail(email) {
  if (!email || !email.includes('@')) return 'Admin Gmail';
  const [local, domain] = email.split('@');
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

async function sendEmail(db, { to, subject, text, html }) {
  const smtp = getSmtpConfig(db);
  if (!smtp.configured) {
    return { sent: false, reason: 'smtp_not_configured' };
  }

  const transporter = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: {
      user: smtp.user,
      pass: smtp.pass
    }
  });

  const info = await transporter.sendMail({
    from: smtp.from,
    to,
    subject,
    text,
    html
  });

  return { sent: true, messageId: info.messageId };
}

async function sendPasswordResetOtp(db, { to, targetEmail, targetName, targetRole, otp }) {
  const accountLabel = `${targetName || 'CRM User'} (${targetEmail}, ${targetRole || 'user'})`;
  const subject = `${config.FIRM_NAME} CRM — Password Reset OTP for ${targetName || targetEmail}`;
  const text = [
    'Hello Admin,',
    '',
    `A password reset OTP was requested for: ${accountLabel}.`,
    `One-Time Password (OTP): ${otp}`,
    '',
    'This OTP is valid for 10 minutes and was sent exclusively to the Admin Gmail.',
    'Share this OTP only after verifying the requester, or ignore if unauthorized.'
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; border: 1px solid #d9e6ea; border-radius: 12px;">
      <h2 style="color: #063B50; margin-top: 0;">${config.FIRM_NAME} CRM — Admin OTP Verification</h2>
      <p style="color: #0B2733;">Hello Admin,</p>
      <p style="color: #0B2733;">A password reset was requested for <strong>${targetName || 'CRM User'}</strong> (<code>${targetEmail}</code> · role: <strong>${targetRole || 'user'}</strong>).</p>
      <div style="background: #DDF5F3; color: #063B50; font-size: 28px; font-weight: 800; letter-spacing: 6px; text-align: center; padding: 14px 20px; border-radius: 10px; margin: 18px 0;">
        ${otp}
      </div>
      <p style="color: #4A6572; font-size: 13px;">This OTP expires in <strong>10 minutes</strong> and is sent exclusively to the Admin Gmail.</p>
      <p style="color: #4A6572; font-size: 12px;">Share it with the employee only after confirming their request.</p>
    </div>
  `;

  return sendEmail(db, { to, subject, text, html });
}

module.exports = {
  getSmtpConfig,
  resolveAdminOtpRecipients,
  maskEmail,
  sendEmail,
  sendPasswordResetOtp
};
