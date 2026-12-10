import crypto from "node:crypto";

export class PasswordHasher {
  constructor(n = 1 << 14, r = 8, p = 1, dklen = 32) {
    this._n = n;
    this._r = r;
    this._p = p;
    this._dklen = dklen;
  }

  hashPassword(password) {
    const salt = crypto.randomBytes(16);
    const derived = crypto.scryptSync(password, salt, this._dklen, {
      N: this._n,
      r: this._r,
      p: this._p,
      maxmem: Math.max(32 * 1024 * 1024, 256 * this._n * this._r),
    });
    return `scrypt$${this._n}$${this._r}$${this._p}$${salt.toString("hex")}$${derived.toString("hex")}`;
  }

  verifyPassword(password, stored) {
    if (typeof stored !== "string" || typeof password !== "string") return false;
    const parts = stored.split("$");
    if (parts.length !== 6) return false;
    const [scheme, nStr, rStr, pStr, saltHex, digestHex] = parts;
    if (scheme !== "scrypt") return false;

    const n = Number.parseInt(nStr, 10);
    const r = Number.parseInt(rStr, 10);
    const p = Number.parseInt(pStr, 10);
    if (!Number.isFinite(n) || !Number.isFinite(r) || !Number.isFinite(p)) {
      return false;
    }

    try {
      const salt = Buffer.from(saltHex, "hex");
      const expected = Buffer.from(digestHex, "hex");
      if (!salt.length || !expected.length) return false;
      const actual = crypto.scryptSync(password, salt, expected.length, {
        N: n,
        r,
        p,
        maxmem: Math.max(32 * 1024 * 1024, 256 * n * r),
      });
      return (
        actual.length === expected.length && crypto.timingSafeEqual(actual, expected)
      );
    } catch {
      return false;
    }
  }
}

export class SessionTokenManager {
  static generateToken() {
    const raw = crypto.randomBytes(32).toString("base64url");
    return [raw, SessionTokenManager.hashToken(raw)];
  }

  static hashToken(rawToken) {
    return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
  }
}
