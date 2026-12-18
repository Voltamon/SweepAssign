import {
  BLOCK_COLORS,
  BLOCK_EXCLUDED_WORKER_COLORS,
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
  WORKER_COLORS,
  pickWorkerColor,
} from "./config.js";
import { PasswordHasher } from "./security.js";

export class WorkerSeeder {
  constructor(
    connFactory,
    {
      allocation = BLOCK_WORKER_COUNTS,
      maxBuildings = MAX_BUILDINGS_PER_WORKER,
      hasher = new PasswordHasher(),
    } = {}
  ) {
    this._connFactory = connFactory;
    this._allocation = allocation;
    this._maxBuildings = maxBuildings;
    this._hasher = hasher;
  }

  seedIfEmpty() {
    return this._connFactory.withTransaction((conn) => {
      const existingWorkers = conn.prepare("SELECT COUNT(*) AS cnt FROM workers").get().cnt;
      const existingUsers = conn.prepare("SELECT COUNT(*) AS cnt FROM users").get().cnt;
      if (existingWorkers > 0 || existingUsers > 0) {
        return 0;
      }

      const chairHash = this._hasher.hashPassword(DEFAULT_CHAIRPERSON_PASSWORD);
      conn
        .prepare(
          `
          INSERT INTO users (username, display_name, password_hash, role, ward_id, worker_id, is_active)
          VALUES (?, ?, ?, 'chairperson', NULL, NULL, 1)
          `
        )
        .run(DEFAULT_CHAIRPERSON_USERNAME, DEFAULT_CHAIRPERSON_NAME, chairHash);

      const supervisorHash = this._hasher.hashPassword(DEFAULT_SUPERVISOR_PASSWORD);
      const insertSup = conn.prepare(
        `
        INSERT INTO users (username, display_name, password_hash, role, ward_id, worker_id, is_active)
        VALUES (?, ?, ?, 'supervisor', ?, NULL, 1)
        `
      );
      WARDS.forEach((ward, idx) => {
        const uname = idx === 0 ? DEFAULT_SUPERVISOR_USERNAME : `${DEFAULT_SUPERVISOR_USERNAME}${idx + 1}`;
        const dname = idx === 0 ? DEFAULT_SUPERVISOR_NAME : `${DEFAULT_SUPERVISOR_NAME} (${ward.label})`;
        insertSup.run(uname, dname, supervisorHash, ward.id);
      });

      const insertWorker = conn.prepare(
        `
        INSERT INTO workers (code, name, block_code, max_buildings, color)
        VALUES (?, ?, ?, ?, ?)
        `
      );
      const insertUser = conn.prepare(
        `
        INSERT INTO users (username, display_name, password_hash, role, worker_id, is_active)
        VALUES (?, ?, ?, 'worker', ?, 1)
        `
      );

      let seededWorkers = 0;
      for (const [blockCode, count] of Object.entries(this._allocation)) {
        for (let i = 0; i < count; i++) {
          const workerNum = i + 1;
          const code = `${blockCode}-W${workerNum}`;
          const name = `Worker ${blockCode}-${workerNum}`;
          const color = pickWorkerColor(blockCode, i);

          const info = insertWorker.run(code, name, blockCode, this._maxBuildings, color);
          const workerId = Number(info.lastInsertRowid);
          const workerHash = this._hasher.hashPassword(DEFAULT_WORKER_PASSWORD);
          insertUser.run(code.toLowerCase(), name, workerHash, workerId);
          seededWorkers += 1;
        }
      }

      return seededWorkers;
    });
  }

  syncWorkerColors() {
    const validColors = new Set(WORKER_COLORS.map((c) => c.toLowerCase()));
    return this._connFactory.withTransaction((conn) => {
      const rows = conn
        .prepare("SELECT id, block_code, color FROM workers ORDER BY block_code, id")
        .all();

      const byBlock = new Map();
      for (const r of rows) {
        let list = byBlock.get(r.block_code);
        if (!list) {
          list = [];
          byBlock.set(r.block_code, list);
        }
        list.push([r.id, r.color]);
      }

      const updateStmt = conn.prepare("UPDATE workers SET color = ? WHERE id = ?");
      let updated = 0;

      for (const [blockCode, items] of byBlock.entries()) {
        const blockHex = (BLOCK_COLORS[blockCode] || "").toLowerCase();
        const excluded = BLOCK_EXCLUDED_WORKER_COLORS[blockCode] || new Set();
        const seenColors = new Set();
        let needsUpdate = false;

        for (const [, color] of items) {
          const cl = color.toLowerCase();
          if (
            !validColors.has(cl) ||
            cl === blockHex ||
            excluded.has(cl) ||
            seenColors.has(cl)
          ) {
            needsUpdate = true;
            break;
          }
          seenColors.add(cl);
        }

        if (needsUpdate) {
          for (let idx = 0; idx < items.length; idx++) {
            const [wid] = items[idx];
            const newColor = pickWorkerColor(blockCode, idx);
            updateStmt.run(newColor, wid);
            updated += 1;
          }
        }
      }

      return updated;
    });
  }
}
