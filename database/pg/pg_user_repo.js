import {
  DomainError,
  NotFoundError,
  ValidationError,
  createUser,
  createWorkerAccount,
} from "../models.js";
import { formatPgTimestamp } from "./connection.js";

export class PgUserRepository {
  constructor(connFactory) {
    this._connFactory = connFactory;
  }

  static rowToUser(row) {
    return createUser({
      id: Number(row.id),
      username: row.username,
      displayName: row.display_name,
      role: row.role,
      wardId: row.ward_id ?? null,
      workerId: row.worker_id !== null && row.worker_id !== undefined ? Number(row.worker_id) : null,
      workerCode: row.worker_code ?? null,
      blockCode: row.block_code ?? null,
      isActive: Boolean(row.is_active),
      contactNo: row.contact_no ?? "",
      avatarUrl: row.avatar_url ?? "",
      email: row.email ?? "",
      hasGoogle: Boolean(row.google_sub),
      createdAt: formatPgTimestamp(row.created_at),
    });
  }

  static _rowToWorkerAccount(row) {
    return createWorkerAccount({
      id: Number(row.id),
      username: row.username,
      displayName: row.display_name,
      workerId: Number(row.worker_id),
      workerCode: row.worker_code,
      workerName: row.worker_name,
      blockCode: row.block_code,
      workerColor: row.worker_color,
      isActive: Boolean(row.is_active),
      assignedCount: Number(row.assigned_count ?? 0),
      inProgressCount: Number(row.in_progress_count ?? 0),
      completedCount: Number(row.completed_count ?? 0),
      contactNo: row.contact_no ?? "",
      avatarUrl: row.avatar_url ?? "",
      email: row.email ?? "",
      hasGoogle: Boolean(row.google_sub),
      createdAt: formatPgTimestamp(row.created_at),
    });
  }

  async getAuthRowByUsername(username) {
    const query = `
      SELECT u.*, w.code AS worker_code, w.block_code AS block_code
      FROM users u
      LEFT JOIN workers w ON w.id = u.worker_id
      WHERE u.username = $1
    `;
    return this._connFactory.withConnection(async (client) => {
      const { rows } = await client.query(query, [username]);
      return rows[0] ? { ...rows[0] } : null;
    });
  }

  async getAuthRowById(userId) {
    const query = `
      SELECT u.*, w.code AS worker_code, w.block_code AS block_code
      FROM users u
      LEFT JOIN workers w ON w.id = u.worker_id
      WHERE u.id = $1
    `;
    return this._connFactory.withConnection(async (client) => {
      const { rows } = await client.query(query, [userId]);
      return rows[0] ? { ...rows[0] } : null;
    });
  }

  async getAuthRowByGoogleSubOrEmail(googleSub, email) {
    return this._connFactory.withConnection(async (client) => {
      if (googleSub) {
        const bySub = await client.query(
          `
          SELECT u.*, w.code AS worker_code, w.block_code AS block_code
          FROM users u
          LEFT JOIN workers w ON w.id = u.worker_id
          WHERE u.google_sub = $1
          `,
          [googleSub]
        );
        if (bySub.rows[0]) return { ...bySub.rows[0] };
      }
      if (email) {
        const byEmail = await client.query(
          `
          SELECT u.*, w.code AS worker_code, w.block_code AS block_code
          FROM users u
          LEFT JOIN workers w ON w.id = u.worker_id
          WHERE LOWER(u.email) = LOWER($1)
          `,
          [email]
        );
        if (byEmail.rows[0]) return { ...byEmail.rows[0] };
      }
      return null;
    });
  }

  async getSupervisorAuthRow() {
    const query = `
      SELECT u.*, NULL AS worker_code, NULL AS block_code
      FROM users u
      WHERE u.role = 'supervisor'
      LIMIT 1
    `;
    return this._connFactory.withConnection(async (client) => {
      const { rows } = await client.query(query);
      return rows[0] ? { ...rows[0] } : null;
    });
  }

  async linkGoogleIdentity(userId, { googleSub = null, email = null, avatarUrl = null } = {}) {
    await this._connFactory.withTransaction(async (client) => {
      const updates = [];
      const params = [];
      let idx = 1;
      if (googleSub) {
        updates.push(`google_sub = $${idx++}`);
        params.push(googleSub);
      }
      if (email) {
        updates.push(`email = $${idx++}`);
        params.push(email);
      }
      if (avatarUrl) {
        updates.push(
          `avatar_url = CASE WHEN avatar_url = '' THEN $${idx++} ELSE avatar_url END`
        );
        params.push(avatarUrl);
      }
      if (!updates.length) return;
      params.push(userId);
      try {
        await client.query(
          `UPDATE users SET ${updates.join(", ")} WHERE id = $${idx}`,
          params
        );
      } catch (err) {
        if (err?.code === "23505") {
          throw new DomainError(
            "That Google account or email is already linked to another user.",
            409
          );
        }
        throw err;
      }
    });
    return this.getById(userId);
  }

  async getById(userId) {
    const query = `
      SELECT u.*, w.code AS worker_code, w.block_code AS block_code
      FROM users u
      LEFT JOIN workers w ON w.id = u.worker_id
      WHERE u.id = $1
    `;
    return this._connFactory.withConnection(async (client) => {
      const { rows } = await client.query(query, [userId]);
      return rows[0] ? PgUserRepository.rowToUser(rows[0]) : null;
    });
  }

