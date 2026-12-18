export function computeRingAreaSqm(ring) {
  if (!ring || ring.length < 3) return 0;
  let latSum = 0;
  for (const pt of ring) latSum += pt[1];
  const lat0Rad = ((latSum / ring.length) * Math.PI) / 180;
  const mPerDegLat = 111132.92;
  const mPerDegLon = 111412.84 * Math.cos(lat0Rad);

  let area2 = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const x1 = ring[i][0] * mPerDegLon;
    const y1 = ring[i][1] * mPerDegLat;
    const x2 = ring[i + 1][0] * mPerDegLon;
    const y2 = ring[i + 1][1] * mPerDegLat;
    area2 += x1 * y2 - x2 * y1;
  }
  return Math.abs(area2) * 0.5;
}

export function computePolygonAreaSqm(geometry) {
  if (!geometry?.coordinates) return 0;
  const polygons =
    geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  let total = 0;
  for (const poly of polygons) {
    if (!poly.length) continue;
    total += computeRingAreaSqm(poly[0]);
    for (let i = 1; i < poly.length; i++) {
      total -= computeRingAreaSqm(poly[i]);
    }
  }
  return Math.max(0, total);
}

export function computeGeometryBBox(geometry) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const visit = (coords) => {
    if (typeof coords[0] === "number") {
      if (coords[0] < minX) minX = coords[0];
      if (coords[0] > maxX) maxX = coords[0];
      if (coords[1] < minY) minY = coords[1];
      if (coords[1] > maxY) maxY = coords[1];
      return;
    }
    for (const child of coords) visit(child);
  };

  if (geometry?.coordinates) {
    visit(geometry.coordinates);
  }
  return [minX, minY, maxX, maxY];
}

export function getOuterRingCentroid(geometry) {
  if (!geometry?.coordinates) return null;
  const ring =
    geometry.type === "Polygon" ? geometry.coordinates[0] : geometry.coordinates[0]?.[0];
  if (!ring?.length) return null;
  let sumX = 0;
  let sumY = 0;
  for (const pt of ring) {
    sumX += pt[0];
    sumY += pt[1];
  }
  return [sumX / ring.length, sumY / ring.length];
}

export function isPointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[i + 1];
    if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1 || 1e-18) + x1) {
      inside = !inside;
    }
  }
  return inside;
}

export function findBuildingsInRing(centroids, ring) {
  const inside = new Set();
  if (!ring || ring.length < 4) return inside;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  for (const b of centroids) {
    if (b.cx < minX || b.cx > maxX || b.cy < minY || b.cy > maxY) continue;
    if (isPointInRing(b.cx, b.cy, ring)) {
      inside.add(b.fid);
    }
  }
  return inside;
}

function pointToRingDistanceMeters(lon, lat, ring, mPerDegLon, mPerDegLat) {
  if (!ring || ring.length < 2) return Infinity;
  const px = lon * mPerDegLon;
  const py = lat * mPerDegLat;
  let minDist = Infinity;

  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const ax = a[0] * mPerDegLon;
    const ay = a[1] * mPerDegLat;
    const bx = b[0] * mPerDegLon;
    const by = b[1] * mPerDegLat;
    const abx = bx - ax;
    const aby = by - ay;
    const apx = px - ax;
    const apy = py - ay;
    const denom = abx * abx + aby * aby;
    const t =
      denom > 1e-12 ? Math.max(0, Math.min(1, (apx * abx + apy * aby) / denom)) : 0;
    const dist = Math.hypot(px - (ax + t * abx), py - (ay + t * aby));
    if (dist < minDist) minDist = dist;
  }
  return minDist;
}

export function distanceToBuildingMeters(lon, lat, geometry) {
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || !geometry?.coordinates) {
    return null;
  }
  const polygons =
    geometry.type === "Polygon"
      ? [geometry.coordinates]
      : geometry.type === "MultiPolygon"
        ? geometry.coordinates
        : null;
  if (!polygons?.length) return null;

  const mPerDegLat = 111132.92;
  const mPerDegLon = 111412.84 * Math.cos((lat * Math.PI) / 180);
  let minDist = Infinity;

  for (const poly of polygons) {
    const outerRing = poly?.[0];
    if (!outerRing?.length) continue;
    if (isPointInRing(lon, lat, outerRing)) {
      return 0;
    }
    const dist = pointToRingDistanceMeters(lon, lat, outerRing, mPerDegLon, mPerDegLat);
    if (dist < minDist) minDist = dist;
  }

  return Number.isFinite(minDist) ? minDist : null;
}
