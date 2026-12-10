const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createDatabase, runMigrations, setDbForTests } = require('../db');
const { createApp } = require('../app');
const config = require('../config');

let server;
let baseUrl;
let db;

async function req(path, { method = 'GET', body, cookie, headers = {} } = {}) {
  const h = { ...headers };
  if (cookie) h.Cookie = cookie;
  if (body) h['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: h,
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
  server = http.createServer(createApp());
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('n8n consultation webhook -> CRM lead ingestion and admin settings', async () => {
  // 1. Public config exposes webhookUrl without secret
  const pubCfg = await req('/api/leads/n8n-config');
  assert.equal(pubCfg.status, 200);
  assert.equal(pubCfg.data.enabled, true);
  assert.ok(pubCfg.data.webhookUrl);
  assert.equal(pubCfg.data.webhookSecret, undefined);

  // 2. Reject missing or invalid x-n8n-webhook-secret
  const unauth = await req('/api/leads/webhook', {
    method: 'POST',
    body: { name: 'Riya Kapoor', email: 'riya@example.com' }
  });
  assert.equal(unauth.status, 401);

  const badSecret = await req('/api/leads/webhook', {
    method: 'POST',
    headers: { 'x-n8n-webhook-secret': 'wrong-secret' },
    body: { name: 'Riya Kapoor', email: 'riya@example.com' }
  });
  assert.equal(badSecret.status, 401);

  // 3. Reject missing phone or under-18 consultation booking on /public and /webhook
  const missingPhone = await req('/api/leads/public', {
    method: 'POST',
    body: { name: 'Riya Kapoor', email: 'riya@example.com', goal: 'Start a SIP', is_adult: true }
  });
  assert.equal(missingPhone.status, 400);

  const under18 = await req('/api/leads/public', {
    method: 'POST',
    body: { name: 'Riya Kapoor', email: 'riya@example.com', phone: '+919826400111', goal: 'Start a SIP', is_adult: false }
  });
  assert.equal(under18.status, 400);

  // 3b. Valid public consultation booking normalizes 10-digit mobile number and saves to leads
  const pubOk = await req('/api/leads/public', {
    method: 'POST',
    body: { name: 'Aarav Sharma', email: 'aarav@example.com', phone: '9826423145', goal: 'Start a SIP', is_adult: true }
  });
  assert.equal(pubOk.status, 201);
  assert.equal(pubOk.data.phone, '+919826423145');

  // 4. Valid n8n webhook adds lead into CRM and notifies admins
  const okRes = await req('/api/leads/webhook', {
    method: 'POST',
    headers: { 'x-n8n-webhook-secret': config.N8N_WEBHOOK_SECRET },
    body: {
      name: 'Riya Kapoor',
      email: 'riya@example.com',
      phone: '+919826400111',
      goal: 'Plan for retirement',
      is_adult: true,
      lead_source: 'Website',
      interest_level: 'Hot',
      n8n_execution_id: 'exec-42'
    }
  });
  assert.equal(okRes.status, 201);
  assert.equal(okRes.data.via, 'n8n');
  assert.equal(okRes.data.lead.name, 'Riya Kapoor');
  assert.equal(okRes.data.lead.interest_level, 'Hot');
  assert.equal(okRes.data.lead.lead_source, 'Website');

  // 4. Admin can see the lead in CRM and manage n8n settings
  const adminLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: config.INITIAL_ADMIN.email, password: config.INITIAL_ADMIN.password }
  });
  assert.equal(adminLogin.status, 200);
  const cookie = adminLogin.setCookie.split(';')[0];

  const leadsList = await req('/api/leads?source=Website', { cookie });
  assert.equal(leadsList.status, 200);
  assert.equal(leadsList.data.leads.length, 2);
  assert.ok(leadsList.data.leads.some((l) => l.email === 'aarav@example.com' && l.phone === '+919826423145'));
  assert.ok(leadsList.data.leads.some((l) => l.email === 'riya@example.com' && l.phone === '+919826400111'));

  const n8nSettings = await req('/api/admin/n8n', { cookie });
  assert.equal(n8nSettings.status, 200);
  assert.equal(n8nSettings.data.webhookSecret, config.N8N_WEBHOOK_SECRET);

  const updateRes = await req('/api/admin/n8n', {
    method: 'PUT',
    cookie,
    body: {
      enabled: true,
      webhookUrl: 'http://localhost:5678/webhook/koncept-consultation',
      webhookSecret: 'new-custom-n8n-secret-1234'
    }
  });
  assert.equal(updateRes.status, 200);

  // Old secret now fails, new secret works
  const oldReject = await req('/api/leads/webhook', {
    method: 'POST',
    headers: { 'x-n8n-webhook-secret': config.N8N_WEBHOOK_SECRET },
    body: { name: 'Old Secret', email: 'old@example.com' }
  });
  assert.equal(oldReject.status, 401);

  const newAccept = await req('/api/leads/webhook', {
    method: 'POST',
    headers: { 'x-n8n-webhook-secret': 'new-custom-n8n-secret-1234' },
    body: { name: 'Kabir Verma', email: 'kabir@example.com', phone: '09826400222', goal: 'Start a SIP', is_adult: true }
  });
  assert.equal(newAccept.status, 201);
  assert.equal(newAccept.data.lead.phone, '+919826400222');
});
