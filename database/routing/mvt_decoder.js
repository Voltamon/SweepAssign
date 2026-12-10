import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

export const ROAD_LAYER_NAMES = new Set(["Road", "Road tunnel", "Trail or path"]);

function decodeVarint(buf, startPos) {
  let val = 0n;
  let shift = 0n;
  let pos = startPos;
  while (pos < buf.length) {
    const b = buf[pos++];
    val |= BigInt(b & 0x7f) << shift;
    if ((b & 0x80) === 0) {
      return [Number(val), pos];
    }
    shift += 7n;
  }
  throw new Error("Truncated varint in MVT buffer");
}

function iterFields(buf) {
  const fields = [];
  let pos = 0;
  const n = buf.length;
  while (pos < n) {
    let key;
    [key, pos] = decodeVarint(buf, pos);
    const fieldNum = Math.floor(key / 8);
    const wireType = key & 7;
    if (wireType === 0) {
      let val;
      [val, pos] = decodeVarint(buf, pos);
      fields.push([fieldNum, wireType, val]);
    } else if (wireType === 1) {
      pos += 8;
      fields.push([fieldNum, wireType, Buffer.alloc(0)]);
    } else if (wireType === 2) {
      let length;
      [length, pos] = decodeVarint(buf, pos);
      const valBytes = buf.subarray(pos, pos + length);
      pos += length;
      fields.push([fieldNum, wireType, valBytes]);
    } else if (wireType === 5) {
      pos += 4;
      fields.push([fieldNum, wireType, Buffer.alloc(0)]);
    } else {
      throw new Error(`Unsupported protobuf wire type: ${wireType}`);
    }
  }
  return fields;
}

function zigzag(n) {
  const u = n >>> 0;
  return (u >>> 1) ^ -(u & 1);
}

function decodeMvtLinestrings(geomBytes) {
  const ints = [];
  let pos = 0;
  const n = geomBytes.length;
  while (pos < n) {
    let val;
    [val, pos] = decodeVarint(geomBytes, pos);
    ints.push(val);
  }

  const lines = [];
  let cx = 0;
  let cy = 0;
  let idx = 0;
  const total = ints.length;
  while (idx < total) {
    const cmdInt = ints[idx++];
    const cmd = cmdInt & 7;
    const count = cmdInt >>> 3;
    if (cmd === 1) {
      for (let i = 0; i < count; i++) {
        cx += zigzag(ints[idx]);
        cy += zigzag(ints[idx + 1]);
        idx += 2;
        lines.push([[cx, cy]]);
      }
    } else if (cmd === 2) {
      for (let i = 0; i < count; i++) {
        cx += zigzag(ints[idx]);
        cy += zigzag(ints[idx + 1]);
        idx += 2;
        if (lines.length) {
          lines[lines.length - 1].push([cx, cy]);
        }
      }
    } else if (cmd === 7) {
      if (lines.length && lines[lines.length - 1].length >= 2) {
        const ring = lines[lines.length - 1];
        ring.push(ring[0]);
      }
    }
  }
  return lines;
}

export function tilePixelToLonLat(z, x, y, tx, ty, extent) {
  const n = 2 ** z;
  const lon = ((x + tx / extent) / n) * 360.0 - 180.0;
  const latRad = Math.atan(Math.sinh(Math.PI * (1.0 - 2.0 * ((y + ty / extent) / n))));
  const lat = (latRad * 180.0) / Math.PI;
  return [lon, lat];
}

function collectPbfFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectPbfFiles(full, out);
    } else if (entry.isFile() && entry.name.endsWith(".pbf")) {
      out.push(full);
    }
  }
  return out;
}

export function extractRoadLinestrings(tilesZDir, zoom = 17) {
  const dirStr = String(tilesZDir);
  if (!fs.existsSync(dirStr)) {
    return [];
  }

  const pbfPaths = collectPbfFiles(dirStr).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const polylines = [];

  for (const pbfPath of pbfPaths) {
    const parentName = path.basename(path.dirname(pbfPath));
    const stem = path.basename(pbfPath, ".pbf");
    if (!/^-?\d+$/.test(parentName) || !/^-?\d+$/.test(stem)) {
      continue;
    }
    const tileY = Number.parseInt(parentName, 10);
    const tileX = Number.parseInt(stem, 10);

    let raw = fs.readFileSync(pbfPath);
    if (raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b) {
      raw = zlib.gunzipSync(raw);
    }

    for (const [fieldNum, , layerBytes] of iterFields(raw)) {
      if (fieldNum !== 3 || !Buffer.isBuffer(layerBytes)) continue;

      let layerName = "";
      let extent = 4096;
      const rawFeatures = [];
      for (const [lf, , lv] of iterFields(layerBytes)) {
        if (lf === 1 && Buffer.isBuffer(lv)) {
          layerName = lv.toString("utf8");
        } else if (lf === 5 && typeof lv === "number") {
          extent = lv;
        } else if (lf === 2 && Buffer.isBuffer(lv)) {
          rawFeatures.push(lv);
        }
      }

      if (!ROAD_LAYER_NAMES.has(layerName)) continue;

      for (const featBytes of rawFeatures) {
        let geomType = 0;
        let geomBytes = null;
        for (const [ff, , fv] of iterFields(featBytes)) {
          if (ff === 3 && typeof fv === "number") {
            geomType = fv;
          } else if (ff === 4 && Buffer.isBuffer(fv)) {
            geomBytes = fv;
          }
        }

        if (geomType !== 2 || !geomBytes || !geomBytes.length) continue;

        for (const line of decodeMvtLinestrings(geomBytes)) {
          if (line.length >= 2) {
            polylines.push(
              line.map(([tx, ty]) =>
                tilePixelToLonLat(zoom, tileX, tileY, tx, ty, extent)
              )
            );
          }
        }
      }
    }
  }

  return polylines;
}
