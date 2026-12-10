-- 004_applications_activities_crm.sql
-- Adds team_role to employees, Client Master metadata to clients,
-- and creates Applications Register & Activities tables.

ALTER TABLE employees ADD COLUMN team_role TEXT NOT NULL DEFAULT 'sales' CHECK (team_role IN ('director', 'sales', 'ops'));

ALTER TABLE clients ADD COLUMN family_tag TEXT;
ALTER TABLE clients ADD COLUMN primary_rep_label TEXT DEFAULT 'Direct';
ALTER TABLE clients ADD COLUMN master_status TEXT NOT NULL DEFAULT 'Active' CHECK (master_status IN ('Active', 'Dormant', 'Exited', 'Prospect'));
ALTER TABLE clients ADD COLUMN historical_sip_amount REAL DEFAULT 0;

UPDATE clients
SET master_status = CASE
  WHEN client_status = 'Prospect' THEN 'Prospect'
  WHEN client_status = 'Dormant' THEN 'Dormant'
  WHEN client_status = 'Inactive' THEN 'Exited'
  ELSE 'Active'
END;

CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  app_code TEXT NOT NULL UNIQUE,
  date_submitted TEXT NOT NULL DEFAULT (date('now')),
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  action_type TEXT NOT NULL CHECK (action_type IN (
    'Purchase',
    'SIP - Start',
    'SIP - Modify',
    'SIP - Stop',
    'STP',
    'Redemption',
    'Switch',
    'Broker Change',
    'OTM Registration',
    'KYC Update',
    'Nominee Update',
    'Other Admin',
    'Other Admin — Rework'
  )),
  scheme_name TEXT,
  folio_number TEXT,
  amount REAL NOT NULL DEFAULT 0,
  frequency TEXT NOT NULL DEFAULT 'One-time' CHECK (frequency IN ('Monthly', 'Weekly', 'Daily', 'One-time', 'N/A')),
  platform TEXT NOT NULL DEFAULT 'CAMS360' CHECK (platform IN ('CAMS360', 'CAMS', 'KFintech', 'MFU', 'IRIS', 'BoI', 'Direct AMC', 'Cheque', 'Other')),
  collected_by_employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
  collected_by_label TEXT NOT NULL DEFAULT 'Unknown',
  executed_by_employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
  executed_by_label TEXT DEFAULT '—',
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'In Progress', 'Half Done', 'Done', 'Stuck', 'Rejected')),
  date_done TEXT,
  notes TEXT,
  created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_applications_client ON applications(client_id);
CREATE INDEX IF NOT EXISTS idx_applications_status_date ON applications(status, date_submitted);
CREATE INDEX IF NOT EXISTS idx_applications_collected ON applications(collected_by_employee_id);
CREATE INDEX IF NOT EXISTS idx_applications_executed ON applications(executed_by_employee_id);

CREATE TABLE IF NOT EXISTS activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  activity_code TEXT NOT NULL UNIQUE,
  activity_date TEXT NOT NULL DEFAULT (date('now')),
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
  rep_label TEXT NOT NULL DEFAULT 'Sandeep',
  mode TEXT NOT NULL DEFAULT 'Phone' CHECK (mode IN ('Phone', 'WhatsApp', 'In Person', 'Video', 'Email')),
  activity_type TEXT NOT NULL DEFAULT 'Call' CHECK (activity_type IN ('Call', 'Meeting', 'Follow-up', 'Retention attempt', 'Service request', 'Pipeline update')),
  outcome TEXT NOT NULL DEFAULT 'Will follow up' CHECK (outcome IN ('Interested', 'Not Interested', 'Needs more info', 'Will follow up', 'Converted', 'No response')),
  next_follow_up_date TEXT,
  notes TEXT,
  created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_activities_client ON activities(client_id);
CREATE INDEX IF NOT EXISTS idx_activities_date ON activities(activity_date DESC);
CREATE INDEX IF NOT EXISTS idx_activities_rep ON activities(employee_id);
