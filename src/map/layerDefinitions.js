import {
  BLOCK_COLORS,
  BUILDING_STYLE,
  LAYER_IDS,
  SOURCE_IDS,
  STATUS_COLORS,
  WORKER_VIEW_COLOR,
} from "../config/mapConfig.js";

const INACTIVE_BLOCK_FILL = "#504945";
const INACTIVE_BLOCK_OPACITY = 0.14;
const WORKER_DIM_OPACITY = 0.12;
const WORKER_OWN_OPACITY = 0.72;

function buildBlockFillExpression() {
  return [
    "match",
    ["get", "block"],
    ...Object.entries(BLOCK_COLORS).flat(),
    BUILDING_STYLE.defaultFillColor,
  ];
}

function buildWorkerFillExpression() {
  return ["to-color", ["feature-state", "workerColor"], BUILDING_STYLE.unassignedColor];
}

function buildStatusFillExpression() {
  return [
    "match",
    ["coalesce", ["feature-state", "assignmentStatus"], "unassigned"],
    "assigned",
    STATUS_COLORS.assigned,
    "in_progress",
    STATUS_COLORS.in_progress,
    "completed",
    STATUS_COLORS.completed,
    STATUS_COLORS.unassigned,
  ];
}

const COLOR_STRATEGIES = {
  block: buildBlockFillExpression,
  worker: buildWorkerFillExpression,
  status: buildStatusFillExpression,
};

export function createFillColorExpression(
  colorMode = "block",
  activeBlock = "",
  restrictToWorker = false
) {
  const strategy = COLOR_STRATEGIES[colorMode] || COLOR_STRATEGIES.block;
  if (restrictToWorker) {
    return [
      "case",
      ["!=", ["boolean", ["feature-state", "workerFocus"], false], true],
      INACTIVE_BLOCK_FILL,
      ["boolean", ["feature-state", "selected"], false],
      BUILDING_STYLE.selectedFillColor,
      ["boolean", ["feature-state", "hover"], false],
      BUILDING_STYLE.hoverFillColor,
      WORKER_VIEW_COLOR,
    ];
  }

  return [
    "case",
    ["!=", ["get", "block"], activeBlock],
    INACTIVE_BLOCK_FILL,
    ["boolean", ["feature-state", "selected"], false],
    BUILDING_STYLE.selectedFillColor,
    ["boolean", ["feature-state", "hover"], false],
    BUILDING_STYLE.hoverFillColor,
    ["boolean", ["feature-state", "inFence"], false],
    BUILDING_STYLE.inFenceFillColor,
    strategy(),
  ];
}

export function createFillOpacityExpression(activeBlock = "", restrictToWorker = false) {
  if (restrictToWorker) {
    return [
      "case",
      ["boolean", ["feature-state", "workerFocus"], false],
      WORKER_OWN_OPACITY,
      WORKER_DIM_OPACITY,
    ];
  }

  return [
    "case",
    ["==", ["get", "block"], activeBlock],
    BUILDING_STYLE.fillOpacity,
    INACTIVE_BLOCK_OPACITY,
  ];
}

export function createOutlineColorExpression(restrictToWorker = false) {
  return [
    "case",
    ["boolean", ["feature-state", "selected"], false],
    BUILDING_STYLE.selectedOutlineColor,
    ["boolean", ["feature-state", "hover"], false],
    BUILDING_STYLE.hoverOutlineColor,
    ["boolean", ["feature-state", "inFence"], false],
    BUILDING_STYLE.inFenceOutlineColor,
    ["boolean", ["feature-state", "workerFocus"], false],
    restrictToWorker
      ? WORKER_VIEW_COLOR
      : ["to-color", ["feature-state", "workerColor"], "#ebdbb2"],
    BUILDING_STYLE.outlineColor,
  ];
}

