-- CivicFix schema v1. Issue Reports and Facility Requests are deliberately separate tables
-- with separate status histories: they have different lifecycles (see docs/ARCHITECTURE.md).
-- All timestamps are UTC ISO-8601 strings.

CREATE TABLE departments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL
);

CREATE TABLE localities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  city TEXT NOT NULL,
  name TEXT NOT NULL,
  latitude REAL,            -- approximate centre, used only to centre the map
  longitude REAL,
  UNIQUE (city, name)
);

-- Categories are data, not code: both services read them from here (configurable by admins).
CREATE TABLE categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('issue','facility')),
  parent_id INTEGER REFERENCES categories(id),   -- NULL = top-level category, else a subcategory
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT 'pin',
  department_id INTEGER NOT NULL REFERENCES departments(id),
  sla_days INTEGER NOT NULL DEFAULT 7,
  active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE (kind, code)
);

CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  email TEXT UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('citizen','officer','dept_admin','super_admin')),
  department_id INTEGER REFERENCES departments(id),
  locality_id INTEGER REFERENCES localities(id),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  CHECK (role IN ('citizen','super_admin') OR department_id IS NOT NULL)
);

-- Server-side sessions. The cookie holds a random token; only its SHA-256 hash is stored.
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_token TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE issues (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reference TEXT UNIQUE,
  citizen_id INTEGER NOT NULL REFERENCES users(id),
  category_id INTEGER NOT NULL REFERENCES categories(id),
  department_id INTEGER NOT NULL REFERENCES departments(id),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  locality_id INTEGER NOT NULL REFERENCES localities(id),
  location_text TEXT NOT NULL,
  landmark TEXT,
  latitude REAL CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude REAL CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  location_source TEXT NOT NULL DEFAULT 'manual',
  assigned_to INTEGER REFERENCES users(id),
  duplicate_of INTEGER REFERENCES issues(id),
  due_at TEXT,
  first_reviewed_at TEXT,
  resolved_at TEXT,
  closed_at TEXT,
  feedback_rating INTEGER CHECK (feedback_rating IS NULL OR feedback_rating BETWEEN 1 AND 5),
  feedback_comment TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_issues_status ON issues(status);
CREATE INDEX idx_issues_citizen ON issues(citizen_id);
CREATE INDEX idx_issues_dept_status ON issues(department_id, status);
CREATE INDEX idx_issues_category ON issues(category_id);
CREATE INDEX idx_issues_locality ON issues(locality_id);
CREATE INDEX idx_issues_created ON issues(created_at);
CREATE INDEX idx_issues_assignee ON issues(assigned_to);

CREATE TABLE facility_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reference TEXT UNIQUE,
  citizen_id INTEGER NOT NULL REFERENCES users(id),
  category_id INTEGER NOT NULL REFERENCES categories(id),
  department_id INTEGER NOT NULL REFERENCES departments(id),
  title TEXT NOT NULL,                 -- the requested facility
  description TEXT NOT NULL,
  benefit TEXT NOT NULL,               -- reason / expected community benefit
  status TEXT NOT NULL,
  locality_id INTEGER NOT NULL REFERENCES localities(id),
  location_text TEXT NOT NULL,
  landmark TEXT,
  latitude REAL CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude REAL CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  location_source TEXT NOT NULL DEFAULT 'manual',
  assigned_to INTEGER REFERENCES users(id),
  decision_reason TEXT,                -- citizen-visible reason for rejection / deferral
  decided_at TEXT,
  scheduled_for TEXT,                  -- set only by an authorised staff action
  first_reviewed_at TEXT,
  implemented_at TEXT,
  closed_at TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_fr_status ON facility_requests(status);
CREATE INDEX idx_fr_citizen ON facility_requests(citizen_id);
CREATE INDEX idx_fr_dept_status ON facility_requests(department_id, status);
CREATE INDEX idx_fr_category ON facility_requests(category_id);
CREATE INDEX idx_fr_locality ON facility_requests(locality_id);
CREATE INDEX idx_fr_created ON facility_requests(created_at);

CREATE TABLE issue_status_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  issue_id INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_id INTEGER NOT NULL REFERENCES users(id),
  reason TEXT,
  visibility TEXT NOT NULL CHECK (visibility IN ('public','internal')),
  created_at TEXT NOT NULL
);
CREATE INDEX idx_ish_issue ON issue_status_history(issue_id);

CREATE TABLE facility_request_status_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  facility_request_id INTEGER NOT NULL REFERENCES facility_requests(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_id INTEGER NOT NULL REFERENCES users(id),
  reason TEXT,
  visibility TEXT NOT NULL CHECK (visibility IN ('public','internal')),
  created_at TEXT NOT NULL
);
CREATE INDEX idx_frsh_fr ON facility_request_status_history(facility_request_id);

CREATE TABLE assignments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('issue','facility')),
  entity_id INTEGER NOT NULL,
  assigned_to INTEGER REFERENCES users(id),
  assigned_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX idx_assign_entity ON assignments(entity_type, entity_id);

-- Free-text updates with explicit visibility: 'public' is shown to the citizen, 'internal' never is.
CREATE TABLE updates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('issue','facility')),
  entity_id INTEGER NOT NULL,
  author_id INTEGER NOT NULL REFERENCES users(id),
  visibility TEXT NOT NULL CHECK (visibility IN ('public','internal')),
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_updates_entity ON updates(entity_type, entity_id);

-- Attachment metadata only; the bytes live on disk under a random name.
CREATE TABLE attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('issue','facility')),
  entity_id INTEGER NOT NULL,
  uploader_id INTEGER NOT NULL REFERENCES users(id),
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'evidence' CHECK (purpose IN ('evidence','completion')),
  is_public INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_att_entity ON attachments(entity_type, entity_id);

CREATE TABLE notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  entity_type TEXT,
  entity_id INTEGER,
  dedupe_key TEXT NOT NULL UNIQUE,   -- makes delivery idempotent: a retry never duplicates
  read_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_notif_user ON notifications(user_id, read_at);

-- Outbox for the background notification worker (written in the same transaction as the change).
CREATE TABLE notification_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dedupe_key TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  entity_type TEXT,
  entity_id INTEGER,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','done','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  run_after TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_jobs_status ON notification_jobs(status, run_after);

CREATE TABLE audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id INTEGER REFERENCES users(id),
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id INTEGER,
  detail TEXT,                       -- JSON, never contains secrets
  created_at TEXT NOT NULL
);
CREATE INDEX idx_audit_created ON audit_logs(created_at);
