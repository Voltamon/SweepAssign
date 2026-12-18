export const MAP_ASSETS = {
  styleUrl: "/data/basemap/style.json",
  blocksUrl: "/data/blocks.geojson",
};

export const MAP_VIEW_DEFAULTS = {
  zoom: 15.8,
  minZoom: 12,
  maxZoom: 20,
  workerMaxZoom: 19.4,
  maxBounds: [
    [88.330, 22.490],
    [88.460, 22.600],
  ],
};

export const BUILDING_STYLE = {
  defaultFillColor: "#928374",
  fillOpacity: 0.6,
  outlineColor: "#504945",
  selectedFillColor: "#fabd2f",
  hoverFillColor: "#fbf1c7",
  inFenceFillColor: "#8ec07c",
  selectedOutlineColor: "#fe8019",
  hoverOutlineColor: "#fbf1c7",
  inFenceOutlineColor: "#b8bb26",
  unassignedColor: "#7c6f64",
};

export const WORKER_VIEW_COLOR = "#8ec07c";
export const WORKER_VIEW_ROUTE_COLOR = "#83a598";

export const STATUS_COLORS = {
  assigned: "#83a598",
  in_progress: "#fabd2f",
  completed: "#b8bb26",
  unassigned: "#7c6f64",
};

export const VALID_STATUSES = [
  { value: "assigned", label: "Assigned" },
  { value: "in_progress", label: "In Progress" },
  { value: "completed", label: "Completed" },
];

export const STATUS_LABELS = {
  assigned: "Assigned",
  in_progress: "In Progress",
  completed: "Done",
};

export const VALID_WASTE_TYPES = [
  { value: "dry", label: "Dry", color: "#fabd2f" },
  { value: "wet", label: "Wet", color: "#83a598" },
  { value: "both", label: "Both", color: "#b8bb26" },
  { value: "none", label: "None", color: "#a89984" },
];

export const WASTE_TYPE_LABELS = {
  dry: "Dry",
  wet: "Wet",
  both: "Both",
  none: "None",
};

export const BLOCK_COLORS = {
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
};

export const BOROUGHS = [
  {
    id: "borough-1",
    label: "Borough 1",
    wards: ["ward-1", "ward-2", "ward-3", "ward-4", "ward-5"],
  },
];

export const WARDS = [
  { id: "ward-1", label: "Ward 1", blocks: ["CA", "BK", "GM", "FR"] },
  { id: "ward-2", label: "Ward 2", blocks: ["DN", "HP", "RT"] },
  { id: "ward-3", label: "Ward 3", blocks: ["LM", "WK", "SM"] },
  { id: "ward-4", label: "Ward 4", blocks: ["JL", "KR", "NP", "PR"] },
  { id: "ward-5", label: "Ward 5", blocks: ["TP", "VL", "SV"] },
];

export function getWardForBlock(blockCode) {
  return WARDS.find((w) => w.blocks.includes(blockCode)) || WARDS[0];
}

export const SOURCE_IDS = {
  buildings: "osm-buildings",
  blockLabels: "street-block-labels",
  buildingTags: "building-tag-labels",
  fence: "fence-draw",
  routeRoad: "worker-route-road",
  routeSpurs: "worker-route-spurs",
  routeStops: "worker-route-stops",
  workerLocation: "worker-live-location",
};

export const LAYER_IDS = {
  buildingsFill: "buildings-fill",
  buildingsOutline: "buildings-outline",
  blockLabels: "blocks-labels",
  buildingTagLabels: "building-tag-labels",
  routeSpursLine: "route-spurs-line",
  routeRoadCasing: "route-road-casing",
  routeRoadLine: "route-road-line",
  routeStopsCircle: "route-stops-circle",
  routeStopsLabel: "route-stops-label",
  workerLocationHalo: "worker-location-halo",
  workerLocationDot: "worker-location-dot",
  fenceFill: "fence-fill",
  fenceLine: "fence-line",
  fencePreview: "fence-preview-line",
  fenceVertices: "fence-vertices",
};
