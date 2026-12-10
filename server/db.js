const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');
const { hashPassword } = require('./utils/crypto');

let dbInstance = null;

function createDatabase(dbPath = config.DB_PATH) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA busy_timeout = 5000;');
  return db;
}

function getDb() {
  if (!dbInstance) {
    dbInstance = createDatabase(config.DB_PATH);
    runMigrations(dbInstance);
  }
  return dbInstance;
}

function setDbForTests(db) {
  dbInstance = db;
}

function runMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const migrationsDir = path.join(__dirname, 'migrations');
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const appliedRows = db.prepare('SELECT version FROM schema_migrations').all();
  const applied = new Set(appliedRows.map((r) => r.version));

  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    db.exec('BEGIN;');
    try {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(file);
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  ensureBaseData(db);
}

function ensureBaseData(db) {
  const adminPerms = JSON.stringify([
    'clients:read_all',
    'clients:write',
    'clients:assign',
    'clients:delete',
    'employees:manage',
    'sips:read_all',
    'sips:manage',
    'followups:read_all',
    'followups:manage_all',
    'leads:read_all',
    'leads:manage_all',
    'analytics:admin',
    'reports:export',
    'settings:manage',
    'audit:read',
    'ai:query',
    'ai:execute'
  ]);

  const staffPerms = JSON.stringify([
    'clients:read_assigned',
    'clients:write_assigned',
    'sips:read_assigned',
    'followups:manage_assigned',
    'tasks:manage_assigned',
    'leads:manage_assigned',
    'analytics:staff',
    'reports:export_assigned',
    'ai:query'
  ]);

  db.prepare(
    `INSERT OR IGNORE INTO roles (name, description, permissions_json) VALUES (?, ?, ?)`
  ).run('admin', 'Administrator with full CRM access', adminPerms);

  db.prepare(
    `INSERT OR IGNORE INTO roles (name, description, permissions_json) VALUES (?, ?, ?)`
  ).run('staff', 'Relationship Manager / Staff with assigned-client access', staffPerms);

  const adminRole = db.prepare('SELECT id FROM roles WHERE name = ?').get('admin');
  const existingAdmin = db
    .prepare('SELECT id FROM users WHERE role_id = ? LIMIT 1')
    .get(adminRole.id);

  if (!existingAdmin) {
    const email = config.INITIAL_ADMIN.email.toLowerCase();
    const passwordHash = hashPassword(config.INITIAL_ADMIN.password);
    const info = db
      .prepare('INSERT INTO users (email, password_hash, role_id, is_active) VALUES (?, ?, ?, 1)')
      .run(email, passwordHash, adminRole.id);

    db.prepare(
      `INSERT INTO employees (user_id, employee_code, full_name, email, designation, department, team_role, arn_euin, joining_date, status)
       VALUES (?, ?, ?, ?, ?, ?, 'director', ?, date('now'), 'active')`
    ).run(
      info.lastInsertRowid,
      'EMP-001',
      config.INITIAL_ADMIN.name,
      email,
      'Director & Principal Distributor',
      'Executive',
      config.FIRM_ARN
    );
  }

  const defaultRules = [
    [
      'sip_ending_today',
      'SIP Ending Today Alert',
      'Notify assigned RM and Admin when an active SIP reaches its scheduled end date today.',
      'sip_ending_today',
      1,
      '["in_app"]',
      0
    ],
    [
      'sip_ending_soon',
      'SIP Ending Soon Alert',
      'Notify assigned RM when an active SIP is scheduled to end within the configured threshold days.',
      'sip_ending_soon',
      1,
      '["in_app"]',
      15
    ],
    [
      'sip_failed',
      'Failed / Bounced SIP Installment',
      'Alert RM and Admin immediately when a SIP installment is recorded as Failed/Bounced.',
      'sip_failed',
      1,
      '["in_app"]',
      0
    ],
    [
      'followup_upcoming',
      'Upcoming Follow-up Reminder',
      'Remind assigned RM about follow-ups scheduled for today.',
      'followup_upcoming',
      1,
      '["in_app"]',
      0
    ],
    [
      'followup_overdue',
      'Overdue Follow-up Escalation',
      'Alert assigned RM and Admin when follow-ups pass their scheduled date without completion.',
      'followup_overdue',
      1,
      '["in_app"]',
      0
    ],
    [
      'client_assigned',
      'New Client Assignment',
      'Notify employee when a client is assigned or reassigned to them.',
      'client_assigned',
      1,
      '["in_app"]',
      0
    ],
    [
      'lead_new',
      'New Lead Captured',
      'Notify Admins and assigned RM when a new website or referral lead arrives.',
      'lead_new',
      1,
      '["in_app"]',
      0
    ],
    [
      'client_important_date',
      'Client Birthday / Important Date',
      'Notify assigned RM of client birthdays occurring today (respecting consent for outbound wishes).',
      'client_important_date',
      1,
      '["in_app"]',
      0
    ],
    [
      'task_assigned',
      'New Task Assigned',
      'Notify staff member(s) when a new task is allotted or reassigned to them.',
      'task_assigned',
      1,
      '["in_app"]',
      0
    ],
    [
      'task_deadline_approaching',
      'Task Deadline Approaching',
      'Notify assigned staff when an open task deadline is within threshold days.',
      'task_deadline_approaching',
      1,
      '["in_app"]',
      2
    ],
    [
      'task_overdue',
      'Task Overdue Alert',
      'Notify assigned staff and Admin when an open task passes its deadline.',
      'task_overdue',
      1,
      '["in_app"]',
      0
    ],
    [
      'task_submitted',
      'Task Submitted for Review',
      'Notify Admin when staff submits a task with completion proof for verification.',
      'task_submitted',
      1,
      '["in_app"]',
      0
    ],
    [
      'task_reviewed',
      'Task Verification Result',
      'Notify assigned staff when Admin approves, rejects, or requests rework on a submitted task.',
      'task_reviewed',
      1,
      '["in_app"]',
      0
    ]
  ];

  const insertRule = db.prepare(
    `INSERT OR IGNORE INTO notification_rules (rule_key, name, description, event_type, is_enabled, channels_json, threshold_days)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  for (const r of defaultRules) {
    insertRule.run(...r);
  }

  const defaultSettings = [
    ['firm_profile', JSON.stringify({ firmName: config.FIRM_NAME, arn: config.FIRM_ARN, city: 'Bhopal', complianceMode: 'SEBI/AMFI MFD' })],
    ['data_retention', JSON.stringify({ clientRetentionYears: 8, auditRetentionYears: 8, requireConsentBeforeExternalMessage: true })],
    ['sip_monitoring', JSON.stringify({ endingSoonWindowDays: 30, alertThresholds: [0, 5, 10, 15, 30] })],
    ['integrations', JSON.stringify({ whatsappBusinessApiConfigured: false, smtpEmailConfigured: false, portfolioFeedProvider: 'None (Manual/CAS Verified Only)' })]
  ];

  const insertSetting = db.prepare('INSERT OR IGNORE INTO crm_settings (key, value_json) VALUES (?, ?)');
  for (const [k, v] of defaultSettings) {
    insertSetting.run(k, v);
  }
}

module.exports = {
  createDatabase,
  getDb,
  setDbForTests,
  runMigrations,
  ensureBaseData
};
