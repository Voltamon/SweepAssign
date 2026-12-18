import { BOROUGHS, SESSION_COOKIE_NAME, SESSION_TTL_HOURS, WARDS } from "../config.js";
import {
  DomainError,
  ForbiddenError,
  UnauthorizedError,
  ValidationError,
} from "../models.js";
import {
  OAUTH_STATE_COOKIE_NAME,
  sanitizeRedirectPath,
} from "../services/google_oauth_service.js";
import { Router } from "./router.js";

function requireUser(ctx) {
  const user = ctx.user;
  if (!user) {
    throw new UnauthorizedError("Authentication required. Please sign in.");
  }
  return user;
}

function requireSupervisor(ctx) {
  const user = requireUser(ctx);
  if (user.role !== "supervisor") {
    throw new ForbiddenError("Supervisor privileges are required for this action.");
  }
  return user;
}

function requireChairperson(ctx) {
  const user = requireUser(ctx);
  if (user.role !== "chairperson") {
    throw new ForbiddenError("Chairperson privileges are required for this action.");
  }
  return user;
}

function buildCookie(name, val, maxAgeSeconds, { secure = false } = {}) {
  return `${name}=${val}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAgeSeconds}${
    secure ? "; Secure" : ""
  }`;
}

function isSecureRequest(req) {
  const proto = String(req?.headers?.["x-forwarded-proto"] || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  if (proto === "https") return true;
  if (proto === "http") return false;
  return Boolean(req?.socket?.encrypted);
}

function getRequestOrigin(req) {
  const configured = String(
    process.env.PUBLIC_APP_URL || process.env.APP_URL || ""
  ).trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }
  const host = String(
    req?.headers?.["x-forwarded-host"] || req?.headers?.host || "localhost:3001"
  )
    .split(",")[0]
    .trim();
  const protoHeader = String(req?.headers?.["x-forwarded-proto"] || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  const proto =
    protoHeader ||
    (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");
  return `${proto}://${host}`;
}

function getCookie(headers, targetName) {
  const cookieHdr = headers?.cookie;
  if (!cookieHdr) return null;

  for (const part of cookieHdr.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) continue;
    const name = part.slice(0, eqIdx).trim();
    if (name !== targetName) continue;
    let val = part.slice(eqIdx + 1).trim();
    if (val.startsWith('"') && val.endsWith('"') && val.length >= 2) {
      val = val.slice(1, -1);
    }
    if (val) return val;
  }
  return null;
}

function extractToken(headers) {
  const authHdr = headers?.authorization || "";
  if (authHdr.toLowerCase().startsWith("bearer ")) {
    const token = authHdr.slice(7).trim();
    if (token) return token;
  }
  return getCookie(headers, SESSION_COOKIE_NAME);
}

function resolvePostLoginPath(user) {
  if (user.role === "supervisor") {
    return "/supervisor";
  }
  return `/worker/${user.username}`;
}

export function buildApiRouter({
  workerService,
  assignmentService,
  authService,
  accountService,
  routeService,
  googleOAuthService = null,
}) {
  const router = new Router();

  const health = () => [200, { ok: true }];

  const authMe = (ctx) => [200, { user: ctx.user || null }];

  const authLogin = async (ctx) => {
    const body = ctx.body;
    const [user, rawToken] = await authService.login(
      body.username ?? "",
      body.password ?? ""
    );
    const cookieVal = buildCookie(
      SESSION_COOKIE_NAME,
      rawToken,
      SESSION_TTL_HOURS * 3600,
      { secure: ctx.secure }
    );
    return [200, { user }, [["Set-Cookie", cookieVal]]];
  };

  const authLogout = async (ctx) => {
    await authService.logout(ctx.token);
    return [
      200,
      { ok: true },
      [
        [
          "Set-Cookie",
          buildCookie(SESSION_COOKIE_NAME, "", 0, { secure: ctx.secure }),
        ],
      ],
    ];
  };

  const googleStart = (ctx) => {
    const redirectPath = sanitizeRedirectPath(ctx.query.get("redirect") || "/");
    const expectedUsername = ctx.query.get("expected") || null;

    if (!googleOAuthService || !googleOAuthService.isConfigured()) {
      const target = `${redirectPath}?auth_error=${encodeURIComponent(
        "Google OAuth is not configured on this server."
      )}`;
      return [302, null, [["Location", target]]];
    }

    const origin = getRequestOrigin(ctx.req);
    const { authUrl, stateCookieValue } = googleOAuthService.createAuthorizationRequest({
      origin,
      redirectPath,
      expectedUsername,
    });
    const stateCookie = buildCookie(OAUTH_STATE_COOKIE_NAME, stateCookieValue, 600, {
      secure: ctx.secure,
    });
    return [
      302,
      null,
      [
        ["Location", authUrl],
        ["Set-Cookie", stateCookie],
      ],
    ];
  };

  const googleCallback = async (ctx) => {
    const clearStateCookie = buildCookie(OAUTH_STATE_COOKIE_NAME, "", 0, {
      secure: ctx.secure,
    });
    let fallbackPath = "/";

    try {
      if (!googleOAuthService || !googleOAuthService.isConfigured()) {
        throw new DomainError("Google OAuth is not configured on this server.", 503);
      }

      const rawStateCookie = getCookie(ctx.req.headers, OAUTH_STATE_COOKIE_NAME);
      const oauthError = ctx.query.get("error");
      if (rawStateCookie) {
        try {
          const verified = googleOAuthService.verifyStateCookie(
            rawStateCookie,
            ctx.query.get("state")
          );
          fallbackPath = verified.redirectPath || "/";

          if (oauthError) {
            throw new UnauthorizedError(
              oauthError === "access_denied"
                ? "Google sign-in was cancelled."
                : `Google sign-in failed: ${oauthError}`
            );
          }

          const origin = getRequestOrigin(ctx.req);
          const profile = await googleOAuthService.exchangeAndVerify({
            code: ctx.query.get("code"),
            codeVerifier: verified.codeVerifier,
            redirectUri: `${origin}/api/auth/google/callback`,
            expectedNonce: verified.nonce,
          });

          const [user, rawToken] = await authService.loginWithGoogle({
            sub: profile.sub,
            email: profile.email,
            picture: profile.picture,
            expectedUsername: verified.expectedUsername,
          });

          const sessionCookie = buildCookie(
            SESSION_COOKIE_NAME,
            rawToken,
            SESSION_TTL_HOURS * 3600,
            { secure: ctx.secure }
          );
          const targetPath = resolvePostLoginPath(user);
          return [
            302,
            null,
            [
              ["Location", targetPath],
              ["Set-Cookie", clearStateCookie],
              ["Set-Cookie", sessionCookie],
            ],
          ];
        } catch (err) {
          const msg = err?.message || "Google sign-in failed.";
          const sep = fallbackPath.includes("?") ? "&" : "?";
          return [
            302,
            null,
            [
              ["Location", `${fallbackPath}${sep}auth_error=${encodeURIComponent(msg)}`],
              ["Set-Cookie", clearStateCookie],
            ],
          ];
        }
      }

      throw new UnauthorizedError("Missing Google OAuth session cookie. Please try again.");
    } catch (err) {
      const msg = err?.message || "Google sign-in failed.";
      return [
        302,
        null,
        [
          ["Location", `${fallbackPath}?auth_error=${encodeURIComponent(msg)}`],
          ["Set-Cookie", clearStateCookie],
        ],
      ];
    }
  };

  const authChangePassword = async (ctx) => {
    const user = requireUser(ctx);
    const body = ctx.body;
    await authService.changePassword(
      user.id,
      body.currentPassword ?? "",
      body.newPassword ?? ""
    );
    return [200, { ok: true }];
  };

  const authUpdateProfile = async (ctx) => {
    const user = requireUser(ctx);
    const body = ctx.body;
    const hasContact =
      Object.prototype.hasOwnProperty.call(body, "contactNo") ||
      Object.prototype.hasOwnProperty.call(body, "contact_no");
    const hasAvatar =
      Object.prototype.hasOwnProperty.call(body, "avatarUrl") ||
      Object.prototype.hasOwnProperty.call(body, "avatar_url");

    const updated = await authService.updateProfile(user.id, {
      contactNo: hasContact
        ? Object.prototype.hasOwnProperty.call(body, "contactNo")
          ? body.contactNo
          : body.contact_no
        : undefined,
      avatarUrl: hasAvatar
        ? Object.prototype.hasOwnProperty.call(body, "avatarUrl")
          ? body.avatarUrl
          : body.avatar_url
        : undefined,
    });
    return [200, { user: updated }];
  };

  const listWards = async (ctx) => {
    requireChairperson(ctx);
    const supervisors = await accountService.listSupervisors();
    const supByWard = new Map(supervisors.map((s) => [s.ward_id, s]));
    const wards = WARDS.map((w) => ({
      ...w,
      supervisor: supByWard.get(w.id) || null,
    }));
    return [200, { borough: BOROUGHS[0], wards, supervisors }];
  };

  const assignWardSupervisor = async (ctx) => {
    requireChairperson(ctx);
    const wardId = ctx.params.ward_id;
    const body = await ctx.readJson();
    const supervisorId = body.supervisor_id ?? body.supervisorId ?? null;
    await accountService.assignSupervisorToWard(wardId, supervisorId);
    return listWards(ctx);
  };

  const listWorkerAccounts = async (ctx) => {
    requireSupervisor(ctx);
    const block = ctx.query.get("block");
    const accounts = await accountService.listWorkerAccounts(block);
    return [200, { accounts }];
  };

  const updateWorkerAccount = async (ctx) => {
    requireSupervisor(ctx);
    const rawUid = ctx.params.user_id;
    if (!/^-?\d+$/.test(rawUid)) {
      throw new ValidationError("Invalid user ID.");
    }
    const userId = Number.parseInt(rawUid, 10);

    const body = ctx.body;
    const hasIsActive = Object.prototype.hasOwnProperty.call(body, "isActive");
    const isActive = hasIsActive ? body.isActive : null;
    if (isActive !== null && typeof isActive !== "boolean") {
      throw new ValidationError("isActive must be a boolean.");
    }
    const hasPassword = Object.prototype.hasOwnProperty.call(body, "password");
    const newPassword = hasPassword ? body.password : null;
    const hasEmail = Object.prototype.hasOwnProperty.call(body, "email");
    const email = hasEmail ? body.email : undefined;

    const updated = await accountService.updateWorkerAccount(userId, {
      isActive,
      newPassword,
      email,
    });
    return [200, { account: updated }];
  };

  const listWorkers = async (ctx) => {
    const user = requireUser(ctx);
    if (user.role === "worker") {
      return [200, { workers: [await workerService.getWorker(user.worker_id)] }];
    }
    const block = ctx.query.get("block");
    const workers = await workerService.listWorkers(block);
    return [200, { workers }];
  };

  const renameWorker = async (ctx) => {
    requireSupervisor(ctx);
    const rawWid = ctx.params.worker_id;
    if (!/^-?\d+$/.test(rawWid)) {
      throw new ValidationError("Invalid worker ID.");
    }
    const workerId = Number.parseInt(rawWid, 10);
    const updated = await workerService.renameWorker(workerId, ctx.body.name ?? "");
    return [200, { worker: updated }];
  };

  const listAssignments = async (ctx) => {
    const user = requireUser(ctx);
    const rawWid = ctx.query.get("workerId");
    let workerId = null;
    if (rawWid !== null && rawWid !== "") {
      if (!/^-?\d+$/.test(rawWid)) {
        throw new ValidationError("Invalid workerId query parameter.");
      }
      workerId = Number.parseInt(rawWid, 10);
    }

    let block = null;
    if (user.role === "worker") {
      if (workerId !== null && workerId !== user.worker_id) {
        throw new ForbiddenError("Workers can only view their own assigned buildings.");
      }
      workerId = user.worker_id;
    } else {
      block = ctx.query.get("block");
    }

    const assignments = await assignmentService.listAssignments({
      workerId,
      blockCode: block,
    });
    return [200, { assignments }];
  };

  const upsertAssignment = async (ctx) => {
    const user = requireUser(ctx);
    const tag = ctx.params.tag;
    const body = ctx.body;
    const rawWaste = Object.prototype.hasOwnProperty.call(body, "wasteType")
      ? body.wasteType
      : body.waste_type;

    if (user.role === "worker") {
      const saved = await assignmentService.updateOwnProgress({
        workerId: user.worker_id,
        tag,
        status: Object.prototype.hasOwnProperty.call(body, "status") ? body.status : null,
        notes: Object.prototype.hasOwnProperty.call(body, "notes") ? body.notes : null,
        wasteType: rawWaste,
      });
      return [200, { assignment: saved }];
    }

    if (!Object.prototype.hasOwnProperty.call(body, "workerId")) {
      throw new ValidationError("workerId is required.");
    }
    const workerId = Number(body.workerId);
    if (!Number.isInteger(workerId)) {
      throw new ValidationError("workerId must be an integer.");
    }

    const saved = await assignmentService.upsertAssignment({
      tag,
      blockCode: body.blockCode || body.block || "",
      osmId: body.osmId || "",
      workerId,
      status: body.status ?? "assigned",
      notes: body.notes ?? "",
      wasteType: rawWaste,
    });
    return [200, { assignment: saved }];
  };

  const deleteAssignment = async (ctx) => {
    requireSupervisor(ctx);
    const tag = ctx.params.tag;
    await assignmentService.deleteAssignment(tag);
    return [200, { deleted: true, tag }];
  };

  const batchAssignments = async (ctx) => {
    requireSupervisor(ctx);
    const body = ctx.body;
    const action = String(body.action ?? "assign").trim().toLowerCase();
    if (action === "unassign") {
      const tags = body.tags || (body.items || []).map((i) => i?.tag || "");
      const removed = await assignmentService.batchUnassign(tags);
      return [200, { unassignedCount: removed }];
    }

    if (action !== "assign") {
      throw new ValidationError("Batch action must be 'assign' or 'unassign'.");
    }

    if (!Object.prototype.hasOwnProperty.call(body, "workerId")) {
      throw new ValidationError("workerId is required.");
    }
    const workerId = Number(body.workerId);
    if (!Number.isInteger(workerId)) {
      throw new ValidationError("workerId must be an integer.");
    }

    const items = body.items ?? [];
    if (!Array.isArray(items)) {
      throw new ValidationError("items must be a list.");
    }

    const result = await assignmentService.batchAssign({
      items,
      workerId,
      status: body.status ?? "assigned",
      overwrite: Boolean(body.overwrite),
    });
    return [200, result];
  };

  const planRoute = async (ctx) => {
    const user = requireUser(ctx);
    const rawWid = ctx.query.get("workerId");
    let workerId;

    if (user.role === "worker") {
      if (rawWid !== null && rawWid !== "") {
        if (!/^-?\d+$/.test(rawWid)) {
          throw new ValidationError("Invalid workerId query parameter.");
        }
        const reqWid = Number.parseInt(rawWid, 10);
        if (reqWid !== user.worker_id) {
          throw new ForbiddenError("Workers can only plan routes for themselves.");
        }
      }
      workerId = user.worker_id;
    } else {
      if (!rawWid) {
        throw new ValidationError("workerId query parameter is required.");
      }
      if (!/^-?\d+$/.test(rawWid)) {
        throw new ValidationError("Invalid workerId query parameter.");
      }
      workerId = Number.parseInt(rawWid, 10);
    }

    const rawInc = (ctx.query.get("includeCompleted") || "false").trim().toLowerCase();
    const includeCompleted = rawInc === "1" || rawInc === "true" || rawInc === "yes";
    const startTag = ctx.query.get("startTag");

    const planned = await routeService.planWorkerRoute(workerId, {
      includeCompleted,
      startTag,
    });
    return [200, planned];
  };

  router.add("GET", "/api/health", health);
  router.add("GET", "/api/auth/me", authMe);
  router.add("POST", "/api/auth/login", authLogin);
  router.add("POST", "/api/auth/logout", authLogout);
  router.add("GET", "/api/auth/google/start", googleStart);
  router.add("GET", "/api/auth/google/callback", googleCallback);
  router.add("PATCH", "/api/auth/password", authChangePassword);
  router.add("PATCH", "/api/auth/profile", authUpdateProfile);
  router.add("GET", "/api/wards", listWards);
  router.add("PUT", "/api/wards/<ward_id>/supervisor", assignWardSupervisor);
  router.add("GET", "/api/accounts/workers", listWorkerAccounts);
  router.add("PATCH", "/api/accounts/workers/<user_id>", updateWorkerAccount);
  router.add("GET", "/api/workers", listWorkers);
  router.add("PATCH", "/api/workers/<worker_id>", renameWorker);
  router.add("GET", "/api/assignments", listAssignments);
  router.add("POST", "/api/assignments/batch", batchAssignments);
  router.add("PATCH", "/api/assignments/<tag>", upsertAssignment);
  router.add("DELETE", "/api/assignments/<tag>", deleteAssignment);
  router.add("GET", "/api/route", planRoute);
  return router;
}

function sendCorsHeaders(req, res) {
  const origin = req.headers.origin;
  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Vary", "Origin");
  } else {
    res.setHeader("Access-Control-Allow-Origin", "*");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
}

function sendResponse(req, res, status, payload, extraHeaders = null) {
  res.statusCode = status;
  sendCorsHeaders(req, res);
  if (extraHeaders) {
    for (const [hdrName, hdrVal] of extraHeaders) {
      if (hdrName.toLowerCase() === "set-cookie") {
        const existing = res.getHeader("Set-Cookie");
        const nextList = Array.isArray(existing)
          ? [...existing, hdrVal]
          : existing
            ? [existing, hdrVal]
            : [hdrVal];
        res.setHeader("Set-Cookie", nextList);
      } else {
        res.setHeader(hdrName, hdrVal);
      }
    }
  }
  if (payload === null && status >= 300 && status < 400) {
    res.end();
    return;
  }
  const raw = Buffer.from(JSON.stringify(payload), "utf8");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Length", String(raw.length));
  res.end(raw);
}

async function readJsonBody(req) {
  if (req.body !== undefined) {
    if (req.body === null || req.body === "") return {};
    if (typeof req.body === "object" && !Array.isArray(req.body)) {
      return req.body;
    }
    if (typeof req.body === "string") {
      try {
        const parsed = JSON.parse(req.body);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          return parsed;
        }
      } catch {
      }
    }
    throw new ValidationError("JSON request body must be an object.");
  }

  const lenHdr = req.headers["content-length"];
  if (lenHdr !== undefined) {
    const len = Number(lenHdr);
    if (!Number.isInteger(len) || len < 0) {
      throw new ValidationError("Invalid Content-Length header.");
    }
    if (len === 0) return {};
  }

  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  if (!chunks.length) return {};

  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw.trim()) return {};

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ValidationError("Request body must be valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ValidationError("JSON request body must be an object.");
  }
  return parsed;
}

