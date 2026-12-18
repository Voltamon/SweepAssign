import { WARDS } from "../config.js";
import { ValidationError } from "../models.js";
import { PasswordHasher } from "../security.js";

export class AccountService {
  constructor(userRepo, sessionRepo, hasher = new PasswordHasher()) {
    this._userRepo = userRepo;
    this._sessionRepo = sessionRepo;
    this._hasher = hasher;
  }

  async listSupervisors() {
    return this._userRepo.listSupervisors();
  }

  async assignSupervisorToWard(wardId, supervisorUserId) {
    const cleanedWard = String(wardId || "").trim();
    if (!WARDS.some((w) => w.id === cleanedWard)) {
      throw new ValidationError(`Unknown ward: ${cleanedWard}`);
    }
    let parsedSupId = null;
    if (supervisorUserId !== null && supervisorUserId !== undefined && supervisorUserId !== "") {
      parsedSupId = Number(supervisorUserId);
      if (!Number.isInteger(parsedSupId) || parsedSupId <= 0) {
        throw new ValidationError("Invalid supervisor ID.");
      }
    }
    return this._userRepo.assignSupervisorToWard(cleanedWard, parsedSupId);
  }

  async listWorkerAccounts(blockCode = null) {
    const cleanedBlock = blockCode ? String(blockCode).trim().toUpperCase() : null;
    return this._userRepo.listWorkerAccounts(cleanedBlock);
  }

  async updateWorkerAccount(
    userId,
    { isActive = null, newPassword = null, email = undefined } = {}
  ) {
    let passwordHash = null;
    if (newPassword !== null && newPassword !== undefined) {
      const pw = String(newPassword);
      if (pw.length < 6 || pw.length > 128) {
        throw new ValidationError("Worker password must be between 6 and 128 characters.");
      }
      passwordHash = this._hasher.hashPassword(pw);
    }

    let normalizedEmail = undefined;
    if (email !== undefined) {
      if (email === null || String(email).trim() === "") {
        normalizedEmail = "";
      } else {
        const cleaned = String(email).trim().toLowerCase();
        if (cleaned.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
          throw new ValidationError("Provide a valid email address.");
        }
        normalizedEmail = cleaned;
      }
    }

    const updated = await this._userRepo.updateWorkerAccount(userId, {
      isActive,
      passwordHash,
      email: normalizedEmail,
    });
    if (isActive === false || passwordHash !== null) {
      await this._sessionRepo.deleteForUser(userId);
    }
    return updated;
  }
}
