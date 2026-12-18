import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AccessDeniedScreen } from "./components/AccessDeniedScreen.jsx";
import { ChairpersonView } from "./components/ChairpersonView.jsx";
import { ProfilePage } from "./components/ProfilePage.jsx";
import { BuildingInspector } from "./components/BuildingInspector.jsx";
import { LoadingBanner } from "./components/LoadingBanner.jsx";
import { LoginScreen } from "./components/LoginScreen.jsx";
import { MapCanvas } from "./components/MapCanvas.jsx";
import { Sidebar } from "./components/Sidebar.jsx";
import { WorkerDashboardSidebar } from "./components/WorkerDashboardSidebar.jsx";
import { useAssignments } from "./hooks/useAssignments.js";
import { useAuth } from "./hooks/useAuth.js";
import { useBuildingSelection } from "./hooks/useBuildingSelection.js";
import { useMapData } from "./hooks/useMapData.js";
import { useWorkerPwa } from "./hooks/usePwaInstall.js";
import { useRoutePlanner } from "./hooks/useRoutePlanner.js";
import { useWorkerLocation } from "./hooks/useWorkerLocation.js";
import { WORKER_VIEW_ROUTE_COLOR } from "./config/mapConfig.js";
import { sortAssignmentsByRouteOrder } from "./services/assignmentService.js";
import { computeGeometryBBox, getOuterRingCentroid } from "./utils/geometry.js";
import {
  canUserAccessRoute,
  getDefaultRouteForUser,
  parseAppRoute,
} from "./utils/routeAccess.js";

function computeFeaturesBounds(features) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const f of features) {
    if (!f) continue;
    const b = computeGeometryBBox(f.geometry);
    if (b[0] < minX) minX = b[0];
    if (b[1] < minY) minY = b[1];
    if (b[2] > maxX) maxX = b[2];
    if (b[3] > maxY) maxY = b[3];
  }
  return Number.isFinite(minX)
    ? [
        [minX, minY],
        [maxX, maxY],
      ]
    : null;
}

function computeAssignedBounds(dataset, assignments, workerId = null) {
  const feats = dataset?.buildingsGeojson?.features;
  if (!feats || !dataset?.fidByTag || !assignments.length) return null;
  const matched = [];
  for (const a of assignments) {
    if (workerId !== null && a.worker_id !== workerId) continue;
    const fid = dataset.fidByTag.get(a.tag);
    if (fid) matched.push(feats[fid - 1]);
  }
  return computeFeaturesBounds(matched);
}

const EMPTY_CENTROIDS = [];

