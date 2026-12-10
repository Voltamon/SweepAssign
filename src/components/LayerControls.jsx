const COLOR_MODES = [
  { id: "block", label: "Block" },
  { id: "worker", label: "Worker" },
  { id: "status", label: "Status" },
];

export function LayerControls({
  colorMode,
  showBlocks,
  showLabels,
  routeEnabled,
  routeError,
  onChangeColorMode,
  onToggleBlocks,
  onToggleLabels,
  onToggleRoute,
}) {
  return (
    <div className="section map-section">
      <span className="section-label">Map</span>
      <div className="segmented" role="group" aria-label="Building color mode">
        {COLOR_MODES.map((mode) => (
          <button
            key={mode.id}
            type="button"
            className={`seg-btn${colorMode === mode.id ? " active" : ""}`}
            onClick={() => onChangeColorMode(mode.id)}
          >
            {mode.label}
          </button>
        ))}
      </div>

      <div className="checkbox-inline-group">
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={showBlocks}
            onChange={(e) => onToggleBlocks(e.target.checked)}
          />
          <span>Building tags</span>
        </label>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={showLabels}
            onChange={(e) => onToggleLabels(e.target.checked)}
          />
          <span>Map labels</span>
        </label>
        <label
          className="checkbox-row"
          title="Highlight selected worker's street path"
        >
          <input
            type="checkbox"
            checked={routeEnabled}
            onChange={(e) => onToggleRoute(e.target.checked)}
          />
          <span>Worker path</span>
        </label>
      </div>

      {routeError && <p className="error-banner">{routeError}</p>}
    </div>
  );
}
