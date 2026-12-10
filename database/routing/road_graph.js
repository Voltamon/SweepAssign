import fs from "node:fs";
import path from "node:path";
import { extractRoadLinestrings } from "./mvt_decoder.js";

const METERS_PER_DEG_LAT = 111132.92;
const CELL_SIZE_DEG = 0.001;

function outerRingCentroid(geometry) {
  if (!geometry || !geometry.coordinates || !geometry.coordinates.length) {
    return null;
  }
  const gtype = geometry.type;
  const coords = geometry.coordinates;
  const ring = gtype === "Polygon" ? coords[0] : coords[0]?.[0];
  if (!ring || !ring.length) {
    return null;
  }
  let sumX = 0.0;
  let sumY = 0.0;
  for (const pt of ring) {
    sumX += pt[0];
    sumY += pt[1];
  }
  return [sumX / ring.length, sumY / ring.length];
}

class MinHeap {
  constructor(initialItems = []) {
    this._data = [...initialItems];
    for (let i = (this._data.length >> 1) - 1; i >= 0; i--) {
      this._siftDown(i);
    }
  }

  get size() {
    return this._data.length;
  }

  push(item) {
    this._data.push(item);
    this._siftUp(this._data.length - 1);
  }

  pop() {
    const top = this._data[0];
    const last = this._data.pop();
    if (this._data.length > 0) {
      this._data[0] = last;
      this._siftDown(0);
    }
    return top;
  }

  _siftUp(idx) {
    let i = idx;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this._data[parent][0] <= this._data[i][0]) break;
      [this._data[parent], this._data[i]] = [this._data[i], this._data[parent]];
      i = parent;
    }
  }

  _siftDown(idx) {
    let i = idx;
    const n = this._data.length;
    while (true) {
      const left = 2 * i + 1;
      const right = left + 1;
      let smallest = i;
      if (left < n && this._data[left][0] < this._data[smallest][0]) {
        smallest = left;
      }
      if (right < n && this._data[right][0] < this._data[smallest][0]) {
        smallest = right;
      }
      if (smallest === i) break;
      [this._data[i], this._data[smallest]] = [this._data[smallest], this._data[i]];
      i = smallest;
    }
  }
}

export class RoadNetwork {
  constructor({
    nodes,
    edges,
    adj,
    mainComponent,
    grid,
    buildingCentroids,
    cosLat,
  }) {
    this.nodes = nodes;
    this.edges = edges;
    this.adj = adj;
    this.mainComponent = mainComponent;
    this._grid = grid;
    this.buildingCentroids = buildingCentroids;
    this._mPerDegLon = 111412.84 * cosLat;
  }

  distanceM(a, b) {
    const dx = (b[0] - a[0]) * this._mPerDegLon;
    const dy = (b[1] - a[1]) * METERS_PER_DEG_LAT;
    return Math.hypot(dx, dy);
  }

  static _indexEdges(nodes, edgePairs) {
    const adj = Array.from({ length: nodes.length }, () => []);
    const edges = [];
    const grid = new Map();

    for (const [u, v, lengthM] of edgePairs) {
      const eIdx = edges.length;
      edges.push({ idx: eIdx, u, v, lengthM });
      adj[u].push([v, lengthM]);
      adj[v].push([u, lengthM]);

      const minCx = Math.floor(Math.min(nodes[u][0], nodes[v][0]) / CELL_SIZE_DEG);
      const maxCx = Math.floor(Math.max(nodes[u][0], nodes[v][0]) / CELL_SIZE_DEG);
      const minCy = Math.floor(Math.min(nodes[u][1], nodes[v][1]) / CELL_SIZE_DEG);
      const maxCy = Math.floor(Math.max(nodes[u][1], nodes[v][1]) / CELL_SIZE_DEG);
      for (let gx = minCx; gx <= maxCx; gx++) {
        for (let gy = minCy; gy <= maxCy; gy++) {
          const cellKey = `${gx},${gy}`;
          let list = grid.get(cellKey);
          if (!list) {
            list = [];
            grid.set(cellKey, list);
          }
          list.push(eIdx);
        }
      }
    }

    const mainComponent = RoadNetwork._largestComponent(adj);
    return { edges, adj, grid, mainComponent };
  }

  toSnapshot() {
    return {
      version: 1,
      cosLat: this._mPerDegLon / 111412.84,
      nodes: this.nodes.map(([lon, lat]) => [
        Number(lon.toFixed(7)),
        Number(lat.toFixed(7)),
      ]),
      edges: this.edges.map((e) => [e.u, e.v, Number(e.lengthM.toFixed(2))]),
      buildingCentroids: Array.from(this.buildingCentroids.entries()).map(
        ([tag, [lon, lat]]) => [tag, [Number(lon.toFixed(7)), Number(lat.toFixed(7))]]
      ),
    };
  }

