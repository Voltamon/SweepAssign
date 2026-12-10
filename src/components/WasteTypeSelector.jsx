import { VALID_WASTE_TYPES } from "../config/mapConfig.js";

export function WasteTypeSelector({
  value = "none",
  disabled = false,
  onChange,
  ariaLabel = "Waste picked up today",
}) {
  const activeIdx = Math.max(
    0,
    VALID_WASTE_TYPES.findIndex((w) => w.value === value)
  );
  const activeWaste = VALID_WASTE_TYPES[activeIdx]?.value || "none";

  return (
    <div className="segmented waste-segmented" role="group" aria-label={ariaLabel}>
      {!disabled && (
        <span
          className={`waste-slider-thumb waste-thumb-${activeWaste}`}
          style={{ transform: `translateX(calc(${activeIdx} * (100% + 3px)))` }}
          aria-hidden="true"
        />
      )}
      {VALID_WASTE_TYPES.map((w) => {
        const isActive = !disabled && value === w.value;
        return (
          <button
            key={w.value}
            type="button"
            disabled={disabled}
            aria-pressed={isActive}
            className={`seg-btn waste-btn${isActive ? " active" : ""}`}
            onClick={() => onChange(w.value)}
          >
            <span className="waste-dot" style={{ background: w.color }} aria-hidden="true" />
            <span>{w.label}</span>
          </button>
        );
      })}
    </div>
  );
}
