import {
  DomainError,
  NotFoundError,
  ValidationError,
  createUser,
  createWorkerAccount,
} from "../models.js";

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
      wardId: row.ward_id ?? null,
      workerId: row.worker_id,
      workerCode: row.worker_code,
      blockCode: row.block_code,
      isActive: Boolean(row.is_active),
      contactNo: row.contact_no ?? "",
      avatarUrl: row.avatar_url ?? "",
      email: row.email ?? "",
      hasGoogle: Boolean(row.google_sub),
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
      email: row.email ?? "",
      hasGoogle: Boolean(row.google_sub),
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

  getAuthRowByGoogleSubOrEmail(googleSub, email) {
    return this._connFactory.withConnection((conn) => {
      if (googleSub) {
        const bySub = conn
          .prepare(
            `
            SELECT u.*, w.code AS worker_code, w.block_code AS block_code
            FROM users u
            LEFT JOIN workers w ON w.id = u.worker_id
            WHERE u.google_sub = ?
            `
          )
          .get(googleSub);
        if (bySub) return { ...bySub };
      }
      if (email) {
        const byEmail = conn
          .prepare(
            `
            SELECT u.*, w.code AS worker_code, w.block_code AS block_code
            FROM users u
            LEFT JOIN workers w ON w.id = u.worker_id
            WHERE LOWER(u.email) = LOWER(?)
            `
          )
          .get(email);
        if (byEmail) return { ...byEmail };
      }
      return null;
    });
  }

  getSupervisorAuthRow() {
    const query = `
      SELECT u.*, NULL AS worker_code, NULL AS block_code
      FROM users u
      WHERE u.role = 'supervisor'
      LIMIT 1
    `;
    return this._connFactory.withConnection((conn) => {
      const row = conn.prepare(query).get();
      return row ? { ...row } : null;
    });
  }

  linkGoogleIdentity(userId, { googleSub = null, email = null, avatarUrl = null } = {}) {
    this._connFactory.withTransaction((conn) => {
      const updates = [];
      const params = [];
      if (googleSub) {
        updates.push("google_sub = ?");
        params.push(googleSub);
      }
      if (email) {
        updates.push("email = ?");
        params.push(email);
      }
      if (avatarUrl) {
        updates.push("avatar_url = CASE WHEN avatar_url = '' THEN ? ELSE avatar_url END");
        params.push(avatarUrl);
      }
      if (!updates.length) return;
      params.push(userId);
      try {
        conn
          .prepare(`UPDATE users SET ${updates.join(", ")} WHERE id = ?`)
          .run(...params);
      } catch (err) {
        if (String(err?.message || "").includes("UNIQUE")) {
          throw new DomainError("That Google account or email is already linked to another user.", 409);
        }
        throw err;
      }
    });
    return this.getById(userId);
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

  listSupervisors() {
    const query = `
      SELECT u.id, u.username, u.display_name, u.ward_id, u.is_active,
             u.contact_no, u.avatar_url, u.email, u.google_sub, u.created_at
      FROM users u
      WHERE u.role = 'supervisor'
      ORDER BY u.ward_id, u.id
    `;
    return this._connFactory.withConnection((conn) =>
      conn.prepare(query).all().map((r) => SqliteUserRepository.rowToUser({ ...r, role: "supervisor", worker_id: null }))
    );
  }

  assignSupervisorToWard(wardId, supervisorUserId) {
    return this._connFactory.withTransaction((conn) => {
      conn
        .prepare("UPDATE users SET ward_id = NULL WHERE role = 'supervisor' AND ward_id = ?")
        .run(wardId);
      if (supervisorUserId !== null && supervisorUserId !== undefined) {
        const res = conn
          .prepare("UPDATE users SET ward_id = ? WHERE id = ? AND role = 'supervisor'")
          .run(wardId, supervisorUserId);
        if (res.changes === 0) {
          throw new NotFoundError("Supervisor account not found.");
        }
      }
      return true;
    });
  }

  listWorkerAccounts(blockCode = null) {
    let query = `
      SELECT
        u.id, u.username, u.display_name, u.worker_id, u.is_active,
        u.contact_no, u.avatar_url, u.email, u.google_sub, u.created_at,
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

  updateWorkerAccount(userId, { isActive = null, passwordHash = null, email = undefined } = {}) {
    this._connFactory.withTransaction((conn) => {
      const row = conn
        .prepare("SELECT id, role, email FROM users WHERE id = ?")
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
      if (email !== undefined) {
        const nextEmail = email ? email : null;
        updates.push("email = ?");
        params.push(nextEmail);
        if ((row.email || null) !== nextEmail) {
          updates.push("google_sub = NULL");
        }
      }
      if (!updates.length) {
        throw new ValidationError("No worker account changes provided.");
      }

      params.push(userId);
      try {
        conn
          .prepare(`UPDATE users SET ${updates.join(", ")} WHERE id = ?`)
          .run(...params);
      } catch (err) {
        if (String(err?.message || "").includes("UNIQUE")) {
          throw new DomainError("That email is already linked to another account.", 409);
        }
        throw err;
      }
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
