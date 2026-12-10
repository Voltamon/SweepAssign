import {
  BlockMismatchError,
  CapacityExceededError,
  NotFoundError,
  createAssignment,
  createBatchAssignResult,
} from "../models.js";
import { formatPgTimestamp } from "./connection.js";

export class PgAssignmentRepository {
  constructor(connFactory) {
    this._connFactory = connFactory;
  }

  static _rowToAssignment(row) {
    return createAssignment({
      tag: row.tag,
      blockCode: row.block_code,
      osmId: row.osm_id,
      workerId: Number(row.worker_id),
      workerCode: row.worker_code,
      workerName: row.worker_name,
      workerColor: row.worker_color,
      status: row.status,
      notes: row.notes,
      assignedAt: formatPgTimestamp(row.assigned_at),
      updatedAt: formatPgTimestamp(row.updated_at),
      wasteType: row.waste_type ?? "none",
    });
  }

  async listAll({ workerId = null, blockCode = null } = {}) {
    let query = `
      SELECT a.*, w.code AS worker_code, w.name AS worker_name, w.color AS worker_color
      FROM assignments a
      JOIN workers w ON w.id = a.worker_id
    `;
    const clauses = [];
    const params = [];
    let idx = 1;
    if (workerId !== null && workerId !== undefined) {
      clauses.push(`a.worker_id = $${idx++}`);
      params.push(workerId);
    }
    if (blockCode) {
      clauses.push(`a.block_code = $${idx++}`);
      params.push(blockCode);
    }
    if (clauses.length) {
      query += " WHERE " + clauses.join(" AND ");
    }
    query += " ORDER BY a.block_code, a.tag";

    return this._connFactory.withConnection(async (client) => {
      const { rows } = await client.query(query, params);
      return rows.map((r) => PgAssignmentRepository._rowToAssignment(r));
    });
  }

  async getByTag(tag) {
    const query = `
      SELECT a.*, w.code AS worker_code, w.name AS worker_name, w.color AS worker_color
      FROM assignments a
      JOIN workers w ON w.id = a.worker_id
      WHERE a.tag = $1
    `;
    return this._connFactory.withConnection(async (client) => {
      const { rows } = await client.query(query, [tag]);
      return rows[0] ? PgAssignmentRepository._rowToAssignment(rows[0]) : null;
    });
  }

  async upsertSingle({
    tag,
    blockCode,
    osmId = "",
    workerId,
    status,
    notes = "",
    wasteType = null,
  }) {
    const normalizedWaste = wasteType === undefined ? null : wasteType;

    await this._connFactory.withTransaction(async (client) => {
      const workerRes = await client.query(
        "SELECT id, code, block_code, max_buildings FROM workers WHERE id = $1",
        [workerId]
      );
      const worker = workerRes.rows[0];
      if (!worker) {
        throw new NotFoundError(`Worker ${workerId} not found`);
      }
      if (worker.block_code !== blockCode) {
        throw new BlockMismatchError(
          `Worker ${worker.code} belongs to block ${worker.block_code} ` +
            `and cannot be assigned building ${tag} from block ${blockCode}.`
        );
      }

      const existingRes = await client.query(
        "SELECT worker_id FROM assignments WHERE tag = $1",
        [tag]
      );
      const existing = existingRes.rows[0];

      if (!existing || Number(existing.worker_id) !== workerId) {
        const cntRes = await client.query(
          "SELECT COUNT(*)::int AS cnt FROM assignments WHERE worker_id = $1",
          [workerId]
        );
        const currentCount = Number(cntRes.rows[0].cnt);
        if (currentCount >= Number(worker.max_buildings)) {
          throw new CapacityExceededError(
            `Worker ${worker.code} is already at max capacity ` +
              `(${currentCount}/${worker.max_buildings}).`
          );
        }
      }

      if (status === "in_progress") {
        await client.query(
          `
          UPDATE assignments
          SET status = 'assigned', updated_at = NOW()
          WHERE worker_id = $1 AND tag <> $2 AND status = 'in_progress'
          `,
          [workerId, tag]
        );
      }

      const insertWaste = normalizedWaste !== null ? normalizedWaste : "none";
      await client.query(
        `
        INSERT INTO assignments (tag, block_code, osm_id, worker_id, status, waste_type, notes)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        ON CONFLICT (tag) DO UPDATE SET
          block_code = EXCLUDED.block_code,
          osm_id = CASE WHEN EXCLUDED.osm_id <> '' THEN EXCLUDED.osm_id ELSE assignments.osm_id END,
          worker_id = EXCLUDED.worker_id,
          status = EXCLUDED.status,
          waste_type = COALESCE($8, assignments.waste_type),
          notes = EXCLUDED.notes,
          updated_at = NOW()
        `,
        [tag, blockCode, osmId, workerId, status, insertWaste, notes, normalizedWaste]
      );
    });

    const saved = await this.getByTag(tag);
    if (!saved) {
      throw new NotFoundError(`Assignment for ${tag} not found after save`);
    }
    return saved;
  }

