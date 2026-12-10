import { PgUserRepository } from "./pg_user_repo.js";

export class PgSessionRepository {
  constructor(connFactory) {
    this._connFactory = connFactory;
  }

  async createSession(tokenHash, userId, ttlHours) {
    await this._connFactory.withTransaction(async (client) => {
      await client.query(
        `
        INSERT INTO sessions (token_hash, user_id, expires_at)
        VALUES ($1, $2, NOW() + ($3 * INTERVAL '1 hour'))
        `,
        [tokenHash, userId, Math.trunc(ttlHours)]
      );
    });
  }

  async getUserByTokenHash(tokenHash) {
    const query = `
      SELECT u.*, w.code AS worker_code, w.block_code AS block_code
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      LEFT JOIN workers w ON w.id = u.worker_id
      WHERE s.token_hash = $1
        AND s.expires_at > NOW()
        AND u.is_active = TRUE
    `;
    return this._connFactory.withConnection(async (client) => {
      const { rows } = await client.query(query, [tokenHash]);
      return rows[0] ? PgUserRepository.rowToUser(rows[0]) : null;
    });
  }

  async deleteByTokenHash(tokenHash) {
    await this._connFactory.withTransaction(async (client) => {
      await client.query("DELETE FROM sessions WHERE token_hash = $1", [tokenHash]);
    });
  }

  async deleteForUser(userId) {
    await this._connFactory.withTransaction(async (client) => {
      await client.query("DELETE FROM sessions WHERE user_id = $1", [userId]);
    });
  }
}
