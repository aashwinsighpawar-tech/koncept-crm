const { getDb } = require('../db');
const { hashPassword, encryptText, hmacIndex, maskPan } = require('../utils/crypto');
const { todayIST, addDays } = require('../utils/dates');
const { syncSipAndFollowupStatuses } = require('../services/sipMonitorService');

const db = getDb();
const today = todayIST();

console.log('Seeding realistic demo records for testing...');

// 1. Ensure 2 Staff Relationship Managers exist
const staffRole = db.prepare('SELECT id FROM roles WHERE name = ?').get('staff');
const staffSeeds = [
  { email: 'ananya.sharma@konceptphilosophy.com', name: 'Ananya Sharma', code: 'EMP-002', phone: '+91 98260 11223', desig: 'Senior Relationship Manager', euin: 'E356395-01' },
  { email: 'rohit.verma@konceptphilosophy.com', name: 'Rohit Verma', code: 'EMP-003', phone: '+91 98260 44556', desig: 'Relationship Manager', euin: 'E356395-02' }
];

const empIds = [];
for (const s of staffSeeds) {
  let u = db.prepare('SELECT id FROM users WHERE email = ?').get(s.email);
  if (!u) {
    const ur = db.prepare('INSERT INTO users (email, password_hash, role_id, is_active) VALUES (?, ?, ?, 1)').run(
      s.email,
      hashPassword('Staff@123!'),
      staffRole.id
    );
    const er = db.prepare(
      `INSERT INTO employees (user_id, employee_code, full_name, phone, email, designation, department, arn_euin, joining_date, status)
       VALUES (?, ?, ?, ?, ?, ?, 'Wealth Advisory', ?, ?, 'active')`
    ).run(ur.lastInsertRowid, s.code, s.name, s.phone, s.email, s.desig, s.euin, addDays(today, -365));
    empIds.push(er.lastInsertRowid);
  } else {
    const er = db.prepare('SELECT id FROM employees WHERE user_id = ?').get(u.id);
    empIds.push(er.id);
  }
}

// 2. Seed Indian Mutual Fund Schemes
const schemeSeeds = [
  ['PPFAS-FC-G', 'PPFAS Mutual Fund', 'Parag Parikh Flexi Cap Fund - Regular Plan (Growth)', 'Equity', 'Flexi Cap', 'Very High', 'INF879O01019', 82.45],
  ['HDFC-MC-G', 'HDFC Mutual Fund', 'HDFC Mid-Cap Opportunities Fund - Regular Plan (Growth)', 'Equity', 'Mid Cap', 'Very High', 'INF179K01CR2', 185.32],
  ['ICICI-BAF-G', 'ICICI Prudential Mutual Fund', 'ICICI Prudential Balanced Advantage Fund - Regular (Growth)', 'Hybrid', 'Dynamic Asset Allocation', 'Moderately High', 'INF109K01BH5', 71.18],
  ['SBI-SC-G', 'SBI Mutual Fund', 'SBI Small Cap Fund - Regular Plan (Growth)', 'Equity', 'Small Cap', 'Very High', 'INF200K01T28', 176.90],
  ['AXIS-ST-G', 'Axis Mutual Fund', 'Axis Short Term Fund - Regular Plan (Growth)', 'Debt', 'Short Duration', 'Moderate', 'INF846K01644', 30.14],
  ['KOTAK-EF-G', 'Kotak Mahindra Mutual Fund', 'Kotak Equity Hybrid Fund - Regular Plan (Growth)', 'Hybrid', 'Aggressive Hybrid', 'Very High', 'INF174K01369', 61.55]
];

