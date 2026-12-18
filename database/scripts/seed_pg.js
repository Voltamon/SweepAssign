import { pathToFileURL } from "node:url";
import {
  BLOCK_WORKER_COUNTS,
  DEFAULT_CHAIRPERSON_NAME,
  DEFAULT_CHAIRPERSON_PASSWORD,
  DEFAULT_CHAIRPERSON_USERNAME,
  DEFAULT_SUPERVISOR_NAME,
  DEFAULT_SUPERVISOR_PASSWORD,
  DEFAULT_SUPERVISOR_USERNAME,
  DEFAULT_WORKER_PASSWORD,
  MAX_BUILDINGS_PER_WORKER,
  WARDS,
  pickWorkerColor,
} from "../config.js";
import { PgConnectionFactory } from "../pg/connection.js";
import { PasswordHasher } from "../security.js";

export async function seedPostgresIfEmpty(
  connFactory,
  {
    allocation = BLOCK_WORKER_COUNTS,
    maxBuildings = MAX_BUILDINGS_PER_WORKER,
    hasher = new PasswordHasher(),
    supervisorEmail = null,
  } = {}
) {
  return connFactory.withTransaction(async (client) => {
    const wCnt = Number(
      (await client.query("SELECT COUNT(*)::int AS cnt FROM workers")).rows[0].cnt
    );
    const uCnt = Number(
      (await client.query("SELECT COUNT(*)::int AS cnt FROM users")).rows[0].cnt
    );
    if (wCnt > 0 || uCnt > 0) {
      return 0;
    }

    const chairHash = hasher.hashPassword(DEFAULT_CHAIRPERSON_PASSWORD);
    await client.query(
      `
      INSERT INTO users (username, display_name, password_hash, role, ward_id, worker_id, is_active)
      VALUES ($1, $2, $3, 'chairperson', NULL, NULL, TRUE)
      `,
      [DEFAULT_CHAIRPERSON_USERNAME, DEFAULT_CHAIRPERSON_NAME, chairHash]
    );

    const supHash = hasher.hashPassword(DEFAULT_SUPERVISOR_PASSWORD);
    const cleanSupEmail = supervisorEmail ? supervisorEmail.trim().toLowerCase() : null;
    for (let idx = 0; idx < WARDS.length; idx++) {
      const ward = WARDS[idx];
      const uname = idx === 0 ? DEFAULT_SUPERVISOR_USERNAME : `${DEFAULT_SUPERVISOR_USERNAME}${idx + 1}`;
      const dname = idx === 0 ? DEFAULT_SUPERVISOR_NAME : `${DEFAULT_SUPERVISOR_NAME} (${ward.label})`;
      await client.query(
        `
        INSERT INTO users (username, display_name, password_hash, role, ward_id, worker_id, is_active, email)
        VALUES ($1, $2, $3, 'supervisor', $4, NULL, TRUE, $5)
        `,
        [uname, dname, supHash, ward.id, idx === 0 ? cleanSupEmail : null]
      );
    }

    let seededWorkers = 0;
    const workerHash = hasher.hashPassword(DEFAULT_WORKER_PASSWORD);
    for (const [blockCode, count] of Object.entries(allocation)) {
      for (let i = 0; i < count; i++) {
        const workerNum = i + 1;
        const code = `${blockCode}-W${workerNum}`;
        const name = `Worker ${blockCode}-${workerNum}`;
        const color = pickWorkerColor(blockCode, i);

        const res = await client.query(
          `
          INSERT INTO workers (code, name, block_code, max_buildings, color)
          VALUES ($1, $2, $3, $4, $5)
          RETURNING id
          `,
          [code, name, blockCode, maxBuildings, color]
        );
        const workerId = Number(res.rows[0].id);

        await client.query(
          `
          INSERT INTO users (username, display_name, password_hash, role, worker_id, is_active)
          VALUES ($1, $2, $3, 'worker', $4, TRUE)
          `,
          [code.toLowerCase(), name, workerHash, workerId]
        );
        seededWorkers += 1;
      }
    }

    return seededWorkers;
  });
}

async function main() {
  const factory = new PgConnectionFactory();
  try {
    await factory.initializeSchema();
    const firstSupEmail = String(process.env.SUPERVISOR_EMAILS || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)[0] || null;
    const count = await seedPostgresIfEmpty(factory, {
      supervisorEmail: firstSupEmail,
    });
    if (count > 0) {
      console.log(`Seeded 1 supervisor + ${count} workers into PostgreSQL.`);
    } else {
      console.log("PostgreSQL already initialized and seeded.");
    }
  } finally {
    await factory.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("PostgreSQL seed failed:", err);
    process.exit(1);
  });
}
