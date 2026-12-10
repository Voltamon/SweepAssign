import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import {
  DomainError,
  ForbiddenError,
  UnauthorizedError,
  ValidationError,
  createAssignment,
  createBatchAssignResult,
  createUser,
  createWorker,
  createWorkerAccount,
} from "../models.js";
import { PasswordHasher } from "../security.js";
import { AccountService } from "../services/account_service.js";
import { AssignmentService } from "../services/assignment_service.js";
import { AuthService } from "../services/auth_service.js";
import { WorkerService } from "../services/worker_service.js";

class FakeWorkerRepo {
  constructor() {
    this.workers = new Map([
      [
        1,
        createWorker({
          id: 1,
          code: "CA-W1",
          name: "Worker CA-1",
          blockCode: "CA",
          maxBuildings: 100,
          color: "#06b6d4",
        }),
      ],
      [
        2,
        createWorker({
          id: 2,
          code: "CA-W2",
          name: "Worker CA-2",
          blockCode: "CA",
          maxBuildings: 100,
          color: "#f43f5e",
        }),
      ],
    ]);
  }

  listAll(blockCode = null) {
    const vals = Array.from(this.workers.values());
    return vals.filter((w) => !blockCode || w.block_code === blockCode);
  }

  getById(workerId) {
    return this.workers.get(workerId) || null;
  }

  updateName(workerId, name) {
    const w = this.workers.get(workerId);
    const updated = createWorker({
      id: w.id,
      code: w.code,
      name,
      blockCode: w.block_code,
      maxBuildings: w.max_buildings,
      color: w.color,
      assignedCount: w.assigned_count,
    });
    this.workers.set(workerId, updated);
    return updated;
  }
}

class FakeAssignmentRepo {
  constructor() {
    this.rows = new Map();
  }

  listAll({ workerId = null, blockCode = null } = {}) {
    return Array.from(this.rows.values()).filter(
      (r) =>
        (workerId === null || r.worker_id === workerId) &&
        (!blockCode || r.block_code === blockCode)
    );
  }

  getByTag(tag) {
    return this.rows.get(tag) || null;
  }

  upsertSingle({
    tag,
    blockCode,
    osmId,
    workerId,
    status,
    notes,
    wasteType = null,
  }) {
    const prev = this.rows.get(tag);
    const a = createAssignment({
      tag,
      blockCode,
      osmId,
      workerId,
      workerCode: `CA-W${workerId}`,
      workerName: `Worker CA-${workerId}`,
      workerColor: "#06b6d4",
      status,
      notes,
      assignedAt: "",
      updatedAt: "",
      wasteType:
        wasteType !== null && wasteType !== undefined
          ? wasteType
          : prev
            ? prev.waste_type
            : "none",
    });
    this.rows.set(tag, a);
    return a;
  }

  updateProgress(tag, status, notes, wasteType = null) {
    const prev = this.rows.get(tag);
    const updated = createAssignment({
      tag: prev.tag,
      blockCode: prev.block_code,
      osmId: prev.osm_id,
      workerId: prev.worker_id,
      workerCode: prev.worker_code,
      workerName: prev.worker_name,
      workerColor: prev.worker_color,
      status,
      notes,
      assignedAt: prev.assigned_at,
      updatedAt: "now",
      wasteType: wasteType === null || wasteType === undefined ? prev.waste_type : wasteType,
    });
    this.rows.set(tag, updated);
    return updated;
  }

  batchAssign(items, workerId, status) {
    for (const item of items) {
      this.upsertSingle({
        tag: item.tag,
        blockCode: item.block_code,
        osmId: item.osm_id,
        workerId,
        status,
        notes: "",
      });
    }
    return createBatchAssignResult({
      workerId,
      assignedCount: items.length,
      skippedCount: 0,
      workerTotal: this.rows.size,
      workerRemaining: 100 - this.rows.size,
    });
  }