const schemeIds = [];
for (const sc of schemeSeeds) {
  db.prepare(
    `INSERT OR IGNORE INTO mutual_fund_schemes (scheme_code, amc_name, scheme_name, category, sub_category, risk_level, isin, latest_nav, nav_date)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(...sc, today);
  const row = db.prepare('SELECT id FROM mutual_fund_schemes WHERE scheme_code = ?').get(sc[0]);
  schemeIds.push(row.id);
}

// 3. Seed Clients (including family relationship)
const clientSeeds = [
  {
    code: 'KP-1001',
    name: 'Rajeshwari Tiwari',
    mobile: '+91 98930 10101',
    email: 'rajeshwari.tiwari@example.in',
    address: 'E-4/72 Arera Colony, Bhopal 462016',
    dob: '1978-05-14',
    pan: 'ABCPT1234K',
    kyc: 'Verified',
    reg: addDays(today, -180),
    emp: empIds[0],
    status: 'Active',
    obj: 'Retirement corpus & daughter higher education',
    risk: 'Moderately Aggressive',
    cw: 1,
    ce: 1,
    lastContact: addDays(today, -6)
  },
  {
    code: 'KP-1002',
    name: 'Vikramaditya Tiwari',
    mobile: '+91 98930 10102',
    email: 'vikram.tiwari@example.in',
    address: 'E-4/72 Arera Colony, Bhopal 462016',
    dob: '1976-09-22',
    pan: 'ABCPT5678M',
    kyc: 'Verified',
    reg: addDays(today, -180),
    emp: empIds[0],
    status: 'Active',
    obj: 'Long-term wealth creation & tax saving',
    risk: 'Aggressive',
    cw: 1,
    ce: 1,
    lastContact: addDays(today, -35)
  },
  {
    code: 'KP-1003',
    name: 'Dr. Meenakshi Deshmukh',
    mobile: '+91 94250 20203',
    email: 'meenakshi.d@example.in',
    address: '21 Shamla Hills, Bhopal 462002',
    dob: '1983-12-07',
    pan: 'BGHPD9012R',
    kyc: 'Verified',
    reg: addDays(today, -10),
    emp: empIds[1],
    status: 'Active',
    obj: 'Balanced wealth growth with liquidity buffer',
    risk: 'Moderate',
    cw: 0,
    ce: 1,
    lastContact: null
  },
  {
    code: 'KP-1004',
    name: 'Suresh Chandra Agrawal',
    mobile: '+91 98270 30304',
    email: 'suresh.agrawal@example.in',
    address: '14 MP Nagar Zone II, Bhopal 462011',
    dob: '1965-03-19',
    pan: 'AACPA4411D',
    kyc: 'Pending',
    reg: addDays(today, -45),
    emp: empIds[1],
    status: 'Requires Attention',
    obj: 'Capital preservation & regular post-retirement income',
    risk: 'Conservative',
    cw: 1,
    ce: 1,
    lastContact: addDays(today, -40)
  }
];

const clientIds = [];
for (const c of clientSeeds) {
  let row = db.prepare('SELECT id FROM clients WHERE client_code = ?').get(c.code);
  if (!row) {
    const ins = db.prepare(
      `INSERT INTO clients (
        client_code, full_name, mobile, email, residential_address, date_of_birth,
        pan_encrypted, pan_masked, pan_hash, kyc_status, registration_date,
        assigned_employee_id, client_status, investment_objectives, risk_profile,
        consent_whatsapp, consent_email, consent_sms, consent_updated_at, last_contacted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, datetime('now'), ?)`
    ).run(
      c.code, c.name, c.mobile, c.email, c.address, c.dob,
      encryptText(c.pan), maskPan(c.pan), hmacIndex(c.pan), c.kyc, c.reg,
      c.emp, c.status, c.obj, c.risk, c.cw, c.ce, c.lastContact
    );
    clientIds.push(ins.lastInsertRowid);
  } else {
    clientIds.push(row.id);
  }
}

// Family group for Tiwari family
const existingFam = db.prepare("SELECT id FROM family_groups WHERE family_name = 'Tiwari Family'").get();
if (!existingFam) {
  const fg = db.prepare("INSERT INTO family_groups (family_name, head_client_id, notes) VALUES ('Tiwari Family', ?, 'Joint wealth planning household')").run(clientIds[0]);
  db.prepare("INSERT OR IGNORE INTO family_members (family_group_id, client_id, relationship) VALUES (?, ?, 'Self')").run(fg.lastInsertRowid, clientIds[0]);
  db.prepare("INSERT OR IGNORE INTO family_members (family_group_id, client_id, relationship) VALUES (?, ?, 'Spouse')").run(fg.lastInsertRowid, clientIds[1]);
}

// 4. Folios & Verified Transactions (only where real cost+valuation exist)
const existingFolio = db.prepare('SELECT COUNT(*) AS cnt FROM folios').get().cnt;
if (existingFolio === 0) {
  const f1 = db.prepare(
    `INSERT INTO folios (client_id, scheme_id, folio_number, holding_mode, units, invested_amount, current_value, valuation_date, valuation_source)
     VALUES (?, ?, '10492837/12', 'Single', 6250.5, 420000, 515354, ?, 'RTA CAS Verified')`
  ).run(clientIds[0], schemeIds[0], today).lastInsertRowid;

  const f2 = db.prepare(
    `INSERT INTO folios (client_id, scheme_id, folio_number, holding_mode, units, invested_amount, current_value, valuation_date, valuation_source)
     VALUES (?, ?, '99827162/44', 'Joint', 4100.0, 250000, 291838, ?, 'RTA CAS Verified')`
  ).run(clientIds[0], schemeIds[2], today).lastInsertRowid;

  db.prepare(
    `INSERT INTO portfolio_transactions (folio_id, client_id, tx_type, tx_date, amount, units, nav, source)
     VALUES (?, ?, 'Lumpsum', ?, 200000, 3100, 64.5, 'RTA CAS Verified'),
            (?, ?, 'Additional Purchase', ?, 220000, 3150.5, 69.8, 'RTA CAS Verified'),
            (?, ?, 'Lumpsum', ?, 250000, 4100, 60.97, 'RTA CAS Verified')`
  ).run(f1, clientIds[0], addDays(today, -450), f1, clientIds[0], addDays(today, -200), f2, clientIds[0], addDays(today, -360));

  // 5. SIPs covering ending today, 4 days, 9 days, 14 days, 25 days, long-term, failed, and ended
  const sipData = [
    [clientIds[0], f1, schemeIds[0], empIds[0], '10492837/12', 'Parag Parikh Flexi Cap Fund - Regular Plan (Growth)', 25000, addDays(today, -365), today, 'Monthly', today, 'Active', 'Success', null],
    [clientIds[0], f2, schemeIds[2], empIds[0], '99827162/44', 'ICICI Prudential Balanced Advantage Fund - Regular (Growth)', 15000, addDays(today, -360), addDays(today, 4), 'Monthly', addDays(today, 4), 'Active', 'Success', null],
    [clientIds[1], null, schemeIds[1], empIds[0], '88371234/09', 'HDFC Mid-Cap Opportunities Fund - Regular Plan (Growth)', 30000, addDays(today, -720), addDays(today, 9), 'Monthly', addDays(today, 9), 'Active', 'Success', null],
    [clientIds[2], null, schemeIds[3], empIds[1], '55610293/21', 'SBI Small Cap Fund - Regular Plan (Growth)', 20000, addDays(today, -180), addDays(today, 14), 'Monthly', addDays(today, 14), 'Active', 'Success', null],
    [clientIds[2], null, schemeIds[5], empIds[1], '77182930/15', 'Kotak Equity Hybrid Fund - Regular Plan (Growth)', 12000, addDays(today, -90), addDays(today, 25), 'Monthly', addDays(today, 25), 'Active', 'Success', null],
    [clientIds[1], null, schemeIds[0], empIds[0], '10492999/88', 'Parag Parikh Flexi Cap Fund - Regular Plan (Growth)', 40000, addDays(today, -120), addDays(today, 730), 'Monthly', addDays(today, 12), 'Active', 'Success', null],
    [clientIds[3], null, schemeIds[4], empIds[1], '33102948/01', 'Axis Short Term Fund - Regular Plan (Growth)', 10000, addDays(today, -200), addDays(today, 180), 'Monthly', addDays(today, 5), 'Failed/Bounced', 'Bounced', 'Insufficient bank balance on NACH debit'],
    [clientIds[3], null, schemeIds[2], empIds[1], '33102948/02', 'ICICI Prudential Balanced Advantage Fund - Regular (Growth)', 15000, addDays(today, -400), addDays(today, -10), 'Monthly', null, 'Ended', 'Success', null]
  ];

  for (const s of sipData) {
    db.prepare(
      `INSERT INTO sips (client_id, folio_id, scheme_id, assigned_employee_id, folio_reference, scheme_name_snapshot, sip_amount, sip_start_date, sip_end_date, sip_frequency, next_installment_date, sip_status, last_installment_status, failure_reason)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(...s);
  }

  // 6. Follow-ups & Tasks
  db.prepare(
    `INSERT INTO follow_ups (client_id, assigned_employee_id, follow_up_date, purpose, status, last_contacted_date, notes)
     VALUES (?, ?, ?, 'SIP renewal review for Parag Parikh Flexi Cap ending today', 'Pending', ?, 'Call post 4 PM IST'),
            (?, ?, ?, 'Annual portfolio rebalancing & goal check-in', 'Overdue', ?, 'Client requested revised asset split'),
            (?, ?, ?, 'Welcome onboarding call & KYC document verification', 'Scheduled', NULL, 'First contact pending'),
            (?, ?, ?, 'NACH mandate re-presentation for bounced Axis Short Term SIP', 'Overdue', ?, 'Urgent bank mandate check'),
            (?, ?, ?, 'Quarterly portfolio review completed', 'Completed', ?, 'Client satisfied with asset allocation')`
  ).run(
    clientIds[0], empIds[0], today, addDays(today, -6),
    clientIds[1], empIds[0], addDays(today, -3), addDays(today, -35),
    clientIds[2], empIds[1], addDays(today, 1),
    clientIds[3], empIds[1], addDays(today, -2), addDays(today, -40),
    clientIds[0], empIds[0], addDays(today, -6), addDays(today, -6)
  );

  db.prepare(
    `INSERT INTO tasks (client_id, assigned_employee_id, title, description, task_type, priority, status, due_date)
     VALUES (?, ?, 'Prepare SIP renewal form for Tiwari folio', 'Confirm step-up option before renewal', 'SIP Renewal', 'High', 'Pending', ?),
            (?, ?, 'Collect KRA KYC update proof from Suresh Agrawal', 'Required before next lumpsum', 'KYC Update', 'Urgent', 'Pending', ?),
            (?, ?, 'Send quarterly CAS summary', 'Email verified PDF statement', 'Service Request', 'Medium', 'Completed', ?)`
  ).run(
    clientIds[0], empIds[0], today,
    clientIds[3], empIds[1], addDays(today, -1),
    clientIds[1], empIds[0], addDays(today, -5)
  );

  // 7. Leads
  db.prepare(
    `INSERT INTO leads (name, phone, email, lead_source, enquiry_date, assigned_employee_id, interest_level, follow_up_date, lead_status, goal, notes)
     VALUES ('Siddharth Malhotra', '+91 98261 77889', 'siddharth.m@example.in', 'Website', ?, ?, 'Hot', ?, 'Interested', 'Start a SIP', 'Looking for ₹25,000/month SIP'),
            ('Priya Nair', '+91 98261 88990', 'priya.nair@example.in', 'Referral', ?, ?, 'Warm', ?, 'Follow-up Required', 'Plan for retirement', 'Referred by Rajeshwari Tiwari'),
            ('Amitabh Joshi', '+91 98261 66554', 'amitabh.j@example.in', 'WhatsApp', ?, ?, 'Warm', ?, 'New', 'Tax planning', 'ELSS inquiry')`
  ).run(
    addDays(today, -4), empIds[0], today,
    addDays(today, -8), empIds[1], addDays(today, 1),
    today, empIds[0], addDays(today, 1)
  );
}

syncSipAndFollowupStatuses(db, today);
console.log('Demo seed complete.');
console.log('  Admin login : admin@konceptphilosophy.com / ChangeMe@123!');
console.log('  Staff logins: ananya.sharma@konceptphilosophy.com / Staff@123!');
console.log('                rohit.verma@konceptphilosophy.com / Staff@123!');
