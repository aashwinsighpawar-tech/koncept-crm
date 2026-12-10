const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createDatabase, runMigrations, setDbForTests } = require('../db');
const { createApp } = require('../app');
const config = require('../config');
const { todayIST, addDays } = require('../utils/dates');

let server;
let baseUrl;
let db;

async function req(path, { method = 'GET', body, cookie, isMultipart = false } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (body && !isMultipart) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body ? (isMultipart ? body : JSON.stringify(body)) : undefined
  });

  const setCookie = res.headers.get('set-cookie');
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json() : Buffer.from(await res.arrayBuffer());
  return { status: res.status, data, setCookie, headers: res.headers };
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

test('Task Allotment, Multi-Assignee, Proof Upload, RBAC, and Admin Verification Workflow', async () => {
  const today = todayIST();

  const adminLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: config.INITIAL_ADMIN.email, password: config.INITIAL_ADMIN.password }
  });
  const adminCookie = adminLogin.setCookie.split(';')[0];

  // Create 3 staff members
  const s1 = await req('/api/employees', {
    method: 'POST',
    cookie: adminCookie,
    body: { full_name: 'Staff One', email: 'staff1@konceptphilosophy.com', password: 'Password1!', role: 'staff' }
  });
  const s2 = await req('/api/employees', {
    method: 'POST',
    cookie: adminCookie,
    body: { full_name: 'Staff Two', email: 'staff2@konceptphilosophy.com', password: 'Password2!', role: 'staff' }
  });
  const s3 = await req('/api/employees', {
    method: 'POST',
    cookie: adminCookie,
    body: { full_name: 'Staff Three', email: 'staff3@konceptphilosophy.com', password: 'Password3!', role: 'staff' }
  });

  const emp1Id = s1.data.employee.id;
  const emp2Id = s2.data.employee.id;
  const emp3Id = s3.data.employee.id;

  const login1 = await req('/api/auth/login', { method: 'POST', body: { email: 'staff1@konceptphilosophy.com', password: 'Password1!' } });
  const staff1Cookie = login1.setCookie.split(';')[0];
  const login2 = await req('/api/auth/login', { method: 'POST', body: { email: 'staff2@konceptphilosophy.com', password: 'Password2!' } });
  const staff2Cookie = login2.setCookie.split(';')[0];
  const login3 = await req('/api/auth/login', { method: 'POST', body: { email: 'staff3@konceptphilosophy.com', password: 'Password3!' } });
  const staff3Cookie = login3.setCookie.split(';')[0];

  // Staff cannot create Admin allotted tasks via /api/tasks
  const staffCreate = await req('/api/tasks', {
    method: 'POST',
    cookie: staff1Cookie,
    body: { title: 'Unauthorized', assignee_ids: [emp1Id] }
  });
  assert.equal(staffCreate.status, 403);

  // Admin creates task assigned to BOTH Staff 1 and Staff 2
  const createRes = await req('/api/tasks', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      title: 'Collect Signed KYC & Mandate Photo',
      description: 'Visit client home and obtain signed NACH & KYC forms',
      instructions: 'Upload clear photo of signed form and scanned PDF acknowledgement',
      task_type: 'Field Visit',
      priority: 'Urgent',
      assigned_date: today,
      due_date: addDays(today, 1),
      assignee_ids: [emp1Id, emp2Id]
    }
  });
  assert.equal(createRes.status, 201);
  const taskId = createRes.data.task.id;
  assert.equal(createRes.data.task.assignees.length, 2);

  // Staff 1 & Staff 2 see the task & got notifications; Staff 3 is blocked (403)
  assert.equal((await req(`/api/tasks/${taskId}`, { cookie: staff1Cookie })).status, 200);
  assert.equal((await req(`/api/tasks/${taskId}`, { cookie: staff2Cookie })).status, 200);
  assert.equal((await req(`/api/tasks/${taskId}`, { cookie: staff3Cookie })).status, 403);

  const notif1 = await req('/api/notifications', { cookie: staff1Cookie });
  assert.ok(notif1.data.notifications.some((n) => n.category === 'task_assigned'));

  // Staff 1 updates status to In Progress, cannot directly set Completed
  const badStatus = await req(`/api/tasks/${taskId}`, {
    method: 'PATCH',
    cookie: staff1Cookie,
    body: { status: 'Completed' }
  });
  assert.equal(badStatus.status, 400);

  const progRes = await req(`/api/tasks/${taskId}`, {
    method: 'PATCH',
    cookie: staff1Cookie,
    body: { status: 'In Progress' }
  });
  assert.equal(progRes.status, 200);
  assert.equal(progRes.data.task.status, 'In Progress');

  // Staff 1 adds progress note
  const noteRes = await req(`/api/tasks/${taskId}/comments`, {
    method: 'POST',
    cookie: staff1Cookie,
    body: { body: 'Reached client residence, collecting signatures.' }
  });
  assert.equal(noteRes.status, 201);

  // Staff 1 uploads multiple photos + 1 PDF document
  const fd = new FormData();
  fd.append('caption', 'Signed KYC photo & PDF receipt');
  fd.append('files', new Blob([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], { type: 'image/png' }), 'mandate-photo-1.png');
  fd.append('files', new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xe0])], { type: 'image/jpeg' }), 'mandate-photo-2.jpg');
  fd.append('files', new Blob([Buffer.from('%PDF-1.4\n%test')], { type: 'application/pdf' }), 'kyc-ack.pdf');

  const upRes = await req(`/api/tasks/${taskId}/evidence`, {
    method: 'POST',
    cookie: staff1Cookie,
    body: fd,
    isMultipart: true
  });
  assert.equal(upRes.status, 201);
  assert.equal(upRes.data.evidence.length, 3);
  const photoEvId = upRes.data.evidence[0].id;

  // Staff 3 cannot access task evidence; Staff 1 cannot delete submitted evidence
  assert.equal((await req(`/api/tasks/${taskId}/evidence/${photoEvId}/file`, { cookie: staff3Cookie })).status, 403);
  assert.equal((await req(`/api/tasks/${taskId}/evidence/${photoEvId}`, { method: 'DELETE', cookie: staff1Cookie })).status, 403);

  // Staff 1 submits task for Admin review
  const subRes = await req(`/api/tasks/${taskId}/submit`, {
    method: 'POST',
    cookie: staff1Cookie,
    body: { completion_remarks: 'Collected all signatures and uploaded 2 photos + 1 PDF.' }
  });
  assert.equal(subRes.status, 200);
  assert.equal(subRes.data.task.status, 'Submitted for Review');

  // Admin receives task_submitted notification & previews evidence
  const adminNotifs = await req('/api/notifications', { cookie: adminCookie });
  assert.ok(adminNotifs.data.notifications.some((n) => n.category === 'task_submitted'));

  const previewRes = await req(`/api/tasks/${taskId}/evidence/${photoEvId}/file?inline=1`, { cookie: adminCookie });
  assert.equal(previewRes.status, 200);
  assert.equal(previewRes.headers.get('x-content-type-options'), 'nosniff');

  // Admin rejects submission requesting clearer photo -> Rejected / Rework Required
  const rejectRes = await req(`/api/tasks/${taskId}/review`, {
    method: 'POST',
    cookie: adminCookie,
    body: { decision: 'reject', review_comments: 'Second signature page is cropped, please re-upload.' }
  });
  assert.equal(rejectRes.status, 200);
  assert.equal(rejectRes.data.task.status, 'Rejected / Rework Required');
  assert.equal(rejectRes.data.task.rework_count, 1);

  // Staff 2 (co-assignee) re-submits after rework, Admin approves -> Completed
  const resubRes = await req(`/api/tasks/${taskId}/submit`, {
    method: 'POST',
    cookie: staff2Cookie,
    body: { completion_remarks: 'Verified full signature page and re-submitted.' }
  });
  assert.equal(resubRes.status, 200);

  const approveRes = await req(`/api/tasks/${taskId}/review`, {
    method: 'POST',
    cookie: adminCookie,
    body: { decision: 'approve', review_comments: 'All evidence verified. Approved.' }
  });
  assert.equal(approveRes.status, 200);
  assert.equal(approveRes.data.task.status, 'Completed');
  assert.ok(approveRes.data.task.completed_at);

  // Admin Analytics & Task History Audit Check
  const analyticsRes = await req('/api/tasks/analytics', { cookie: adminCookie });
  assert.equal(analyticsRes.status, 200);
  assert.equal(analyticsRes.data.summary.totalCreated, 1);
  assert.equal(analyticsRes.data.summary.completed, 1);

  const fullDetail = await req(`/api/tasks/${taskId}`, { cookie: adminCookie });
  assert.ok(fullDetail.data.history.length >= 6);
  assert.ok(fullDetail.data.comments.length >= 4);
});
