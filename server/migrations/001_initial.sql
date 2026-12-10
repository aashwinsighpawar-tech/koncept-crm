CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE CHECK (name IN ('admin', 'staff')),
  description TEXT NOT NULL,
  permissions_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role_id INTEGER NOT NULL REFERENCES roles(id),
  is_active INTEGER NOT NULL DEFAULT 1,
  last_login_at TEXT,
  failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  ip_address TEXT,
  user_agent TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS employees (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  employee_code TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  phone TEXT,
  email TEXT NOT NULL UNIQUE,
  designation TEXT NOT NULL DEFAULT 'Relationship Manager',
  department TEXT NOT NULL DEFAULT 'Wealth Advisory',
  arn_euin TEXT,
  joining_date TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_code TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  mobile TEXT NOT NULL,
  email TEXT,
  residential_address TEXT,
  date_of_birth TEXT,
  pan_encrypted TEXT,
  pan_masked TEXT,
  pan_hash TEXT UNIQUE,
  kyc_status TEXT NOT NULL DEFAULT 'Pending' CHECK (kyc_status IN ('Verified', 'Pending', 'Under Review', 'Rejected', 'Not Started')),
  registration_date TEXT NOT NULL DEFAULT (date('now')),
  assigned_employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
  client_status TEXT NOT NULL DEFAULT 'Active' CHECK (client_status IN ('Active', 'Inactive', 'Prospect', 'Dormant', 'Requires Attention')),
  investment_objectives TEXT,
  risk_profile TEXT NOT NULL DEFAULT 'Moderate' CHECK (risk_profile IN ('Conservative', 'Moderately Conservative', 'Moderate', 'Moderately Aggressive', 'Aggressive')),
  consent_whatsapp INTEGER NOT NULL DEFAULT 0,
  consent_email INTEGER NOT NULL DEFAULT 1,
  consent_sms INTEGER NOT NULL DEFAULT 0,
  consent_updated_at TEXT,
  last_contacted_at TEXT,
  data_retention_until TEXT,
  notes TEXT,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS family_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  family_name TEXT NOT NULL,
  head_client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS family_members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  family_group_id INTEGER NOT NULL REFERENCES family_groups(id) ON DELETE CASCADE,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  relationship TEXT NOT NULL CHECK (relationship IN ('Self', 'Spouse', 'Child', 'Parent', 'Sibling', 'HUF', 'Other')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (family_group_id, client_id)
);

CREATE TABLE IF NOT EXISTS mutual_fund_schemes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scheme_code TEXT NOT NULL UNIQUE,
  amc_name TEXT NOT NULL,
  scheme_name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('Equity', 'Debt', 'Hybrid', 'Solution Oriented', 'Index/ETF', 'Liquid')),
  sub_category TEXT,
  risk_level TEXT NOT NULL DEFAULT 'High' CHECK (risk_level IN ('Low', 'Low to Moderate', 'Moderate', 'Moderately High', 'High', 'Very High')),
  isin TEXT,
  latest_nav REAL,
  nav_date TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS folios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  scheme_id INTEGER NOT NULL REFERENCES mutual_fund_schemes(id),
  folio_number TEXT NOT NULL,
  holding_mode TEXT NOT NULL DEFAULT 'Single' CHECK (holding_mode IN ('Single', 'Joint', 'Anyone or Survivor')),
  units REAL,
  invested_amount REAL,
  current_value REAL,
  valuation_date TEXT,
  valuation_source TEXT,
  xirr REAL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (client_id, scheme_id, folio_number)
);