export function makeRequestHandler(router, { authService }) {
  return async (req, res) => {
    const method = (req.method || "GET").toUpperCase();
    if (method === "OPTIONS") {
      res.statusCode = 204;
      sendCorsHeaders(req, res);
      res.end();
      return;
    }

    const parsedUrl = new URL(req.url || "/", "http://localhost");
    const resolved = router.resolve(method, parsedUrl.pathname);
    if (!resolved) {
      sendResponse(req, res, 404, { error: "Endpoint not found" });
      return;
    }

    const [handlerFn, params] = resolved;
    const token = extractToken(req.headers);
    const secure = isSecureRequest(req);

    try {
      const user = await authService.authenticate(token);
      const body =
        method === "POST" || method === "PATCH" || method === "PUT"
          ? await readJsonBody(req)
          : {};

      const result = await handlerFn({
        req,
        secure,
        params,
        query: parsedUrl.searchParams,
        body,
        user,
        token,
      });

      const status = result[0];
      const data = result[1];
      const extraHeaders = result.length >= 3 ? result[2] : null;
      sendResponse(req, res, status, data, extraHeaders);
    } catch (err) {
      if (err instanceof DomainError) {
        sendResponse(req, res, err.statusCode, { error: err.message });
      } else {
        sendResponse(req, res, 500, {
          error: `Internal server error: ${err?.message || err}`,
        });
      }
    }
  };
}
