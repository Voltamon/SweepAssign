import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";

import {
  BLOCK_COLORS,
  BLOCK_EXCLUDED_WORKER_COLORS,
  WORKER_COLORS,
} from "../config.js";
import { SQLiteConnectionFactory } from "../connection.js";
import {
  BlockMismatchError,
  CapacityExceededError,
  NotFoundError,
} from "../models.js";
import { SqliteAssignmentRepository } from "../repositories/sqlite_assignment_repo.js";
import { SqliteSessionRepository } from "../repositories/sqlite_session_repo.js";
import { SqliteUserRepository } from "../repositories/sqlite_user_repo.js";
import { SqliteWorkerRepository } from "../repositories/sqlite_worker_repo.js";
import { PasswordHasher } from "../security.js";
import { WorkerSeeder } from "../seeder.js";

describe("SqliteRepositoryTests", () => {
  let tmpDir;
  let dbPath;
  let factory;
  let seeder;
  let workerRepo;
  let assignRepo;
  let userRepo;
  let sessionRepo;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bound-repo-test-"));
    dbPath = path.join(tmpDir, "test.db");
    factory = new SQLiteConnectionFactory(dbPath);
    factory.initializeSchema();
    const hasher = new PasswordHasher(1 << 10);
    seeder = new WorkerSeeder(factory, { hasher });
    seeder.seedIfEmpty();
    workerRepo = new SqliteWorkerRepository(factory);
    assignRepo = new SqliteAssignmentRepository(factory);
    userRepo = new SqliteUserRepository(factory);
    sessionRepo = new SqliteSessionRepository(factory);
    assert.ok(sessionRepo);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("seeds 1 supervisor, 64 workers, and 64 worker accounts idempotently", () => {
    const workers = workerRepo.listAll();
    const accounts = userRepo.listWorkerAccounts();
    const sup = userRepo.getAuthRowByUsername("supervisor");
    assert.ok(sup);
    assert.equal(sup.role, "supervisor");
    assert.equal(workers.length, 64);
    assert.equal(accounts.length, 64);
    assert.equal(seeder.seedIfEmpty(), 0);

    const validColors = new Set(WORKER_COLORS.map((c) => c.toLowerCase()));
    const byBlock = new Map();
    for (const w of workers) {
      const list = byBlock.get(w.block_code) || [];
      list.push(w.color.toLowerCase());
      byBlock.set(w.block_code, list);
      assert.equal(w.max_buildings, 100);
      assert.ok(validColors.has(w.color.toLowerCase()));
      const excluded = BLOCK_EXCLUDED_WORKER_COLORS[w.block_code] || new Set();
      assert.ok(!excluded.has(w.color.toLowerCase()));
      assert.notEqual(
        w.color.toLowerCase(),
        BLOCK_COLORS[w.block_code].toLowerCase()
      );
    }
    assert.equal(byBlock.size, 16);
    for (const cols of byBlock.values()) {
      assert.ok(cols.length >= 3 && cols.length <= 5);
      assert.equal(cols.length, new Set(cols).size);
    }
  });

  it("syncWorkerColors repairs matching and legacy colors", () => {
    const caW1 = workerRepo.listAll("CA")[0];
    const frW3 = workerRepo.listAll("FR")[2];
    const bkW3 = workerRepo.listAll("BK")[2];
    const gmW3 = workerRepo.listAll("GM")[2];

    factory.withTransaction((conn) => {
      conn.prepare("UPDATE workers SET color = ? WHERE id = ?").run(BLOCK_COLORS.CA, caW1.id);
      conn.prepare("UPDATE workers SET color = ? WHERE id = ?").run("#22d3ee", frW3.id);
      conn.prepare("UPDATE workers SET color = ? WHERE id = ?").run("#c084fc", bkW3.id);
      conn.prepare("UPDATE workers SET color = ? WHERE id = ?").run("#fbbf24", gmW3.id);
    });

    const fixed = seeder.syncWorkerColors();
    assert.ok(fixed >= 15);
    const validColors = new Set(WORKER_COLORS.map((c) => c.toLowerCase()));
    for (const blockCode of ["CA", "FR", "BK", "GM"]) {
      const excluded = BLOCK_EXCLUDED_WORKER_COLORS[blockCode] || new Set();
      for (const w of workerRepo.listAll(blockCode)) {
        assert.ok(validColors.has(w.color.toLowerCase()));
        assert.ok(!excluded.has(w.color.toLowerCase()));
        assert.notEqual(w.color.toLowerCase(), BLOCK_COLORS[blockCode].toLowerCase());
      }
    }
  });

  it("enforces strict single supervisor partial unique index", () => {
    factory.withConnection((conn) => {
      assert.throws(() => {
        conn
          .prepare(
            `
            INSERT INTO users (username, display_name, password_hash, role, worker_id)
            VALUES ('supervisor2', 'Second', 'hash', 'supervisor', NULL)
            `
          )
          .run();
      });
    });
  });

  it("batchAssign skips existing unless overwrite is true", () => {
    const [w1, w2] = workerRepo.listAll("CA");

    const res1 = assignRepo.batchAssign(
      [
        { tag: "CA - 001", block_code: "CA", osm_id: "way/1" },
        { tag: "CA - 002", block_code: "CA", osm_id: "way/2" },
      ],
      w1.id,
      "assigned",
      false
    );
    assert.equal(res1.assigned_count, 2);
    assert.equal(res1.skipped_count, 0);

    const res2 = assignRepo.batchAssign(
      [
        { tag: "CA - 002", block_code: "CA", osm_id: "way/2" },
        { tag: "CA - 003", block_code: "CA", osm_id: "way/3" },
      ],
      w2.id,
      "assigned",
      false
    );
    assert.equal(res2.assigned_count, 1);
    assert.equal(res2.skipped_count, 1);
    assert.equal(assignRepo.getByTag("CA - 002").worker_id, w1.id);

    const res3 = assignRepo.batchAssign(
      [{ tag: "CA - 002", block_code: "CA", osm_id: "way/2" }],
      w2.id,
      "in_progress",
      true
    );
    assert.equal(res3.assigned_count, 1);
    assert.equal(assignRepo.getByTag("CA - 002").worker_id, w2.id);
  });

  it("enforces strict 100 building limit per worker", () => {
    const w1 = workerRepo.listAll("CA")[0];
    const items100 = Array.from({ length: 100 }, (_, i) => {
      const n = String(i + 1).padStart(3, "0");
      return { tag: `CA - ${n}`, block_code: "CA", osm_id: `way/${i + 1}` };
    });

    const res = assignRepo.batchAssign(items100, w1.id, "assigned", false);
    assert.equal(res.worker_total, 100);
    assert.equal(res.worker_remaining, 0);

    assert.throws(
      () =>
        assignRepo.batchAssign(
          [{ tag: "CA - 101", block_code: "CA", osm_id: "way/101" }],
          w1.id,
          "assigned",
          false
        ),
      CapacityExceededError
    );

    assert.throws(
      () =>
        assignRepo.upsertSingle({
          tag: "CA - 101",
          blockCode: "CA",
          osmId: "way/101",
          workerId: w1.id,
          status: "assigned",
          notes: "",
        }),
      CapacityExceededError
    );

    const updated = assignRepo.upsertSingle({
      tag: "CA - 001",
      blockCode: "CA",
      osmId: "way/1",
      workerId: w1.id,
      status: "completed",
      notes: "Verified",
    });
    assert.equal(updated.status, "completed");
    assert.equal(updated.notes, "Verified");
  });

  it("rejects cross-block assignments", () => {
    const bkWorker = workerRepo.listAll("BK")[0];
    assert.throws(
      () =>
        assignRepo.batchAssign(
          [{ tag: "FR - 001", block_code: "FR", osm_id: "way/1" }],
          bkWorker.id,
          "assigned",
          false
        ),
      BlockMismatchError
    );
    assert.throws(
      () =>
        assignRepo.upsertSingle({
          tag: "FR - 001",
          blockCode: "FR",
          osmId: "way/1",
          workerId: bkWorker.id,
          status: "assigned",
          notes: "",
        }),
      BlockMismatchError
    );
  });

  it("rename syncs worker user display name and rejects unknown worker", () => {
    const w1 = workerRepo.listAll("CA")[0];
    workerRepo.updateName(w1.id, "Amit Sen");
    const authRow = userRepo.getAuthRowByUsername(w1.code.toLowerCase());
    assert.equal(authRow.display_name, "Amit Sen");

    assert.throws(() => workerRepo.updateName(9999, "Ghost"), NotFoundError);
  });

  it("persists waste_type and preserves when omitted", () => {
    const w1 = workerRepo.listAll("CA")[0];
    const saved = assignRepo.upsertSingle({
      tag: "CA - 010",
      blockCode: "CA",
      osmId: "way/10",
      workerId: w1.id,
      status: "assigned",
      notes: "",
    });
    assert.equal(saved.waste_type, "none");

    const updated = assignRepo.updateProgress("CA - 010", "completed", "Dry only", "dry");
    assert.equal(updated.waste_type, "dry");

    const kept = assignRepo.updateProgress("CA - 010", "completed", "Updated note");
    assert.equal(kept.waste_type, "dry");
  });

  it("allows only one house in_progress per worker at a time", () => {
    const w1 = workerRepo.listAll("CA")[0];
    assignRepo.batchAssign(
      [
        { tag: "CA - 001", block_code: "CA", osm_id: "way/1" },
        { tag: "CA - 002", block_code: "CA", osm_id: "way/2" },
      ],
      w1.id,
      "assigned",
      false
    );
    assignRepo.updateProgress("CA - 001", "in_progress", "");
    assert.equal(assignRepo.getByTag("CA - 001").status, "in_progress");

    assignRepo.updateProgress("CA - 002", "in_progress", "");
    assert.equal(assignRepo.getByTag("CA - 002").status, "in_progress");
    assert.equal(assignRepo.getByTag("CA - 001").status, "assigned");
  });

  it("persists user profile contact_no and avatar_url and exposes them on worker", () => {
    const caW1User = userRepo.getAuthRowByUsername("ca-w1");
    assert.equal(caW1User.contact_no, "");
    assert.equal(caW1User.avatar_url, "");

    const samplePng = "data:image/png;base64,iVBORw0KGgo=";
    const updatedUser = userRepo.updateProfile(caW1User.id, {
      contactNo: "+91 98765 43210",
      avatarUrl: samplePng,
    });
    assert.equal(updatedUser.contact_no, "+91 98765 43210");
    assert.equal(updatedUser.avatar_url, samplePng);

    const worker = workerRepo.getById(caW1User.worker_id);
    assert.equal(worker.contact_no, "+91 98765 43210");
    assert.equal(worker.avatar_url, samplePng);
  });
});
