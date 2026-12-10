import { STATUS_LABELS, WASTE_TYPE_LABELS } from "../config/mapConfig.js";

export function AssignedBuildingRow({
  assignment,
  stopNumber,
  selected,
  showStatus = true,
  onSelect,
}) {
  const wasteType = assignment.waste_type || "none";
  const showWastePill =
    (assignment.waste_type && assignment.waste_type !== "none") ||
    assignment.status === "completed";

  return (
    <button
      type="button"
      role="listitem"
      className={`worker-house-row${selected ? " focused" : ""}`}
      onClick={() => onSelect?.(assignment.tag)}
    >
      <span className="worker-house-main">
        {stopNumber !== undefined && <span className="stop-badge">{stopNumber}</span>}
        <span className="worker-house-tag">{assignment.tag}</span>
      </span>
      <span className="worker-house-badges">
        {showWastePill && (
          <span className={`waste-pill waste-${wasteType}`}>
            {WASTE_TYPE_LABELS[wasteType] || wasteType}
          </span>
        )}
        {showStatus && (
          <span className={`status-pill status-${assignment.status}`}>
            {STATUS_LABELS[assignment.status] || assignment.status}
          </span>
        )}
      </span>
    </button>
  );
}
