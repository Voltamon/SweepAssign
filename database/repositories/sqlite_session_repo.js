import { SqliteUserRepository } from "./sqlite_user_repo.js";

export class SqliteSessionRepository {
  constructor(connFactory) {
    this._connFactory = connFactory;
  }

  createSession(tokenHash, userId, ttlHours) {
    this._connFactory.withTransaction((conn) => {
      conn
        .prepare(
          `
          INSERT INTO sessions (token_hash, user_id, expires_at)
          VALUES (?, ?, datetime('now', ?))
          `
        )
        .run(tokenHash, userId, `+${Math.trunc(ttlHours)} hours`);
    });
  }

  getUserByTokenHash(tokenHash) {
    const query = `
      SELECT u.*, w.code AS worker_code, w.block_code AS block_code
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      LEFT JOIN workers w ON w.id = u.worker_id
      WHERE s.token_hash = ?
        AND s.expires_at > datetime('now')
        AND u.is_active = 1
    `;
    return this._connFactory.withConnection((conn) => {
      const row = conn.prepare(query).get(tokenHash);
      return row ? SqliteUserRepository.rowToUser(row) : null;
    });
  }

  deleteByTokenHash(tokenHash) {
    this._connFactory.withTransaction((conn) => {
      conn.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
    });
  }

  deleteForUser(userId) {
    this._connFactory.withTransaction((conn) => {
      conn.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
    });
  }
}
