import { createPlannedRoute } from "../models.js";

export const WALKING_SPEED_M_PER_MIN = 75.0;

export class RoadPathPlanner {
  constructor(network) {
    this._net = network;
  }

  planRoute({
    workerId,
    workerCode,
    blockCode,
    assignments,
    includeCompleted = false,
    startTag = null,
  }) {
    const candidates = assignments.filter(
      (a) => includeCompleted || a.status !== "completed"
    );

    const stops = [];
    for (const a of candidates) {
      const center = this._net.buildingCentroids.get(a.tag);
      if (!center) continue;
      const snap = this._net.snapPoint(center);
      if (!snap) continue;
      stops.push([a, center, snap]);
    }

    if (!stops.length) {
      return createPlannedRoute({
        workerId,
        workerCode,
        blockCode,
        stopCount: 0,
        totalDistanceMeters: 0,
        estimatedMinutes: 0,
        includeCompleted,
        orderedTags: [],
        roadGeojson: { type: "FeatureCollection", features: [] },
        spursGeojson: { type: "FeatureCollection", features: [] },
        stopsGeojson: { type: "FeatureCollection", features: [] },
      });
    }

    if (stops.length === 1) {
      const [a, center, snap] = stops[0];
      const distM = Math.round(snap.spurDistM);
      return createPlannedRoute({
        workerId,
        workerCode,
        blockCode,
        stopCount: 1,
        totalDistanceMeters: distM,
        estimatedMinutes: Math.max(1, Math.ceil(distM / WALKING_SPEED_M_PER_MIN)),
        includeCompleted,
        orderedTags: [a.tag],
        roadGeojson: { type: "FeatureCollection", features: [] },
        spursGeojson: {
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: { tag: a.tag, stopNumber: 1 },
              geometry: {
                type: "LineString",
                coordinates: [[...snap.roadPt], [...center]],
              },
            },
          ],
        },
        stopsGeojson: {
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: { stopNumber: 1, tag: a.tag, status: a.status },
              geometry: { type: "Point", coordinates: [...center] },
            },
          ],
        },
      });
    }

    const snaps = stops.map((s) => s[2]);
    const n = stops.length;

    const dijkstraCache = new Map();
    const snapResults = [];
    for (const snap of snaps) {
      const cacheKey = `${snap.u},${snap.v},${Math.round(snap.t * 1000)}`;
      let cached = dijkstraCache.get(cacheKey);
      if (!cached) {
        cached = this._net.shortestPathsFromSnap(snap, snaps);
        dijkstraCache.set(cacheKey, cached);
      }
      snapResults.push(cached);
    }

    const distMatrix = Array.from({ length: n }, () => new Array(n).fill(0.0));
    const emptyMap = new Map();
    for (let i = 0; i < n; i++) {
      const [dMap] = snapResults[i];
      for (let j = i + 1; j < n; j++) {
        const [dIj] = this._net.distanceAndPath(snaps[i], snaps[j], dMap, emptyMap);
        distMatrix[i][j] = dIj;
        distMatrix[j][i] = dIj;
      }
    }

    const order = RoadPathPlanner._solveOpenTsp(stops, distMatrix, startTag);

    const mergedRoadCoords = [];
    let totalRoadM = 0.0;
    for (let idx = 0; idx < order.length - 1; idx++) {
      const i = order[idx];
      const j = order[idx + 1];
      const [dMap, pMap] = snapResults[i];
      const [hopDist, hopCoords] = this._net.distanceAndPath(
        snaps[i],
        snaps[j],
        dMap,
        pMap
      );
      totalRoadM += hopDist;
      for (const [lon, lat] of hopCoords) {
        const last = mergedRoadCoords[mergedRoadCoords.length - 1];
        if (!last || last[0] !== lon || last[1] !== lat) {
          mergedRoadCoords.push([lon, lat]);
        }
      }
    }

    const spurFeatures = [];
    const stopFeatures = [];
    const orderedTags = [];
    for (let idx = 0; idx < order.length; idx++) {
      const stopNum = idx + 1;
      const [a, center, snap] = stops[order[idx]];
      orderedTags.push(a.tag);
      spurFeatures.push({
        type: "Feature",
        properties: { tag: a.tag, stopNumber: stopNum },
        geometry: {
          type: "LineString",
          coordinates: [[...snap.roadPt], [...center]],
        },
      });
      stopFeatures.push({
        type: "Feature",
        properties: { stopNumber: stopNum, tag: a.tag, status: a.status },
        geometry: { type: "Point", coordinates: [...center] },
      });
    }

    const roadFeatures =
      mergedRoadCoords.length >= 2
        ? [
            {
              type: "Feature",
              properties: { workerCode, blockCode },
              geometry: { type: "LineString", coordinates: mergedRoadCoords },
            },
          ]
        : [];

    const totalDistInt = Math.round(totalRoadM);
    const estMinutes = Math.max(1, Math.ceil(totalDistInt / WALKING_SPEED_M_PER_MIN));

    return createPlannedRoute({
      workerId,
      workerCode,
      blockCode,
      stopCount: order.length,
      totalDistanceMeters: totalDistInt,
      estimatedMinutes: estMinutes,
      includeCompleted,
      orderedTags,
      roadGeojson: { type: "FeatureCollection", features: roadFeatures },
      spursGeojson: { type: "FeatureCollection", features: spurFeatures },
      stopsGeojson: { type: "FeatureCollection", features: stopFeatures },
    });
  }

  static _tourCost(order, distMatrix) {
    let total = 0;
    for (let k = 0; k < order.length - 1; k++) {
      total += distMatrix[order[k]][order[k + 1]];
    }
    return total;
  }

  static _nearestNeighbor(start, n, distMatrix) {
    const visited = new Uint8Array(n);
    const order = [start];
    visited[start] = 1;
    let cur = start;
    for (let step = 0; step < n - 1; step++) {
      let nxt = -1;
      let bestD = Infinity;
      const row = distMatrix[cur];
      for (let j = 0; j < n; j++) {
        if (!visited[j] && row[j] < bestD) {
          bestD = row[j];
          nxt = j;
        }
      }
      order.push(nxt);
      visited[nxt] = 1;
      cur = nxt;
    }
    return order;
  }

  static _twoOptOpen(order, distMatrix, lockStart) {
    const n = order.length;
    if (n <= 3) return order;
    const best = [...order];
    const startI = lockStart ? 1 : 0;
    let improved = true;
    while (improved) {
      improved = false;
      for (let i = startI; i < n - 1; i++) {
        for (let j = i + 1; j < n; j++) {
          let oldCost = i > 0 ? distMatrix[best[i - 1]][best[i]] : 0.0;
          if (j + 1 < n) oldCost += distMatrix[best[j]][best[j + 1]];

          let newCost = i > 0 ? distMatrix[best[i - 1]][best[j]] : 0.0;
          if (j + 1 < n) newCost += distMatrix[best[i]][best[j + 1]];

          if (newCost + 1e-6 < oldCost) {
            let l = i;
            let r = j;
            while (l < r) {
              [best[l], best[r]] = [best[r], best[l]];
              l++;
              r--;
            }
            improved = true;
          }
        }
      }
    }
    return best;
  }

  static _solveOpenTsp(stops, distMatrix, startTag = null) {
    const n = stops.length;
    if (startTag) {
      const startIdx = stops.findIndex(([a]) => a.tag === startTag);
      if (startIdx >= 0) {
        const tour = RoadPathPlanner._nearestNeighbor(startIdx, n, distMatrix);
        return RoadPathPlanner._twoOptOpen(tour, distMatrix, true);
      }
    }

    let minLon = 0;
    let maxLon = 0;
    let minLat = 0;
    let maxLat = 0;
    for (let k = 1; k < n; k++) {
      if (stops[k][1][0] < stops[minLon][1][0]) minLon = k;
      if (stops[k][1][0] > stops[maxLon][1][0]) maxLon = k;
      if (stops[k][1][1] < stops[minLat][1][1]) minLat = k;
      if (stops[k][1][1] > stops[maxLat][1][1]) maxLat = k;
    }

    const candidates = Array.from(new Set([maxLat, minLon, minLat, maxLon]));
    let bestTour = [];
    let bestCost = Infinity;
    for (const start of candidates) {
      const tour = RoadPathPlanner._twoOptOpen(
        RoadPathPlanner._nearestNeighbor(start, n, distMatrix),
        distMatrix,
        false
      );
      const cost = RoadPathPlanner._tourCost(tour, distMatrix);
      if (cost < bestCost) {
        bestCost = cost;
        bestTour = tour;
      }
    }
    return bestTour;
  }
}
