import { NotFoundError, createWorker } from "../models.js";

export class SqliteWorkerRepository {
  constructor(connFactory) {
    this._connFactory = connFactory;
  }

  static _rowToWorker(row) {
    return createWorker({
      id: row.id,
      code: row.code,
      name: row.name,
      blockCode: row.block_code,
      maxBuildings: row.max_buildings,
      color: row.color,
      assignedCount: row.assigned_count,
      contactNo: row.contact_no ?? "",
      avatarUrl: row.avatar_url ?? "",
      createdAt: row.created_at,
    });
  }

  listAll(blockCode = null) {
    let query = `
      SELECT
        w.*,
        COALESCE(u.contact_no, '') AS contact_no,
        COALESCE(u.avatar_url, '') AS avatar_url,
        COUNT(a.tag) AS assigned_count
      FROM workers w
      LEFT JOIN users u ON u.worker_id = w.id
      LEFT JOIN assignments a ON a.worker_id = w.id
    `;
    const params = [];
    if (blockCode) {
      query += " WHERE w.block_code = ?";
      params.push(blockCode);
    }
    query += " GROUP BY w.id ORDER BY w.block_code, w.id";

    return this._connFactory.withConnection((conn) => {
      const rows = conn.prepare(query).all(...params);
      return rows.map((r) => SqliteWorkerRepository._rowToWorker(r));
    });
  }

  getById(workerId) {
    const query = `
      SELECT
        w.*,
        COALESCE(u.contact_no, '') AS contact_no,
        COALESCE(u.avatar_url, '') AS avatar_url,
        COUNT(a.tag) AS assigned_count
      FROM workers w
      LEFT JOIN users u ON u.worker_id = w.id
      LEFT JOIN assignments a ON a.worker_id = w.id
      WHERE w.id = ?
      GROUP BY w.id
    `;
    return this._connFactory.withConnection((conn) => {
      const row = conn.prepare(query).get(workerId);
      return row ? SqliteWorkerRepository._rowToWorker(row) : null;
    });
  }

  updateName(workerId, name) {
    this._connFactory.withTransaction((conn) => {
      const info = conn
        .prepare("UPDATE workers SET name = ? WHERE id = ?")
        .run(name, workerId);
      if (Number(info.changes) === 0) {
        throw new NotFoundError(`Worker ${workerId} not found`);
      }
      conn
        .prepare("UPDATE users SET display_name = ? WHERE worker_id = ?")
        .run(name, workerId);
    });

    const updated = this.getById(workerId);
    if (!updated) {
      throw new NotFoundError(`Worker ${workerId} not found`);
    }
    return updated;
  }
}
