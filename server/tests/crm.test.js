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
  let data = null;
  if (ct.includes('application/json')) {
    data = await res.json();
  } else {
    data = Buffer.from(await res.arrayBuffer());
  }
  return { status: res.status, data, setCookie, headers: res.headers };
}

test.before(async () => {
  db = createDatabase(':memory:');
  runMigrations(db);
  setDbForTests(db);
  const app = createApp();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('End-to-end CRM RBAC, Encryption, SIP Monitoring, Portfolio, Reports, and AI tests', async () => {
  const today = todayIST();

  // 1. Unauthenticated access is blocked
  const unauth = await req('/api/clients');
  assert.equal(unauth.status, 401);

  // 2. Admin login
  const badLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: config.INITIAL_ADMIN.email, password: 'WrongPassword!' }
  });
  assert.equal(badLogin.status, 401);

  const adminLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: config.INITIAL_ADMIN.email, password: config.INITIAL_ADMIN.password }
  });
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.data.user.role, 'admin');
  const adminCookie = adminLogin.setCookie.split(';')[0];

  // 3. Create 2 Staff employees
  const staff1Res = await req('/api/employees', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      full_name: 'Neha Kulkarni',
      email: 'neha@konceptphilosophy.com',
      password: 'StaffPassword1!',
      role: 'staff'
    }
  });
  assert.equal(staff1Res.status, 201);
  const emp1Id = staff1Res.data.employee.id;

  const staff2Res = await req('/api/employees', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      full_name: 'Arjun Mehta',
      email: 'arjun@konceptphilosophy.com',
      password: 'StaffPassword2!',
      role: 'staff'
    }
  });
  assert.equal(staff2Res.status, 201);
  const emp2Id = staff2Res.data.employee.id;

  // Admin is excluded from the employee list
  const empListRes = await req('/api/employees', { cookie: adminCookie });
  assert.equal(empListRes.status, 200);
  assert.equal(empListRes.data.employees.length, 2);
  assert.ok(!empListRes.data.employees.some((e) => e.email === config.INITIAL_ADMIN.email));

  // 4. Staff login
  const staff1Login = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'neha@konceptphilosophy.com', password: 'StaffPassword1!' }
  });
  assert.equal(staff1Login.status, 200);
  const staff1Cookie = staff1Login.setCookie.split(';')[0];

  // Staff cannot access Admin dashboard or create employees
  assert.equal((await req('/api/dashboard/admin', { cookie: staff1Cookie })).status, 403);
  assert.equal((await req('/api/admin/audit-logs', { cookie: staff1Cookie })).status, 403);

  // 5. Create clients assigned to emp1 and emp2 with encrypted PAN
  const c1Res = await req('/api/clients', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      full_name: 'Kavita Rao',
      mobile: '+91 98260 10001',
      email: 'kavita@example.in',
      pan_number: 'ABCDE1234F',
      kyc_status: 'Verified',
      assigned_employee_id: emp1Id,
      consent_email: true,
      consent_whatsapp: false
    }
  });
  assert.equal(c1Res.status, 201);
  const client1Id = c1Res.data.client.id;

  // Verify PAN is encrypted in raw SQLite row
  const rawC1 = db.prepare('SELECT pan_encrypted, pan_masked FROM clients WHERE id = ?').get(client1Id);
  assert.ok(rawC1.pan_encrypted && !rawC1.pan_encrypted.includes('ABCDE1234F'));
  assert.equal(rawC1.pan_masked, 'AB***1***F');

  const c2Res = await req('/api/clients', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      full_name: 'Ramesh Iyer',
      mobile: '+91 98260 10002',
      pan_number: 'FGHIJ5678K',
      assigned_employee_id: emp2Id
    }
  });
  assert.equal(c2Res.status, 201);
  const client2Id = c2Res.data.client.id;

  // Staff 1 can view Client 1, CANNOT view Client 2
  const s1List = await req('/api/clients', { cookie: staff1Cookie });
  assert.equal(s1List.data.clients.length, 1);
  assert.equal(s1List.data.clients[0].id, client1Id);
  assert.equal((await req(`/api/clients/${client2Id}`, { cookie: staff1Cookie })).status, 403);
  assert.equal((await req(`/api/clients/${client1Id}`, { cookie: staff1Cookie })).status, 200);

  // 6. Mutual Fund Scheme & SIP Monitoring (today, 5d, ended != redeemed)
  const schRes = await req('/api/sips/schemes', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      scheme_code: 'TEST-EQ-01',
      amc_name: 'PPFAS Mutual Fund',
      scheme_name: 'Parag Parikh Flexi Cap Fund',
      category: 'Equity'
    }
  });
  assert.equal(schRes.status, 201);
  const schemeId = schRes.data.scheme.id;

  // Staff cannot create SIPs
  const staffCreateSip = await req('/api/sips', {
    method: 'POST',
    cookie: staff1Cookie,
    body: {
      client_id: client1Id,
      scheme_id: schemeId,
      folio_reference: 'F-001',
      sip_amount: 10000,
      sip_start_date: addDays(today, -365),
      sip_end_date: today
    }
  });
  assert.equal(staffCreateSip.status, 403);

  // Admin creates SIP ending today, SIP ending in 4 days, and SIP ended yesterday
  await req('/api/sips', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      client_id: client1Id,
      scheme_id: schemeId,
      folio_reference: 'F-TODAY',
      sip_amount: 15000,
      sip_start_date: addDays(today, -365),
      sip_end_date: today
    }
  });
  await req('/api/sips', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      client_id: client1Id,
      scheme_id: schemeId,
      folio_reference: 'F-4DAYS',
      sip_amount: 10000,
      sip_start_date: addDays(today, -180),
      sip_end_date: addDays(today, 4)
    }
  });
  const endedSip = await req('/api/sips', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      client_id: client2Id,
      scheme_id: schemeId,
      folio_reference: 'F-ENDED',
      sip_amount: 5000,
      sip_start_date: addDays(today, -400),
      sip_end_date: addDays(today, -2)
    }
  });
  assert.equal(endedSip.data.sip.sip_status, 'Ended');
  assert.equal(endedSip.data.sip.end_holding_status, 'Units Retained (Not Redeemed)');

  const sipSum = await req('/api/sips/summary', { cookie: adminCookie });
  assert.equal(sipSum.data.endingToday, 1);
  assert.equal(sipSum.data.endingWithin5Days, 2);
  assert.equal(sipSum.data.totalActiveSips, 2);
  assert.equal(sipSum.data.totalMonthlySipAmount, 25000);
  assert.equal(sipSum.data.expiredOrDiscontinued, 1);

  // 7. Portfolio honest calculation check (missing valuation -> null returns/XIRR; verified -> computed)
  const emptyPort = await req(`/api/clients/${client1Id}/portfolio`, { cookie: adminCookie });
  assert.equal(emptyPort.data.absoluteReturns, null);
  assert.equal(emptyPort.data.xirr, null);

  const folioRes = await req(`/api/clients/${client1Id}/folios`, {
    method: 'POST',
    cookie: adminCookie,
    body: {
      scheme_id: schemeId,
      folio_number: 'F-TODAY',
      invested_amount: 100000,
      current_value: 112000,
      valuation_date: today
    }
  });
  assert.equal(folioRes.status, 201);
  await req(`/api/clients/${client1Id}/transactions`, {
    method: 'POST',
    cookie: adminCookie,
    body: {
      folio_id: folioRes.data.folio.id,
      tx_type: 'Lumpsum',
      tx_date: addDays(today, -365),
      amount: 100000
    }
  });
  const verifiedPort = await req(`/api/clients/${client1Id}/portfolio`, { cookie: adminCookie });
  assert.equal(verifiedPort.data.absoluteReturns, 12000);
  assert.ok(verifiedPort.data.xirr > 11 && verifiedPort.data.xirr < 13);

  // 8. Follow-ups & Staff Completion
  const fuRes = await req('/api/followups', {
    method: 'POST',
    cookie: staff1Cookie,
    body: {
      client_id: client1Id,
      follow_up_date: today,
      purpose: 'Review SIP ending today'
    }
  });
  assert.equal(fuRes.status, 201);
  const fuDone = await req(`/api/followups/${fuRes.data.followUp.id}`, {
    method: 'PATCH',
    cookie: staff1Cookie,
    body: {
      status: 'Completed',
      contact_outcome: 'Renewed for 3 years',
      schedule_next: true,
      next_follow_up_date: addDays(today, 30)
    }
  });
  assert.equal(fuDone.data.followUp.status, 'Completed');

  // 9. Public Lead Capture -> Lead Conversion
  const pubLead = await req('/api/leads/public', {
    method: 'POST',
    body: {
      name: 'Meera Nair',
      email: 'meera.nair@example.in',
      phone: '+91 98260 99887',
      goal: 'Start a SIP',
      is_adult: true
    }
  });
  assert.equal(pubLead.status, 201);
  const convRes = await req(`/api/leads/${pubLead.data.id}/convert`, {
    method: 'POST',
    cookie: adminCookie,
    body: {}
  });
  assert.equal(convRes.status, 201);
  assert.ok(convRes.data.client_id);

  // 10. Admin Dashboard Live DB Numbers
  const adminDash = await req('/api/dashboard/admin', { cookie: adminCookie });
  assert.equal(adminDash.status, 200);
  assert.equal(adminDash.data.clientAnalytics.totalClients, 3);
  assert.equal(adminDash.data.sipAnalytics.endingToday, 1);

  // 11. Reports Excel & PDF Exports
  const xlsxRes = await req('/api/reports/clients?format=xlsx', { cookie: adminCookie });
  assert.equal(xlsxRes.status, 200);
  assert.ok(xlsxRes.headers.get('content-type').includes('spreadsheetml'));
  assert.ok(xlsxRes.data.length > 500);

  const pdfRes = await req('/api/reports/sips?format=pdf', { cookie: adminCookie });
  assert.equal(pdfRes.status, 200);
  assert.ok(pdfRes.headers.get('content-type').includes('application/pdf'));
  assert.equal(pdfRes.data.slice(0, 4).toString(), '%PDF');

  // 12. AI Assistant Live DB Query & Consequential Action Auth Gate
  const aiRes = await req('/api/ai/query', {
    method: 'POST',
    cookie: adminCookie,
    body: { query: 'How many clients do we have?' }
  });
  assert.equal(aiRes.status, 200);
  assert.equal(aiRes.data.data.totalClients, 3);

  const aiStaffPropose = await req('/api/ai/actions/propose', {
    method: 'POST',
    cookie: staff1Cookie,
    body: { actionType: 'reassign_client', targetId: client1Id, payload: { assigned_employee_id: emp2Id } }
  });
  assert.equal(aiStaffPropose.status, 403);

  // 13. Staff deactivation revokes existing session immediately
  const deact = await req(`/api/employees/${emp1Id}`, {
    method: 'PATCH',
    cookie: adminCookie,
    body: { status: 'inactive' }
  });
  assert.equal(deact.status, 200);
  const afterDeact = await req('/api/auth/me', { cookie: staff1Cookie });
  assert.equal(afterDeact.status, 401);
});