export function App() {
  const {
    user,
    checking: authChecking,
    apiAvailable: authApiAvailable,
    authError,
    login,
    logout,
    updatePassword,
    updateProfile,
  } = useAuth();

  const [pathname, setPathname] = useState(() => window.location.pathname);
  const parsedRoute = useMemo(() => parseAppRoute(pathname), [pathname]);

  const navigateTo = useCallback((nextPath, { replace = false } = {}) => {
    const target = nextPath || "/";
    if (window.location.pathname !== target) {
      window.history[replace ? "replaceState" : "pushState"](null, "", target);
      setPathname(window.location.pathname);
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setPathname(window.location.pathname);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (parsedRoute.kind === "chairperson") {
      document.title = "Chairperson — Borough Overview";
    } else if (parsedRoute.kind === "supervisor") {
      document.title = "Supervisor — Field Assignments";
    } else if (parsedRoute.kind === "worker") {
      document.title = `Field Worker ${parsedRoute.workerCode.toUpperCase()}`;
    } else if (parsedRoute.kind === "worker-index") {
      document.title = "Field Worker";
    } else {
      document.title = "Field Assignments";
    }
  }, [parsedRoute]);

  useEffect(() => {
    if (!user) return;
    if (
      parsedRoute.kind === "root" ||
      (parsedRoute.kind === "worker-index" && user.role === "worker")
    ) {
      const targetRoute = getDefaultRouteForUser(user);
      if (targetRoute && targetRoute !== parsedRoute.pathname) {
        navigateTo(targetRoute, { replace: true });
      }
    }
  }, [user, parsedRoute, navigateTo]);

  const handleRouteLogin = useCallback(
    async (username, password) => {
      const signedIn = await login(username, password);
      if (
        parsedRoute.kind === "root" ||
        (parsedRoute.kind === "worker-index" && signedIn?.role === "worker")
      ) {
        const targetRoute = getDefaultRouteForUser(signedIn);
        if (targetRoute) {
          navigateTo(targetRoute, { replace: true });
        }
      }
      return signedIn;
    },
    [login, navigateTo, parsedRoute.kind]
  );

  const { loading, error, style, dataset } = useMapData();
  const {
    workers,
    assignments,
    assignmentsByTag,
    totalAssigned,
    apiAvailable,
    saving,
    assignFence,
    unassignFence,
    saveSingleAssignment,
    saveOwnProgress,
    removeSingleAssignment,
    updateWorkerName,
  } = useAssignments(user);

  const isChairperson = user?.role === "chairperson";
  const isWorker = user?.role === "worker";
  const isWorkerRoute =
    parsedRoute.kind === "worker" || parsedRoute.kind === "worker-index";
  const pwaInstall = useWorkerPwa(isWorker || isWorkerRoute);
  const workerLocation = useWorkerLocation(Boolean(isWorker));

  const [colorMode, setColorMode] = useState("block");
  const [showBlocks, setShowBlocks] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [selectedFid, setSelectedFid] = useState(null);
  const [activeBlock, setActiveBlock] = useState("CA");
  const [focusedWorkerId, setFocusedWorkerId] = useState(null);
  const [activePage, setActivePage] = useState(() =>
    window.location.hash === "#/profile" || window.location.hash === "#/settings/account"
      ? "profile"
      : "map"
  );
  const controllerRef = useRef(null);
  const autoStartedWorkerRef = useRef(null);

  const effectiveBlock = isWorker ? user.block_code || "CA" : activeBlock;
  const effectiveFocusedWorkerId = isWorker ? user.worker_id : focusedWorkerId;
  const effectiveColorMode = isWorker ? "status" : colorMode;

  const {
    polygon,
    isDrawing,
    polygonOverlayGeojson,
    selectedFids,
    addPolygonPoint,
    updateCursor,
    finishPolygon,
    toggleSelectedFid,
    clearSelection,
    clearAll: clearPolygonAndSelection,
  } = useBuildingSelection(dataset?.centroids ?? EMPTY_CENTROIDS, effectiveBlock);

  const routeTargetWorkers = useMemo(() => {
    if (isWorker) return workers;
    if (!effectiveBlock) return [];
    return workers.filter((w) => w.block_code === effectiveBlock);
  }, [isWorker, workers, effectiveBlock]);
  const routeRevisionKey = useMemo(
    () => assignments.map((a) => `${a.tag}:${a.worker_id}:${a.status}`).join("|"),
    [assignments]
  );
  const {
    routeEnabled,
    setRouteEnabled,
    includeCompleted,
    setIncludeCompleted,
    route,
    routesByWorkerId,
    loading: routeLoading,
    error: routeError,
    clearRoute,
  } = useRoutePlanner({
    targetWorkers: routeTargetWorkers,
    focusedWorkerId: effectiveFocusedWorkerId,
    revisionKey: routeRevisionKey,
    alwaysShowRoute: isWorker,
    alwaysIncludeCompleted: true,
    routeColor: isWorker ? WORKER_VIEW_ROUTE_COLOR : null,
  });

  const handleToggleBlocks = useCallback(
    (next) => {
      setShowBlocks(next);
      if (next && !isWorker) setRouteEnabled(false);
    },
    [isWorker, setRouteEnabled]
  );

  const handleToggleRoute = useCallback(
    (next) => {
      const enabled = typeof next === "boolean" ? next : !routeEnabled;
      setRouteEnabled(enabled);
      if (enabled) setShowBlocks(false);
    },
    [routeEnabled, setRouteEnabled]
  );

  const openProfilePage = useCallback(() => {
    setActivePage("profile");
    if (window.location.hash !== "#/profile") {
      window.location.hash = "#/profile";
    }
  }, []);

  const closeProfilePage = useCallback(() => {
    setActivePage("map");
    if (
      window.location.hash === "#/profile" ||
      window.location.hash === "#/settings/account"
    ) {
      window.location.hash = "#/";
    }
  }, []);

  useEffect(() => {
    const onHashChange = () => {
      const h = window.location.hash;
      setActivePage(h === "#/profile" || h === "#/settings/account" ? "profile" : "map");
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    autoStartedWorkerRef.current = null;
    setSelectedFid(null);
    setFocusedWorkerId(null);
    setActivePage("map");
    if (
      window.location.hash === "#/profile" ||
      window.location.hash === "#/settings/account"
    ) {
      window.location.hash = "#/";
    }
    clearPolygonAndSelection();
    clearRoute();
    if (user?.role === "worker" && user.block_code) {
      setActiveBlock(user.block_code);
    } else {
      setActiveBlock("CA");
      setColorMode("block");
    }
  }, [user?.id, user?.role, user?.block_code, clearPolygonAndSelection, clearRoute]);

  useEffect(() => {
    if (isWorker || !workers.length || !effectiveBlock) return;
    const blockWorkers = workers
      .filter((w) => w.block_code === effectiveBlock)
      .sort((a, b) => (b.assigned_count ?? 0) - (a.assigned_count ?? 0) || a.id - b.id);
    if (!blockWorkers.length) return;
    if (!focusedWorkerId || !blockWorkers.some((w) => w.id === focusedWorkerId)) {
      setFocusedWorkerId(blockWorkers[0].id);
    }
  }, [isWorker, workers, effectiveBlock, focusedWorkerId]);

  useEffect(() => {
    if (!isWorker || !user?.id || routeLoading) return;
    if (autoStartedWorkerRef.current === user.id) return;
    if (!dataset?.fidByTag || !assignments.length) return;

    const ordered = sortAssignmentsByRouteOrder(assignments, route?.orderedTags);
    const firstHouse =
      ordered.find((a) => a.status === "in_progress") ||
      ordered.find((a) => a.status !== "completed") ||
      ordered[0];
    if (!firstHouse) return;

    autoStartedWorkerRef.current = user.id;
    const fid = dataset.fidByTag.get(firstHouse.tag);
    if (fid && selectedFid === null) {
      setSelectedFid(fid);
    }
    if (firstHouse.status === "assigned") {
      saveOwnProgress(firstHouse.tag, { status: "in_progress" }).catch(() => {});
    }
  }, [
    isWorker,
    user?.id,
    routeLoading,
    dataset,
    assignments,
    route,
    selectedFid,
    saveOwnProgress,
  ]);

  const blocks = dataset?.blocksGeojson?.features ?? [];
  const activeBlockFeature = useMemo(
    () => blocks.find((b) => b.properties?.block === effectiveBlock) ?? null,
    [blocks, effectiveBlock]
  );

  useEffect(() => {
    if (!isWorker || !activeBlockFeature || !controllerRef.current) return;
    const bbox = computeGeometryBBox(activeBlockFeature.geometry);
    controllerRef.current.fitBounds(
      [
        [bbox[0], bbox[1]],
        [bbox[2], bbox[3]],
      ],
      { padding: 70 }
    );
  }, [isWorker, activeBlockFeature]);

  const handleControllerReady = useCallback((ctrl) => {
    controllerRef.current = ctrl;
  }, []);

  const handleSelectBlock = useCallback(
    (blockFeature) => {
      if (!blockFeature || isWorker) return;
      const nextBlock = blockFeature.properties?.block;
      if (nextBlock && nextBlock !== activeBlock) {
        setActiveBlock(nextBlock);
        setSelectedFid(null);
        setFocusedWorkerId(null);
        clearPolygonAndSelection();
      }
      if (!controllerRef.current) return;
      const bbox = computeGeometryBBox(blockFeature.geometry);
      controllerRef.current.fitBounds(
        [
          [bbox[0], bbox[1]],
          [bbox[2], bbox[3]],
        ],
        { padding: 70 }
      );
    },
    [activeBlock, isWorker, clearPolygonAndSelection, clearRoute]
  );

  const handleFocusWorker = useCallback(
    (workerId) => {
      setFocusedWorkerId(workerId);
      if (!controllerRef.current || !workerId) return;
      const bounds = computeAssignedBounds(dataset, assignments, workerId);
      if (bounds) {
        controllerRef.current.fitBounds(bounds, {
          padding: 90,
          duration: 600,
          maxZoom: 18,
        });
      } else if (activeBlockFeature) {
        const bbox = computeGeometryBBox(activeBlockFeature.geometry);
        controllerRef.current.fitBounds(
          [
            [bbox[0], bbox[1]],
            [bbox[2], bbox[3]],
          ],
          { padding: 70 }
        );
      }
    },
    [dataset, assignments, activeBlockFeature]
  );

  const handleClearHouseSelection = useCallback(() => {
    clearSelection();
    setSelectedFid(null);
  }, [clearSelection]);

  const handleSelectWorkerHouseTag = useCallback(
    (tag) => {
      if (!dataset?.fidByTag || !dataset?.buildingsGeojson?.features) return;
      const fid = dataset.fidByTag.get(tag);
      if (!fid) return;
      setSelectedFid(fid);
      const feat = dataset.buildingsGeojson.features[fid - 1];
      const center = feat ? getOuterRingCentroid(feat.geometry) : null;
      if (center && controllerRef.current?.map) {
        controllerRef.current.map.easeTo({
          center,
          zoom: Math.max(controllerRef.current.map.getZoom(), 17.5),
          duration: 450,
        });
      }
    },
    [dataset]
  );

  const selectedFeatures = useMemo(() => {
    if (isWorker) return [];
    const feats = dataset?.buildingsGeojson?.features;
    if (!feats || selectedFids.size === 0 || !effectiveBlock) return [];
    const list = [];
    for (const fid of selectedFids) {
      const f = feats[fid - 1];
      if (f && f.properties?.block === effectiveBlock) {
        list.push(f);
      }
    }
    return list;
  }, [isWorker, dataset, selectedFids, effectiveBlock]);

  const selectedFeature =
    selectedFid && dataset?.buildingsGeojson?.features
      ? dataset.buildingsGeojson.features[selectedFid - 1] ?? null
      : null;

  const selectedAssignment = selectedFeature?.properties?.tag
    ? assignmentsByTag.get(selectedFeature.properties.tag) ?? null
    : null;

  const visibleWorkerTags = useMemo(
    () => (isWorker ? assignments.map((a) => a.tag) : null),
    [isWorker, assignments]
  );

  if (authChecking) {
    return (
      <div id="app">
        <LoadingBanner visible message="Checking session…" />
      </div>
    );
  }

  if (!user) {
    if (parsedRoute.kind === "unknown") {
      return (
        <AccessDeniedScreen
          user={null}
          route={parsedRoute}
          onNavigate={(path) => navigateTo(path)}
        />
      );
    }
    return (
      <LoginScreen
        apiAvailable={authApiAvailable}
        apiError={authError}
        route={parsedRoute}
        pwaInstall={isWorkerRoute ? pwaInstall : null}
        onLogin={handleRouteLogin}
      />
    );
  }

  const shouldRedirectToDefault =
    parsedRoute.kind === "root" ||
    (parsedRoute.kind === "worker-index" && user.role === "worker");
  if (shouldRedirectToDefault) {
    return (
      <div id="app">
        <LoadingBanner visible message="Opening workspace…" />
      </div>
    );
  }

  if (!canUserAccessRoute(user, parsedRoute)) {
    return (
      <AccessDeniedScreen
        user={user}
        route={parsedRoute}
        onNavigate={(path) => {
          setActivePage("map");
          navigateTo(path);
        }}
        onLogout={logout}
      />
    );
  }

  if (isChairperson && activePage === "ward-supervisors") {
    return (
      <ChairpersonView
        user={user}
        blocks={blocks}
        onBack={closeProfilePage}
        onOpenSettings={openProfilePage}
        onLogout={logout}
      />
    );
  }

  const appClassName = isWorker ? "is-worker-view" : undefined;

  return (
    <div id="app" className={appClassName}>
      {activePage === "profile" ? (
        <ProfilePage
          user={user}
          blocks={blocks}
          onSaveProfile={updateProfile}
          onSavePassword={updatePassword}
          onBack={closeProfilePage}
          onLogout={logout}
        />
      ) : isWorker ? (
        <WorkerDashboardSidebar
          user={user}
          assignments={assignments}
          selectedTag={selectedFeature?.properties?.tag ?? null}
          selectedFeature={selectedFeature}
          workerLocation={workerLocation}
          saving={saving}
          route={route}
          routeError={routeError}
          pwaInstall={pwaInstall}
          onSaveOwnProgress={saveOwnProgress}
          onSelectHouseTag={handleSelectWorkerHouseTag}
          onOpenSettings={openProfilePage}
          onOpenWardSupervisors={() => setActivePage("ward-supervisors")}
          onLogout={logout}
        />
      ) : (
        <Sidebar
          user={user}
          totalBuildings={dataset ? dataset.buildingsGeojson.features.length : null}
          totalAssigned={totalAssigned}
          blocks={blocks}
          activeBlock={effectiveBlock}
          activeBlockFeature={activeBlockFeature}
          workers={workers}
          assignments={assignments}
          assignmentsByTag={assignmentsByTag}
          focusedWorkerId={focusedWorkerId}
          selectedTag={selectedFeature?.properties?.tag ?? null}
          apiAvailable={apiAvailable}
          saving={saving}
          selectedFeatures={selectedFeatures}
          selectedFeature={selectedFeature}
          colorMode={colorMode}
          showBlocks={showBlocks}
          showLabels={showLabels}
          routeEnabled={routeEnabled}
          includeCompleted={includeCompleted}
          route={route}
          routesByWorkerId={routesByWorkerId}
          routeLoading={routeLoading}
          routeError={routeError}
          onSelectBlock={handleSelectBlock}
          onFocusWorker={handleFocusWorker}
          onRenameWorker={updateWorkerName}
          onSelectHouseTag={handleSelectWorkerHouseTag}
          onClearSelection={handleClearHouseSelection}
          onAssignSelected={assignFence}
          onUnassignSelected={unassignFence}
          onToggleRoute={handleToggleRoute}
          onToggleIncludeCompleted={setIncludeCompleted}
          onChangeColorMode={setColorMode}
          onToggleBlocks={handleToggleBlocks}
          onToggleLabels={setShowLabels}
          onOpenSettings={openProfilePage}
          onOpenWardSupervisors={() => setActivePage("ward-supervisors")}
          onLogout={logout}
        />
      )}

      <main className="map-stage">
        <MapCanvas
          style={style}
          dataset={dataset}
          activeBlock={effectiveBlock}
          colorMode={effectiveColorMode}
          showBlocks={isWorker ? false : showBlocks}
          showLabels={isWorker ? true : showLabels}
          selectedFid={selectedFid}
          assignmentsByTag={assignmentsByTag}
          focusedWorkerId={effectiveFocusedWorkerId}
          restrictToWorker={isWorker}
          visibleWorkerTags={visibleWorkerTags}
          routeData={isWorker || routeEnabled ? route : null}
          workerLocation={isWorker ? workerLocation.position : null}
          polygonPoints={polygon.points}
          isDrawingPolygon={isDrawing}
          polygonOverlayGeojson={polygonOverlayGeojson}
          selectedHouseFids={selectedFids}
          onSelectBuilding={setSelectedFid}
          onToggleHouseSelection={toggleSelectedFid}
          onAddPolygonPoint={addPolygonPoint}
          onFinishPolygon={finishPolygon}
          onUpdatePolygonCursor={updateCursor}
          onControllerReady={handleControllerReady}
        />

        <LoadingBanner
          visible={loading || Boolean(error)}
          message={
            error
              ? `Failed to initialize map: ${error}`
              : "Loading local basemap block & buildings…"
          }
        />

        {!isWorker && (
          <BuildingInspector
            feature={selectedFeature}
            assignment={selectedAssignment}
            workers={workers}
            apiAvailable={apiAvailable}
            saving={saving}
            isWorkerView={false}
            onSaveAssignment={saveSingleAssignment}
            onSaveOwnProgress={saveOwnProgress}
            onRemoveAssignment={removeSingleAssignment}
            onClose={() => setSelectedFid(null)}
          />
        )}
      </main>
    </div>
  );
}
