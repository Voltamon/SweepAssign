import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchWorkerRoute } from "../services/routeService.js";

const EMPTY_COLLECTION = { type: "FeatureCollection", features: [] };

function tagFeaturesWithWorker(
  collection,
  worker,
  { lineOffset, isFocused, colorOverride = null }
) {
  const features = collection?.features || [];
  return features.map((f) => ({
    ...f,
    properties: {
      ...(f.properties || {}),
      workerId: worker.id,
      workerCode: worker.code,
      color: colorOverride || worker.color,
      lineOffset,
      isFocused,
    },
  }));
}

export function useRoutePlanner({
  targetWorkers = [],
  focusedWorkerId = null,
  revisionKey,
  alwaysShowRoute = false,
  alwaysIncludeCompleted = false,
  routeColor = null,
}) {
  const [routeEnabled, setRouteEnabled] = useState(false);
  const [includeCompleted, setIncludeCompleted] = useState(false);
  const [routesByWorkerId, setRoutesByWorkerId] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const effectiveIncludeCompleted = alwaysIncludeCompleted || includeCompleted;

  const clearRoute = useCallback(() => {
    setRouteEnabled(false);
    setRoutesByWorkerId({});
    setError(null);
  }, []);

  const workersSignature = targetWorkers
    .map((w) => `${w.id}:${w.assigned_count}:${w.color}`)
    .join("|");

  useEffect(() => {
    if (!targetWorkers.length) {
      setRoutesByWorkerId({});
      setError(null);
      setLoading(false);
      return undefined;
    }

    const withHouses = targetWorkers.filter((w) => (w.assigned_count ?? 0) > 0);
    if (withHouses.length === 0) {
      setRoutesByWorkerId({});
      setError(null);
      setLoading(false);
      return undefined;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    Promise.all(
      withHouses.map((w) =>
        fetchWorkerRoute({ workerId: w.id, includeCompleted: effectiveIncludeCompleted }).then((res) => ({
          workerId: w.id,
          res,
        }))
      )
    )
      .then((results) => {
        if (cancelled) return;
        const byId = {};
        for (const { workerId, res } of results) {
          byId[workerId] = res;
        }
        setRoutesByWorkerId(byId);
        setLoading(false);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err.message);
          setRoutesByWorkerId({});
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [workersSignature, effectiveIncludeCompleted, revisionKey]);

  const route = useMemo(() => {
    if (!targetWorkers.length) return null;

    const selectedWorker =
      focusedWorkerId !== null
        ? targetWorkers.find((w) => w.id === focusedWorkerId) || null
        : targetWorkers[0] || null;
    const selectedRes = selectedWorker ? routesByWorkerId[selectedWorker.id] : null;

    if (!selectedWorker || !selectedRes || selectedRes.stopCount === 0) {
      return {
        workerCount: 0,
        stopCount: 0,
        totalDistanceMeters: 0,
        estimatedMinutes: 0,
        includeCompleted: effectiveIncludeCompleted,
        orderedTags: [],
        roadGeojson: EMPTY_COLLECTION,
        spursGeojson: EMPTY_COLLECTION,
        stopsGeojson: EMPTY_COLLECTION,
      };
    }

    const meta = { lineOffset: 0, isFocused: true, colorOverride: routeColor };
    return {
      workerCount: 1,
      workerId: selectedWorker.id,
      workerCode: selectedWorker.code,
      stopCount: selectedRes.stopCount,
      totalDistanceMeters: selectedRes.totalDistanceMeters,
      estimatedMinutes: selectedRes.estimatedMinutes,
      includeCompleted: effectiveIncludeCompleted,
      orderedTags: selectedRes.orderedTags || [],
      roadGeojson: {
        type: "FeatureCollection",
        features: tagFeaturesWithWorker(selectedRes.roadGeojson, selectedWorker, meta),
      },
      spursGeojson: {
        type: "FeatureCollection",
        features: tagFeaturesWithWorker(selectedRes.spursGeojson, selectedWorker, meta),
      },
      stopsGeojson: {
        type: "FeatureCollection",
        features: tagFeaturesWithWorker(selectedRes.stopsGeojson, selectedWorker, meta),
      },
    };
  }, [targetWorkers, routesByWorkerId, focusedWorkerId, effectiveIncludeCompleted, routeColor]);

  return {
    routeEnabled: alwaysShowRoute || routeEnabled,
    setRouteEnabled,
    includeCompleted: effectiveIncludeCompleted,
    setIncludeCompleted,
    route,
    routesByWorkerId,
    loading,
    error,
    clearRoute,
  };
}
