import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { buildApiRouter, makeRequestHandler } from "../database/api/http_handler.js";
import { DatabaseConfig } from "../database/config.js";
import { PgConnectionFactory } from "../database/pg/connection.js";
import { PgAssignmentRepository } from "../database/pg/pg_assignment_repo.js";
import { PgSessionRepository } from "../database/pg/pg_session_repo.js";
import { PgUserRepository } from "../database/pg/pg_user_repo.js";
import { PgWorkerRepository } from "../database/pg/pg_worker_repo.js";
import { RoadPathPlanner } from "../database/routing/path_planner.js";
import { RoadNetwork } from "../database/routing/road_graph.js";
import { seedPostgresIfEmpty } from "../database/scripts/seed_pg.js";
import { PasswordHasher } from "../database/security.js";
import { AccountService } from "../database/services/account_service.js";
import { AssignmentService } from "../database/services/assignment_service.js";
import { AuthService } from "../database/services/auth_service.js";
import { GoogleOAuthService } from "../database/services/google_oauth_service.js";
import { RoutePlannerService } from "../database/services/route_service.js";
import { WorkerService } from "../database/services/worker_service.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadRoadNetwork(cfg) {
  const candidates = [
    path.resolve(process.cwd(), "database", "routing", "road_graph_snapshot.json"),
    path.resolve(__dirname, "..", "database", "routing", "road_graph_snapshot.json"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return RoadNetwork.fromSnapshot(candidate);
    }
  }
  return RoadNetwork.fromTilesAndBlocks(cfg.tilesZ17Dir, cfg.blocksDir);
}

function normalizeVercelRequestUrl(rawUrl) {
  const url = new URL(rawUrl || "/", "http://localhost");
  if (!url.searchParams.has("__path")) {
    return rawUrl || "/";
  }
  const subPath = url.searchParams.get("__path") || "";
  url.searchParams.delete("__path");

  const trimmed = subPath.replace(/^\/+/, "");
  const encodedPath = trimmed
    ? trimmed
        .split("/")
        .map((seg) => encodeURIComponent(seg))
        .join("/")
    : "";
  const qs = url.searchParams.toString();
  return `/api/${encodedPath}${qs ? `?${qs}` : ""}`;
}

async function createRuntime() {
  const cfg = new DatabaseConfig();
  const pgFactory = new PgConnectionFactory();

  const reg = await pgFactory.withConnection(async (client) => {
    const res = await client.query("SELECT to_regclass('public.users') AS tbl");
    return res.rows[0]?.tbl ?? null;
  });

  if (!reg) {
    await pgFactory.initializeSchema();
    const firstSupEmail = String(process.env.SUPERVISOR_EMAILS || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)[0] || null;
    await seedPostgresIfEmpty(pgFactory, {
      maxBuildings: cfg.maxBuildingsPerWorker,
      hasher: new PasswordHasher(cfg.scryptN),
      supervisorEmail: firstSupEmail,
    });
  }

  const workerRepo = new PgWorkerRepository(pgFactory);
  const assignmentRepo = new PgAssignmentRepository(pgFactory);
  const userRepo = new PgUserRepository(pgFactory);
  const sessionRepo = new PgSessionRepository(pgFactory);

  const network = loadRoadNetwork(cfg);
  const pathPlanner = new RoadPathPlanner(network);
  const hasher = new PasswordHasher(cfg.scryptN);

  const workerService = new WorkerService(workerRepo);
  const assignmentService = new AssignmentService(assignmentRepo, workerRepo);
  const authService = new AuthService(userRepo, sessionRepo, { hasher });
  const accountService = new AccountService(userRepo, sessionRepo, hasher);
  const routeService = new RoutePlannerService(workerRepo, assignmentRepo, pathPlanner);
  const googleOAuthService = new GoogleOAuthService();

  const router = buildApiRouter({
    workerService,
    assignmentService,
    authService,
    accountService,
    routeService,
    googleOAuthService,
  });
  return makeRequestHandler(router, { authService });
}

function getHandler() {
  if (!globalThis.__boundApiHandlerPromise) {
    globalThis.__boundApiHandlerPromise = createRuntime().catch((err) => {
      globalThis.__boundApiHandlerPromise = null;
      throw err;
    });
  }
  return globalThis.__boundApiHandlerPromise;
}

export default async function handler(req, res) {
  req.url = normalizeVercelRequestUrl(req.url);
  try {
    const requestHandler = await getHandler();
    return await requestHandler(req, res);
  } catch (err) {
    const msg = err?.message || String(err);
    const raw = Buffer.from(JSON.stringify({ error: msg }), "utf8");
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Length", String(raw.length));
    res.end(raw);
  }
}
