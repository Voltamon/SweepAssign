import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const ROOT_DIR = path.resolve(__dirname, "..");
export const DEFAULT_DB_PATH = path.join(ROOT_DIR, "data", "assignments.db");
export const BASEMAP_TILES_Z17_DIR = path.join(ROOT_DIR, "data", "basemap", "tiles", "17");
export const BLOCKS_DIR = path.join(ROOT_DIR, "data", "blocks");

export const VALID_STATUSES = Object.freeze(["assigned", "in_progress", "completed"]);
export const VALID_WASTE_TYPES = Object.freeze(["none", "dry", "wet", "both"]);
export const VALID_ROLES = Object.freeze(["chairperson", "supervisor", "worker"]);
export const MAX_BUILDINGS_PER_WORKER = 100;

export const SESSION_TTL_HOURS = 168;
export const SESSION_COOKIE_NAME = "bound_session";

export const DEFAULT_CHAIRPERSON_USERNAME = "chairperson";
export const DEFAULT_CHAIRPERSON_NAME = "Chairperson";
export const DEFAULT_CHAIRPERSON_PASSWORD = "chairperson123";
export const DEFAULT_SUPERVISOR_USERNAME = "supervisor";
export const DEFAULT_SUPERVISOR_NAME = "Supervisor";
export const DEFAULT_SUPERVISOR_PASSWORD = "supervisor123";
export const DEFAULT_WORKER_PASSWORD = "worker123";

export const BLOCK_WORKER_COUNTS = Object.freeze({
  CA: 5,
  TP: 5,
  JL: 5,
  LM: 5,
  HP: 4,
  GM: 4,
  PR: 4,
  DN: 4,
  SM: 4,
  KR: 4,
  RT: 4,
  VL: 4,
  BK: 3,
  WK: 3,
  NP: 3,
  FR: 3,
  SV: 4,
});

export const BLOCK_COLORS = Object.freeze({
  CA: "#fb923c",
  FR: "#38bdf8",
  BK: "#a78bfa",
  DN: "#f472b6",
  GM: "#facc15",
  HP: "#34d399",
  JL: "#c084fc",
  KR: "#f87171",
  LM: "#60a5fa",
  NP: "#a3e635",
  PR: "#fbbf24",
  RT: "#e879f9",
  SM: "#fda4af",
  TP: "#818cf8",
  VL: "#4ade80",
  WK: "#22d3ee",
  SV: "#fb923c",
});

export const BOROUGHS = Object.freeze([
  {
    id: "borough-1",
    label: "Borough 1",
    wards: ["ward-1", "ward-2", "ward-3", "ward-4", "ward-5"],
  },
]);

export const WARDS = Object.freeze([
  { id: "ward-1", label: "Ward 1", blocks: ["CA", "BK", "GM", "FR"] },
  { id: "ward-2", label: "Ward 2", blocks: ["DN", "HP", "RT"] },
  { id: "ward-3", label: "Ward 3", blocks: ["LM", "WK", "SM"] },
  { id: "ward-4", label: "Ward 4", blocks: ["JL", "KR", "NP", "PR"] },
  { id: "ward-5", label: "Ward 5", blocks: ["TP", "VL", "SV"] },
]);

export const WORKER_COLORS = Object.freeze([
  "#06b6d4",
  "#f43f5e",
  "#eab308",
  "#10b981",
  "#8b5cf6",
  "#ec4899",
]);

export const BLOCK_EXCLUDED_WORKER_COLORS = Object.freeze({
  CA: new Set(["#eab308"]),
  PR: new Set(["#eab308"]),
  GM: new Set(["#eab308"]),
  FR: new Set(["#06b6d4"]),
  WK: new Set(["#06b6d4"]),
  LM: new Set(["#06b6d4"]),
  BK: new Set(["#8b5cf6"]),
  JL: new Set(["#8b5cf6"]),
  TP: new Set(["#8b5cf6"]),
  RT: new Set(["#8b5cf6", "#ec4899"]),
  HP: new Set(["#10b981"]),
  NP: new Set(["#10b981", "#eab308"]),
  VL: new Set(["#10b981"]),
  DN: new Set(["#f43f5e", "#ec4899"]),
  KR: new Set(["#f43f5e", "#ec4899"]),
  SM: new Set(["#f43f5e", "#ec4899"]),
  SV: new Set(["#eab308"]),
});

export function pickWorkerColor(blockCode, indexInBlock) {
  const blockHex = (BLOCK_COLORS[blockCode] || "").toLowerCase();
  const excluded = BLOCK_EXCLUDED_WORKER_COLORS[blockCode] || new Set();
  let candidates = WORKER_COLORS.filter(
    (c) => c.toLowerCase() !== blockHex && !excluded.has(c.toLowerCase())
  );
  if (!candidates.length) {
    candidates = WORKER_COLORS.filter((c) => c.toLowerCase() !== blockHex);
    if (!candidates.length) candidates = [...WORKER_COLORS];
  }
  return candidates[indexInBlock % candidates.length];
}

export class DatabaseConfig {
  constructor({
    dbPath = DEFAULT_DB_PATH,
    host = "localhost",
    port = Number(process.env.DB_PORT || "3001"),
    maxBuildingsPerWorker = MAX_BUILDINGS_PER_WORKER,
    tilesZ17Dir = BASEMAP_TILES_Z17_DIR,
    blocksDir = BLOCKS_DIR,
    scryptN = 1 << 14,
  } = {}) {
    this.dbPath = dbPath;
    this.host = host;
    this.port = port;
    this.maxBuildingsPerWorker = maxBuildingsPerWorker;
    this.tilesZ17Dir = tilesZ17Dir;
    this.blocksDir = blocksDir;
    this.scryptN = scryptN;
    Object.freeze(this);
  }
}
