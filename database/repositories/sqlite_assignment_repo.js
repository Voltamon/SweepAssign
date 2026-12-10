import {
  BlockMismatchError,
  CapacityExceededError,
  NotFoundError,
  createAssignment,
  createBatchAssignResult,
} from "../models.js";

export class SqliteAssignmentRepository {
  constructor(connFactory) {
    this._connFactory = connFactory;
  }

  static _rowToAssignment(row) {
    return createAssignment({
      tag: row.tag,
      blockCode: row.block_code,
      osmId: row.osm_id,
      workerId: row.worker_id,
      workerCode: row.worker_code,
      workerName: row.worker_name,
      workerColor: row.worker_color,
      status: row.status,
      notes: row.notes,
      assignedAt: row.assigned_at,
      updatedAt: row.updated_at,
      wasteType: row.waste_type ?? "none",
    });
  }

  listAll({ workerId = null, blockCode = null } = {}) {
    let query = `
      SELECT a.*, w.code AS worker_code, w.name AS worker_name, w.color AS worker_color
      FROM assignments a
      JOIN workers w ON w.id = a.worker_id
    `;
    const clauses = [];
    const params = [];
    if (workerId !== null && workerId !== undefined) {
      clauses.push("a.worker_id = ?");
      params.push(workerId);
    }
    if (blockCode) {
      clauses.push("a.block_code = ?");
      params.push(blockCode);
    }
    if (clauses.length) {
      query += " WHERE " + clauses.join(" AND ");
    }
    query += " ORDER BY a.block_code, a.tag";

    return this._connFactory.withConnection((conn) => {
      const rows = conn.prepare(query).all(...params);
      return rows.map((r) => SqliteAssignmentRepository._rowToAssignment(r));
    });
  }

  getByTag(tag) {
    const query = `
      SELECT a.*, w.code AS worker_code, w.name AS worker_name, w.color AS worker_color
      FROM assignments a
      JOIN workers w ON w.id = a.worker_id
      WHERE a.tag = ?
    `;
    return this._connFactory.withConnection((conn) => {
      const row = conn.prepare(query).get(tag);
      return row ? SqliteAssignmentRepository._rowToAssignment(row) : null;
    });
  }

  upsertSingle({
    tag,
    blockCode,
    osmId = "",
    workerId,
    status,
    notes = "",
    wasteType = null,
  }) {
    const normalizedWaste = wasteType === undefined ? null : wasteType;

    this._connFactory.withTransaction((conn) => {
      const worker = conn
        .prepare("SELECT id, code, block_code, max_buildings FROM workers WHERE id = ?")
        .get(workerId);
      if (!worker) {
        throw new NotFoundError(`Worker ${workerId} not found`);
      }
      if (worker.block_code !== blockCode) {
        throw new BlockMismatchError(
          `Worker ${worker.code} belongs to block ${worker.block_code} ` +
            `and cannot be assigned building ${tag} from block ${blockCode}.`
        );
      }

      const existing = conn
        .prepare("SELECT worker_id FROM assignments WHERE tag = ?")
        .get(tag);

      if (!existing || existing.worker_id !== workerId) {
        const currentCount = conn
          .prepare("SELECT COUNT(*) AS cnt FROM assignments WHERE worker_id = ?")
          .get(workerId).cnt;
        if (currentCount >= worker.max_buildings) {
          throw new CapacityExceededError(
            `Worker ${worker.code} is already at max capacity ` +
              `(${currentCount}/${worker.max_buildings}).`
          );
        }
      }

      if (status === "in_progress") {
        conn
          .prepare(
            `
            UPDATE assignments
            SET status = 'assigned', updated_at = datetime('now')
            WHERE worker_id = ? AND tag != ? AND status = 'in_progress'
            `
          )
          .run(workerId, tag);
      }

      const insertWaste = normalizedWaste !== null ? normalizedWaste : "none";
      conn
        .prepare(
          `
          INSERT INTO assignments (tag, block_code, osm_id, worker_id, status, waste_type, notes)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(tag) DO UPDATE SET
            block_code = excluded.block_code,
            osm_id = CASE WHEN excluded.osm_id != '' THEN excluded.osm_id ELSE assignments.osm_id END,
            worker_id = excluded.worker_id,
            status = excluded.status,
            waste_type = CASE WHEN ? IS NOT NULL THEN ? ELSE assignments.waste_type END,
            notes = excluded.notes,
            updated_at = datetime('now')
          `
        )
        .run(
          tag,
          blockCode,
          osmId,
          workerId,
          status,
          insertWaste,
          notes,
          normalizedWaste,
          normalizedWaste
        );
    });

    const saved = this.getByTag(tag);
    if (!saved) {
      throw new NotFoundError(`Assignment for ${tag} not found after save`);
    }
    return saved;
  }

