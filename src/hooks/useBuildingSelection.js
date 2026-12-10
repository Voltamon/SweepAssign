import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { findBuildingsInRing } from "../utils/geometry.js";

function buildActiveRing({ points, cursor }) {
  if (points.length >= 2 && cursor) {
    return [...points, cursor, points[0]];
  }
  if (points.length >= 3) {
    return [...points, points[0]];
  }
  return null;
}

function buildPolygonOverlay({ points, cursor }, ring) {
  const features = [];

  if (ring) {
    features.push({
      type: "Feature",
      properties: { kind: "fill" },
      geometry: { type: "Polygon", coordinates: [ring] },
    });
  }

  if (points.length >= 2) {
    features.push({
      type: "Feature",
      properties: { kind: "edge" },
      geometry: { type: "LineString", coordinates: points },
    });
  }

  if (points.length >= 1 && cursor) {
    const previewCoords =
      points.length >= 2
        ? [points[points.length - 1], cursor, points[0]]
        : [points[points.length - 1], cursor];
    features.push({
      type: "Feature",
      properties: { kind: "preview" },
      geometry: { type: "LineString", coordinates: previewCoords },
    });
  }

  points.forEach((pt, idx) => {
    features.push({
      type: "Feature",
      properties: { isFirst: idx === 0 && points.length >= 3 },
      geometry: { type: "Point", coordinates: pt },
    });
  });

  return { type: "FeatureCollection", features };
}

export function useBuildingSelection(centroids, activeBlock) {
  const [polygon, setPolygon] = useState({ points: [], cursor: null });
  const [selectedFids, setSelectedFids] = useState(() => new Set());
  const polygonRef = useRef(polygon);
  polygonRef.current = polygon;

  const activeCentroids = useMemo(() => {
    if (!centroids?.length) return [];
    if (!activeBlock) return centroids;
    return centroids.filter((c) => !c.block || c.block === activeBlock);
  }, [centroids, activeBlock]);

  const isDrawing = polygon.points.length > 0;

  const addPolygonPoint = useCallback((lngLat) => {
    const pt = [lngLat.lng, lngLat.lat];
    setPolygon((prev) => ({
      points: [...prev.points, pt],
      cursor: pt,
    }));
  }, []);

  const updateCursor = useCallback((lngLat) => {
    setPolygon((prev) => {
      if (prev.points.length === 0) return prev;
      return { ...prev, cursor: [lngLat.lng, lngLat.lat] };
    });
  }, []);

  const undoPolygonPoint = useCallback(() => {
    setPolygon((prev) => {
      if (prev.points.length === 0) return prev;
      const nextPoints = prev.points.slice(0, -1);
      return {
        points: nextPoints,
        cursor: nextPoints.length > 0 ? prev.cursor : null,
      };
    });
  }, []);

  const finishPolygon = useCallback(() => {
    const pts = polygonRef.current.points;
    if (pts.length >= 3) {
      const ring = [...pts, pts[0]];
      const inside = findBuildingsInRing(activeCentroids, ring);
      if (inside.size > 0) {
        setSelectedFids((prev) => {
          const next = new Set(prev);
          for (const fid of inside) next.add(fid);
          return next;
        });
      }
    }
    setPolygon({ points: [], cursor: null });
  }, [activeCentroids]);

  const toggleSelectedFid = useCallback((fid) => {
    if (!fid) return;
    setSelectedFids((prev) => {
      const next = new Set(prev);
      if (next.has(fid)) next.delete(fid);
      else next.add(fid);
      return next;
    });
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedFids(new Set());
  }, []);

  const clearAll = useCallback(() => {
    setPolygon({ points: [], cursor: null });
    setSelectedFids(new Set());
  }, []);

  const hasSelection = selectedFids.size > 0;

  useEffect(() => {
    if (!isDrawing && !hasSelection) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape" && e.ctrlKey) {
        if (isDrawing) {
          e.preventDefault();
          undoPolygonPoint();
        }
        return;
      }
      if (e.key === "Escape") {
        if (hasSelection) {
          e.preventDefault();
          clearSelection();
        }
        return;
      }
      if (!isDrawing) return;
      if (e.key === "Backspace" || (e.key === "z" && (e.ctrlKey || e.metaKey))) {
        e.preventDefault();
        undoPolygonPoint();
      } else if (e.key === "Enter" && polygonRef.current.points.length >= 3) {
        e.preventDefault();
        finishPolygon();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isDrawing, hasSelection, clearSelection, undoPolygonPoint, finishPolygon]);

  const polygonOverlayGeojson = useMemo(() => {
    const ring = buildActiveRing(polygon);
    return buildPolygonOverlay(polygon, ring);
  }, [polygon]);

  return {
    polygon,
    isDrawing,
    polygonOverlayGeojson,
    selectedFids,
    addPolygonPoint,
    updateCursor,
    undoPolygonPoint,
    finishPolygon,
    toggleSelectedFid,
    clearSelection,
    clearAll,
  };
}
