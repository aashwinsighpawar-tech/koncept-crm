CREATE TABLE tasks_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER REFERENCES clients(id) ON DELETE CASCADE,
  assigned_employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
  created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  assigned_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  instructions TEXT,
  task_type TEXT NOT NULL DEFAULT 'General' CHECK (task_type IN ('General', 'Follow-up', 'Service Request', 'SIP Renewal', 'KYC Update', 'Onboarding', 'Review', 'Field Visit', 'Compliance')),
  priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low', 'Medium', 'High', 'Urgent')),
  status TEXT NOT NULL DEFAULT 'To Do' CHECK (status IN ('To Do', 'Pending', 'In Progress', 'Submitted for Review', 'Completed', 'Rejected / Rework Required', 'Cancelled')),
  assigned_date TEXT NOT NULL DEFAULT (date('now')),
  due_date TEXT,
  completion_remarks TEXT,
  submitted_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  submitted_at TEXT,
  reviewed_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TEXT,
  review_comments TEXT,
  rework_count INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO tasks_v2 (
  id, client_id, assigned_employee_id, created_by_user_id, assigned_by_user_id,
  title, description, task_type, priority, status, assigned_date, due_date, completed_at, created_at, updated_at
)
SELECT
  id, client_id, assigned_employee_id, created_by_user_id, created_by_user_id,
  title, description, task_type, priority,
  CASE WHEN status = 'Pending' THEN 'To Do' ELSE status END,
  date(created_at), due_date, completed_at, created_at, updated_at
FROM tasks;

DROP TABLE tasks;
ALTER TABLE tasks_v2 RENAME TO tasks;

CREATE INDEX IF NOT EXISTS idx_tasks_emp_status ON tasks(assigned_employee_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_status_due ON tasks(status, due_date);

CREATE TABLE IF NOT EXISTS task_assignees (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (task_id, employee_id)
);

INSERT OR IGNORE INTO task_assignees (task_id, employee_id)
SELECT id, assigned_employee_id FROM tasks WHERE assigned_employee_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_task_assignees_emp ON task_assignees(employee_id);

CREATE TABLE IF NOT EXISTS task_evidence (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  uploaded_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  original_filename TEXT NOT NULL,
  stored_filename TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  file_kind TEXT NOT NULL CHECK (file_kind IN ('photo', 'document')),
  sha256_checksum TEXT NOT NULL,
  caption TEXT,
  is_locked INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_task_evidence_task ON task_evidence(task_id);

CREATE TABLE IF NOT EXISTS task_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  author_name TEXT NOT NULL,
  author_role TEXT NOT NULL,
  comment_type TEXT NOT NULL DEFAULT 'note' CHECK (comment_type IN ('note', 'submission', 'review_approved', 'review_rejected', 'rework_requested', 'system')),
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS task_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  actor_email TEXT,
  actor_role TEXT,
  event_type TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT,
  details TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_task_history_task ON task_history(task_id);
