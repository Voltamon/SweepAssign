import { useEffect, useMemo, useState } from "react";

export function SelectionPanel({
  activeBlock,
  selectedFeatures,
  selectedFeature = null,
  workers,
  focusedWorkerId,
  assignmentsByTag,
  apiAvailable,
  saving,
  onClearSelection,
  onAssignSelected,
  onUnassignSelected,
}) {
  const [overwrite, setOverwrite] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const blockWorkers = useMemo(
    () =>
      activeBlock
        ? workers
            .filter((w) => w.block_code === activeBlock)
            .sort((a, b) => (b.assigned_count ?? 0) - (a.assigned_count ?? 0) || a.id - b.id)
        : [],
    [workers, activeBlock]
  );

  const selectedWorker = useMemo(
    () => blockWorkers.find((w) => w.id === focusedWorkerId) || blockWorkers[0] || null,
    [blockWorkers, focusedWorkerId]
  );

  useEffect(() => {
    setFeedback(null);
  }, [activeBlock, focusedWorkerId]);

  const effectiveFeatures = useMemo(() => {
    if (selectedFeatures.length > 0) return selectedFeatures;
    if (selectedFeature && selectedFeature.properties?.tag) {
      return [selectedFeature];
    }
    return [];
  }, [selectedFeatures, selectedFeature]);

  const stats = useMemo(() => {
    let blockUnassigned = 0;
    let blockAssigned = 0;
    let eligibleCount = 0;
    const wid = selectedWorker ? selectedWorker.id : null;
    const targetFeatures = [];

    for (const ft of effectiveFeatures) {
      const p = ft.properties || {};
      if (p.block !== activeBlock || !p.tag) continue;
      targetFeatures.push(ft);
      const existing = assignmentsByTag.get(p.tag);
      if (existing) {
        blockAssigned++;
        if (overwrite && wid && existing.worker_id !== wid) {
          eligibleCount++;
        }
      } else {
        blockUnassigned++;
        eligibleCount++;
      }
    }

    return {
      blockUnassigned,
      blockAssigned,
      eligibleCount,
      targetFeatures,
    };
  }, [effectiveFeatures, assignmentsByTag, activeBlock, overwrite, selectedWorker]);

  const exceedsCapacity = Boolean(
    selectedWorker && stats.eligibleCount > selectedWorker.remaining
  );

  const handleAssign = async () => {
    setFeedback(null);
    if (!selectedWorker || !activeBlock) {
      setFeedback({ type: "error", text: "Select block and worker." });
      return;
    }
    if (stats.eligibleCount === 0) {
      setFeedback({
        type: "error",
        text: `No eligible houses in ${activeBlock}.`,
      });
      return;
    }
    if (exceedsCapacity) {
      setFeedback({
        type: "error",
        text: `${selectedWorker.code} has ${selectedWorker.remaining} slots left (${stats.eligibleCount} selected).`,
      });
      return;
    }

    const items = stats.targetFeatures.map((ft) => ({
      tag: ft.properties.tag,
      block_code: ft.properties.block,
      osm_id: ft.properties["@id"] || "",
    }));

    try {
      const res = await onAssignSelected(items, selectedWorker.id, overwrite);
      onClearSelection();
      setFeedback({
        type: "ok",
        text: `Assigned ${res.assigned_count} to ${selectedWorker.code} (${res.worker_total}/${selectedWorker.max_buildings}).${res.skipped_count ? ` Skipped ${res.skipped_count}.` : ""}`,
      });
    } catch (err) {
      setFeedback({ type: "error", text: err.message });
    }
  };

  const handleUnassign = async () => {
    setFeedback(null);
    const tags = stats.targetFeatures
      .map((ft) => ft.properties.tag)
      .filter((tag) => assignmentsByTag.has(tag));
    if (!tags.length) return;
    try {
      const res = await onUnassignSelected(tags);
      setFeedback({
        type: "ok",
        text: `Unassigned ${res.unassignedCount}.`,
      });
    } catch (err) {
      setFeedback({ type: "error", text: err.message });
    }
  };

  const hasSelection = stats.targetFeatures.length > 0;
  const controlsDisabled = !hasSelection || !apiAvailable || blockWorkers.length === 0;

  return (
    <div
      className="section houses-section"
      aria-live="polite"
      aria-label="Houses"
    >
      <div className="section-row">
        <span className="section-label">Houses</span>
        <div className="selection-header-meta">
          <span className="muted">
            {stats.targetFeatures.length.toLocaleString()} selected
          </span>
          <button
            type="button"
            className="selection-clear-btn"
            disabled={!hasSelection || saving}
            onClick={() => {
              setFeedback(null);
              onClearSelection();
            }}
          >
            Clear
          </button>
        </div>
      </div>

      <div className="selection-worker-row">
        <label
          className={`selection-reassign-toggle${controlsDisabled ? " is-disabled" : ""}`}
        >
          <input
            type="checkbox"
            checked={overwrite}
            disabled={controlsDisabled || saving}
            onChange={(e) => {
              setFeedback(null);
              setOverwrite(e.target.checked);
            }}
          />
          <span>Reassign</span>
        </label>

        <button
          type="button"
          className="secondary-btn selection-unassign-btn"
          disabled={controlsDisabled || saving || stats.blockAssigned === 0}
          onClick={handleUnassign}
        >
          Unassign ({stats.blockAssigned})
        </button>
      </div>

      {exceedsCapacity && (
        <p className="error-banner">
          {selectedWorker.code} has {selectedWorker.remaining} left ({stats.eligibleCount} selected).
        </p>
      )}

      {feedback && (
        <p className={feedback.type === "error" ? "error-banner" : "ok-banner"}>
          {feedback.text}
        </p>
      )}

      <button
        type="button"
        className="primary-btn full-width-btn selection-assign-btn"
        disabled={controlsDisabled || saving || stats.eligibleCount === 0}
        onClick={handleAssign}
      >
        {saving
          ? "Saving…"
          : selectedWorker
            ? `Assign to ${selectedWorker.code} (${stats.eligibleCount})`
            : `Assign (${stats.eligibleCount})`}
      </button>
    </div>
  );
}
