import { useMemo, useState } from "react";
import { sortAssignmentsByRouteOrder } from "../services/assignmentService.js";
import { AssignedBuildingRow } from "./AssignedBuildingRow.jsx";
import { UserAvatar } from "./UserAvatar.jsx";

function formatRouteDistance(meters) {
  if (!meters) return "";
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)} km`;
  return `${meters} m`;
}

export function WorkersPanel({
  workers,
  assignments = [],
  activeBlock,
  focusedWorkerId,
  selectedTag = null,
  apiAvailable,
  routesByWorkerId = {},
  routeLoading,
  onFocusWorker,
  onRenameWorker,
  onSelectHouseTag,
}) {
  const [editingId, setEditingId] = useState(null);
  const [draftName, setDraftName] = useState("");
  const [renameErr, setRenameErr] = useState(null);

  const visibleWorkers = useMemo(() => {
    if (!activeBlock) return [];
    return workers
      .filter((w) => w.block_code === activeBlock)
      .sort(
        (a, b) =>
          (b.assigned_count ?? 0) - (a.assigned_count ?? 0) || a.id - b.id
      );
  }, [workers, activeBlock]);

  const blockCapacitySummary = useMemo(() => {
    const totalCap = visibleWorkers.reduce((acc, w) => acc + w.max_buildings, 0);
    const totalAssigned = visibleWorkers.reduce((acc, w) => acc + w.assigned_count, 0);
    return { totalCap, totalAssigned };
  }, [visibleWorkers]);

  const focusedWorker = useMemo(
    () => visibleWorkers.find((w) => w.id === focusedWorkerId) || visibleWorkers[0] || null,
    [visibleWorkers, focusedWorkerId]
  );

  const focusedRoute = focusedWorker ? routesByWorkerId[focusedWorker.id] || null : null;

  const stopOrderByTag = useMemo(() => {
    const map = new Map();
    if (focusedRoute?.orderedTags?.length) {
      focusedRoute.orderedTags.forEach((tag, idx) => map.set(tag, idx + 1));
    }
    return map;
  }, [focusedRoute]);

  const workerAssignments = useMemo(() => {
    if (!focusedWorker) return [];
    const list = assignments.filter((a) => a.worker_id === focusedWorker.id);
    return sortAssignmentsByRouteOrder(list, focusedRoute?.orderedTags);
  }, [assignments, focusedWorker, focusedRoute]);

  const startEdit = (worker) => {
    setEditingId(worker.id);
    setDraftName(worker.name);
    setRenameErr(null);
  };

  const commitEdit = async (workerId) => {
    try {
      await onRenameWorker(workerId, draftName);
      setEditingId(null);
      setRenameErr(null);
    } catch (err) {
      setRenameErr(err.message);
    }
  };

  if (!apiAvailable) {
    return (
      <div className="section">
        <span className="section-label">Workers</span>
        <p className="api-offline-note">
          API offline. Run <code>node database/app.js</code>
        </p>
      </div>
    );
  }

  const slots = Array.from({ length: 5 }, (_, idx) => visibleWorkers[idx] || null);

  return (
    <div className="section workers-section">
      <div className="section-row">
        <span className="section-label">
          Workers ({visibleWorkers.length})
        </span>
        <span className="muted">
          {activeBlock || "—"} · {blockCapacitySummary.totalAssigned}/{blockCapacitySummary.totalCap}
        </span>
      </div>

      {renameErr && <p className="error-banner">{renameErr}</p>}

      <div
        className="workers-grid"
        role="list"
        aria-label="Block workers"
      >
        {slots.map((w, idx) => {
          if (!w) {
            return (
              <button
                key={`empty-${idx}`}
                type="button"
                disabled
                className="worker-tile is-empty"
                aria-label="Unassigned worker slot"
              >
                <span className="worker-tile-code">—</span>
              </button>
            );
          }

          const isFocused = focusedWorker?.id === w.id;
          return (
            <button
              key={w.id}
              type="button"
              role="listitem"
              className={`worker-tile${isFocused ? " focused" : ""}`}
              style={isFocused ? { borderColor: w.color } : undefined}
              title={`${w.code} · ${w.name} (${w.assigned_count}/${w.max_buildings})`}
              onClick={() => {
                setEditingId(null);
                onFocusWorker(w.id);
              }}
            >
              <span className="worker-dot" style={{ background: w.color }} />
              <span className="worker-tile-code">{w.code}</span>
            </button>
          );
        })}
      </div>

      <div className={`worker-detail-card${focusedWorker ? "" : " is-empty"}`}>
        {!focusedWorker ? (
          <span className="muted">Select a worker</span>
        ) : (
          <>
            <div className="worker-profile-row">
              <UserAvatar
                name={focusedWorker.name}
                photoUrl={focusedWorker.avatar_url || focusedWorker.photo_url}
                size="md"
              />

              <div className="worker-profile-info">
                {editingId === focusedWorker.id ? (
                  <div className="worker-edit-row">
                    <input
                      className="worker-name-input"
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitEdit(focusedWorker.id);
                        if (e.key === "Escape") setEditingId(null);
                      }}
                      autoFocus
                    />
                    <button
                      type="button"
                      className="mini-btn"
                      onClick={() => commitEdit(focusedWorker.id)}
                    >
                      Save
                    </button>
                  </div>
                ) : (
                  <div className="worker-profile-name-row">
                    <span className="worker-profile-name">{focusedWorker.name}</span>
                    <button
                      type="button"
                      className="worker-rename-btn"
                      title={`Rename ${focusedWorker.code}`}
                      onClick={() => startEdit(focusedWorker)}
                    >
                      ✎
                    </button>
                  </div>
                )}
                <span className="worker-profile-code">
                  <span
                    className="worker-dot"
                    style={{ background: focusedWorker.color }}
                  />
                  <span>{focusedWorker.code}</span>
                </span>
              </div>
            </div>

            <div className="worker-detail-houses">
              <div className="section-row">
                <span className="worker-meta-label">Houses</span>
                <span className="worker-detail-val">
                  <strong>{focusedWorker.assigned_count}</strong>
                  <span className="worker-detail-max">/{focusedWorker.max_buildings}</span>
                </span>
              </div>
              <span
                className="worker-bar-track"
                role="progressbar"
                aria-valuenow={focusedWorker.assigned_count}
                aria-valuemin={0}
                aria-valuemax={focusedWorker.max_buildings}
              >
                <span
                  className="worker-bar-fill"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round(
                        (focusedWorker.assigned_count / focusedWorker.max_buildings) * 100
                      )
                    )}%`,
                    background: focusedWorker.color,
                    boxShadow: focusedWorker.assigned_count > 0
                      ? `0 0 8px ${focusedWorker.color}55`
                      : "none",
                  }}
                />
              </span>
            </div>

            <div className="worker-detail-time-row">
              <span className="worker-meta-label">Walk time</span>
              <span className="worker-detail-time-val">
                <strong>
                  {focusedWorker.assigned_count === 0
                    ? "0 min"
                    : routeLoading
                      ? "…"
                      : focusedRoute
                        ? `~${focusedRoute.estimatedMinutes} min`
                        : "—"}
                </strong>
                {focusedWorker.assigned_count > 0 && focusedRoute && (
                  <span className="worker-detail-max">
                    · {formatRouteDistance(focusedRoute.totalDistanceMeters)}
                  </span>
                )}
              </span>
            </div>
          </>
        )}
      </div>

      {focusedWorker && (
        <div className="worker-assigned-section">
          <div className="section-row">
            <span className="worker-meta-label">
              Assigned buildings ({workerAssignments.length})
            </span>
          </div>
          {workerAssignments.length > 0 && (
            <div className="worker-house-list worker-assigned-list" role="list">
              {workerAssignments.map((a, idx) => (
                <AssignedBuildingRow
                  key={a.tag}
                  assignment={a}
                  stopNumber={stopOrderByTag.get(a.tag) ?? idx + 1}
                  selected={selectedTag === a.tag}
                  showStatus={false}
                  onSelect={onSelectHouseTag}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
