import { ValidationError } from "../models.js";
import { PasswordHasher } from "../security.js";

export class AccountService {
  constructor(userRepo, sessionRepo, hasher = new PasswordHasher()) {
    this._userRepo = userRepo;
    this._sessionRepo = sessionRepo;
    this._hasher = hasher;
  }

  listWorkerAccounts(blockCode = null) {
    const cleanedBlock = blockCode ? String(blockCode).trim().toUpperCase() : null;
    return this._userRepo.listWorkerAccounts(cleanedBlock);
  }

  updateWorkerAccount(userId, { isActive = null, newPassword = null } = {}) {
    let passwordHash = null;
    if (newPassword !== null && newPassword !== undefined) {
      const pw = String(newPassword);
      if (pw.length < 6 || pw.length > 128) {
        throw new ValidationError("Worker password must be between 6 and 128 characters.");
      }
      passwordHash = this._hasher.hashPassword(pw);
    }

    const updated = this._userRepo.updateWorkerAccount(userId, {
      isActive,
      passwordHash,
    });
    if (isActive === false || passwordHash !== null) {
      this._sessionRepo.deleteForUser(userId);
    }
    return updated;
  }
}
