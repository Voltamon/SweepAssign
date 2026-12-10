import { useEffect, useMemo, useState } from "react";
import { VALID_STATUSES } from "../config/mapConfig.js";
import { computePolygonAreaSqm } from "../utils/geometry.js";
import GlideSelect from "./GlideSelect.jsx";
import { WasteTypeSelector } from "./WasteTypeSelector.jsx";

const PROPERTY_LINKERS = {
  "@id": (val) =>
    /^(way|relation|node)\/\d+$/.test(val)
      ? `https://www.openstreetmap.org/${val}`
      : null,
  website: (val) => (/^https?:\/\//.test(val) ? val : null),
  wikidata: (val) =>
    /^Q\d+$/.test(val) ? `https://www.wikidata.org/wiki/${val}` : null,
};

function PropertyValue({ propKey, value }) {
  const str = String(value);
  const linker = PROPERTY_LINKERS[propKey];
  const href = linker ? linker(str) : null;

  if (href) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {str}
      </a>
    );
  }
  return str;
}

export function BuildingInspector({
  feature,
  assignment,
  workers,
  apiAvailable,
  saving,
  isWorkerView = false,
  onSaveAssignment,
  onSaveOwnProgress,
  onRemoveAssignment,
  onClose,
}) {
  const [workerId, setWorkerId] = useState("");
  const [status, setStatus] = useState("assigned");
  const [wasteType, setWasteType] = useState("none");
  const [notes, setNotes] = useState("");
  const [feedback, setFeedback] = useState(null);
  const [showDetails, setShowDetails] = useState(false);

  const buildingBlock = feature?.properties?.block || "";
  const blockWorkers = workers.filter((w) => w.block_code === buildingBlock);

  const workerOptions = useMemo(
    () =>
      blockWorkers.map((w) => {
        const isCurrent = assignment?.worker_id === w.id;
        const full = w.remaining <= 0 && !isCurrent;
        return {
          value: String(w.id),
          label: `${w.code} · ${w.name}`,
          tag: full ? "FULL" : `${w.assigned_count}/${w.max_buildings}`,
          color: w.color,
          disabled: full,
        };
      }),
    [blockWorkers, assignment]
  );

  const statusOptions = useMemo(
    () => VALID_STATUSES.map((s) => ({ value: s.value, label: s.label })),
    []
  );

  useEffect(() => {
    setFeedback(null);
    setShowDetails(false);
    if (assignment) {
      setWorkerId(String(assignment.worker_id));
      setStatus(assignment.status);
      setWasteType(assignment.waste_type || "none");
      setNotes(assignment.notes || "");
    } else if (feature && blockWorkers.length) {
      const preferred =
        blockWorkers.find((w) => w.remaining > 0) || blockWorkers[0];
      setWorkerId(preferred ? String(preferred.id) : "");
      setStatus("assigned");
      setWasteType("none");
      setNotes("");
    }
  }, [feature, assignment, workers, buildingBlock]);

  if (!feature) return null;

  const props = feature.properties || {};
  const title =
    props.name ||
    [props["addr:housenumber"], props["addr:street"]].filter(Boolean).join(" ") ||
    props.tag ||
    `Building ${props["@id"] || `#${props._fid}`}`;

  const areaSqm = computePolygonAreaSqm(feature.geometry);
  const subtitle = [
    props.block ? `Block ${props.block}` : null,
    props.tag && props.tag !== title ? props.tag : null,
    `${Math.round(areaSqm).toLocaleString()} m²`,
    props["building:levels"] ? `${props["building:levels"]}F` : null,
    assignment ? assignment.worker_code : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const entries = Object.entries(props)
    .filter(([k]) => !k.startsWith("_"))
    .sort(([a], [b]) => a.localeCompare(b));

  const handleSave = async (e) => {
    e.preventDefault();
    setFeedback(null);
    try {
      if (isWorkerView) {
        await onSaveOwnProgress(props.tag, { wasteType, notes });
        setFeedback({ type: "ok", text: "Details saved." });
        return;
      }
      if (!workerId) return;
      await onSaveAssignment(props.tag, {
        blockCode: props.block,
        osmId: props["@id"] || "",
        workerId: Number(workerId),
        status,
        wasteType,
        notes,
      });
      setFeedback({ type: "ok", text: "Assignment saved." });
    } catch (err) {
      setFeedback({ type: "error", text: err.message });
    }
  };

  const handleRemove = async () => {
    setFeedback(null);
    try {
      await onRemoveAssignment(props.tag);
      setFeedback({ type: "ok", text: "Assignment removed." });
    } catch (err) {
      setFeedback({ type: "error", text: err.message });
    }
  };

  return (
    <aside className="inspector" aria-label="Selected building details">
      <div className="inspector-header">
        <div className="inspector-heading">
          <h2 className="inspector-title">{title}</h2>
          <p className="inspector-subtitle">{subtitle}</p>
        </div>
        <button
          type="button"
          className="inspector-close-btn"
          title="Close inspector"
          aria-label="Close inspector"
          onClick={onClose}
        >
          ✕
        </button>
      </div>

      {apiAvailable &&
        props.tag &&
        (isWorkerView ? Boolean(assignment) : blockWorkers.length > 0) && (
        <form className="inspector-assign-form" onSubmit={handleSave}>
          {!isWorkerView && (
            <div className="form-row">
              <label className="section-label" htmlFor="insp-worker">
                Worker
              </label>
              <GlideSelect
                id="insp-worker"
                options={workerOptions}
                value={workerId}
                placeholder="Select worker…"
                ariaLabel={`Block ${buildingBlock} Worker`}
                showTags
                fullWidth
                accentColor="#8ec07c"
                surfaceColor="#3c3836"
                highlightColor="#504945"
                textColor="#ebdbb2"
                size="sm"
                radius={8}
                menuWidth={252}
                placement="bottom"
                align="left"
                popDuration={180}
                glideDuration={220}
                rememberPosition
                onChange={(val) => setWorkerId(val)}
              />
            </div>
          )}

          {!isWorkerView && (
            <div className="form-row">
              <label className="section-label" htmlFor="insp-status">
                Status
              </label>
              <GlideSelect
                id="insp-status"
                options={statusOptions}
                value={status}
                ariaLabel="Assignment status"
                showTags={false}
                fullWidth
                accentColor="#8ec07c"
                surfaceColor="#3c3836"
                highlightColor="#504945"
                textColor="#ebdbb2"
                size="sm"
                radius={6}
                menuWidth={252}
                placement="bottom"
                align="left"
                popDuration={180}
                glideDuration={220}
                rememberPosition
                onChange={(val) => setStatus(val)}
              />
            </div>
          )}

          <div className="form-row">
            <span className="section-label">Waste</span>
            <WasteTypeSelector value={wasteType} onChange={setWasteType} />
          </div>

          <div className="form-row">
            <label className="section-label" htmlFor="insp-notes">
              Notes
            </label>
            <input
              id="insp-notes"
              type="text"
              className="text-input inspector-input"
              placeholder="Notes…"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          {feedback && (
            <p className={feedback.type === "error" ? "error-banner" : "ok-banner"}>
              {feedback.text}
            </p>
          )}

          <div className="btn-row">
            <button
              type="submit"
              className="primary-btn"
              disabled={saving || (!isWorkerView && !workerId)}
            >
              {saving ? "Saving…" : isWorkerView ? "Save" : assignment ? "Update" : "Assign"}
            </button>
            {!isWorkerView && assignment && (
              <button
                type="button"
                className="secondary-btn"
                disabled={saving}
                onClick={handleRemove}
              >
                Unassign
              </button>
            )}
          </div>
        </form>
      )}

      {entries.length > 0 && (
        <button
          type="button"
          className="inspector-details-toggle"
          aria-expanded={showDetails}
          onClick={() => setShowDetails((prev) => !prev)}
        >
          {showDetails ? "Hide details" : "Details"}
        </button>
      )}

      {showDetails && entries.length > 0 && (
        <dl className="inspector-props">
          {entries.map(([key, val]) => (
            <div key={key} className="inspector-row">
              <dt>{key}</dt>
              <dd>
                <PropertyValue propKey={key} value={val} />
              </dd>
            </div>
          ))}
        </dl>
      )}
    </aside>
  );
}