  async updateProgress(tag, status, notes, wasteType = null) {
    const normalizedWaste = wasteType === undefined ? null : wasteType;

    await this._connFactory.withTransaction(async (client) => {
      if (status === "in_progress") {
        const rowRes = await client.query(
          "SELECT worker_id FROM assignments WHERE tag = $1",
          [tag]
        );
        const row = rowRes.rows[0];
        if (!row) {
          throw new NotFoundError(`Assignment for ${tag} not found`);
        }
        await client.query(
          `
          UPDATE assignments
          SET status = 'assigned', updated_at = NOW()
          WHERE worker_id = $1 AND tag <> $2 AND status = 'in_progress'
          `,
          [row.worker_id, tag]
        );
      }

      let res;
      if (normalizedWaste === null) {
        res = await client.query(
          `
          UPDATE assignments
          SET status = $1, notes = $2, updated_at = NOW()
          WHERE tag = $3
          `,
          [status, notes, tag]
        );
      } else {
        res = await client.query(
          `
          UPDATE assignments
          SET status = $1, waste_type = $2, notes = $3, updated_at = NOW()
          WHERE tag = $4
          `,
          [status, normalizedWaste, notes, tag]
        );
      }

      if (res.rowCount === 0) {
        throw new NotFoundError(`Assignment for ${tag} not found`);
      }
    });

    const saved = await this.getByTag(tag);
    if (!saved) {
      throw new NotFoundError(`Assignment for ${tag} not found after update`);
    }
    return saved;
  }

  async batchAssign(items, workerId, status, overwrite) {
    const deduped = [];
    const seenTags = new Set();
    for (const item of items) {
      if (!seenTags.has(item.tag)) {
        seenTags.add(item.tag);
        deduped.push(item);
      }
    }

    return this._connFactory.withTransaction(async (client) => {
      const workerRes = await client.query(
        "SELECT id, code, block_code, max_buildings FROM workers WHERE id = $1",
        [workerId]
      );
      const worker = workerRes.rows[0];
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
        const res = await client.query(
          "SELECT tag, worker_id FROM assignments WHERE tag = ANY($1::text[])",
          [deduped.map((item) => item.tag)]
        );
        for (const r of res.rows) {
          existingMap.set(r.tag, Number(r.worker_id));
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

      const cntRes = await client.query(
        "SELECT COUNT(*)::int AS cnt FROM assignments WHERE worker_id = $1",
        [workerId]
      );
      const currentCount = Number(cntRes.rows[0].cnt);
      const maxCap = Number(worker.max_buildings);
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
        await client.query(
          `
          INSERT INTO assignments (tag, block_code, osm_id, worker_id, status)
          SELECT tag, block_code, osm_id, $4, $5
          FROM UNNEST($1::text[], $2::text[], $3::text[]) AS t(tag, block_code, osm_id)
          ON CONFLICT (tag) DO UPDATE SET
            block_code = EXCLUDED.block_code,
            osm_id = CASE WHEN EXCLUDED.osm_id <> '' THEN EXCLUDED.osm_id ELSE assignments.osm_id END,
            worker_id = EXCLUDED.worker_id,
            status = EXCLUDED.status,
            updated_at = NOW()
          `,
          [
            eligible.map((i) => i.tag),
            eligible.map((i) => i.block_code),
            eligible.map((i) => i.osm_id || ""),
            workerId,
            status,
          ]
        );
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

  async batchUnassign(tags) {
    const uniqueTags = Array.from(new Set(tags));
    if (!uniqueTags.length) return 0;
    return this._connFactory.withTransaction(async (client) => {
      const res = await client.query(
        "DELETE FROM assignments WHERE tag = ANY($1::text[])",
        [uniqueTags]
      );
      return Number(res.rowCount);
    });
  }

  async deleteByTag(tag) {
    return this._connFactory.withTransaction(async (client) => {
      const res = await client.query("DELETE FROM assignments WHERE tag = $1", [tag]);
      return Number(res.rowCount) > 0;
    });
  }
}