  static fromSnapshot(snapshotOrPath) {
    const raw =
      typeof snapshotOrPath === "string"
        ? JSON.parse(fs.readFileSync(snapshotOrPath, "utf8"))
        : snapshotOrPath;
    const nodes = raw.nodes || [];
    const { edges, adj, grid, mainComponent } = RoadNetwork._indexEdges(
      nodes,
      raw.edges || []
    );
    const buildingCentroids = new Map(raw.buildingCentroids || []);
    return new RoadNetwork({
      nodes,
      edges,
      adj,
      mainComponent,
      grid,
      buildingCentroids,
      cosLat: Number(raw.cosLat),
    });
  }

  static fromTilesAndBlocks(tilesZ17Dir, blocksDir) {
    const polylines = extractRoadLinestrings(tilesZ17Dir, 17);
    const centroids = RoadNetwork._loadBuildingCentroids(blocksDir);

    let refLat = 22.51;
    if (centroids.size > 0) {
      let sumLat = 0;
      for (const [, lat] of centroids.values()) {
        sumLat += lat;
      }
      refLat = sumLat / centroids.size;
    }
    const cosLat = Math.cos((refLat * Math.PI) / 180.0);
    const mPerDegLon = 111412.84 * cosLat;

    const nodeIds = new Map();
    const nodes = [];
    const edgeSet = new Set();
    const edgePairs = [];

    const getNode = (lon, lat) => {
      const qKey = `${Math.round(lon * 100000)},${Math.round(lat * 100000)}`;
      let nid = nodeIds.get(qKey);
      if (nid === undefined) {
        nid = nodes.length;
        nodeIds.set(qKey, nid);
        nodes.push([lon, lat]);
      }
      return nid;
    };

    for (const line of polylines) {
      for (let i = 0; i < line.length - 1; i++) {
        const [lon1, lat1] = line[i];
        const [lon2, lat2] = line[i + 1];
        const u = getNode(lon1, lat1);
        const v = getNode(lon2, lat2);
        if (u === v) continue;
        const pairKey = u < v ? `${u},${v}` : `${v},${u}`;
        if (edgeSet.has(pairKey)) continue;
        edgeSet.add(pairKey);

        const dx = (nodes[v][0] - nodes[u][0]) * mPerDegLon;
        const dy = (nodes[v][1] - nodes[u][1]) * METERS_PER_DEG_LAT;
        const lengthM = Math.hypot(dx, dy);
        if (lengthM < 0.05) continue;

        edgePairs.push([u, v, lengthM]);
      }
    }

    const { edges, adj, grid, mainComponent } = RoadNetwork._indexEdges(nodes, edgePairs);
    return new RoadNetwork({
      nodes,
      edges,
      adj,
      mainComponent,
      grid,
      buildingCentroids: centroids,
      cosLat,
    });
  }

  static _loadBuildingCentroids(blocksDir) {
    const centroids = new Map();
    const dirStr = String(blocksDir);
    if (!fs.existsSync(dirStr)) {
      return centroids;
    }

    const geoFiles = fs
      .readdirSync(dirStr)
      .filter((name) => name.endsWith(".geojson"))
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

    for (const fileName of geoFiles) {
      let data;
      try {
        data = JSON.parse(fs.readFileSync(path.join(dirStr, fileName), "utf8"));
      } catch {
        continue;
      }
      for (const feat of data.features || []) {
        const tag = feat?.properties?.tag;
        if (!tag) continue;
        const center = outerRingCentroid(feat.geometry);
        if (center) {
          centroids.set(String(tag), center);
        }
      }
    }
    return centroids;
  }

  static _largestComponent(adj) {
    const visited = new Uint8Array(adj.length);
    let best = new Set();
    for (let start = 0; start < adj.length; start++) {
      if (visited[start] || !adj[start].length) continue;
      const comp = new Set([start]);
      const queue = [start];
      let head = 0;
      visited[start] = 1;
      while (head < queue.length) {
        const u = queue[head++];
        for (const [v] of adj[u]) {
          if (!visited[v]) {
            visited[v] = 1;
            comp.add(v);
            queue.push(v);
          }
        }
      }
      if (comp.size > best.size) {
        best = comp;
      }
    }
    return best;
  }

