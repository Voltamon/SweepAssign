import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS workers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  block_code TEXT NOT NULL,
  max_buildings INTEGER NOT NULL DEFAULT 100 CHECK (max_buildings > 0),
  color TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('chairperson', 'supervisor', 'worker')),
  ward_id TEXT,
  worker_id INTEGER UNIQUE REFERENCES workers(id) ON DELETE CASCADE,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  contact_no TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL DEFAULT '',
  email TEXT,
  google_sub TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (
    (role = 'chairperson' AND worker_id IS NULL) OR
    (role = 'supervisor' AND worker_id IS NULL) OR
    (role = 'worker' AND worker_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_single_chairperson
  ON users(role) WHERE role = 'chairperson';

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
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
  assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_workers_block ON workers(block_code);
CREATE INDEX IF NOT EXISTS idx_users_worker ON users(worker_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_assignments_worker ON assignments(worker_id);
CREATE INDEX IF NOT EXISTS idx_assignments_block ON assignments(block_code);

CREATE TRIGGER IF NOT EXISTS trg_assignments_block_insert
BEFORE INSERT ON assignments
FOR EACH ROW
WHEN NEW.block_code != (SELECT block_code FROM workers WHERE id = NEW.worker_id)
BEGIN
  SELECT RAISE(ABORT, 'Worker block_code does not match building block_code');
END;

CREATE TRIGGER IF NOT EXISTS trg_assignments_block_update
BEFORE UPDATE ON assignments
FOR EACH ROW
WHEN NEW.block_code != (SELECT block_code FROM workers WHERE id = NEW.worker_id)
BEGIN
  SELECT RAISE(ABORT, 'Worker block_code does not match building block_code');
END;
`;

export const USER_OAUTH_INDEX_SQL = `
CREATE UNIQUE INDEX IF NOT EXISTS ux_users_email
  ON users(LOWER(email)) WHERE email IS NOT NULL AND email != '';
CREATE UNIQUE INDEX IF NOT EXISTS ux_users_google_sub
  ON users(google_sub) WHERE google_sub IS NOT NULL AND google_sub != '';
CREATE UNIQUE INDEX IF NOT EXISTS ux_single_supervisor_per_ward
  ON users(ward_id) WHERE role = 'supervisor' AND ward_id IS NOT NULL;
`;

export const RESET_SQL = `
DROP TABLE IF EXISTS sessions;
DROP TABLE IF EXISTS users;
DROP TABLE IF EXISTS assignments;
DROP TABLE IF EXISTS workers;
`;

export class SQLiteConnectionFactory {
  constructor(dbPath) {
    this._dbPath = String(dbPath);
  }

  createConnection() {
    if (this._dbPath !== ":memory:") {
      fs.mkdirSync(path.dirname(this._dbPath), { recursive: true });
    }
    const conn = new DatabaseSync(this._dbPath);
    conn.exec("PRAGMA busy_timeout = 15000;");
    conn.exec("PRAGMA foreign_keys = ON;");
    if (this._dbPath !== ":memory:") {
      conn.exec("PRAGMA journal_mode = WAL;");
    }
    return conn;
  }

  withConnection(fn) {
    const conn = this.createConnection();
    try {
      return fn(conn);
    } finally {
      conn.close();
    }
  }

  withTransaction(fn) {
    return this.withConnection((conn) => {
      conn.exec("BEGIN IMMEDIATE");
      try {
        const res = fn(conn);
        conn.exec("COMMIT");
        return res;
      } catch (err) {
        try {
          conn.exec("ROLLBACK");
        } catch {
        }
        throw err;
      }
    });
  }

  initializeSchema() {
    this.withConnection((conn) => {
      conn.exec(SCHEMA_SQL);
      const assignCols = new Set(
        conn.prepare("PRAGMA table_info(assignments)").all().map((r) => r.name)
      );
      if (!assignCols.has("waste_type")) {
        conn.exec(`
          ALTER TABLE assignments
          ADD COLUMN waste_type TEXT NOT NULL DEFAULT 'none'
            CHECK (waste_type IN ('none', 'dry', 'wet', 'both'))
        `);
      }
      const userCols = new Set(
        conn.prepare("PRAGMA table_info(users)").all().map((r) => r.name)
      );
      if (!userCols.has("contact_no")) {
        conn.exec("ALTER TABLE users ADD COLUMN contact_no TEXT NOT NULL DEFAULT '';");
      }
      if (!userCols.has("avatar_url")) {
        conn.exec("ALTER TABLE users ADD COLUMN avatar_url TEXT NOT NULL DEFAULT '';");
      }
      if (!userCols.has("email")) {
        conn.exec("ALTER TABLE users ADD COLUMN email TEXT;");
      }
      if (!userCols.has("google_sub")) {
        conn.exec("ALTER TABLE users ADD COLUMN google_sub TEXT;");
      }
      if (!userCols.has("ward_id")) {
        conn.exec("ALTER TABLE users ADD COLUMN ward_id TEXT;");
      }
      conn.exec(USER_OAUTH_INDEX_SQL);
    });
  }

  resetSchema() {
    this.withConnection((conn) => {
      conn.exec(RESET_SQL);
      conn.exec(SCHEMA_SQL);
      conn.exec(USER_OAUTH_INDEX_SQL);
    });
  }
}
