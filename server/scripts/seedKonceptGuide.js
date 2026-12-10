const { getDb } = require('../db');
const { hashPassword, encryptText, hmacIndex, maskPan } = require('../utils/crypto');
const { todayIST, addDays } = require('../utils/dates');

const db = getDb();
const today = todayIST();

console.log('Applying Koncept Philosophy Team Roster & Appendix Client Master...');

// 1. Mark Partho Chakraborty (Admin) as Director
db.prepare(
  `UPDATE employees SET team_role = 'director', designation = 'Director & Principal Distributor'
   WHERE user_id IN (SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE r.name = 'admin')`
).run();

// 2. Ensure Sales & Ops team from the Guide exist
const staffRole = db.prepare("SELECT id FROM roles WHERE name = 'staff'").get();

const teamRoster = [
  { email: 'sandeep@konceptphilosophy.com', name: 'Sandeep', code: 'EMP-004', desig: 'Sales Executive', dept: 'Sales', teamRole: 'sales' },
  { email: 'aman@konceptphilosophy.com', name: 'Aman', code: 'EMP-005', desig: 'Digital Media & Sales', dept: 'Sales', teamRole: 'sales' },
  { email: 'mansi@konceptphilosophy.com', name: 'Mansi', code: 'EMP-006', desig: 'Accounts & Sales', dept: 'Sales', teamRole: 'sales' },
  { email: 'shekhar@konceptphilosophy.com', name: 'Shekhar', code: 'EMP-007', desig: 'Operations Executive', dept: 'Operations', teamRole: 'ops' },
  { email: 'meenal@konceptphilosophy.com', name: 'Meenal', code: 'EMP-008', desig: 'Operations Executive', dept: 'Operations', teamRole: 'ops' }
];

const empByFirst = new Map();
for (const member of teamRoster) {
  let u = db.prepare('SELECT id FROM users WHERE email = ?').get(member.email);
  let empId;
  if (!u) {
    const ur = db.prepare('INSERT INTO users (email, password_hash, role_id, is_active) VALUES (?, ?, ?, 1)').run(
      member.email,
      hashPassword('Staff@123!'),
      staffRole.id
    );
    const er = db.prepare(
      `INSERT INTO employees (user_id, employee_code, full_name, email, designation, department, joining_date, status, team_role)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)`
    ).run(ur.lastInsertRowid, member.code, member.name, member.email, member.desig, member.dept, addDays(today, -180), member.teamRole);
    empId = er.lastInsertRowid;
  } else {
    const er = db.prepare('SELECT id FROM employees WHERE user_id = ?').get(u.id);
    empId = er.id;
    db.prepare('UPDATE employees SET team_role = ?, designation = ?, department = ? WHERE id = ?').run(
      member.teamRole, member.desig, member.dept, empId
    );
  }
  empByFirst.set(member.name, empId);
}