  batchUnassign(tags) {
    let cnt = 0;
    for (const t of tags) {
      if (this.rows.delete(t)) cnt += 1;
    }
    return cnt;
  }

  deleteByTag(tag) {
    return this.rows.delete(tag);
  }
}

class FakeUserRepo {
  constructor(hasher) {
    this.rows = new Map([
      [
        1,
        {
          id: 1,
          username: "supervisor",
          display_name: "Supervisor",
          password_hash: hasher.hashPassword("supervisor123"),
          role: "supervisor",
          worker_id: null,
          worker_code: null,
          block_code: null,
          is_active: 1,
          created_at: "",
        },
      ],
      [
        2,
        {
          id: 2,
          username: "ca-w1",
          display_name: "Worker CA-1",
          password_hash: hasher.hashPassword("worker123"),
          role: "worker",
          worker_id: 1,
          worker_code: "CA-W1",
          block_code: "CA",
          is_active: 1,
          created_at: "",
        },
      ],
    ]);
  }

  getAuthRowByUsername(username) {
    for (const r of this.rows.values()) {
      if (r.username === username) return { ...r };
    }
    return null;
  }

  getAuthRowById(userId) {
    const r = this.rows.get(userId);
    return r ? { ...r } : null;
  }

  getAuthRowByGoogleSubOrEmail(googleSub, email) {
    for (const r of this.rows.values()) {
      if (googleSub && r.google_sub === googleSub) return { ...r };
    }
    for (const r of this.rows.values()) {
      if (email && r.email && r.email.toLowerCase() === email.toLowerCase()) {
        return { ...r };
      }
    }
    return null;
  }

  getSupervisorAuthRow() {
    for (const r of this.rows.values()) {
      if (r.role === "supervisor") return { ...r };
    }
    return null;
  }

  linkGoogleIdentity(userId, { googleSub = null, email = null, avatarUrl = null } = {}) {
    const r = this.rows.get(userId);
    if (googleSub) r.google_sub = googleSub;
    if (email) r.email = email;
    if (avatarUrl && !r.avatar_url) r.avatar_url = avatarUrl;
    return this.getById(userId);
  }

  getById(userId) {
    const r = this.rows.get(userId);
    if (!r) return null;
    return createUser({
      id: r.id,
      username: r.username,
      displayName: r.display_name,
      role: r.role,
      workerId: r.worker_id,
      workerCode: r.worker_code,
      blockCode: r.block_code,
      isActive: Boolean(r.is_active),
      contactNo: r.contact_no ?? "",
      avatarUrl: r.avatar_url ?? "",
      email: r.email ?? "",
      hasGoogle: Boolean(r.google_sub),
    });
  }

  listWorkerAccounts(blockCode = null) {
    return Array.from(this.rows.values())
      .filter((r) => r.role === "worker" && (!blockCode || r.block_code === blockCode))
      .map((r) =>
        createWorkerAccount({
          id: r.id,
          username: r.username,
          displayName: r.display_name,
          workerId: r.worker_id,
          workerCode: r.worker_code,
          workerName: r.display_name,
          blockCode: r.block_code,
          workerColor: "#06b6d4",
          isActive: Boolean(r.is_active),
          email: r.email ?? "",
          hasGoogle: Boolean(r.google_sub),
        })
      );
  }

  updateWorkerAccount(userId, { isActive = null, passwordHash = null, email = undefined } = {}) {
    const r = this.rows.get(userId);
    if (isActive !== null && isActive !== undefined) {
      r.is_active = isActive ? 1 : 0;
    }
    if (passwordHash !== null && passwordHash !== undefined) {
      r.password_hash = passwordHash;
    }
    if (email !== undefined) {
      const nextEmail = email || null;
      if ((r.email || null) !== nextEmail) {
        r.google_sub = null;
      }
      r.email = nextEmail;
    }
    return this.listWorkerAccounts()[0];
  }

