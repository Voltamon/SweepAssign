import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { DEFAULT_DB_PATH } from "../config.js";
import { SQLiteConnectionFactory } from "../connection.js";
import { PgConnectionFactory } from "../pg/connection.js";

export async function migrateSqliteToPostgres(sqlitePath, pgFactory) {
  const sqliteFactory = new SQLiteConnectionFactory(sqlitePath);
  sqliteFactory.initializeSchema();

  const snapshot = sqliteFactory.withConnection((conn) => {
    const workers = conn.prepare("SELECT * FROM workers ORDER BY id").all();
    const users = conn.prepare("SELECT * FROM users ORDER BY id").all();
    const assignments = conn.prepare("SELECT * FROM assignments ORDER BY tag").all();
    return { workers, users, assignments };
  });

  await pgFactory.initializeSchema();

  return pgFactory.withTransaction(async (client) => {
    const workerIdByCode = new Map();
    for (const w of snapshot.workers) {
      const res = await client.query(
        `
        INSERT INTO workers (code, name, block_code, max_buildings, color, created_at)
        VALUES ($1, $2, $3, $4, $5, COALESCE(NULLIF($6, '')::timestamptz, NOW()))
        ON CONFLICT (code) DO UPDATE SET
          name = EXCLUDED.name,
          block_code = EXCLUDED.block_code,
          max_buildings = EXCLUDED.max_buildings,
          color = EXCLUDED.color
        RETURNING id
        `,
        [w.code, w.name, w.block_code, w.max_buildings, w.color, w.created_at || ""]
      );
      workerIdByCode.set(w.id, Number(res.rows[0].id));
    }

    for (const u of snapshot.users) {
      const mappedWorkerId =
        u.worker_id !== null && u.worker_id !== undefined
          ? workerIdByCode.get(u.worker_id) ?? null
          : null;
      await client.query(
        `
        INSERT INTO users (
          username, display_name, password_hash, role, worker_id,
          is_active, contact_no, avatar_url, email, google_sub, created_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, COALESCE(NULLIF($11, '')::timestamptz, NOW()))
        ON CONFLICT (username) DO UPDATE SET
          display_name = EXCLUDED.display_name,
          password_hash = EXCLUDED.password_hash,
          worker_id = EXCLUDED.worker_id,
          is_active = EXCLUDED.is_active,
          contact_no = EXCLUDED.contact_no,
          avatar_url = EXCLUDED.avatar_url,
          email = COALESCE(EXCLUDED.email, users.email),
          google_sub = COALESCE(EXCLUDED.google_sub, users.google_sub)
        `,
        [
          u.username,
          u.display_name,
          u.password_hash || "",
          u.role,
          mappedWorkerId,
          Boolean(u.is_active),
          u.contact_no || "",
          u.avatar_url || "",
          u.email || null,
          u.google_sub || null,
          u.created_at || "",
        ]
      );
    }

    let migratedAssignments = 0;
    for (const a of snapshot.assignments) {
      const mappedWorkerId = workerIdByCode.get(a.worker_id);
      if (!mappedWorkerId) continue;
      await client.query(
        `
        INSERT INTO assignments (
          tag, block_code, osm_id, worker_id, status, waste_type, notes, assigned_at, updated_at
        )
        VALUES (
          $1, $2, $3, $4, $5, $6, $7,
          COALESCE(NULLIF($8, '')::timestamptz, NOW()),
          COALESCE(NULLIF($9, '')::timestamptz, NOW())
        )
        ON CONFLICT (tag) DO UPDATE SET
          block_code = EXCLUDED.block_code,
          osm_id = EXCLUDED.osm_id,
          worker_id = EXCLUDED.worker_id,
          status = EXCLUDED.status,
          waste_type = EXCLUDED.waste_type,
          notes = EXCLUDED.notes,
          updated_at = EXCLUDED.updated_at
        `,
        [
          a.tag,
          a.block_code,
          a.osm_id || "",
          mappedWorkerId,
          a.status,
          a.waste_type || "none",
          a.notes || "",
          a.assigned_at || "",
          a.updated_at || "",
        ]
      );
      migratedAssignments += 1;
    }

    return {
      workers: snapshot.workers.length,
      users: snapshot.users.length,
      assignments: migratedAssignments,
    };
  });
}

async function main() {
  const { values } = parseArgs({
    options: {
      db: { type: "string", default: DEFAULT_DB_PATH },
    },
  });
  const pgFactory = new PgConnectionFactory();
  try {
    const res = await migrateSqliteToPostgres(path.resolve(values.db), pgFactory);
    console.log(
      `Migrated SQLite -> PostgreSQL: ${res.workers} workers, ${res.users} users, ${res.assignments} assignments.`
    );
  } finally {
    await pgFactory.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("SQLite -> PostgreSQL migration failed:", err);
    process.exit(1);
  });
}
