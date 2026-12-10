import { NotFoundError, createWorker } from "../models.js";
import { formatPgTimestamp } from "./connection.js";

export class PgWorkerRepository {
  constructor(connFactory) {
    this._connFactory = connFactory;
  }

  static _rowToWorker(row) {
    return createWorker({
      id: Number(row.id),
      code: row.code,
      name: row.name,
      blockCode: row.block_code,
      maxBuildings: Number(row.max_buildings),
      color: row.color,
      assignedCount: Number(row.assigned_count ?? 0),
      contactNo: row.contact_no ?? "",
      avatarUrl: row.avatar_url ?? "",
      createdAt: formatPgTimestamp(row.created_at),
    });
  }

  async listAll(blockCode = null) {
    let query = `
      SELECT
        w.*,
        COALESCE(u.contact_no, '') AS contact_no,
        COALESCE(u.avatar_url, '') AS avatar_url,
        COUNT(a.tag)::int AS assigned_count
      FROM workers w
      LEFT JOIN users u ON u.worker_id = w.id
      LEFT JOIN assignments a ON a.worker_id = w.id
    `;
    const params = [];
    if (blockCode) {
      params.push(blockCode);
      query += ` WHERE w.block_code = $1`;
    }
    query += " GROUP BY w.id, u.contact_no, u.avatar_url ORDER BY w.block_code, w.id";

    return this._connFactory.withConnection(async (client) => {
      const { rows } = await client.query(query, params);
      return rows.map((r) => PgWorkerRepository._rowToWorker(r));
    });
  }

  async getById(workerId) {
    const query = `
      SELECT
        w.*,
        COALESCE(u.contact_no, '') AS contact_no,
        COALESCE(u.avatar_url, '') AS avatar_url,
        COUNT(a.tag)::int AS assigned_count
      FROM workers w
      LEFT JOIN users u ON u.worker_id = w.id
      LEFT JOIN assignments a ON a.worker_id = w.id
      WHERE w.id = $1
      GROUP BY w.id, u.contact_no, u.avatar_url
    `;
    return this._connFactory.withConnection(async (client) => {
      const { rows } = await client.query(query, [workerId]);
      return rows[0] ? PgWorkerRepository._rowToWorker(rows[0]) : null;
    });
  }

  async updateName(workerId, name) {
    await this._connFactory.withTransaction(async (client) => {
      const res = await client.query(
        "UPDATE workers SET name = $1 WHERE id = $2",
        [name, workerId]
      );
      if (res.rowCount === 0) {
        throw new NotFoundError(`Worker ${workerId} not found`);
      }
      await client.query(
        "UPDATE users SET display_name = $1 WHERE worker_id = $2",
        [name, workerId]
      );
    });

    const updated = await this.getById(workerId);
    if (!updated) {
      throw new NotFoundError(`Worker ${workerId} not found`);
    }
    return updated;
  }
}
