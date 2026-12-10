import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = path.join(__dirname, "schema.sql");

function shouldUseSsl(connectionString) {
  if (!connectionString) return false;
  if (process.env.PGSSLMODE === "disable") return false;
  return !(
    connectionString.includes("localhost") ||
    connectionString.includes("127.0.0.1")
  );
}

export class PgConnectionFactory {
  constructor(connectionString = process.env.DATABASE_URL) {
    if (!connectionString) {
      throw new Error("DATABASE_URL is required for PostgreSQL connection.");
    }
    this._pool = new Pool({
      connectionString,
      max: Number(process.env.PG_POOL_MAX || "5"),
      idleTimeoutMillis: 15000,
      connectionTimeoutMillis: 10000,
      ssl: shouldUseSsl(connectionString) ? { rejectUnauthorized: false } : false,
    });
  }

  async withConnection(fn) {
    const client = await this._pool.connect();
    try {
      return await fn(client);
    } finally {
      client.release();
    }
  }

  async withTransaction(fn) {
    return this.withConnection(async (client) => {
      await client.query("BEGIN");
      try {
        const res = await fn(client);
        await client.query("COMMIT");
        return res;
      } catch (err) {
        try {
          await client.query("ROLLBACK");
        } catch {
        }
        throw err;
      }
    });
  }

  async initializeSchema() {
    const sql = fs.readFileSync(SCHEMA_PATH, "utf8");
    await this.withConnection(async (client) => {
      await client.query(sql);
    });
  }

  async close() {
    await this._pool.end();
  }
}

export function formatPgTimestamp(val) {
  if (!val) return "";
  if (val instanceof Date) return val.toISOString();
  return String(val);
}
