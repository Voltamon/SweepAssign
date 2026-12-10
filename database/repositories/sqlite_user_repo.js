import { NotFoundError, ValidationError, createUser, createWorkerAccount } from "../models.js";

export class SqliteUserRepository {
  constructor(connFactory) {
    this._connFactory = connFactory;
  }

  static rowToUser(row) {
    return createUser({
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      role: row.role,
      workerId: row.worker_id,
      workerCode: row.worker_code,
      blockCode: row.block_code,
      isActive: Boolean(row.is_active),
      contactNo: row.contact_no ?? "",
      avatarUrl: row.avatar_url ?? "",
      createdAt: row.created_at,
    });
  }

  static _rowToWorkerAccount(row) {
    return createWorkerAccount({
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      workerId: row.worker_id,
      workerCode: row.worker_code,
      workerName: row.worker_name,
      blockCode: row.block_code,
      workerColor: row.worker_color,
      isActive: Boolean(row.is_active),
      assignedCount: row.assigned_count,
      inProgressCount: row.in_progress_count,
      completedCount: row.completed_count,
      contactNo: row.contact_no ?? "",
      avatarUrl: row.avatar_url ?? "",
      createdAt: row.created_at,
    });
  }

  getAuthRowByUsername(username) {
    const query = `
      SELECT u.*, w.code AS worker_code, w.block_code AS block_code
      FROM users u
      LEFT JOIN workers w ON w.id = u.worker_id
      WHERE u.username = ?
    `;
    return this._connFactory.withConnection((conn) => {
      const row = conn.prepare(query).get(username);
      return row ? { ...row } : null;
    });
  }

  getAuthRowById(userId) {
    const query = `
      SELECT u.*, w.code AS worker_code, w.block_code AS block_code
      FROM users u
      LEFT JOIN workers w ON w.id = u.worker_id
      WHERE u.id = ?
    `;
    return this._connFactory.withConnection((conn) => {
      const row = conn.prepare(query).get(userId);
      return row ? { ...row } : null;
    });
  }

  getById(userId) {
    const query = `
      SELECT u.*, w.code AS worker_code, w.block_code AS block_code
      FROM users u
      LEFT JOIN workers w ON w.id = u.worker_id
      WHERE u.id = ?
    `;
    return this._connFactory.withConnection((conn) => {
      const row = conn.prepare(query).get(userId);
      return row ? SqliteUserRepository.rowToUser(row) : null;
    });
  }

  listWorkerAccounts(blockCode = null) {
    let query = `
      SELECT
        u.id, u.username, u.display_name, u.worker_id, u.is_active,
        u.contact_no, u.avatar_url, u.created_at,
        w.code AS worker_code, w.name AS worker_name, w.block_code, w.color AS worker_color,
        COUNT(a.tag) AS assigned_count,
        COALESCE(SUM(CASE WHEN a.status = 'in_progress' THEN 1 ELSE 0 END), 0) AS in_progress_count,
        COALESCE(SUM(CASE WHEN a.status = 'completed' THEN 1 ELSE 0 END), 0) AS completed_count
      FROM users u
      JOIN workers w ON w.id = u.worker_id
      LEFT JOIN assignments a ON a.worker_id = w.id
      WHERE u.role = 'worker'
    `;
    const params = [];
    if (blockCode) {
      query += " AND w.block_code = ?";
      params.push(blockCode);
    }
    query += " GROUP BY u.id ORDER BY w.block_code, w.id";

    return this._connFactory.withConnection((conn) => {
      const rows = conn.prepare(query).all(...params);
      return rows.map((r) => SqliteUserRepository._rowToWorkerAccount(r));
    });
  }

  updateWorkerAccount(userId, { isActive = null, passwordHash = null } = {}) {
    this._connFactory.withTransaction((conn) => {
      const row = conn
        .prepare("SELECT id, role FROM users WHERE id = ?")
        .get(userId);
      if (!row || row.role !== "worker") {
        throw new NotFoundError(`Worker account ${userId} not found`);
      }

      const updates = [];
      const params = [];
      if (isActive !== null && isActive !== undefined) {
        updates.push("is_active = ?");
        params.push(isActive ? 1 : 0);
      }
      if (passwordHash !== null && passwordHash !== undefined) {
        updates.push("password_hash = ?");
        params.push(passwordHash);
      }
      if (!updates.length) {
        throw new ValidationError("No worker account changes provided.");
      }

      params.push(userId);
      conn
        .prepare(`UPDATE users SET ${updates.join(", ")} WHERE id = ?`)
        .run(...params);
    });

    const accounts = this.listWorkerAccounts().filter((a) => a.id === userId);
    if (!accounts.length) {
      throw new NotFoundError(`Worker account ${userId} not found`);
    }
    return accounts[0];
  }

  updatePassword(userId, passwordHash) {
    this._connFactory.withTransaction((conn) => {
      const info = conn
        .prepare("UPDATE users SET password_hash = ? WHERE id = ?")
        .run(passwordHash, userId);
      if (Number(info.changes) === 0) {
        throw new NotFoundError(`User ${userId} not found`);
      }
    });
  }

  updateProfile(userId, { contactNo = null, avatarUrl = null } = {}) {
    this._connFactory.withTransaction((conn) => {
      const updates = [];
      const params = [];
      if (contactNo !== null && contactNo !== undefined) {
        updates.push("contact_no = ?");
        params.push(contactNo);
      }
      if (avatarUrl !== null && avatarUrl !== undefined) {
        updates.push("avatar_url = ?");
        params.push(avatarUrl);
      }
      if (!updates.length) {
        throw new ValidationError("No profile changes provided.");
      }

      params.push(userId);
      const info = conn
        .prepare(`UPDATE users SET ${updates.join(", ")} WHERE id = ?`)
        .run(...params);
      if (Number(info.changes) === 0) {
        throw new NotFoundError(`User ${userId} not found`);
      }
    });

    const updated = this.getById(userId);
    if (!updated) {
      throw new NotFoundError(`User ${userId} not found`);
    }
    return updated;
  }
}