CREATE TABLE IF NOT EXISTS portfolio_transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  folio_id INTEGER NOT NULL REFERENCES folios(id) ON DELETE CASCADE,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  tx_type TEXT NOT NULL CHECK (tx_type IN ('SIP', 'Lumpsum', 'Additional Purchase', 'Switch In', 'Switch Out', 'Redemption', 'Dividend Payout')),
  tx_date TEXT NOT NULL,
  amount REAL NOT NULL,
  units REAL,
  nav REAL,
  source TEXT NOT NULL DEFAULT 'Manual Entry',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sips (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  folio_id INTEGER REFERENCES folios(id) ON DELETE SET NULL,
  scheme_id INTEGER NOT NULL REFERENCES mutual_fund_schemes(id),
  assigned_employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
  folio_reference TEXT NOT NULL,
  scheme_name_snapshot TEXT NOT NULL,
  sip_amount REAL NOT NULL CHECK (sip_amount > 0),
  sip_start_date TEXT NOT NULL,
  sip_end_date TEXT NOT NULL,
  sip_frequency TEXT NOT NULL DEFAULT 'Monthly' CHECK (sip_frequency IN ('Monthly', 'Weekly', 'Quarterly', 'Fortnightly', 'Daily')),
  next_installment_date TEXT,
  sip_status TEXT NOT NULL DEFAULT 'Active' CHECK (sip_status IN ('Active', 'Ending Soon', 'Ended', 'Stopped', 'Paused', 'Failed/Bounced')),
  mandate_reference TEXT,
  end_holding_status TEXT NOT NULL DEFAULT 'Units Retained (Not Redeemed)' CHECK (end_holding_status IN ('Units Retained (Not Redeemed)', 'Renewal In Progress', 'Redemption Confirmed')),
  failure_reason TEXT,
  last_installment_status TEXT DEFAULT 'Success',
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS follow_ups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  assigned_employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
  created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  follow_up_date TEXT NOT NULL,
  purpose TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Completed', 'Overdue', 'Scheduled', 'Not Contacted')),
  last_contacted_date TEXT,
  next_follow_up_date TEXT,
  notes TEXT,
  contact_outcome TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER REFERENCES clients(id) ON DELETE CASCADE,
  assigned_employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
  created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  task_type TEXT NOT NULL DEFAULT 'Follow-up' CHECK (task_type IN ('Follow-up', 'Service Request', 'SIP Renewal', 'KYC Update', 'Onboarding', 'Review')),
  priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low', 'Medium', 'High', 'Urgent')),
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'In Progress', 'Completed', 'Cancelled')),
  due_date TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  lead_source TEXT NOT NULL DEFAULT 'Website' CHECK (lead_source IN ('Website', 'Referral', 'Walk-in', 'WhatsApp', 'LinkedIn', 'Seminar', 'Cold Call', 'Existing Client')),
  enquiry_date TEXT NOT NULL DEFAULT (date('now')),
  assigned_employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
  interest_level TEXT NOT NULL DEFAULT 'Warm' CHECK (interest_level IN ('Hot', 'Warm', 'Cold')),
  follow_up_date TEXT,
  lead_status TEXT NOT NULL DEFAULT 'New' CHECK (lead_status IN ('New', 'Contacted', 'Interested', 'Follow-up Required', 'Converted', 'Not Interested')),
  goal TEXT,
  notes TEXT,
  converted_client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS communication_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER REFERENCES clients(id) ON DELETE CASCADE,
  lead_id INTEGER REFERENCES leads(id) ON DELETE CASCADE,
  employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
  channel TEXT NOT NULL CHECK (channel IN ('Phone', 'Email', 'WhatsApp', 'In-Person Meeting', 'Video Call', 'In-App')),
  direction TEXT NOT NULL DEFAULT 'Outbound' CHECK (direction IN ('Outbound', 'Inbound')),
  subject TEXT NOT NULL,
  summary TEXT,
  meeting_location TEXT,
  consent_verified INTEGER NOT NULL DEFAULT 1,
  delivery_status TEXT NOT NULL DEFAULT 'Logged' CHECK (delivery_status IN ('Logged', 'Queued', 'Sent', 'Delivered', 'Failed', 'Opted Out')),
  occurred_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  uploaded_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  doc_type TEXT NOT NULL CHECK (doc_type IN ('PAN', 'KYC', 'Aadhaar Masked', 'Bank Proof', 'CAS Statement', 'SIP Mandate', 'Application Form', 'Risk Profile', 'Consent', 'Other')),
  original_filename TEXT NOT NULL,
  stored_filename TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  sha256_checksum TEXT NOT NULL,
  is_encrypted INTEGER NOT NULL DEFAULT 0,
  access_level TEXT NOT NULL DEFAULT 'assigned_staff' CHECK (access_level IN ('admin_only', 'assigned_staff')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notification_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rule_key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  event_type TEXT NOT NULL,
  is_enabled INTEGER NOT NULL DEFAULT 1,
  channels_json TEXT NOT NULL DEFAULT '["in_app"]',
  threshold_days INTEGER DEFAULT 0,
  updated_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id INTEGER REFERENCES clients(id) ON DELETE CASCADE,
  sip_id INTEGER REFERENCES sips(id) ON DELETE CASCADE,
  follow_up_id INTEGER REFERENCES follow_ups(id) ON DELETE CASCADE,
  lead_id INTEGER REFERENCES leads(id) ON DELETE CASCADE,
  channel TEXT NOT NULL DEFAULT 'in_app' CHECK (channel IN ('in_app', 'email', 'whatsapp')),
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0,
  delivery_status TEXT NOT NULL DEFAULT 'Delivered' CHECK (delivery_status IN ('Pending', 'Delivered', 'Skipped - No Consent', 'Queued External', 'Failed')),
  dedupe_key TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  read_at TEXT
);

CREATE TABLE IF NOT EXISTS crm_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  user_email TEXT,
  user_role TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  summary TEXT NOT NULL,
  metadata_json TEXT,
  ip_address TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clients_assigned ON clients(assigned_employee_id) WHERE is_deleted = 0;
CREATE INDEX IF NOT EXISTS idx_clients_status ON clients(client_status) WHERE is_deleted = 0;
CREATE INDEX IF NOT EXISTS idx_sips_client ON sips(client_id);
CREATE INDEX IF NOT EXISTS idx_sips_end_date ON sips(sip_end_date);
CREATE INDEX IF NOT EXISTS idx_sips_status ON sips(sip_status);
CREATE INDEX IF NOT EXISTS idx_followups_date_status ON follow_ups(follow_up_date, status);
CREATE INDEX IF NOT EXISTS idx_followups_emp ON follow_ups(assigned_employee_id);
CREATE INDEX IF NOT EXISTS idx_tasks_emp_status ON tasks(assigned_employee_id, status);
CREATE INDEX IF NOT EXISTS idx_leads_status ON leads(lead_status);
CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, is_read);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
