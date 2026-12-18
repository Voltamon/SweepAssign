import { LAYER_IDS, SOURCE_IDS } from "../config/mapConfig.js";
import {
    createBuildingLayerSpecs,
    createFenceLayerSpecs,
    createFillColorExpression,
    createFillOpacityExpression,
    createOutlineColorExpression,
    createOutlineOpacityExpression,
    createRouteLayerSpecs,
    createTagLayerSpecs,
    createWorkerLocationLayerSpecs,
} from "./layerDefinitions.js";

const EMPTY_COLLECTION = { type: "FeatureCollection", features: [] };

export class MapController {
    constructor(map) {
        this.map = map;
        this.basemapLabelLayerIds = [];
    }

    initializeLayers(
        dataset,
        {
            colorMode = "block",
            activeBlock = "",
            restrictToWorker = false,
            visibleTags = null,
        } = {},
    ) {
        const layers = this.map.getStyle().layers || [];
        this.basemapLabelLayerIds = layers
            .filter((l) => l.type === "symbol")
            .map((l) => l.id);

        const anchorLayer =
            layers.find(
                (l) =>
                    l.id === "Special area of interest line/Parking lot" ||
                    l.id.startsWith("Road/"),
            ) || layers.find((l) => l.type === "symbol");
        const beforeId = anchorLayer ? anchorLayer.id : undefined;

        this.#ensureGeoJsonSource(
            SOURCE_IDS.buildings,
            dataset.buildingsGeojson,
            {
                promoteId: "_fid",
            },
        );
        this.#ensureGeoJsonSource(
            SOURCE_IDS.blockLabels,
            dataset.blockLabelGeojson,
        );
        this.#ensureGeoJsonSource(
            SOURCE_IDS.buildingTags,
            dataset.buildingTagGeojson,
        );
        this.#ensureGeoJsonSource(SOURCE_IDS.fence, EMPTY_COLLECTION);
        this.#ensureGeoJsonSource(SOURCE_IDS.routeRoad, EMPTY_COLLECTION);
        this.#ensureGeoJsonSource(SOURCE_IDS.routeSpurs, EMPTY_COLLECTION);
        this.#ensureGeoJsonSource(SOURCE_IDS.routeStops, EMPTY_COLLECTION);
        this.#ensureGeoJsonSource(SOURCE_IDS.workerLocation, EMPTY_COLLECTION);

        for (const spec of createBuildingLayerSpecs(
            colorMode,
            activeBlock,
            restrictToWorker,
        )) {
            this.#upsertLayer(spec, beforeId);
        }
        for (const spec of createRouteLayerSpecs()) {
            this.#upsertLayer(spec);
        }
        for (const spec of createTagLayerSpecs()) {
            this.#upsertLayer(spec);
        }
        for (const spec of createFenceLayerSpecs()) {
            this.#upsertLayer(spec);
        }
        for (const spec of createWorkerLocationLayerSpecs()) {
            this.#upsertLayer(spec);
        }

        this.setActiveBlock(activeBlock, colorMode, {
            restrictToWorker,
            visibleTags,
        });
    }

    #ensureGeoJsonSource(id, data, extra = {}) {
        if (!this.map.getSource(id)) {
            this.map.addSource(id, { type: "geojson", data, ...extra });
        }
    }

    #upsertLayer(spec, beforeId) {
        if (this.map.getLayer(spec.id)) {
            this.map.removeLayer(spec.id);
        }
        this.map.addLayer(spec, beforeId);
    }

    setActiveBlock(
        activeBlock,
        colorMode,
        { restrictToWorker = false, visibleTags = null } = {},
    ) {
        if (this.map.getLayer(LAYER_IDS.buildingsFill)) {
            this.map.setPaintProperty(
                LAYER_IDS.buildingsFill,
                "fill-color",
                createFillColorExpression(
                    colorMode,
                    activeBlock,
                    restrictToWorker,
                ),
            );
            this.map.setPaintProperty(
                LAYER_IDS.buildingsFill,
                "fill-opacity",
                createFillOpacityExpression(activeBlock, restrictToWorker),
            );
        }
        if (this.map.getLayer(LAYER_IDS.buildingsOutline)) {
            this.map.setPaintProperty(
                LAYER_IDS.buildingsOutline,
                "line-color",
                createOutlineColorExpression(restrictToWorker),
            );
            this.map.setPaintProperty(
                LAYER_IDS.buildingsOutline,
                "line-opacity",
                createOutlineOpacityExpression(activeBlock, restrictToWorker),
            );
        }

        if (this.map.getLayer(LAYER_IDS.blockLabels)) {
            this.map.setFilter(LAYER_IDS.blockLabels, [
                "==",
                ["get", "block"],
                restrictToWorker ? "__none__" : activeBlock || "",
            ]);
        }
        if (this.map.getLayer(LAYER_IDS.buildingTagLabels)) {
            const tagFilter = restrictToWorker
                ? [
                      "in",
                      ["get", "tag"],
                      [
                          "literal",
                          Array.isArray(visibleTags) ? visibleTags : [],
                      ],
                  ]
                : ["==", ["get", "block"], activeBlock || ""];
            this.map.setFilter(LAYER_IDS.buildingTagLabels, tagFilter);
        }
    }

    setBuildingState(fid, statePatch) {
        if (!fid || !this.map.getSource(SOURCE_IDS.buildings)) return;
        this.map.setFeatureState(
            { source: SOURCE_IDS.buildings, id: fid },
            statePatch,
        );
    }

    setFenceGeoJson(featureCollection) {
        const src = this.map.getSource(SOURCE_IDS.fence);
        if (src) src.setData(featureCollection);
    }

    setRouteData(route) {
        const roadSrc = this.map.getSource(SOURCE_IDS.routeRoad);
        const spursSrc = this.map.getSource(SOURCE_IDS.routeSpurs);
        const stopsSrc = this.map.getSource(SOURCE_IDS.routeStops);
        if (roadSrc) roadSrc.setData(route?.roadGeojson || EMPTY_COLLECTION);
        if (spursSrc) spursSrc.setData(route?.spursGeojson || EMPTY_COLLECTION);
        if (stopsSrc) stopsSrc.setData(route?.stopsGeojson || EMPTY_COLLECTION);
    }

    setWorkerLocation(position) {
        const src = this.map.getSource(SOURCE_IDS.workerLocation);
        if (!src) return;
        if (!position || !Number.isFinite(position.lon) || !Number.isFinite(position.lat)) {
            src.setData(EMPTY_COLLECTION);
            return;
        }
        src.setData({
            type: "FeatureCollection",
            features: [
                {
                    type: "Feature",
                    properties: {},
                    geometry: {
                        type: "Point",
                        coordinates: [position.lon, position.lat],
                    },
                },
            ],
        });
    }

    setBlocksVisibility(visible) {
        const vis = visible ? "visible" : "none";
        for (const id of [LAYER_IDS.blockLabels, LAYER_IDS.buildingTagLabels]) {
            if (this.map.getLayer(id)) {
                this.map.setLayoutProperty(id, "visibility", vis);
            }
        }
    }

    setBasemapLabelsVisibility(visible) {
        const vis = visible ? "visible" : "none";
        for (const id of this.basemapLabelLayerIds) {
            if (this.map.getLayer(id)) {
                this.map.setLayoutProperty(id, "visibility", vis);
            }
        }
    }

    setDrawingMode(drawing) {
        const canvas = this.map.getCanvas();
        canvas.classList.toggle("map-drawing-cursor", drawing);
        if (drawing) {
            canvas.style.cursor = "";
            this.map.doubleClickZoom.disable();
        } else {
            this.map.doubleClickZoom.enable();
        }
    }

    queryBuildingAtPoint(point, activeBlock = null, restrictToWorker = false) {
        if (!this.map.getLayer(LAYER_IDS.buildingsFill)) return null;
        const features = this.map.queryRenderedFeatures(point, {
            layers: [LAYER_IDS.buildingsFill],
        });
        const hit = features.find((f) => {
            if (activeBlock && f.properties?.block !== activeBlock)
                return false;
            if (restrictToWorker) {
                const fid = f.id ?? f.properties?._fid;
                if (!fid) return false;
                const st = this.map.getFeatureState({
                    source: SOURCE_IDS.buildings,
                    id: fid,
                });
                return Boolean(st?.workerFocus);
            }
            return true;
        });
        return hit ? (hit.id ?? hit.properties?._fid ?? null) : null;
    }

    fitBounds(bounds, options = {}) {
        if (!bounds) return;
        this.map.fitBounds(bounds, {
            padding: 60,
            duration: 600,
            maxZoom: 18,
            ...options,
        });
    }
}