export function createOutlineOpacityExpression(activeBlock = "", restrictToWorker = false) {
  if (restrictToWorker) {
    return [
      "case",
      ["boolean", ["feature-state", "selected"], false],
      1,
      ["boolean", ["feature-state", "hover"], false],
      1,
      ["boolean", ["feature-state", "workerFocus"], false],
      0.95,
      0,
    ];
  }

  return [
    "interpolate",
    ["linear"],
    ["zoom"],
    12,
    [
      "case",
      ["!=", ["get", "block"], activeBlock],
      0,
      ["boolean", ["feature-state", "selected"], false],
      1,
      ["boolean", ["feature-state", "hover"], false],
      1,
      ["boolean", ["feature-state", "workerFocus"], false],
      1,
      ["boolean", ["feature-state", "inFence"], false],
      0.95,
      0,
    ],
    13.5,
    [
      "case",
      ["!=", ["get", "block"], activeBlock],
      0,
      ["boolean", ["feature-state", "selected"], false],
      1,
      ["boolean", ["feature-state", "hover"], false],
      1,
      ["boolean", ["feature-state", "workerFocus"], false],
      1,
      ["boolean", ["feature-state", "inFence"], false],
      1,
      0.65,
    ],
  ];
}

export function createBuildingLayerSpecs(
  colorMode = "block",
  activeBlock = "",
  restrictToWorker = false
) {
  return [
    {
      id: LAYER_IDS.buildingsFill,
      type: "fill",
      source: SOURCE_IDS.buildings,
      paint: {
        "fill-color": createFillColorExpression(colorMode, activeBlock, restrictToWorker),
        "fill-opacity": createFillOpacityExpression(activeBlock, restrictToWorker),
      },
    },
    {
      id: LAYER_IDS.buildingsOutline,
      type: "line",
      source: SOURCE_IDS.buildings,
      paint: {
        "line-color": createOutlineColorExpression(restrictToWorker),
        "line-width": [
          "interpolate",
          ["linear"],
          ["zoom"],
          13.5,
          [
            "case",
            ["boolean", ["feature-state", "selected"], false],
            3,
            ["boolean", ["feature-state", "hover"], false],
            2.2,
            ["boolean", ["feature-state", "workerFocus"], false],
            2,
            ["boolean", ["feature-state", "inFence"], false],
            1.4,
            0.35,
          ],
          17,
          [
            "case",
            ["boolean", ["feature-state", "selected"], false],
            3,
            ["boolean", ["feature-state", "hover"], false],
            2.2,
            ["boolean", ["feature-state", "workerFocus"], false],
            2.4,
            ["boolean", ["feature-state", "inFence"], false],
            1.8,
            1.1,
          ],
        ],
        "line-opacity": createOutlineOpacityExpression(activeBlock, restrictToWorker),
      },
    },
  ];
}

export function createRouteLayerSpecs() {
  return [
    {
      id: LAYER_IDS.routeSpursLine,
      type: "line",
      source: SOURCE_IDS.routeSpurs,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ["coalesce", ["get", "color"], "#fabd2f"],
        "line-width": 1.8,
        "line-dasharray": [2, 2],
        "line-opacity": ["case", ["==", ["get", "isFocused"], true], 0.95, 0.72],
      },
    },
    {
      id: LAYER_IDS.routeRoadCasing,
      type: "line",
      source: SOURCE_IDS.routeRoad,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#1d2021",
        "line-offset": ["coalesce", ["get", "lineOffset"], 0],
        "line-width": ["case", ["==", ["get", "isFocused"], true], 6.5, 5],
        "line-opacity": 0.85,
      },
    },
    {
      id: LAYER_IDS.routeRoadLine,
      type: "line",
      source: SOURCE_IDS.routeRoad,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ["coalesce", ["get", "color"], "#fabd2f"],
        "line-offset": ["coalesce", ["get", "lineOffset"], 0],
        "line-width": ["case", ["==", ["get", "isFocused"], true], 4, 2.8],
        "line-opacity": ["case", ["==", ["get", "isFocused"], true], 0.98, 0.86],
      },
    },
    {
      id: LAYER_IDS.routeStopsCircle,
      type: "circle",
      source: SOURCE_IDS.routeStops,
      paint: {
        "circle-radius": [
          "interpolate",
          ["linear"],
          ["zoom"],
          14,
          ["case", ["==", ["get", "isFocused"], true], 7, 5.5],
          17,
          ["case", ["==", ["get", "isFocused"], true], 10, 7.5],
        ],
        "circle-color": ["coalesce", ["get", "color"], "#fabd2f"],
        "circle-stroke-color": "#1d2021",
        "circle-stroke-width": 2,
      },
    },
    {
      id: LAYER_IDS.routeStopsLabel,
      type: "symbol",
      source: SOURCE_IDS.routeStops,
      layout: {
        "text-field": ["to-string", ["get", "stopNumber"]],
        "text-font": ["Ubuntu Bold"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 14, 9, 17, 11.5],
        "text-allow-overlap": true,
        "text-ignore-placement": true,
      },
      paint: {
        "text-color": "#1d2021",
      },
    },
  ];
}