  updatePassword(userId, passwordHash) {
    this.rows.get(userId).password_hash = passwordHash;
  }

  updateProfile(userId, { contactNo = null, avatarUrl = null } = {}) {
    const r = this.rows.get(userId);
    if (contactNo !== null && contactNo !== undefined) {
      r.contact_no = contactNo;
    }
    if (avatarUrl !== null && avatarUrl !== undefined) {
      r.avatar_url = avatarUrl;
    }
    return createUser({
      id: r.id,
      username: r.username,
      displayName: r.display_name,
      role: r.role,
      workerId: r.worker_id,
      workerCode: r.worker_code,
      blockCode: r.block_code,
      isActive: Boolean(r.is_active),
      contactNo: r.contact_no ?? "",
      avatarUrl: r.avatar_url ?? "",
    });
  }
}

class FakeSessionRepo {
  constructor(userRepo) {
    this.userRepo = userRepo;
    this.tokens = new Map();
  }

  createSession(tokenHash, userId) {
    this.tokens.set(tokenHash, userId);
  }

  getUserByTokenHash(tokenHash) {
    const uid = this.tokens.get(tokenHash);
    if (uid === undefined) return null;
    const u = this.userRepo.getById(uid);
    return u && u.is_active ? u : null;
  }

  deleteByTokenHash(tokenHash) {
    this.tokens.delete(tokenHash);
  }

  deleteForUser(userId) {
    for (const [k, v] of this.tokens.entries()) {
      if (v === userId) this.tokens.delete(k);
    }
  }
}