  snapPoint(pt) {
    if (!this.edges.length) return null;

    const [px, py] = pt;
    const cx = Math.floor(px / CELL_SIZE_DEG);
    const cy = Math.floor(py / CELL_SIZE_DEG);

    let bestMain = null;
    let bestAny = null;

    for (const radius of [1, 2, 4, 8]) {
      const seenEdges = new Set();
      for (let gx = cx - radius; gx <= cx + radius; gx++) {
        for (let gy = cy - radius; gy <= cy + radius; gy++) {
          const edgeIndices = this._grid.get(`${gx},${gy}`);
          if (!edgeIndices) continue;
          for (const eIdx of edgeIndices) {
            if (seenEdges.has(eIdx)) continue;
            seenEdges.add(eIdx);

            const edge = this.edges[eIdx];
            const [ax, ay] = this.nodes[edge.u];
            const [bx, by] = this.nodes[edge.v];

            const abx = (bx - ax) * this._mPerDegLon;
            const aby = (by - ay) * METERS_PER_DEG_LAT;
            const apx = (px - ax) * this._mPerDegLon;
            const apy = (py - ay) * METERS_PER_DEG_LAT;
            const denom = abx * abx + aby * aby;
            const t =
              denom > 1e-9
                ? Math.max(0.0, Math.min(1.0, (apx * abx + apy * aby) / denom))
                : 0.0;

            const projLon = ax + t * (bx - ax);
            const projLat = ay + t * (by - ay);
            const distM = Math.hypot(
              (px - projLon) * this._mPerDegLon,
              (py - projLat) * METERS_PER_DEG_LAT
            );
            const cand = {
              u: edge.u,
              v: edge.v,
              t,
              edgeLengthM: edge.lengthM,
              roadPt: [projLon, projLat],
              spurDistM: distM,
            };
            if (!bestAny || distM < bestAny[0]) {
              bestAny = [distM, cand];
            }
            if (this.mainComponent.has(edge.u) && (!bestMain || distM < bestMain[0])) {
              bestMain = [distM, cand];
            }
          }
        }
      }
      if (bestMain) return bestMain[1];
    }

    return bestAny ? bestAny[1] : null;
  }

  shortestPathsFromSnap(snap, targets, maxDistM = 12000.0) {
    const dU = snap.t * snap.edgeLengthM;
    const dV = (1.0 - snap.t) * snap.edgeLengthM;

    const dist = new Map();
    const parent = new Map();
    if (snap.u === snap.v) {
      dist.set(snap.u, 0.0);
      parent.set(snap.u, null);
    } else {
      dist.set(snap.u, dU);
      dist.set(snap.v, dV);
      parent.set(snap.u, null);
      parent.set(snap.v, null);
    }

    const pq = new MinHeap(Array.from(dist.entries(), ([node, d]) => [d, node]));
    const remaining = new Set();
    for (const t of targets) {
      remaining.add(t.u);
      remaining.add(t.v);
    }

    while (pq.size > 0 && remaining.size > 0) {
      const [curD, u] = pq.pop();
      if (curD > (dist.get(u) ?? Infinity) || curD > maxDistM) continue;
      remaining.delete(u);
      if (remaining.size === 0) break;

      for (const [nxt, w] of this.adj[u]) {
        const nd = curD + w;
        if (nd < (dist.get(nxt) ?? Infinity)) {
          dist.set(nxt, nd);
          parent.set(nxt, u);
          pq.push([nd, nxt]);
        }
      }
    }

    return [dist, parent];
  }

  distanceAndPath(srcSnap, dstSnap, distMap, parentMap) {
    const sameEdge =
      (srcSnap.u === dstSnap.u && srcSnap.v === dstSnap.v) ||
      (srcSnap.u === dstSnap.v && srcSnap.v === dstSnap.u);

    if (srcSnap.u === dstSnap.u && srcSnap.v === dstSnap.v) {
      const d = Math.abs(srcSnap.t - dstSnap.t) * srcSnap.edgeLengthM;
      return [d, [srcSnap.roadPt, dstSnap.roadPt]];
    }
    if (srcSnap.u === dstSnap.v && srcSnap.v === dstSnap.u) {
      const d = Math.abs(srcSnap.t - (1.0 - dstSnap.t)) * srcSnap.edgeLengthM;
      return [d, [srcSnap.roadPt, dstSnap.roadPt]];
    }

    const candU = (distMap.get(dstSnap.u) ?? Infinity) + dstSnap.t * dstSnap.edgeLengthM;
    const candV =
      (distMap.get(dstSnap.v) ?? Infinity) + (1.0 - dstSnap.t) * dstSnap.edgeLengthM;

    let bestDist = Infinity;
    let bestEntry = null;
    if (candU <= candV && candU < Infinity) {
      bestDist = candU;
      bestEntry = dstSnap.u;
    } else if (candV < Infinity) {
      bestDist = candV;
      bestEntry = dstSnap.v;
    }

    if (bestEntry === null || sameEdge) {
      const fallback = this.distanceM(srcSnap.roadPt, dstSnap.roadPt);
      return [fallback, [srcSnap.roadPt, dstSnap.roadPt]];
    }

    const revNodes = [];
    let cur = bestEntry;
    while (cur !== null && cur !== undefined) {
      revNodes.push(cur);
      cur = parentMap.get(cur) ?? null;
    }
    revNodes.reverse();

    const coords = [srcSnap.roadPt];
    for (const nid of revNodes) {
      const pt = this.nodes[nid];
      const last = coords[coords.length - 1];
      if (last[0] !== pt[0] || last[1] !== pt[1]) {
        coords.push(pt);
      }
    }
    const last = coords[coords.length - 1];
    if (last[0] !== dstSnap.roadPt[0] || last[1] !== dstSnap.roadPt[1]) {
      coords.push(dstSnap.roadPt);
    }
    return [bestDist, coords];
  }
}
