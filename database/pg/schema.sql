CREATE TABLE IF NOT EXISTS workers (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  block_code TEXT NOT NULL,
  max_buildings INTEGER NOT NULL DEFAULT 100 CHECK (max_buildings > 0),
  color TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL CHECK (role IN ('chairperson', 'supervisor', 'worker')),
  ward_id TEXT,
  worker_id INTEGER UNIQUE REFERENCES workers(id) ON DELETE CASCADE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  contact_no TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL DEFAULT '',
  email TEXT,
  google_sub TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (role = 'chairperson' AND worker_id IS NULL) OR
    (role = 'supervisor' AND worker_id IS NULL) OR
    (role = 'worker' AND worker_id IS NOT NULL)
  )
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS ward_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS ux_single_chairperson
  ON users(role) WHERE role = 'chairperson';

CREATE UNIQUE INDEX IF NOT EXISTS ux_single_supervisor_per_ward
  ON users(ward_id) WHERE role = 'supervisor' AND ward_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS ux_users_email
  ON users(LOWER(email)) WHERE email IS NOT NULL AND email != '';

CREATE UNIQUE INDEX IF NOT EXISTS ux_users_google_sub
  ON users(google_sub) WHERE google_sub IS NOT NULL AND google_sub != '';

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS assignments (
  tag TEXT PRIMARY KEY,
  block_code TEXT NOT NULL,
  osm_id TEXT NOT NULL DEFAULT '',
  worker_id INTEGER NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'assigned'
    CHECK (status IN ('assigned', 'in_progress', 'completed')),
  waste_type TEXT NOT NULL DEFAULT 'none'
    CHECK (waste_type IN ('none', 'dry', 'wet', 'both')),
  notes TEXT NOT NULL DEFAULT '',
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_workers_block ON workers(block_code);
CREATE INDEX IF NOT EXISTS idx_users_worker ON users(worker_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_assignments_worker ON assignments(worker_id);
CREATE INDEX IF NOT EXISTS idx_assignments_block ON assignments(block_code);

CREATE OR REPLACE FUNCTION enforce_assignment_block()
RETURNS TRIGGER AS $$
DECLARE
  worker_block TEXT;
BEGIN
  SELECT block_code INTO worker_block FROM workers WHERE id = NEW.worker_id;
  IF worker_block IS NULL OR NEW.block_code <> worker_block THEN
    RAISE EXCEPTION 'Worker block_code does not match building block_code';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_assignments_block ON assignments;
CREATE TRIGGER trg_assignments_block
BEFORE INSERT OR UPDATE ON assignments
FOR EACH ROW
EXECUTE FUNCTION enforce_assignment_block();