export function createTagLayerSpecs() {
  return [
    {
      id: LAYER_IDS.blockLabels,
      type: "symbol",
      source: SOURCE_IDS.blockLabels,
      maxzoom: 17.5,
      layout: {
        "text-field": ["get", "label"],
        "text-font": ["Ubuntu Bold"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 12, 12, 16, 15],
        "text-allow-overlap": true,
      },
      paint: {
        "text-color": "#fabd2f",
        "text-halo-color": "#1d2021",
        "text-halo-width": 1.6,
      },
    },
    {
      id: LAYER_IDS.buildingTagLabels,
      type: "symbol",
      source: SOURCE_IDS.buildingTags,
      minzoom: 16.5,
      layout: {
        "text-field": ["get", "tag"],
        "text-font": ["Ubuntu Regular"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 16.5, 13, 18.5, 15.5, 20, 17],
        "text-padding": 3,
      },
      paint: {
        "text-color": "#ebdbb2",
        "text-halo-color": "#1d2021",
        "text-halo-width": 1.5,
      },
    },
  ];
}

export function createFenceLayerSpecs() {
  return [
    {
      id: LAYER_IDS.fenceFill,
      type: "fill",
      source: SOURCE_IDS.fence,
      filter: ["==", ["geometry-type"], "Polygon"],
      paint: {
        "fill-color": "#8ec07c",
        "fill-opacity": 0.14,
      },
    },
    {
      id: LAYER_IDS.fenceLine,
      type: "line",
      source: SOURCE_IDS.fence,
      filter: ["==", ["get", "kind"], "edge"],
      paint: {
        "line-color": "#8ec07c",
        "line-width": 2.4,
      },
    },
    {
      id: LAYER_IDS.fencePreview,
      type: "line",
      source: SOURCE_IDS.fence,
      filter: ["==", ["get", "kind"], "preview"],
      paint: {
        "line-color": "#b8bb26",
        "line-width": 1.8,
        "line-dasharray": [3, 2],
      },
    },
    {
      id: LAYER_IDS.fenceVertices,
      type: "circle",
      source: SOURCE_IDS.fence,
      filter: ["==", ["geometry-type"], "Point"],
      paint: {
        "circle-radius": ["case", ["==", ["get", "isFirst"], true], 7, 5],
        "circle-color": ["case", ["==", ["get", "isFirst"], true], "#fe8019", "#8ec07c"],
        "circle-stroke-color": "#1d2021",
        "circle-stroke-width": 2,
      },
    },
  ];
}

export function createWorkerLocationLayerSpecs() {
  return [
    {
      id: LAYER_IDS.workerLocationHalo,
      type: "circle",
      source: SOURCE_IDS.workerLocation,
      paint: {
        "circle-radius": 15,
        "circle-color": "#38bdf8",
        "circle-opacity": 0.24,
        "circle-stroke-color": "#38bdf8",
        "circle-stroke-opacity": 0.55,
        "circle-stroke-width": 1.2,
      },
    },
    {
      id: LAYER_IDS.workerLocationDot,
      type: "circle",
      source: SOURCE_IDS.workerLocation,
      paint: {
        "circle-radius": 6.5,
        "circle-color": "#38bdf8",
        "circle-stroke-color": "#fbf1c7",
        "circle-stroke-width": 2.2,
      },
    },
  ];
}
