import { SESSION_COOKIE_NAME, SESSION_TTL_HOURS } from "../config.js";
import {
  DomainError,
  ForbiddenError,
  UnauthorizedError,
  ValidationError,
} from "../models.js";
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

function buildSessionCookie(token, maxAgeSeconds) {
  return `${SESSION_COOKIE_NAME}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

function extractToken(headers) {
  const authHdr = headers.authorization || "";
  if (authHdr.toLowerCase().startsWith("bearer ")) {
    const token = authHdr.slice(7).trim();
    if (token) return token;
  }

  const cookieHdr = headers.cookie;
  if (!cookieHdr) return null;

  for (const part of cookieHdr.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) continue;
    const name = part.slice(0, eqIdx).trim();
    if (name !== SESSION_COOKIE_NAME) continue;
    let val = part.slice(eqIdx + 1).trim();
    if (val.startsWith('"') && val.endsWith('"') && val.length >= 2) {
      val = val.slice(1, -1);
    }
    if (val) return val;
  }
  return null;
}

export function buildApiRouter({
  workerService,
  assignmentService,
  authService,
  accountService,
  routeService,
}) {
  const router = new Router();

  const health = () => [200, { ok: true }];

  const authMe = (ctx) => [200, { user: ctx.user || null }];

  const authLogin = (ctx) => {
    const body = ctx.body;
    const [user, rawToken] = authService.login(body.username ?? "", body.password ?? "");
    const cookieVal = buildSessionCookie(rawToken, SESSION_TTL_HOURS * 3600);
    return [200, { user }, [["Set-Cookie", cookieVal]]];
  };

  const authLogout = (ctx) => {
    authService.logout(ctx.token);
    return [200, { ok: true }, [["Set-Cookie", buildSessionCookie("", 0)]]];
  };

  const authChangePassword = (ctx) => {
    const user = requireUser(ctx);
    const body = ctx.body;
    authService.changePassword(
      user.id,
      body.currentPassword ?? "",
      body.newPassword ?? ""
    );
    return [200, { ok: true }];
  };

  const authUpdateProfile = (ctx) => {
    const user = requireUser(ctx);
    const body = ctx.body;
    const hasContact =
      Object.prototype.hasOwnProperty.call(body, "contactNo") ||
      Object.prototype.hasOwnProperty.call(body, "contact_no");
    const hasAvatar =
      Object.prototype.hasOwnProperty.call(body, "avatarUrl") ||
      Object.prototype.hasOwnProperty.call(body, "avatar_url");

    const updated = authService.updateProfile(user.id, {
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

  const listWorkerAccounts = (ctx) => {
    requireSupervisor(ctx);
    const block = ctx.query.get("block");
    const accounts = accountService.listWorkerAccounts(block);
    return [200, { accounts }];
  };

  const updateWorkerAccount = (ctx) => {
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

    const updated = accountService.updateWorkerAccount(userId, {
      isActive,
      newPassword,
    });
    return [200, { account: updated }];
  };

  const listWorkers = (ctx) => {
    const user = requireUser(ctx);
    if (user.role === "worker") {
      return [200, { workers: [workerService.getWorker(user.worker_id)] }];
    }
    const block = ctx.query.get("block");
    const workers = workerService.listWorkers(block);
    return [200, { workers }];
  };

  const renameWorker = (ctx) => {
    requireSupervisor(ctx);
    const rawWid = ctx.params.worker_id;
    if (!/^-?\d+$/.test(rawWid)) {
      throw new ValidationError("Invalid worker ID.");
    }
    const workerId = Number.parseInt(rawWid, 10);
    const updated = workerService.renameWorker(workerId, ctx.body.name ?? "");
    return [200, { worker: updated }];
  };

  const listAssignments = (ctx) => {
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

    const assignments = assignmentService.listAssignments({ workerId, blockCode: block });
    return [200, { assignments }];
  };

  const upsertAssignment = (ctx) => {
    const user = requireUser(ctx);
    const tag = ctx.params.tag;
    const body = ctx.body;
    const rawWaste = Object.prototype.hasOwnProperty.call(body, "wasteType")
      ? body.wasteType
      : body.waste_type;

    if (user.role === "worker") {
      const saved = assignmentService.updateOwnProgress({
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

    const saved = assignmentService.upsertAssignment({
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

  const deleteAssignment = (ctx) => {
    requireSupervisor(ctx);
    const tag = ctx.params.tag;
    assignmentService.deleteAssignment(tag);
    return [200, { deleted: true, tag }];
  };

  const batchAssignments = (ctx) => {
    requireSupervisor(ctx);
    const body = ctx.body;
    const action = String(body.action ?? "assign").trim().toLowerCase();
    if (action === "unassign") {
      const tags = body.tags || (body.items || []).map((i) => i?.tag || "");
      const removed = assignmentService.batchUnassign(tags);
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

    const result = assignmentService.batchAssign({
      items,
      workerId,
      status: body.status ?? "assigned",
      overwrite: Boolean(body.overwrite),
    });
    return [200, result];
  };

  const planRoute = (ctx) => {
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

    const planned = routeService.planWorkerRoute(workerId, {
      includeCompleted,
      startTag,
    });
    return [200, planned];
  };

  router.add("GET", "/api/health", health);
  router.add("GET", "/api/auth/me", authMe);
  router.add("POST", "/api/auth/login", authLogin);
  router.add("POST", "/api/auth/logout", authLogout);
  router.add("PATCH", "/api/auth/password", authChangePassword);
  router.add("PATCH", "/api/auth/profile", authUpdateProfile);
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

function sendJson(req, res, status, payload, extraHeaders = null) {
  const raw = Buffer.from(JSON.stringify(payload), "utf8");
  res.statusCode = status;
  sendCorsHeaders(req, res);
  if (extraHeaders) {
    for (const [hdrName, hdrVal] of extraHeaders) {
      res.setHeader(hdrName, hdrVal);
    }
  }
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Length", String(raw.length));
  res.end(raw);
}

async function readJsonBody(req) {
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
      sendJson(req, res, 404, { error: "Endpoint not found" });
      return;
    }

    const [handlerFn, params] = resolved;
    const token = extractToken(req.headers);

    try {
      const user = authService.authenticate(token);
      const body =
        method === "POST" || method === "PATCH" || method === "PUT"
          ? await readJsonBody(req)
          : {};

      const result = handlerFn({
        params,
        query: parsedUrl.searchParams,
        body,
        user,
        token,
      });

      const status = result[0];
      const data = result[1];
      const extraHeaders = result.length >= 3 ? result[2] : null;
      sendJson(req, res, status, data, extraHeaders);
    } catch (err) {
      if (err instanceof DomainError) {
        sendJson(req, res, err.statusCode, { error: err.message });
      } else {
        sendJson(req, res, 500, {
          error: `Internal server error: ${err?.message || err}`,
        });
      }
    }
  };
}
