import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DatabaseConfig } from "../config.js";
import { RoadNetwork } from "../routing/road_graph.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_SNAPSHOT_PATH = path.resolve(
  __dirname,
  "..",
  "routing",
  "road_graph_snapshot.json"
);

export function buildRoadGraphSnapshot(outPath = DEFAULT_SNAPSHOT_PATH) {
  const cfg = new DatabaseConfig();
  const network = RoadNetwork.fromTilesAndBlocks(cfg.tilesZ17Dir, cfg.blocksDir);
  const snapshot = network.toSnapshot();
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(snapshot), "utf8");
  return {
    outPath,
    nodes: snapshot.nodes.length,
    edges: snapshot.edges.length,
    buildings: snapshot.buildingCentroids.length,
    bytes: fs.statSync(outPath).size,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const res = buildRoadGraphSnapshot();
  console.log(
    `Built road graph snapshot: ${res.nodes} nodes, ${res.edges} edges, ` +
      `${res.buildings} buildings (${(res.bytes / 1024).toFixed(1)} KB) -> ${res.outPath}`
  );
}