  async listSupervisors() {
    const query = `
      SELECT u.id, u.username, u.display_name, u.ward_id, u.is_active,
             u.contact_no, u.avatar_url, u.email, u.google_sub, u.created_at
      FROM users u
      WHERE u.role = 'supervisor'
      ORDER BY u.ward_id, u.id
    `;
    return this._connFactory.withConnection(async (client) => {
      const { rows } = await client.query(query);
      return rows.map((r) => PgUserRepository.rowToUser({ ...r, role: "supervisor", worker_id: null }));
    });
  }

  async assignSupervisorToWard(wardId, supervisorUserId) {
    return this._connFactory.withTransaction(async (client) => {
      await client.query(
        "UPDATE users SET ward_id = NULL WHERE role = 'supervisor' AND ward_id = $1",
        [wardId]
      );
      if (supervisorUserId !== null && supervisorUserId !== undefined) {
        const res = await client.query(
          "UPDATE users SET ward_id = $1 WHERE id = $2 AND role = 'supervisor'",
          [wardId, supervisorUserId]
        );
        if (res.rowCount === 0) {
          throw new NotFoundError("Supervisor account not found.");
        }
      }
      return true;
    });
  }

  async listWorkerAccounts(blockCode = null) {
    let query = `
      SELECT
        u.id, u.username, u.display_name, u.worker_id, u.is_active,
        u.contact_no, u.avatar_url, u.email, u.google_sub, u.created_at,
        w.code AS worker_code, w.name AS worker_name, w.block_code, w.color AS worker_color,
        COUNT(a.tag)::int AS assigned_count,
        COALESCE(SUM(CASE WHEN a.status = 'in_progress' THEN 1 ELSE 0 END), 0)::int AS in_progress_count,
        COALESCE(SUM(CASE WHEN a.status = 'completed' THEN 1 ELSE 0 END), 0)::int AS completed_count
      FROM users u
      JOIN workers w ON w.id = u.worker_id
      LEFT JOIN assignments a ON a.worker_id = w.id
      WHERE u.role = 'worker'
    `;
    const params = [];
    if (blockCode) {
      params.push(blockCode);
      query += " AND w.block_code = $1";
    }
    query +=
      " GROUP BY u.id, w.id, w.code, w.name, w.block_code, w.color ORDER BY w.block_code, w.id";

    return this._connFactory.withConnection(async (client) => {
      const { rows } = await client.query(query, params);
      return rows.map((r) => PgUserRepository._rowToWorkerAccount(r));
    });
  }

  async updateWorkerAccount(
    userId,
    { isActive = null, passwordHash = null, email = undefined } = {}
  ) {
    await this._connFactory.withTransaction(async (client) => {
      const existing = await client.query(
        "SELECT id, role, email FROM users WHERE id = $1",
        [userId]
      );
      const row = existing.rows[0];
      if (!row || row.role !== "worker") {
        throw new NotFoundError(`Worker account ${userId} not found`);
      }

      const updates = [];
      const params = [];
      let idx = 1;
      if (isActive !== null && isActive !== undefined) {
        updates.push(`is_active = $${idx++}`);
        params.push(Boolean(isActive));
      }
      if (passwordHash !== null && passwordHash !== undefined) {
        updates.push(`password_hash = $${idx++}`);
        params.push(passwordHash);
      }
      if (email !== undefined) {
        const nextEmail = email ? email : null;
        updates.push(`email = $${idx++}`);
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
        await client.query(
          `UPDATE users SET ${updates.join(", ")} WHERE id = $${idx}`,
          params
        );
      } catch (err) {
        if (err?.code === "23505") {
          throw new DomainError("That email is already linked to another account.", 409);
        }
        throw err;
      }
    });

    const accounts = (await this.listWorkerAccounts()).filter((a) => a.id === userId);
    if (!accounts.length) {
      throw new NotFoundError(`Worker account ${userId} not found`);
    }
    return accounts[0];
  }

  async updatePassword(userId, passwordHash) {
    await this._connFactory.withTransaction(async (client) => {
      const res = await client.query(
        "UPDATE users SET password_hash = $1 WHERE id = $2",
        [passwordHash, userId]
      );
      if (res.rowCount === 0) {
        throw new NotFoundError(`User ${userId} not found`);
      }
    });
  }

  async updateProfile(userId, { contactNo = null, avatarUrl = null } = {}) {
    await this._connFactory.withTransaction(async (client) => {
      const updates = [];
      const params = [];
      let idx = 1;
      if (contactNo !== null && contactNo !== undefined) {
        updates.push(`contact_no = $${idx++}`);
        params.push(contactNo);
      }
      if (avatarUrl !== null && avatarUrl !== undefined) {
        updates.push(`avatar_url = $${idx++}`);
        params.push(avatarUrl);
      }
      if (!updates.length) {
        throw new ValidationError("No profile changes provided.");
      }

      params.push(userId);
      const res = await client.query(
        `UPDATE users SET ${updates.join(", ")} WHERE id = $${idx}`,
        params
      );
      if (res.rowCount === 0) {
        throw new NotFoundError(`User ${userId} not found`);
      }
    });

    const updated = await this.getById(userId);
    if (!updated) {
      throw new NotFoundError(`User ${userId} not found`);
    }
    return updated;
  }
}
