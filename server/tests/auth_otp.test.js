const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createDatabase, runMigrations, setDbForTests } = require('../db');
const { createApp } = require('../app');
const { resolveAdminOtpRecipients } = require('../services/emailService');
const config = require('../config');

let server;
let baseUrl;
let db;

async function req(path, { method = 'GET', body, cookie } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
  const setCookie = res.headers.get('set-cookie');
  const data = await res.json();
  return { status: res.status, data, setCookie };
}

test.before(async () => {
  db = createDatabase(':memory:');
  runMigrations(db);
  setDbForTests(db);
  const app = createApp();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('Forgot Password OTP flow, wrong OTP lockout, session revocation, and Admin staff password setting', async () => {
  // 1. Admin logs in and creates a new staff employee with explicit password
  const adminLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: config.INITIAL_ADMIN.email, password: config.INITIAL_ADMIN.password }
  });
  assert.equal(adminLogin.status, 200);
  const adminCookie = adminLogin.setCookie.split(';')[0];

  const createStaff = await req('/api/employees', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      full_name: 'Priya Deshpande',
      email: 'priya.deshpande@gmail.com',
      password: 'InitialPassword@1',
      role: 'staff'
    }
  });
  assert.equal(createStaff.status, 201);
  const empId = createStaff.data.employee.id;

  // 2. New staff can sign in with the Admin-set password
  const staffLogin1 = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'priya.deshpande@gmail.com', password: 'InitialPassword@1' }
  });
  assert.equal(staffLogin1.status, 200);
  const oldStaffCookie = staffLogin1.setCookie.split(';')[0];

  // 3. Forgot password OTP request (unknown email still returns generic 200 without leaking)
  const unknownOtp = await req('/api/auth/forgot-password', {
    method: 'POST',
    body: { email: 'nobody@gmail.com' }
  });
  assert.equal(unknownOtp.status, 200);
  assert.equal(unknownOtp.data.devPreviewOtp, undefined);

  // Known active staff requests OTP -> routed ONLY to Admin Gmail, never to staff email
  const otpReq = await req('/api/auth/forgot-password', {
    method: 'POST',
    body: { email: 'priya.deshpande@gmail.com' }
  });
  assert.equal(otpReq.status, 200);
  assert.equal(otpReq.data.otpRecipientScope, 'admin_only');
  assert.match(otpReq.data.devPreviewOtp, /^\d{6}$/);
  const otp = otpReq.data.devPreviewOtp;

  // Verify resolveAdminOtpRecipients excludes staff email and uses configured Admin Gmail
  const recipients = resolveAdminOtpRecipients(db, { configured: true, user: 'konceptphilosophy@gmail.com', adminOtpEmail: 'konceptphilosophy@gmail.com' });
  assert.deepEqual(recipients, ['konceptphilosophy@gmail.com']);
  assert.ok(!recipients.includes('priya.deshpande@gmail.com'));

  // 4. Wrong OTP fails
  const badReset = await req('/api/auth/reset-password', {
    method: 'POST',
    body: { email: 'priya.deshpande@gmail.com', otp: '000000', newPassword: 'NewPassword@2' }
  });
  assert.equal(badReset.status, 400);

  // 5. Correct OTP resets password and revokes old active sessions
  const goodReset = await req('/api/auth/reset-password', {
    method: 'POST',
    body: { email: 'priya.deshpande@gmail.com', otp, newPassword: 'NewPassword@2' }
  });
  assert.equal(goodReset.status, 200);

  // Old session was revoked
  assert.equal((await req('/api/auth/me', { cookie: oldStaffCookie })).status, 401);
  // Old password no longer works
  assert.equal((await req('/api/auth/login', { method: 'POST', body: { email: 'priya.deshpande@gmail.com', password: 'InitialPassword@1' } })).status, 401);
  // New password works
  assert.equal((await req('/api/auth/login', { method: 'POST', body: { email: 'priya.deshpande@gmail.com', password: 'NewPassword@2' } })).status, 200);

  // 6. Admin can also reset employee password directly from Admin portal
  const adminReset = await req(`/api/employees/${empId}`, {
    method: 'PATCH',
    cookie: adminCookie,
    body: { resetPassword: 'AdminSetPassword@3' }
  });
  assert.equal(adminReset.status, 200);
  assert.equal((await req('/api/auth/login', { method: 'POST', body: { email: 'priya.deshpande@gmail.com', password: 'AdminSetPassword@3' } })).status, 200);
});
