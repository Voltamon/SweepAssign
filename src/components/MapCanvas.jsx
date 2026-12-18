import maplibregl from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { MAP_VIEW_DEFAULTS } from "../config/mapConfig.js";
import { MapController } from "../map/MapController.js";
import { toAbsoluteUrl } from "../services/dataService.js";

export function MapCanvas({
  style,
  dataset,
  activeBlock,
  colorMode,
  showBlocks,
  showLabels,
  selectedFid,
  assignmentsByTag,
  focusedWorkerId,
  restrictToWorker = false,
  visibleWorkerTags = null,
  routeData = null,
  workerLocation = null,
  polygonPoints,
  isDrawingPolygon,
  polygonOverlayGeojson,
  selectedHouseFids,
  onSelectBuilding,
  onToggleHouseSelection,
  onAddPolygonPoint,
  onFinishPolygon,
  onUpdatePolygonCursor,
  onControllerReady,
}) {
  const containerRef = useRef(null);
  const controllerRef = useRef(null);
  const [mapReady, setMapReady] = useState(false);

  const prevSelectedRef = useRef(null);
  const prevHoveredRef = useRef(null);
  const prevSelectedHousesRef = useRef(new Set());
  const prevAssignedRef = useRef(new Map());

  const latestRef = useRef({
    activeBlock,
    colorMode,
    restrictToWorker,
    visibleWorkerTags,
    polygonPoints,
    isDrawingPolygon,
    onSelectBuilding,
    onToggleHouseSelection,
    onAddPolygonPoint,
    onFinishPolygon,
    onUpdatePolygonCursor,
  });
  latestRef.current = {
    activeBlock,
    colorMode,
    restrictToWorker,
    visibleWorkerTags,
    polygonPoints,
    isDrawingPolygon,
    onSelectBuilding,
    onToggleHouseSelection,
    onAddPolygonPoint,
    onFinishPolygon,
    onUpdatePolygonCursor,
  };

  useEffect(() => {
    if (!containerRef.current || !style || !dataset) return undefined;

    const initialBlockFeat = dataset.blocksGeojson?.features?.find(
      (b) => b.properties?.block === latestRef.current.activeBlock
    );
    const initialCenter = initialBlockFeat?.properties?.center_lon
      ? [initialBlockFeat.properties.center_lon, initialBlockFeat.properties.center_lat]
      : dataset.defaultCenter;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style,
      center: initialCenter,
      zoom: MAP_VIEW_DEFAULTS.zoom,
      maxBounds: MAP_VIEW_DEFAULTS.maxBounds,
      minZoom: MAP_VIEW_DEFAULTS.minZoom,
      maxZoom: latestRef.current.restrictToWorker
        ? MAP_VIEW_DEFAULTS.workerMaxZoom
        : MAP_VIEW_DEFAULTS.maxZoom,
      antialias: true,
      attributionControl: false,
      transformRequest: (url) => ({ url: toAbsoluteUrl(url) }),
    });

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), "top-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
    map.boxZoom.disable();

    const controller = new MapController(map);
    controllerRef.current = controller;
    onControllerReady(controller);

    let hoverRafId = 0;
    let fenceRafId = 0;
    let pendingPoint = null;
    let pendingLngLat = null;

    const handleHoverFrame = () => {
      hoverRafId = 0;
      const { isDrawingPolygon: drawing } = latestRef.current;
      if (drawing || !pendingPoint || map.isMoving() || map.isZooming()) return;

      const nextHover = controller.queryBuildingAtPoint(
        pendingPoint,
        latestRef.current.activeBlock,
        latestRef.current.restrictToWorker
      );
      map.getCanvas().style.cursor = nextHover ? "pointer" : "";

      if (nextHover !== prevHoveredRef.current) {
        if (prevHoveredRef.current) {
          controller.setBuildingState(prevHoveredRef.current, { hover: false });
        }
        prevHoveredRef.current = nextHover;
        if (nextHover) {
          controller.setBuildingState(nextHover, { hover: true });
        }
      }
    };

    const handleFenceFrame = () => {
      fenceRafId = 0;
      if (!latestRef.current.isDrawingPolygon || !pendingLngLat) return;
      latestRef.current.onUpdatePolygonCursor(pendingLngLat);
    };

    const onMouseMove = (e) => {
      if (latestRef.current.isDrawingPolygon) {
        pendingLngLat = e.lngLat;
        if (!fenceRafId) {
          fenceRafId = requestAnimationFrame(handleFenceFrame);
        }
        return;
      }
      pendingPoint = e.point;
      if (!hoverRafId) {
        hoverRafId = requestAnimationFrame(handleHoverFrame);
      }
    };

    const onMouseLeave = () => {
      pendingPoint = null;
      if (hoverRafId) {
        cancelAnimationFrame(hoverRafId);
        hoverRafId = 0;
      }
      if (prevHoveredRef.current) {
        controller.setBuildingState(prevHoveredRef.current, { hover: false });
        prevHoveredRef.current = null;
      }
      map.getCanvas().style.cursor = "";
    };

    const onClick = (e) => {
      const {
        activeBlock: currBlock,
        restrictToWorker: currRestrict,
        polygonPoints: pts,
        isDrawingPolygon: drawing,
        onAddPolygonPoint: addPt,
        onToggleHouseSelection: toggleHouse,
        onSelectBuilding: selectBld,
      } = latestRef.current;
      const orig = e.originalEvent;

      if (!currRestrict && orig?.ctrlKey && !orig?.shiftKey) {
        orig.preventDefault?.();
        if (orig.detail > 1) return;
        if (pts.length > 0) {
          const lastPx = map.project(pts[pts.length - 1]);
          if (Math.hypot(e.point.x - lastPx.x, e.point.y - lastPx.y) < 3) {
            return;
          }
        }
        addPt(e.lngLat);
        return;
      }

      if (!currRestrict && orig?.shiftKey && !drawing) {
        orig.preventDefault?.();
        const fid = controller.queryBuildingAtPoint(e.point, currBlock);
        if (fid) toggleHouse(fid);
        return;
      }

      if (drawing) return;

      selectBld(controller.queryBuildingAtPoint(e.point, currBlock, currRestrict));
    };

    const onDblClick = (e) => {
      const { isDrawingPolygon: drawing, onFinishPolygon: finish } = latestRef.current;
      if (!drawing) return;
      e.preventDefault();
      finish();
    };

    const canvas = map.getCanvas();
    const resizeObserver = new ResizeObserver(() => {
      map.resize();
    });
    resizeObserver.observe(containerRef.current);

    map.on("load", () => {
      controller.initializeLayers(dataset, {
        colorMode: latestRef.current.colorMode,
        activeBlock: latestRef.current.activeBlock,
        restrictToWorker: latestRef.current.restrictToWorker,
        visibleTags: latestRef.current.visibleWorkerTags,
      });
      setMapReady(true);
    });
    map.on("mousemove", onMouseMove);
    map.on("click", onClick);
    map.on("dblclick", onDblClick);
    map.on("error", (err) => console.warn("MapLibre error:", err?.error || err));
    canvas.addEventListener("mouseleave", onMouseLeave);

    return () => {
      resizeObserver.disconnect();
      if (hoverRafId) cancelAnimationFrame(hoverRafId);
      if (fenceRafId) cancelAnimationFrame(fenceRafId);
      canvas.removeEventListener("mouseleave", onMouseLeave);
      onControllerReady(null);
      controllerRef.current = null;
      prevAssignedRef.current = new Map();
      prevSelectedHousesRef.current = new Set();
      setMapReady(false);
      map.remove();
    };
  }, [style, dataset, onControllerReady]);

  useEffect(() => {
    if (!mapReady || !controllerRef.current) return;
    controllerRef.current.map.setMaxZoom(
      restrictToWorker ? MAP_VIEW_DEFAULTS.workerMaxZoom : MAP_VIEW_DEFAULTS.maxZoom
    );
    controllerRef.current.setActiveBlock(activeBlock, colorMode, {
      restrictToWorker,
      visibleTags: visibleWorkerTags,
    });
    if (prevHoveredRef.current) {
      controllerRef.current.setBuildingState(prevHoveredRef.current, { hover: false });
      prevHoveredRef.current = null;
      controllerRef.current.map.getCanvas().style.cursor = "";
    }
  }, [mapReady, activeBlock, colorMode, restrictToWorker, visibleWorkerTags]);

  useEffect(() => {
    if (!mapReady || !controllerRef.current) return;
    controllerRef.current.setRouteData(routeData);
  }, [mapReady, routeData]);

  useEffect(() => {
    if (!mapReady || !controllerRef.current) return;
    controllerRef.current.setWorkerLocation(workerLocation);
  }, [mapReady, workerLocation]);

  useEffect(() => {
    if (!mapReady || !controllerRef.current) return;
    controllerRef.current.setBlocksVisibility(showBlocks);
  }, [mapReady, showBlocks]);

  useEffect(() => {
    if (!mapReady || !controllerRef.current) return;
    controllerRef.current.setBasemapLabelsVisibility(showLabels);
  }, [mapReady, showLabels]);

  useEffect(() => {
    if (!mapReady || !controllerRef.current) return;
    if (prevSelectedRef.current && prevSelectedRef.current !== selectedFid) {
      controllerRef.current.setBuildingState(prevSelectedRef.current, { selected: false });
    }
    prevSelectedRef.current = selectedFid;
    if (selectedFid) {
      controllerRef.current.setBuildingState(selectedFid, { selected: true });
    }
  }, [mapReady, selectedFid]);

  useEffect(() => {
    if (!mapReady || !controllerRef.current || !dataset?.fidByTag) return;
    const controller = controllerRef.current;
    const nextMap = new Map();

    for (const [tag, a] of assignmentsByTag.entries()) {
      const fid = dataset.fidByTag.get(tag);
      if (!fid) continue;
      nextMap.set(fid, {
        workerColor: a.worker_color,
        assignmentStatus: a.status,
        workerFocus: focusedWorkerId !== null && a.worker_id === focusedWorkerId,
      });
    }

    for (const fid of prevAssignedRef.current.keys()) {
      if (!nextMap.has(fid)) {
        controller.setBuildingState(fid, {
          workerColor: null,
          assignmentStatus: null,
          workerFocus: false,
        });
      }
    }

    for (const [fid, nextVal] of nextMap.entries()) {
      const prevVal = prevAssignedRef.current.get(fid);
      if (
        !prevVal ||
        prevVal.workerColor !== nextVal.workerColor ||
        prevVal.assignmentStatus !== nextVal.assignmentStatus ||
        prevVal.workerFocus !== nextVal.workerFocus
      ) {
        controller.setBuildingState(fid, nextVal);
      }
    }

    prevAssignedRef.current = nextMap;
  }, [mapReady, dataset, assignmentsByTag, focusedWorkerId]);

  useEffect(() => {
    if (!mapReady || !controllerRef.current) return;
    const controller = controllerRef.current;
    controller.setDrawingMode(isDrawingPolygon);
    if (isDrawingPolygon && prevHoveredRef.current) {
      controller.setBuildingState(prevHoveredRef.current, { hover: false });
      prevHoveredRef.current = null;
    }
  }, [mapReady, isDrawingPolygon]);

  useEffect(() => {
    if (!mapReady || !controllerRef.current) return;
    controllerRef.current.setFenceGeoJson(polygonOverlayGeojson);
  }, [mapReady, polygonOverlayGeojson]);

  useEffect(() => {
    if (!mapReady || !controllerRef.current) return;
    const controller = controllerRef.current;

    for (const fid of prevSelectedHousesRef.current) {
      if (!selectedHouseFids.has(fid)) {
        controller.setBuildingState(fid, { inFence: false });
      }
    }
    for (const fid of selectedHouseFids) {
      if (!prevSelectedHousesRef.current.has(fid)) {
        controller.setBuildingState(fid, { inFence: true });
      }
    }
    prevSelectedHousesRef.current = selectedHouseFids;
  }, [mapReady, selectedHouseFids]);

  return (
    <div
      id="map"
      ref={containerRef}
      aria-label="Interactive building footprint map"
    />
  );
}
