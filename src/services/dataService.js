import { MAP_ASSETS } from "../config/mapConfig.js";
import { computeGeometryBBox, getOuterRingCentroid } from "../utils/geometry.js";

export function toAbsoluteUrl(url) {
  return typeof url === "string" && url.startsWith("/")
    ? `${window.location.origin}${url}`
    : url;
}

async function fetchJson(url) {
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`Failed to fetch ${url} (HTTP ${resp.status})`);
  }
  return resp.json();
}

export async function loadLocalBasemapStyle() {
  const style = await fetchJson(MAP_ASSETS.styleUrl);

  if (style.sprite) {
    style.sprite = toAbsoluteUrl(style.sprite);
  }
  if (style.glyphs) {
    style.glyphs = toAbsoluteUrl(style.glyphs);
  }
  for (const src of Object.values(style.sources || {})) {
    if (Array.isArray(src.tiles)) {
      src.tiles = src.tiles.map(toAbsoluteUrl);
    }
    if (src.url) {
      src.url = toAbsoluteUrl(src.url);
    }
  }

  return style;
}

export function prepareDataset(buildingsGeojson, blocksGeojson) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const centroids = [];
  const tagFeatures = [];
  const fidByTag = new Map();

  const features = buildingsGeojson.features || [];
  for (let i = 0; i < features.length; i++) {
    const feat = features[i];
    const props = feat.properties || (feat.properties = {});
    const fid = i + 1;
    feat.id = fid;
    props._fid = fid;
    if (props.tag) {
      fidByTag.set(props.tag, fid);
    }

    const center = getOuterRingCentroid(feat.geometry);
    if (center) {
      centroids.push({ fid, block: props.block, cx: center[0], cy: center[1] });
      if (props.tag) {
        tagFeatures.push({
          type: "Feature",
          properties: { tag: props.tag, block: props.block },
          geometry: { type: "Point", coordinates: center },
        });
      }
    }

    const bbox = computeGeometryBBox(feat.geometry);
    if (bbox[0] < minX) minX = bbox[0];
    if (bbox[1] < minY) minY = bbox[1];
    if (bbox[2] > maxX) maxX = bbox[2];
    if (bbox[3] > maxY) maxY = bbox[3];
  }

  const blockFeatures = blocksGeojson.features || [];
  const blockLabelGeojson = {
    type: "FeatureCollection",
    features: blockFeatures.map((bf) => ({
      type: "Feature",
      properties: bf.properties,
      geometry: {
        type: "Point",
        coordinates: [bf.properties.center_lon, bf.properties.center_lat],
      },
    })),
  };

  return {
    buildingsGeojson,
    blocksGeojson,
    blockLabelGeojson,
    buildingTagGeojson: { type: "FeatureCollection", features: tagFeatures },
    centroids,
    fidByTag,
    bounds: [
      [minX, minY],
      [maxX, maxY],
    ],
    defaultCenter: [(minX + maxX) / 2, (minY + maxY) / 2],
  };
}

export async function loadAllMapData() {
  const [style, blocksGeojson] = await Promise.all([
    loadLocalBasemapStyle(),
    fetchJson(MAP_ASSETS.blocksUrl),
  ]);

  const blockUrls = (blocksGeojson.features || []).map(
    (bf) => bf.properties?.file || `/data/blocks/${bf.properties?.block}.geojson`
  );
  const blockCollections = await Promise.all(blockUrls.map(fetchJson));
  const mergedBuildingsGeojson = {
    type: "FeatureCollection",
    features: blockCollections.flatMap((fc) => fc.features || []),
  };

  return {
    style,
    dataset: prepareDataset(mergedBuildingsGeojson, blocksGeojson),
  };
}
