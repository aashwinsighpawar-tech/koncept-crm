const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const ExcelJS = require('exceljs');
const { createDatabase, runMigrations, setDbForTests } = require('../db');
const { createApp } = require('../app');
const config = require('../config');
const { todayIST, addDays } = require('../utils/dates');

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
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('5-Module Koncept Philosophy CRM: Client Master, Applications, Activities, Productivity, Client 360, Workbook', async () => {
  const today = todayIST();

  // 1. Login as Admin (Partho)
  const adminLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: config.INITIAL_ADMIN.email, password: config.INITIAL_ADMIN.password }
  });
  assert.equal(adminLogin.status, 200);
  const adminCookie = adminLogin.setCookie.split(';')[0];

  // 2. Create Sales RM (Sandeep) and Ops Exec (Shekhar)
  const createSandeep = await req('/api/employees', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      full_name: 'Sandeep Sales',
      email: 'sandeep.test@konceptphilosophy.in',
      password: 'Password@123',
      designation: 'Senior Relationship Manager',
      department: 'Sales',
      team_role: 'sales',
      role: 'staff'
    }
  });
  assert.equal(createSandeep.status, 201);
  const sandeepId = createSandeep.data.employee.id;
  assert.equal(createSandeep.data.employee.team_role, 'sales');

  const createShekhar = await req('/api/employees', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      full_name: 'Shekhar Ops',
      email: 'shekhar.test@konceptphilosophy.in',
      password: 'Password@123',
      designation: 'Operations Executive',
      department: 'Operations',
      team_role: 'ops',
      role: 'staff'
    }
  });
  assert.equal(createShekhar.status, 201);
  const shekharId = createShekhar.data.employee.id;
  assert.equal(createShekhar.data.employee.team_role, 'ops');

  // Admin must still be excluded from employee list
  const empList = await req('/api/employees', { cookie: adminCookie });
  assert.equal(empList.status, 200);
  assert.ok(empList.data.employees.every((e) => e.role_name !== 'admin'));

  // 3. Client Master (CM_XXXX) + Family Tag + Dormant + Orphan Audit
  const c1 = await req('/api/clients', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      full_name: 'Vikram Chopra',
      pan_number: 'ABCDE1234F',
      family_tag: 'Chopra Family',
      primary_rep_label: 'Sandeep',
      assigned_employee_id: sandeepId,
      master_status: 'Active',
      client_status: 'Active'
    }
  });
  assert.equal(c1.status, 201);
  assert.match(c1.data.client.client_code, /^CM_\d{4}$/);
  assert.equal(c1.data.client.family_tag, 'Chopra Family');

  const c2 = await req('/api/clients', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      full_name: 'Meera Chopra',
      family_tag: 'Chopra Family',
      primary_rep_label: 'Sandeep',
      assigned_employee_id: sandeepId,
      master_status: 'Dormant',
      client_status: 'Dormant',
      historical_sip_amount: 55000
    }
  });
  assert.equal(c2.status, 201);

  const cOrphan = await req('/api/clients', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      full_name: 'Orphan Client One',
      family_tag: 'Solo',
      primary_rep_label: null,
      assigned_employee_id: null,
      master_status: 'Prospect',
      client_status: 'Prospect'
    }
  });
  assert.equal(cOrphan.status, 201);

  const auditRes = await req('/api/clients/audit', { cookie: adminCookie });
  assert.equal(auditRes.status, 200);
  assert.equal(auditRes.data.totalClients, 3);
  assert.equal(auditRes.data.orphanCount, 1);
  assert.equal(auditRes.data.missingPanCount, 2);
  assert.equal(auditRes.data.familyCount, 1);

  // 4. Applications Register (APP_XXXX, CRITICAL age priority, Done -> Pending block, Dormant auto-activate)
  const twentyDaysAgo = addDays(today, -20);
  const appOpen = await req('/api/applications', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      date_submitted: twentyDaysAgo,
      client_id: c1.data.client.id,
      action_type: 'SIP - Start',
      scheme_name: 'HDFC Mid-Cap Opportunities Fund',
      amount: 55000,
      frequency: 'Monthly',
      platform: 'CAMS360',
      collected_by_employee_id: sandeepId,
      executed_by_employee_id: shekharId,
      status: 'Pending'
    }
  });
  assert.equal(appOpen.status, 201);
  assert.match(appOpen.data.application.app_code, /^APP_\d{4}$/);
  assert.equal(appOpen.data.application.priority, 'CRITICAL');
  assert.ok(appOpen.data.application.age_days >= 20);

  const appDone = await req('/api/applications', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      date_submitted: today,
      client_id: c2.data.client.id,
      action_type: 'Purchase',
      scheme_name: 'Parag Parikh Flexi Cap Fund',
      amount: 100000,
      frequency: 'One-time',
      platform: 'MFU',
      collected_by_employee_id: sandeepId,
      executed_by_employee_id: shekharId,
      status: 'Done'
    }
  });
  assert.equal(appDone.status, 201);
  assert.equal(appDone.data.application.date_done, today);

  // Done -> Pending regression MUST be blocked
  const regressRes = await req(`/api/applications/${appDone.data.application.id}`, {
    method: 'PATCH',
    cookie: adminCookie,
    body: { status: 'Pending' }
  });
  assert.equal(regressRes.status, 400);
  assert.match(regressRes.data.error, /Other Admin — Rework/i);

  // Purchase on Dormant client should auto-activate Meera Chopra
  const meeraAfterPurchase = await req(`/api/clients/${c2.data.client.id}`, { cookie: adminCookie });
  assert.equal(meeraAfterPurchase.data.client.master_status, 'Active');

  // Rework + 2 additional aged pending apps + SIP - Stop + Redemption on same scheme for risk signal coverage
  for (let idx = 0; idx < 2; idx++) {
    await req('/api/applications', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        date_submitted: twentyDaysAgo,
        client_id: c1.data.client.id,
        action_type: 'Other Admin — Rework',
        amount: 0,
        frequency: 'N/A',
        platform: 'CAMS360',
        collected_by_label: 'Sandeep',
        executed_by_label: 'Shekhar',
        status: 'Stuck',
        notes: `Mandate signature mismatch ${idx + 1}`
      }
    });
  }
  await req('/api/applications', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      date_submitted: today,
      client_id: c1.data.client.id,
      action_type: 'SIP - Stop',
      scheme_name: 'HDFC Mid-Cap Opportunities Fund',
      amount: 10000,
      frequency: 'Monthly',
      platform: 'CAMS360',
      status: 'Done'
    }
  });
  await req('/api/applications', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      date_submitted: today,
      client_id: c1.data.client.id,
      action_type: 'Redemption',
      scheme_name: 'HDFC Mid-Cap Opportunities Fund',
      amount: 45000,
      frequency: 'One-time',
      platform: 'CAMS360',
      status: 'Done'
    }
  });

  // 5. Activities Quick Entry Lookup by PAN and Client Code
  const lookupPan = await req('/api/activities/lookup?q=ABCDE1234F', { cookie: adminCookie });
  assert.equal(lookupPan.status, 200);
  assert.equal(lookupPan.data.matches.length, 1);
  assert.equal(lookupPan.data.matches[0].id, c1.data.client.id);

  const overdueFollowUp = addDays(today, -3);
  const actCreate = await req('/api/activities', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      client_id: c1.data.client.id,
      activity_date: addDays(today, -10),
      employee_id: sandeepId,
      mode: 'Phone',
      activity_type: 'Retention attempt',
      outcome: 'Will follow up',
      next_follow_up_date: overdueFollowUp,
      notes: 'Requested revised portfolio allocation'
    }
  });
  assert.equal(actCreate.status, 201);
  assert.match(actCreate.data.activity.activity_code, /^ACT_\d{4}$/);

  const overdueList = await req('/api/activities?overdue=1', { cookie: adminCookie });
  assert.equal(overdueList.status, 200);
  assert.ok(overdueList.data.activities.some((a) => a.id === actCreate.data.activity.id));

  // 6. Productivity Dashboard (Firm, Sales, Ops)
  const prodRes = await req('/api/productivity?period=month', { cookie: adminCookie });
  assert.equal(prodRes.status, 200);
  assert.ok(prodRes.data.firmOverview);
  assert.ok(prodRes.data.firmOverview.pendingBacklog.count >= 3);
  assert.ok(prodRes.data.redFlags.pendingOver7Days.length >= 1);
  assert.ok(prodRes.data.salesProductivity.some((r) => r.rep_name.startsWith('Sandeep')));
  assert.ok(prodRes.data.opsProductivity.some((r) => r.exec_name.startsWith('Shekhar')));

  // 7. Client 360 + Family Overview + Risk Signals
  const c360 = await req(`/api/clients/${c1.data.client.id}/360`, { cookie: adminCookie });
  assert.equal(c360.status, 200);
  assert.equal(c360.data.familyOverview.length, 2);
  assert.ok(c360.data.riskSignals.some((s) => s.title === 'Full fund exit pattern'));
  assert.ok(c360.data.riskSignals.some((s) => s.title === 'Service breakdown risk'));

  // 8. 5-Tab KP_CRM_v1.xlsx Workbook Export
  const wbRes = await req('/api/reports/kp-crm-workbook', { cookie: adminCookie });
  assert.equal(wbRes.status, 200);
  assert.ok(wbRes.data.subarray(0, 2).toString() === 'PK');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(wbRes.data);
  assert.deepEqual(
    wb.worksheets.map((ws) => ws.name),
    [
      'Client Master',
      'Applications Register',
      'Activities',
      'Productivity Dashboard',
      'Client 360 Summary'
    ]
  );
});