  updateProgress(tag, status, notes, wasteType = null) {
    const normalizedWaste = wasteType === undefined ? null : wasteType;

    this._connFactory.withTransaction((conn) => {
      if (status === "in_progress") {
        const row = conn
          .prepare("SELECT worker_id FROM assignments WHERE tag = ?")
          .get(tag);
        if (!row) {
          throw new NotFoundError(`Assignment for ${tag} not found`);
        }
        conn
          .prepare(
            `
            UPDATE assignments
            SET status = 'assigned', updated_at = datetime('now')
            WHERE worker_id = ? AND tag != ? AND status = 'in_progress'
            `
          )
          .run(row.worker_id, tag);
      }

      let info;
      if (normalizedWaste === null) {
        info = conn
          .prepare(
            `
            UPDATE assignments
            SET status = ?, notes = ?, updated_at = datetime('now')
            WHERE tag = ?
            `
          )
          .run(status, notes, tag);
      } else {
        info = conn
          .prepare(
            `
            UPDATE assignments
            SET status = ?, waste_type = ?, notes = ?, updated_at = datetime('now')
            WHERE tag = ?
            `
          )
          .run(status, normalizedWaste, notes, tag);
      }

      if (Number(info.changes) === 0) {
        throw new NotFoundError(`Assignment for ${tag} not found`);
      }
    });

    const saved = this.getByTag(tag);
    if (!saved) {
      throw new NotFoundError(`Assignment for ${tag} not found after update`);
    }
    return saved;
  }

  batchAssign(items, workerId, status, overwrite) {
    const deduped = [];
    const seenTags = new Set();
    for (const item of items) {
      if (!seenTags.has(item.tag)) {
        seenTags.add(item.tag);
        deduped.push(item);
      }
    }

    return this._connFactory.withTransaction((conn) => {
      const worker = conn
        .prepare("SELECT id, code, block_code, max_buildings FROM workers WHERE id = ?")
        .get(workerId);
      if (!worker) {
        throw new NotFoundError(`Worker ${workerId} not found`);
      }

      const mismatched = deduped
        .filter((item) => item.block_code !== worker.block_code)
        .map((item) => item.tag);
      if (mismatched.length) {
        throw new BlockMismatchError(
          `Worker ${worker.code} belongs to block ${worker.block_code} ` +
            `and cannot be assigned ${mismatched.length} building(s) from other ` +
            `blocks (e.g. ${mismatched[0]}).`
        );
      }

      const existingMap = new Map();
      if (deduped.length) {
        const placeholders = deduped.map(() => "?").join(",");
        const rows = conn
          .prepare(`SELECT tag, worker_id FROM assignments WHERE tag IN (${placeholders})`)
          .all(...deduped.map((item) => item.tag));
        for (const r of rows) {
          existingMap.set(r.tag, r.worker_id);
        }
      }

      const eligible = [];
      for (const item of deduped) {
        const existingOwner = existingMap.get(item.tag);
        if (existingOwner === undefined) {
          eligible.push(item);
        } else if (overwrite && existingOwner !== workerId) {
          eligible.push(item);
        }
      }

      const currentCount = conn
        .prepare("SELECT COUNT(*) AS cnt FROM assignments WHERE worker_id = ?")
        .get(workerId).cnt;
      const maxCap = worker.max_buildings;
      const remaining = Math.max(0, maxCap - currentCount);

      if (currentCount + eligible.length > maxCap) {
        throw new CapacityExceededError(
          `Worker ${worker.code} can accept at most ${remaining} more ` +
            `buildings (currently ${currentCount}/${maxCap}), but ` +
            `${eligible.length} eligible buildings were selected. ` +
            "Draw a smaller fence or choose another worker."
        );
      }

      if (eligible.length) {
        const stmt = conn.prepare(
          `
          INSERT INTO assignments (tag, block_code, osm_id, worker_id, status)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(tag) DO UPDATE SET
            block_code = excluded.block_code,
            osm_id = CASE WHEN excluded.osm_id != '' THEN excluded.osm_id ELSE assignments.osm_id END,
            worker_id = excluded.worker_id,
            status = excluded.status,
            updated_at = datetime('now')
          `
        );
        for (const item of eligible) {
          stmt.run(
            item.tag,
            item.block_code,
            item.osm_id || "",
            workerId,
            status
          );
        }
      }

      const newTotal = currentCount + eligible.length;
      return createBatchAssignResult({
        workerId,
        assignedCount: eligible.length,
        skippedCount: deduped.length - eligible.length,
        workerTotal: newTotal,
        workerRemaining: Math.max(0, maxCap - newTotal),
      });
    });
  }

  batchUnassign(tags) {
    const uniqueTags = Array.from(new Set(tags));
    if (!uniqueTags.length) return 0;
    const placeholders = uniqueTags.map(() => "?").join(",");
    return this._connFactory.withTransaction((conn) => {
      const info = conn
        .prepare(`DELETE FROM assignments WHERE tag IN (${placeholders})`)
        .run(...uniqueTags);
      return Number(info.changes);
    });
  }

  deleteByTag(tag) {
    return this._connFactory.withTransaction((conn) => {
      const info = conn.prepare("DELETE FROM assignments WHERE tag = ?").run(tag);
      return Number(info.changes) > 0;
    });
  }
}
