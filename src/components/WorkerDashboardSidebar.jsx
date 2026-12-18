import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { STATUS_LABELS } from "../config/mapConfig.js";
import { sortAssignmentsByRouteOrder } from "../services/assignmentService.js";
import { distanceToBuildingMeters } from "../utils/geometry.js";
import { AccountBar } from "./AccountBar.jsx";
import { AssignedBuildingRow } from "./AssignedBuildingRow.jsx";
import { WasteTypeSelector } from "./WasteTypeSelector.jsx";

const MOBILE_PAGE_SIZE = 4;
const MAX_DONE_DISTANCE_METERS = 45;

export function WorkerDashboardSidebar({
  user,
  assignments,
  selectedTag,
  selectedFeature = null,
  workerLocation = null,
  saving = false,
  route,
  routeError,
  pwaInstall = null,
  onSaveOwnProgress,
  onSelectHouseTag,
  onOpenSettings,
  onLogout,
}) {
  const [logError, setLogError] = useState(null);
  const [pageIndex, setPageIndex] = useState(0);
  const trackRef = useRef(null);
  const scrollRafRef = useRef(0);
  const animTargetPageRef = useRef(null);
  const prevSelectedTagRef = useRef(null);
  const safePageIndexRef = useRef(0);

  const selectedAssignment = useMemo(
    () => (selectedTag ? assignments.find((a) => a.tag === selectedTag) || null : null),
    [assignments, selectedTag]
  );

  const distanceMeters = useMemo(() => {
    const pos = workerLocation?.position;
    if (!selectedAssignment || !selectedFeature?.geometry || !pos) return null;
    return distanceToBuildingMeters(pos.lon, pos.lat, selectedFeature.geometry);
  }, [selectedAssignment, selectedFeature, workerLocation?.position]);

  const isCompleted = selectedAssignment?.status === "completed";
  const isWithinRange =
    distanceMeters !== null && distanceMeters <= MAX_DONE_DISTANCE_METERS;
  const canMarkDone = Boolean(
    selectedAssignment && !saving && (isCompleted || isWithinRange)
  );

  useEffect(() => {
    setLogError(null);
  }, [selectedTag]);

  const handleQuickUpdate = async (patch) => {
    if (!selectedAssignment || !onSaveOwnProgress) return;
    setLogError(null);
    try {
      await onSaveOwnProgress(selectedAssignment.tag, patch);
    } catch (err) {
      setLogError(err.message);
    }
  };

  const counts = useMemo(() => {
    let assigned = 0;
    let inProgress = 0;
    let completed = 0;
    for (const a of assignments) {
      if (a.status === "completed") completed++;
      else if (a.status === "in_progress") inProgress++;
      else assigned++;
    }
    return {
      total: assignments.length,
      assigned,
      inProgress,
      completed,
    };
  }, [assignments]);

  const stopOrderByTag = useMemo(() => {
    const map = new Map();
    if (route?.orderedTags?.length) {
      route.orderedTags.forEach((tag, idx) => map.set(tag, idx + 1));
    }
    return map;
  }, [route]);

  const orderedAssignments = useMemo(
    () => sortAssignmentsByRouteOrder(assignments, route?.orderedTags),
    [assignments, route?.orderedTags]
  );

  const pages = useMemo(() => {
    const list = [];
    for (let start = 0; start < orderedAssignments.length; start += MOBILE_PAGE_SIZE) {
      const slice = orderedAssignments.slice(start, start + MOBILE_PAGE_SIZE);
      list.push(
        Array.from({ length: MOBILE_PAGE_SIZE }, (_, idx) => slice[idx] || null)
      );
    }
    return list;
  }, [orderedAssignments]);

  const pageCount = pages.length;
  const safePageIndex = pageCount === 0 ? 0 : Math.min(pageIndex, pageCount - 1);
  safePageIndexRef.current = safePageIndex;
  const canPrevPage = safePageIndex > 0;
  const canNextPage = safePageIndex + 1 < pageCount;

  const scrollToPage = useCallback(
    (targetIdx, behavior = "smooth") => {
      if (pageCount === 0) {
        animTargetPageRef.current = null;
        setPageIndex(0);
        return;
      }
      const clamped = Math.max(0, Math.min(targetIdx, pageCount - 1));
      setPageIndex(clamped);
      const track = trackRef.current;
      if (track && track.clientWidth > 0) {
        const targetLeft = clamped * track.clientWidth;
        if (behavior === "smooth") {
          animTargetPageRef.current = clamped;
          track.scrollTo({ left: targetLeft, behavior: "smooth" });
        } else {
          animTargetPageRef.current = null;
          track.scrollLeft = targetLeft;
        }
      }
    },
    [pageCount]
  );

  const getCurrentVisiblePage = () => {
    if (pageCount === 0) return 0;
    if (animTargetPageRef.current !== null) {
      return Math.max(0, Math.min(animTargetPageRef.current, pageCount - 1));
    }
    const track = trackRef.current;
    if (track && track.clientWidth > 0) {
      return Math.max(
        0,
        Math.min(Math.round(track.scrollLeft / track.clientWidth), pageCount - 1)
      );
    }
    return safePageIndex;
  };

  useEffect(() => {
    const tagChanged = prevSelectedTagRef.current !== selectedTag;
    prevSelectedTagRef.current = selectedTag;

    if (!tagChanged || !selectedTag) return;

    const idx = orderedAssignments.findIndex((a) => a.tag === selectedTag);
    if (idx >= 0) {
      scrollToPage(Math.floor(idx / MOBILE_PAGE_SIZE), "smooth");
    }
  }, [selectedTag, orderedAssignments, scrollToPage]);

  useEffect(() => {
    if (pageCount === 0) {
      animTargetPageRef.current = null;
      setPageIndex(0);
      return;
    }
    setPageIndex((prev) => (prev >= pageCount ? pageCount - 1 : prev));
  }, [pageCount]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track || typeof ResizeObserver === "undefined") return undefined;
    let lastWidth = track.clientWidth;
    const ro = new ResizeObserver(() => {
      const nextWidth = track.clientWidth;
      if (nextWidth > 0 && nextWidth !== lastWidth) {
        animTargetPageRef.current = null;
        track.scrollLeft = safePageIndexRef.current * nextWidth;
      }
      lastWidth = nextWidth;
    });
    ro.observe(track);
    return () => ro.disconnect();
  }, [pageCount > 0]);

  useEffect(
    () => () => {
      if (scrollRafRef.current) cancelAnimationFrame(scrollRafRef.current);
    },
    []
  );

  const clearProgrammaticScroll = () => {
    animTargetPageRef.current = null;
  };

  const handleTrackScroll = () => {
    if (scrollRafRef.current) cancelAnimationFrame(scrollRafRef.current);
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = 0;
      const track = trackRef.current;
      if (!track || !track.clientWidth || pageCount === 0) return;
      if (animTargetPageRef.current !== null) {
        const targetLeft = animTargetPageRef.current * track.clientWidth;
        if (Math.abs(track.scrollLeft - targetLeft) <= 2) {
          animTargetPageRef.current = null;
        } else {
          return;
        }
      }
      const nextIdx = Math.max(
        0,
        Math.min(Math.round(track.scrollLeft / track.clientWidth), pageCount - 1)
      );
      setPageIndex(nextIdx);
    });
  };

  const handleMarkDone = async () => {
    if (!selectedAssignment || !onSaveOwnProgress) return;
    if (!isCompleted && !isWithinRange) {
      setLogError(
        distanceMeters !== null
          ? `You are ${Math.round(distanceMeters)} m away. Move within ${MAX_DONE_DISTANCE_METERS} m to mark this house done.`
          : workerLocation?.error || "Current location is required to mark this house done."
      );
      return;
    }
    setLogError(null);

    const currentIdx = orderedAssignments.findIndex(
      (a) => a.tag === selectedAssignment.tag
    );
    const rotated =
      currentIdx >= 0
        ? [
            ...orderedAssignments.slice(currentIdx + 1),
            ...orderedAssignments.slice(0, currentIdx),
          ]
        : orderedAssignments;
    const nextHouse =
      rotated.find(
        (a) => a.tag !== selectedAssignment.tag && a.status === "in_progress"
      ) ||
      rotated.find(
        (a) => a.tag !== selectedAssignment.tag && a.status !== "completed"
      ) ||
      null;

    try {
      await onSaveOwnProgress(selectedAssignment.tag, { status: "completed" });
      if (nextHouse) {
        onSelectHouseTag(nextHouse.tag);
        if (nextHouse.status === "assigned") {
          await onSaveOwnProgress(nextHouse.tag, { status: "in_progress" });
        }
      }
    } catch (err) {
      setLogError(err.message);
    }
  };

  return (
    <aside className="sidebar" aria-label="Worker route and assignments">
      <div className="stats-grid stats-grid-3" aria-label="Worker progress">
        <div className="stat-card">
          <span className="stat-label">Houses</span>
          <strong className="stat-value">{counts.total}/100</strong>
        </div>
        <div className="stat-card">
          <span className="stat-label">Active</span>
          <strong className="stat-value">{counts.assigned + counts.inProgress}</strong>
        </div>
        <div className="stat-card">
          <span className="stat-label">Done</span>
          <strong className="stat-value">{counts.completed}</strong>
        </div>
      </div>

      <div className="section worker-houses-section">
        <div className="section-row">
          <span className="section-label">My houses ({orderedAssignments.length})</span>
        </div>

        <div className="worker-house-list" role="list">
          {orderedAssignments.length === 0 ? (
            <p className="muted">No houses assigned.</p>
          ) : (
            orderedAssignments.map((a) => (
              <AssignedBuildingRow
                key={a.tag}
                assignment={a}
                stopNumber={stopOrderByTag.get(a.tag)}
                selected={selectedTag === a.tag}
                onSelect={onSelectHouseTag}
              />
            ))
          )}
        </div>

        <div className="worker-house-pager">
          <button
            type="button"
            className="worker-pager-arrow"
            aria-label="Previous houses"
            disabled={!canPrevPage}
            onClick={() => scrollToPage(getCurrentVisiblePage() - 1)}
          >
            ‹
          </button>

          {orderedAssignments.length === 0 ? (
            <p className="muted worker-pager-empty">No houses assigned.</p>
          ) : (
            <div
              ref={trackRef}
              className="worker-house-track"
              role="region"
              aria-label="My houses"
              onTouchStart={clearProgrammaticScroll}
              onPointerDown={clearProgrammaticScroll}
              onWheel={clearProgrammaticScroll}
              onScroll={handleTrackScroll}
            >
              {pages.map((slots, pIdx) => (
                <div key={pIdx} className="worker-house-page">
                  <div className="worker-house-grid" role="list">
                    {slots.map((a, idx) => {
                      if (!a) {
                        return (
                          <div
                            key={`empty-${pIdx}-${idx}`}
                            className="worker-house-cell is-empty"
                            aria-hidden="true"
                          />
                        );
                      }
                      const stopNum = stopOrderByTag.get(a.tag);
                      const isSelected = selectedTag === a.tag;
                      return (
                        <button
                          key={a.tag}
                          type="button"
                          role="listitem"
                          className={`worker-house-cell${isSelected ? " focused" : ""}`}
                          onClick={() => onSelectHouseTag(a.tag)}
                        >
                          {stopNum !== undefined && (
                            <span className="stop-badge">{stopNum}</span>
                          )}
                          <span className="worker-house-cell-tag">{a.tag}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          <button
            type="button"
            className="worker-pager-arrow"
            aria-label="Next houses"
            disabled={!canNextPage}
            onClick={() => scrollToPage(getCurrentVisiblePage() + 1)}
          >
            ›
          </button>
        </div>
      </div>

      <div className={`section worker-log-box${selectedAssignment ? "" : " is-disabled"}`}>
        <div className="section-row">
          <span className="section-label">
            {selectedAssignment ? selectedAssignment.tag : "Select a house"}
          </span>
          <div className="worker-log-header-right">
            {selectedAssignment && (
              <>
                {distanceMeters !== null ? (
                  <span
                    className={`worker-distance-pill ${
                      isCompleted ? "is-neutral" : isWithinRange ? "is-ok" : "is-far"
                    }`}
                    title={
                      isCompleted || isWithinRange
                        ? `Within ${MAX_DONE_DISTANCE_METERS} m range`
                        : `Move within ${MAX_DONE_DISTANCE_METERS} m to mark done`
                    }
                  >
                    {Math.round(distanceMeters)} m
                  </span>
                ) : !isCompleted ? (
                  workerLocation?.status === "locating" ||
                  workerLocation?.status === "idle" ? (
                    <span className="worker-distance-pill is-pending">GPS…</span>
                  ) : (
                    <button
                      type="button"
                      className="worker-distance-pill is-far is-retry"
                      title={workerLocation?.error || "Retry GPS"}
                      onClick={workerLocation?.refresh}
                    >
                      No GPS ↻
                    </button>
                  )
                ) : null}
                <span className={`status-pill status-${selectedAssignment.status}`}>
                  {STATUS_LABELS[selectedAssignment.status] || selectedAssignment.status}
                </span>
              </>
            )}
          </div>
        </div>

        <WasteTypeSelector
          value={selectedAssignment?.waste_type || "none"}
          disabled={!selectedAssignment || saving}
          onChange={(val) => handleQuickUpdate({ wasteType: val })}
        />

        {logError && <p className="error-banner">{logError}</p>}

        <button
          type="button"
          className="primary-btn worker-done-btn"
          disabled={!canMarkDone}
          onClick={handleMarkDone}
        >
          {saving
            ? "Saving…"
            : selectedAssignment?.status === "completed"
              ? "Done ✓"
              : "Done"}
        </button>
      </div>

      {routeError && <p className="error-banner">{routeError}</p>}

      {pwaInstall?.showIosHint && (
        <p className="ok-banner pwa-ios-hint">
          In Safari, tap <strong>Share</strong> then{" "}
          <strong>Add to Home Screen</strong> to install.
        </p>
      )}

      <AccountBar
        user={user}
        pwaInstall={pwaInstall}
        onOpenSettings={onOpenSettings}
        onLogout={onLogout}
      />
    </aside>
  );
}
