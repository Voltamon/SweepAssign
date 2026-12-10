#!/usr/bin/env node

import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { buildApiRouter, makeRequestHandler } from "./api/http_handler.js";
import { DatabaseConfig } from "./config.js";
import { SQLiteConnectionFactory } from "./connection.js";
import { SqliteAssignmentRepository } from "./repositories/sqlite_assignment_repo.js";
import { SqliteSessionRepository } from "./repositories/sqlite_session_repo.js";
import { SqliteUserRepository } from "./repositories/sqlite_user_repo.js";
import { SqliteWorkerRepository } from "./repositories/sqlite_worker_repo.js";
import { RoadPathPlanner } from "./routing/path_planner.js";
import { RoadNetwork } from "./routing/road_graph.js";
import { PasswordHasher } from "./security.js";
import { WorkerSeeder } from "./seeder.js";
import { AccountService } from "./services/account_service.js";
import { AssignmentService } from "./services/assignment_service.js";
import { AuthService } from "./services/auth_service.js";
import { GoogleOAuthService } from "./services/google_oauth_service.js";
import { RoutePlannerService } from "./services/route_service.js";
import { WorkerService } from "./services/worker_service.js";

export function createServer(
  config = null,
  { resetDb = false, roadNetwork = null, googleOAuthService = null } = {}
) {
  const cfg = config || new DatabaseConfig();
  const connFactory = new SQLiteConnectionFactory(cfg.dbPath);
  if (resetDb) {
    connFactory.resetSchema();
  } else {
    connFactory.initializeSchema();
  }

  const hasher = new PasswordHasher(cfg.scryptN);
  const seeder = new WorkerSeeder(connFactory, {
    maxBuildings: cfg.maxBuildingsPerWorker,
    hasher,
  });
  const seededCount = seeder.seedIfEmpty();
  if (seededCount) {
    console.log(
      `Seeded 1 supervisor + ${seededCount} workers & logins into ${cfg.dbPath}`
    );
  }
  seeder.syncWorkerColors();

  const workerRepo = new SqliteWorkerRepository(connFactory);
  const assignmentRepo = new SqliteAssignmentRepository(connFactory);
  const userRepo = new SqliteUserRepository(connFactory);
  const sessionRepo = new SqliteSessionRepository(connFactory);

  const network =
    roadNetwork ||
    RoadNetwork.fromTilesAndBlocks(cfg.tilesZ17Dir, cfg.blocksDir);
  const pathPlanner = new RoadPathPlanner(network);

  const workerService = new WorkerService(workerRepo);
  const assignmentService = new AssignmentService(assignmentRepo, workerRepo);
  const authService = new AuthService(userRepo, sessionRepo, { hasher });
  const accountService = new AccountService(userRepo, sessionRepo, hasher);
  const routeService = new RoutePlannerService(
    workerRepo,
    assignmentRepo,
    pathPlanner
  );
  const oauthService = googleOAuthService || new GoogleOAuthService();

  const router = buildApiRouter({
    workerService,
    assignmentService,
    authService,
    accountService,
    routeService,
    googleOAuthService: oauthService,
  });
  const requestHandler = makeRequestHandler(router, { authService });
  return http.createServer(requestHandler);
}

function main() {
  const defaults = new DatabaseConfig();
  const { values } = parseArgs({
    options: {
      host: { type: "string", default: defaults.host },
      port: { type: "string", default: String(defaults.port) },
      db: { type: "string", default: String(defaults.dbPath) },
      "reset-db": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });

  if (values.help) {
    console.log(
      "Usage: node database/app.js [--host localhost] [--port 3001] [--db path] [--reset-db]"
    );
    return;
  }

  const cfg = new DatabaseConfig({
    dbPath: path.resolve(values.db),
    host: values.host,
    port: Number.parseInt(values.port, 10),
  });
  const server = createServer(cfg, { resetDb: values["reset-db"] });

  server.listen(cfg.port, cfg.host, () => {
    console.log(`SQLite Assignment API listening on http://${cfg.host}:${cfg.port}`);
    console.log(`  Database: ${cfg.dbPath}`);
  });

  const shutdown = () => {
    console.log("\nShutting down SQLite API server.");
    server.close(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