// 3. Seed Appendix Known PANs, Canonical Names, Family Tags & Dormant Revival Clients
const appendixClients = [
  { code: 'CM_0001', name: 'Sati Anil', pan: 'AKPPA5013N', family: null, rep: 'Sandeep', status: 'Active', hist: 0, notes: 'Canonical spelling (merged Sathy Anil)' },
  { code: 'CM_0002', name: 'Nishu Agarwal', pan: 'ALFPA8683D', family: 'Agrawal family (verify)', rep: 'Sandeep', status: 'Active', hist: 0, notes: 'Revived from dormant book' },
  { code: 'CM_0003', name: 'Akansha Goswami', pan: 'ALNPG0452E', family: 'Goswami family (verify)', rep: 'Sandeep', status: 'Active', hist: 0, notes: 'Verify if related to Archana / Radha Saran Goswami' },
  { code: 'CM_0004', name: 'Jyoti Asati', pan: 'BGFPA0938R', family: null, rep: 'Sandeep', status: 'Active', hist: 0, notes: '' },
  { code: 'CM_0005', name: 'Prashant Kumar Sharma', pan: 'BCJPS0799C', family: null, rep: 'Sandeep', status: 'Active', hist: 0, notes: 'Verify Reena Sharma PAN overlap' },
  { code: 'CM_0006', name: 'Anshu Biswas', pan: 'FRNPB6661R', family: null, rep: 'Sandeep', status: 'Active', hist: 0, notes: '' },
  { code: 'CM_0007', name: 'Swastika Chakraborty', pan: 'ADOPC3168J', family: 'Chakraborty family (verify)', rep: 'Sandeep', status: 'Active', hist: 0, notes: 'Verify family link' },
  { code: 'CM_0008', name: 'Akash Namdev', pan: 'CFMPN4153A', family: null, rep: 'Sandeep', status: 'Active', hist: 0, notes: '' },
  { code: 'CM_0009', name: 'Om Narayn Pandey', pan: 'DXTPN3019K', family: null, rep: 'Sandeep', status: 'Active', hist: 0, notes: '' },
  { code: 'CM_0010', name: 'Sunil Kumar Kala', pan: 'AQPPK1013N', family: null, rep: 'Sandeep', status: 'Active', hist: 0, notes: '' },
  { code: 'CM_0011', name: 'Jagdish Prasad Raikwar', pan: 'ANTPR3919D', family: null, rep: 'Sandeep', status: 'Active', hist: 0, notes: '' },
  { code: 'CM_0012', name: 'Vijendra Singh Rawat', pan: 'EESPS5173C', family: null, rep: 'Sandeep', status: 'Active', hist: 0, notes: '' },
  { code: 'CM_0013', name: 'Rita Shukla', pan: 'DFHPS1830B', family: null, rep: 'Sandeep', status: 'Active', hist: 0, notes: '' },
  { code: 'CM_0014', name: 'Vivek Madhav Kanhere', pan: null, family: 'Kanhere family', rep: 'Sandeep', status: 'Active', hist: 0, notes: 'Collect PAN · Kanhere family ₹10L+ inflows' },
  { code: 'CM_0015', name: 'Devashish Kanhere', pan: null, family: 'Kanhere family', rep: 'Sandeep', status: 'Active', hist: 0, notes: 'Collect PAN' },
  { code: 'CM_0016', name: 'Anjali Kanhere', pan: null, family: 'Kanhere family', rep: 'Sandeep', status: 'Active', hist: 0, notes: 'Collect PAN' },
  { code: 'CM_0017', name: 'Archana Goswami', pan: null, family: 'Goswami family', rep: 'Direct', status: 'Exited', hist: 0, notes: 'Orphan risk: redeemed with Radha Saran Goswami' },
  { code: 'CM_0018', name: 'Goswami Radha Saran', pan: null, family: 'Goswami family', rep: 'Direct', status: 'Exited', hist: 0, notes: 'Orphan risk: redeemed ₹46.5L family pattern' },
  { code: 'CM_0019', name: 'Ranjana Singh', pan: null, family: null, rep: 'Direct', status: 'Exited', hist: 0, notes: 'Orphan client — appeared to redeem ₹3.5L' },
  { code: 'CM_0020', name: 'Nikunj Maheshwari', pan: null, family: null, rep: 'Direct', status: 'Exited', hist: 0, notes: 'Orphan client — ₹3.1L + ALL-UNIT redemption' },
  { code: 'CM_0021', name: 'Vikramaditya Singh (HUF)', pan: null, family: null, rep: 'Direct', status: 'Dormant', hist: 370000, notes: 'Top dormant target: ₹3,70,000/mo lapsed — NOT CONTACTED' },
  { code: 'CM_0022', name: 'Rajiv Mohan Gupta', pan: null, family: null, rep: 'Sandeep', status: 'Dormant', hist: 55000, notes: 'Dormant target: ₹55,000/mo — Under Discussion' },
  { code: 'CM_0023', name: 'Amit Pratap Singh', pan: null, family: null, rep: 'Sandeep', status: 'Dormant', hist: 40000, notes: 'Dormant target: ₹40,000/mo' },
  { code: 'CM_0024', name: 'Aditi Randheer', pan: null, family: null, rep: 'Sandeep', status: 'Dormant', hist: 40000, notes: 'Dormant target: ₹40,000/mo' },
  { code: 'CM_0025', name: 'Akhil Surange', pan: null, family: null, rep: 'Sandeep', status: 'Dormant', hist: 37500, notes: 'Dormant target: ₹37,500/mo' }
];

