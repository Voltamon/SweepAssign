import { ValidationError } from "../models.js";
import { PasswordHasher } from "../security.js";

export class AccountService {
  constructor(userRepo, sessionRepo, hasher = new PasswordHasher()) {
    this._userRepo = userRepo;
    this._sessionRepo = sessionRepo;
    this._hasher = hasher;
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