describe("ServiceTests", () => {
  let workerSvc;
  let assignSvc;
  let authSvc;
  let acctSvc;

  beforeEach(() => {
    const hasher = new PasswordHasher(1 << 10);
    const workerRepo = new FakeWorkerRepo();
    const assignRepo = new FakeAssignmentRepo();
    const userRepo = new FakeUserRepo(hasher);
    const sessionRepo = new FakeSessionRepo(userRepo);
    workerSvc = new WorkerService(workerRepo);
    assignSvc = new AssignmentService(assignRepo, workerRepo);
    authSvc = new AuthService(userRepo, sessionRepo, {
      hasher,
      supervisorEmails: ["boss@example.com", "boss2@example.com"],
    });
    acctSvc = new AccountService(userRepo, sessionRepo, hasher);
  });

  it("validates worker names", async () => {
    await assert.rejects(() => workerSvc.renameWorker(1, "   "), ValidationError);
    const renamed = await workerSvc.renameWorker(1, "  Rohan Das  ");
    assert.equal(renamed.name, "Rohan Das");
  });

  it("validates status, wasteType, and own-progress ownership guard", async () => {
    await assert.rejects(
      () =>
        assignSvc.upsertAssignment({
          tag: "CA - 001",
          blockCode: "CA",
          workerId: 1,
          status: "invalid",
        }),
      ValidationError
    );

    await assignSvc.batchAssign({
      items: [{ tag: "CA - 001", block: "ca", osmId: "way/1" }],
      workerId: 1,
    });

    await assert.rejects(
      () =>
        assignSvc.updateOwnProgress({
          workerId: 2,
          tag: "CA - 001",
          status: "completed",
          notes: "Done",
        }),
      ForbiddenError
    );
    await assert.rejects(
      () =>
        assignSvc.updateOwnProgress({
          workerId: 1,
          tag: "CA - 999",
          status: "completed",
          notes: "Done",
        }),
      ForbiddenError
    );

    const updated = await assignSvc.updateOwnProgress({
      workerId: 1,
      tag: "CA - 001",
      status: "completed",
      notes: "Met owner",
      wasteType: "both",
    });
    assert.equal(updated.status, "completed");
    assert.equal(updated.notes, "Met owner");
    assert.equal(updated.waste_type, "both");

    const kept = await assignSvc.updateOwnProgress({
      workerId: 1,
      tag: "CA - 001",
      status: "in_progress",
    });
    assert.equal(kept.status, "in_progress");
    assert.equal(kept.waste_type, "both");

    await assert.rejects(
      () =>
        assignSvc.updateOwnProgress({
          workerId: 1,
          tag: "CA - 001",
          wasteType: "plastic",
        }),
      ValidationError
    );
  });

  it("handles auth login, deactivation, and password reset session revocation", async () => {
    const [user, token] = await authSvc.login("CA-W1", "worker123");
    assert.equal(user.role, "worker");
    assert.ok(await authSvc.authenticate(token));

    await acctSvc.updateWorkerAccount(user.id, { isActive: false });
    assert.equal(await authSvc.authenticate(token), null);
    await assert.rejects(() => authSvc.login("ca-w1", "worker123"), UnauthorizedError);

    await acctSvc.updateWorkerAccount(user.id, {
      isActive: true,
      newPassword: "newpass99",
    });
    await assert.rejects(() => authSvc.login("ca-w1", "worker123"), UnauthorizedError);
    const [user2, token2] = await authSvc.login("ca-w1", "newpass99");
    assert.equal(user2.username, "ca-w1");
    await authSvc.logout(token2);
    assert.equal(await authSvc.authenticate(token2), null);
  });

  it("handles Google OAuth linking, supervisor allowlist, and route checks", async () => {
    await assert.rejects(
      () => authSvc.loginWithGoogle({ sub: "g-1", email: "stranger@gmail.com" }),
      ForbiddenError
    );

    const [supUser] = await authSvc.loginWithGoogle({
      sub: "g-sup",
      email: "boss@example.com",
      picture: "https://lh3.googleusercontent.com/sup.png",
    });
    assert.equal(supUser.role, "supervisor");
    assert.equal(supUser.email, "boss@example.com");
    assert.equal(supUser.has_google, true);

    const [supUser2] = await authSvc.loginWithGoogle({
      sub: "g-sup-2",
      email: "boss2@example.com",
    });
    assert.equal(supUser2.role, "supervisor");
    assert.equal(supUser2.username, "supervisor");

    await assert.rejects(
      () => acctSvc.updateWorkerAccount(2, { email: "not-an-email" }),
      ValidationError
    );

    const linkedAcct = await acctSvc.updateWorkerAccount(2, {
      email: "Worker.One@gmail.com",
    });
    assert.equal(linkedAcct.email, "worker.one@gmail.com");

    await assert.rejects(
      () =>
        authSvc.loginWithGoogle({
          sub: "g-w1",
          email: "worker.one@gmail.com",
          expectedUsername: "ca-w2",
        }),
      ForbiddenError
    );

    const [wrkUser, wrkToken] = await authSvc.loginWithGoogle({
      sub: "g-w1",
      email: "worker.one@gmail.com",
      expectedUsername: "ca-w1",
    });
    assert.equal(wrkUser.username, "ca-w1");
    assert.ok(await authSvc.authenticate(wrkToken));
  });

  it("validates and updates user profile contact number and avatar", async () => {
    const [user] = await authSvc.login("CA-W1", "worker123");
    await assert.rejects(
      () => authSvc.updateProfile(user.id, { contactNo: "abc" }),
      ValidationError
    );
    await assert.rejects(
      () => authSvc.updateProfile(user.id, { avatarUrl: "https://example.com/a.png" }),
      ValidationError
    );

    const sampleImg = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
    const updated = await authSvc.updateProfile(user.id, {
      contactNo: " +91 98765-43210 ",
      avatarUrl: sampleImg,
    });
    assert.equal(updated.contact_no, "+91 98765-43210");
    assert.equal(updated.avatar_url, sampleImg);

    const cleared = await authSvc.updateProfile(user.id, { avatarUrl: "" });
    assert.equal(cleared.avatar_url, "");
    assert.equal(cleared.contact_no, "+91 98765-43210");
  });
});