const clientIdByCode = new Map();
for (const ac of appendixClients) {
  const panHash = ac.pan ? hmacIndex(ac.pan) : null;
  let existing = db.prepare('SELECT id FROM clients WHERE client_code = ?').get(ac.code);
  if (!existing && panHash) {
    existing = db.prepare('SELECT id FROM clients WHERE pan_hash = ?').get(panHash);
  }
  if (!existing) {
    const empId = empByFirst.get(ac.rep) || null;
    const clientStatus = ac.status === 'Exited' ? 'Inactive' : ac.status;
    const ins = db
      .prepare(
        `INSERT INTO clients (
          client_code, full_name, mobile, pan_encrypted, pan_masked, pan_hash,
          family_tag, primary_rep_label, master_status, historical_sip_amount,
          kyc_status, registration_date, assigned_employee_id, client_status, notes
        ) VALUES (?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        ac.code,
        ac.name,
        ac.pan ? encryptText(ac.pan) : null,
        ac.pan ? maskPan(ac.pan) : null,
        panHash,
        ac.family,
        ac.rep,
        ac.status,
        ac.hist,
        ac.pan ? 'Verified' : 'Pending',
        addDays(today, -60),
        empId,
        clientStatus,
        ac.notes
      );
    clientIdByCode.set(ac.code, ins.lastInsertRowid);
  } else {
    clientIdByCode.set(ac.code, existing.id);
  }
}

// 4. Seed sample Applications Register & Activities if empty
const appCount = db.prepare("SELECT COUNT(*) AS cnt FROM applications WHERE app_code LIKE 'APP_%'").get().cnt;
if (appCount < 7) {
  const sandeepId = empByFirst.get('Sandeep');
  const amanId = empByFirst.get('Aman');
  const shekharId = empByFirst.get('Shekhar');
  const meenalId = empByFirst.get('Meenal');

  const seedApps = [
    ['APP_0001', today, clientIdByCode.get('CM_0001'), 'SIP - Start', 'Parag Parikh Flexi Cap Fund', '10492837/12', 25000, 'Monthly', 'CAMS360', sandeepId, 'Sandeep', shekharId, 'Shekhar', 'Done', today, 'Executed same day'],
    ['APP_0002', addDays(today, -2), clientIdByCode.get('CM_0014'), 'Purchase', 'HDFC Mid-Cap Opportunities Fund', '88371234/09', 450000, 'One-time', 'CAMS360', sandeepId, 'Sandeep', shekharId, 'Done', addDays(today, -1), 'Kanhere family lumpsum'],
    ['APP_0003', addDays(today, -6), clientIdByCode.get('CM_0015'), 'Purchase', 'ICICI Prudential Balanced Advantage', '99827162/44', 350000, 'One-time', 'KFintech', sandeepId, 'Sandeep', meenalId, 'Meenal', 'Pending', null, 'Awaiting bank debit confirmation'],
    ['APP_0004', addDays(today, -8), clientIdByCode.get('CM_0004'), 'SIP - Start', 'SBI Small Cap Fund', '55610293/21', 60000, 'Monthly', 'MFU', amanId, 'Aman', shekharId, 'Shekhar', 'Pending', null, 'CRITICAL aging test application'],
    ['APP_0005', addDays(today, -3), clientIdByCode.get('CM_0017'), 'Redemption', 'Axis Bluechip Fund', '33102948/01', 2650000, 'One-time', 'CAMS360', null, 'Direct', meenalId, 'Meenal', 'Done', addDays(today, -3), 'Goswami family outflow'],
    ['APP_0006', addDays(today, -4), clientIdByCode.get('CM_0019'), 'Redemption', 'Kotak Emerging Equity Fund', '77182930/15', 350000, 'One-time', 'KFintech', null, 'Direct', shekharId, 'Shekhar', 'Done', addDays(today, -4), 'Orphan redemption'],
    ['APP_0007', addDays(today, -1), clientIdByCode.get('CM_0008'), 'KYC Update', 'KRA Modification', '', 0, 'N/A', 'IRIS', sandeepId, 'Sandeep', meenalId, 'Meenal', 'In Progress', null, 'Awaiting KRA sync']
  ];

  for (const a of seedApps) {
    try {
      db.prepare(
        `INSERT OR IGNORE INTO applications (
          app_code, date_submitted, client_id, action_type, scheme_name, folio_number,
          amount, frequency, platform, collected_by_employee_id, collected_by_label,
          executed_by_employee_id, executed_by_label, status, date_done, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(...a);
    } catch (e) {
      console.error('Failed application row:', a);
      throw e;
    }
  }
}

const actCount = db.prepare('SELECT COUNT(*) AS cnt FROM activities').get().cnt;
if (actCount === 0) {
  const sandeepId = empByFirst.get('Sandeep');
  const amanId = empByFirst.get('Aman');
  const seedActs = [
    ['ACT_0001', today, clientIdByCode.get('CM_0001'), sandeepId, 'Sandeep', 'Phone', 'Call', 'Converted', null, 'SIP-Start collected for ₹25,000/mo'],
    ['ACT_0002', addDays(today, -2), clientIdByCode.get('CM_0022'), sandeepId, 'Sandeep', 'WhatsApp', 'Pipeline update', 'Interested', addDays(today, -1), 'Discussing ₹55k dormant SIP revival'],
    ['ACT_0003', addDays(today, -3), clientIdByCode.get('CM_0014'), sandeepId, 'Sandeep', 'In Person', 'Meeting', 'Converted', null, 'Family portfolio review with Vivek & Devashish Kanhere'],
    ['ACT_0004', addDays(today, -5), clientIdByCode.get('CM_0023'), amanId, 'Aman', 'Phone', 'Follow-up', 'Needs more info', addDays(today, 2), 'Shared flexi cap fact sheet']
  ];
  for (const ac of seedActs) {
    db.prepare(
      `INSERT INTO activities (activity_code, activity_date, client_id, employee_id, rep_label, mode, activity_type, outcome, next_follow_up_date, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(...ac);
  }
}

console.log('Koncept Philosophy Team Roster & Appendix seeded successfully.');
console.log('  Director : admin@konceptphilosophy.com / ChangeMe@123!');
console.log('  Sales    : sandeep@konceptphilosophy.com, aman@konceptphilosophy.com, mansi@konceptphilosophy.com (Staff@123!)');
console.log('  Ops      : shekhar@konceptphilosophy.com, meenal@konceptphilosophy.com (Staff@123!)');
