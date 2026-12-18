import { SESSION_TTL_HOURS } from "../config.js";
import {
  ForbiddenError,
  UnauthorizedError,
  ValidationError,
  createUser,
} from "../models.js";
import { PasswordHasher, SessionTokenManager } from "../security.js";

function parseSupervisorEmails(raw) {
  return String(raw || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export class AuthService {
  constructor(
    userRepo,
    sessionRepo,
    {
      hasher = new PasswordHasher(),
      ttlHours = SESSION_TTL_HOURS,
      supervisorEmails = parseSupervisorEmails(process.env.SUPERVISOR_EMAILS),
    } = {}
  ) {
    this._userRepo = userRepo;
    this._sessionRepo = sessionRepo;
    this._hasher = hasher;
    this._ttlHours = ttlHours;
    this._supervisorEmails = new Set(supervisorEmails.map((e) => e.toLowerCase()));
  }

  static _authRowToUser(row) {
    return createUser({
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      role: row.role,
      wardId: row.ward_id ?? null,
      workerId: row.worker_id,
      workerCode: row.worker_code ?? null,
      blockCode: row.block_code ?? null,
      isActive: Boolean(row.is_active),
      contactNo: row.contact_no ?? "",
      avatarUrl: row.avatar_url ?? "",
      email: row.email ?? "",
      hasGoogle: Boolean(row.google_sub),
      createdAt: row.created_at,
    });
  }

  async login(username, password) {
    const cleanedUser = String(username || "").trim().toLowerCase();
    const rawPassword = String(password || "");
    if (!cleanedUser || !rawPassword) {
      throw new ValidationError("Username and password are required.");
    }

    const row = await this._userRepo.getAuthRowByUsername(cleanedUser);
    if (!row || !this._hasher.verifyPassword(rawPassword, row.password_hash)) {
      throw new UnauthorizedError("Invalid username or password.");
    }
    if (!row.is_active) {
      throw new UnauthorizedError("This account has been deactivated by the supervisor.");
    }

    const [rawToken, tokenHash] = SessionTokenManager.generateToken();
    await this._sessionRepo.createSession(tokenHash, row.id, this._ttlHours);

    return [AuthService._authRowToUser(row), rawToken];
  }

  async loginWithGoogle({ sub, email, picture = "", expectedUsername = null } = {}) {
    const cleanSub = String(sub || "").trim();
    const cleanEmail = String(email || "").trim().toLowerCase();
    if (!cleanSub || !cleanEmail) {
      throw new ValidationError("Verified Google account subject and email are required.");
    }

    let row = await this._userRepo.getAuthRowByGoogleSubOrEmail(cleanSub, cleanEmail);
    let matchedViaAllowlist = false;
    if (!row && this._supervisorEmails.has(cleanEmail)) {
      const supRow = await this._userRepo.getSupervisorAuthRow();
      if (supRow) {
        row = supRow;
        matchedViaAllowlist = true;
      }
    }

    if (!row) {
      throw new ForbiddenError(
        `Google account (${cleanEmail}) is not linked to any worker or supervisor account.`
      );
    }

    const expected = expectedUsername ? String(expectedUsername).trim().toLowerCase() : null;
    if (expected && row.username !== expected) {
      throw new ForbiddenError(
        `This sign-in route requires "${expected}", but ${cleanEmail} is linked to "${row.username}".`
      );
    }

    if (!row.is_active) {
      throw new UnauthorizedError("This account has been deactivated by the supervisor.");
    }

    const safePicture =
      !row.avatar_url && typeof picture === "string" && picture.startsWith("https://")
        ? picture
        : null;

    let user = AuthService._authRowToUser(row);
    const shouldLinkIdentity =
      !matchedViaAllowlist || !row.email || row.email.toLowerCase() === cleanEmail;
    if (
      shouldLinkIdentity &&
      (row.google_sub !== cleanSub ||
        (row.email || "").toLowerCase() !== cleanEmail ||
        safePicture)
    ) {
      user = await this._userRepo.linkGoogleIdentity(row.id, {
        googleSub: cleanSub,
        email: cleanEmail,
        avatarUrl: safePicture,
      });
    }

    const [rawToken, tokenHash] = SessionTokenManager.generateToken();
    await this._sessionRepo.createSession(tokenHash, row.id, this._ttlHours);
    return [user, rawToken];
  }

  async authenticate(rawToken) {
    if (!rawToken) return null;
    const tokenHash = SessionTokenManager.hashToken(rawToken);
    return this._sessionRepo.getUserByTokenHash(tokenHash);
  }

  async logout(rawToken) {
    if (!rawToken) return;
    const tokenHash = SessionTokenManager.hashToken(rawToken);
    await this._sessionRepo.deleteByTokenHash(tokenHash);
  }

  async changePassword(userId, currentPassword, newPassword) {
    const cur = String(currentPassword || "");
    const next = String(newPassword || "");
    if (!cur || !next) {
      throw new ValidationError("Current password and new password are required.");
    }
    if (next.length < 6 || next.length > 128) {
      throw new ValidationError("New password must be between 6 and 128 characters.");
    }

    const row = await this._userRepo.getAuthRowById(userId);
    if (!row || !this._hasher.verifyPassword(cur, row.password_hash)) {
      throw new UnauthorizedError("Current password is incorrect.");
    }

    const newHash = this._hasher.hashPassword(next);
    await this._userRepo.updatePassword(userId, newHash);
  }

  async updateProfile(userId, { contactNo = undefined, avatarUrl = undefined } = {}) {
    let validContact = null;
    if (contactNo !== undefined) {
      if (contactNo === null) {
        validContact = "";
      } else {
        const cleaned = String(contactNo).trim();
        if (cleaned !== "" && !/^[0-9+\-\s()]{5,24}$/.test(cleaned)) {
          throw new ValidationError(
            "Contact number must be 5 to 24 valid phone characters."
          );
        }
        validContact = cleaned;
      }
    }

    let validAvatar = null;
    if (avatarUrl !== undefined) {
      if (avatarUrl === null || avatarUrl === "") {
        validAvatar = "";
      } else {
        const str = String(avatarUrl).trim();
        if (
          str.length > 480000 ||
          !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(str)
        ) {
          throw new ValidationError(
            "Profile picture must be a valid JPEG, PNG, or WebP image under 350 KB."
          );
        }
        validAvatar = str;
      }
    }

    if (validContact === null && validAvatar === null) {
      throw new ValidationError("Provide contactNo or avatarUrl to update.");
    }

    return this._userRepo.updateProfile(userId, {
      contactNo: validContact,
      avatarUrl: validAvatar,
    });
  }
}
