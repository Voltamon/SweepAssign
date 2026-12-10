import crypto from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import { DomainError, UnauthorizedError, ValidationError } from "../models.js";

export const OAUTH_STATE_COOKIE_NAME = "bound_oauth_state";
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

export function sanitizeRedirectPath(rawPath) {
  const str = String(rawPath || "/").trim();
  if (!str.startsWith("/") || str.startsWith("//") || str.includes("\\")) {
    return "/";
  }
  return str;
}

export class GoogleOAuthService {
  constructor({
    clientId = process.env.GOOGLE_CLIENT_ID || "",
    clientSecret = process.env.GOOGLE_CLIENT_SECRET || "",
    cookieSecret = process.env.AUTH_COOKIE_SECRET ||
      process.env.GOOGLE_CLIENT_SECRET ||
      "",
    oauthClient = null,
    fetchImpl = fetch,
  } = {}) {
    this._clientId = String(clientId).trim();
    this._clientSecret = String(clientSecret).trim();
    this._cookieSecret =
      String(cookieSecret).trim() || crypto.randomBytes(32).toString("hex");
    this._oauthClient = oauthClient || new OAuth2Client(this._clientId || undefined);
    this._fetch = fetchImpl;
  }

  isConfigured() {
    return Boolean(this._clientId && this._clientSecret);
  }

  _signPayload(payload) {
    const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
    const sig = crypto
      .createHmac("sha256", this._cookieSecret)
      .update(encoded, "utf8")
      .digest("base64url");
    return `${encoded}.${sig}`;
  }

  _verifySignedPayload(token) {
    if (!token || typeof token !== "string") {
      throw new UnauthorizedError("Missing Google OAuth state cookie. Please try again.");
    }
    const dotIdx = token.indexOf(".");
    if (dotIdx <= 0) {
      throw new UnauthorizedError("Invalid Google OAuth state cookie.");
    }
    const encoded = token.slice(0, dotIdx);
    const sig = token.slice(dotIdx + 1);
    const expectedSig = crypto
      .createHmac("sha256", this._cookieSecret)
      .update(encoded, "utf8")
      .digest("base64url");

    const sigBuf = Buffer.from(sig, "utf8");
    const expectedBuf = Buffer.from(expectedSig, "utf8");
    if (
      sigBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(sigBuf, expectedBuf)
    ) {
      throw new UnauthorizedError("Invalid Google OAuth state signature.");
    }

    let parsed;
    try {
      parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    } catch {
      throw new UnauthorizedError("Corrupted Google OAuth state cookie.");
    }

    if (!parsed || typeof parsed !== "object" || Number(parsed.exp) < Date.now()) {
      throw new UnauthorizedError("Google sign-in session expired. Please try again.");
    }
    return parsed;
  }

  createAuthorizationRequest({
    origin,
    redirectPath = "/",
    expectedUsername = null,
  } = {}) {
    if (!this.isConfigured()) {
      throw new DomainError("Google OAuth is not configured on this server.", 503);
    }

    const safeRedirect = sanitizeRedirectPath(redirectPath);
    const cleanExpected = expectedUsername
      ? String(expectedUsername).trim().toLowerCase()
      : null;

    const state = crypto.randomBytes(24).toString("base64url");
    const nonce = crypto.randomBytes(24).toString("base64url");
    const codeVerifier = crypto.randomBytes(32).toString("base64url");
    const codeChallenge = crypto
      .createHash("sha256")
      .update(codeVerifier, "utf8")
      .digest("base64url");

    const stateCookieValue = this._signPayload({
      state,
      nonce,
      codeVerifier,
      redirectPath: safeRedirect,
      expectedUsername: cleanExpected,
      exp: Date.now() + OAUTH_STATE_TTL_MS,
    });

    const params = new URLSearchParams({
      client_id: this._clientId,
      redirect_uri: `${origin}/api/auth/google/callback`,
      response_type: "code",
      scope: "openid email profile",
      state,
      nonce,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
      prompt: "select_account",
    });

    return {
      authUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
      stateCookieValue,
    };
  }

  verifyStateCookie(cookieVal, queryState) {
    const payload = this._verifySignedPayload(cookieVal);
    if (!queryState || payload.state !== queryState) {
      throw new UnauthorizedError("Google OAuth state mismatch. Please try again.");
    }
    return {
      nonce: payload.nonce,
      codeVerifier: payload.codeVerifier,
      redirectPath: sanitizeRedirectPath(payload.redirectPath),
      expectedUsername: payload.expectedUsername || null,
    };
  }

  async exchangeAndVerify({ code, codeVerifier, redirectUri, expectedNonce }) {
    if (!this.isConfigured()) {
      throw new DomainError("Google OAuth is not configured on this server.", 503);
    }
    if (!code) {
      throw new ValidationError("Missing authorization code from Google.");
    }

    const tokenResp = await this._fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: this._clientId,
        client_secret: this._clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
        code_verifier: codeVerifier,
      }),
    });

    const tokenJson = await tokenResp.json().catch(() => ({}));
    if (!tokenResp.ok || !tokenJson.id_token) {
      throw new UnauthorizedError(
        tokenJson.error_description || "Failed to exchange Google authorization code."
      );
    }

    const ticket = await this._oauthClient.verifyIdToken({
      idToken: tokenJson.id_token,
      audience: this._clientId,
    });
    const claims = ticket.getPayload();
    if (!claims) {
      throw new UnauthorizedError("Invalid Google ID token payload.");
    }
    if (expectedNonce && claims.nonce !== expectedNonce) {
      throw new UnauthorizedError("Google ID token nonce mismatch.");
    }
    if (!claims.email || !claims.email_verified) {
      throw new UnauthorizedError("Your Google account must have a verified email address.");
    }

    return {
      sub: claims.sub,
      email: String(claims.email).trim().toLowerCase(),
      name: claims.name || "",
      picture: claims.picture || "",
    };
  }
}
