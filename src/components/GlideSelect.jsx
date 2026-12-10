import { ArrowDown01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import "./GlideSelect.css";

const DEFAULT_OPTIONS = ["One", "Two", "Three"];

const SIZE_SPECS = {
  sm: { height: 30, rowHeight: 30, fontSize: 13.5, iconSize: 14, padX: 9 },
  md: { height: 36, rowHeight: 34, fontSize: 14, iconSize: 15, padX: 10 },
  lg: { height: 46, rowHeight: 42, fontSize: 15, iconSize: 16, padX: 12 },
};

function normalizeOptions(options) {
  const source = Array.isArray(options) ? options : DEFAULT_OPTIONS;
  return source.map((item) => {
    if (typeof item === "string" || typeof item === "number") {
      const s = String(item);
      return { value: s, label: s, tag: undefined, color: undefined, disabled: false, raw: item };
    }
    return {
      value: String(item.value),
      label: item.label ?? String(item.value),
      tag: item.tag,
      color: item.color,
      disabled: Boolean(item.disabled),
      raw: item,
    };
  });
}

function hexToRgba(color, alpha) {
  if (typeof color !== "string" || !color.startsWith("#")) return color;
  let hex = color.slice(1);
  if (hex.length === 3) {
    hex = hex
      .split("")
      .map((c) => c + c)
      .join("");
  }
  if (hex.length !== 6) return color;
  const num = parseInt(hex, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export default function GlideSelect({
  id,
  options = DEFAULT_OPTIONS,
  value,
  defaultValue,
  onChange,
  placeholder = "Select…",
  showTags = true,
  accentColor = "#8ec07c",
  surfaceColor = "#3c3836",
  highlightColor = "#504945",
  textColor = "#ebdbb2",
  size = "md",
  radius = 6,
  menuWidth = 176,
  fullWidth = false,
  placement = "bottom",
  align = "left",
  popDuration = 180,
  glideDuration = 220,
  rememberPosition = true,
  disabled = false,
  ariaLabel = "Select",
  className = "",
}) {
  const generatedId = useId();
  const listboxId = `${generatedId}-listbox`;

  const normalized = useMemo(() => normalizeOptions(options), [options]);
  const [uncontrolledValue, setUncontrolledValue] = useState(() =>
    defaultValue !== undefined ? String(defaultValue) : ""
  );
  const currentValue = value !== undefined ? String(value) : uncontrolledValue;

  const selectedIndex = useMemo(
    () => normalized.findIndex((opt) => opt.value === currentValue),
    [normalized, currentValue]
  );
  const selectedOption = selectedIndex >= 0 ? normalized[selectedIndex] : null;

  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [pointerInside, setPointerInside] = useState(false);
  const [menuPos, setMenuPos] = useState({
    top: 0,
    left: 0,
    width: menuWidth,
    effectivePlacement: placement,
  });
  const [pillRect, setPillRect] = useState({ top: 0, height: 0, ready: false });

  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const listRef = useRef(null);
  const rowRefs = useRef([]);
  const closeTimerRef = useRef(null);

  const spec = SIZE_SPECS[size] || SIZE_SPECS.md;
  const innerRadius = Math.max(2, radius - 2);
  const closeDuration = Math.max(80, Math.round(popDuration * (2 / 3)));
  const chipTint = hexToRgba(highlightColor, 0.35);

  const updateMenuPosition = useCallback(() => {
    const triggerEl = triggerRef.current;
    if (!triggerEl) return;
    const rect = triggerEl.getBoundingClientRect();
    const resolvedWidth = Math.max(Number(menuWidth) || 0, Math.ceil(rect.width));
    const estimatedHeight = Math.min(normalized.length * spec.rowHeight + 8, 280);
    const actualHeight = menuRef.current ? menuRef.current.offsetHeight : estimatedHeight;

    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const spaceAbove = rect.top - 8;

    let effectivePlacement = placement;
    if (placement === "bottom" && spaceBelow < actualHeight && spaceAbove > spaceBelow) {
      effectivePlacement = "top";
    } else if (placement === "top" && spaceAbove < actualHeight && spaceBelow > spaceAbove) {
      effectivePlacement = "bottom";
    }

    const gap = 6;
    const rawTop =
      effectivePlacement === "top" ? rect.top - actualHeight - gap : rect.bottom + gap;
    const top = Math.max(8, Math.min(rawTop, window.innerHeight - actualHeight - 8));

    const rawLeft = align === "right" ? rect.right - resolvedWidth : rect.left;
    const left = Math.max(8, Math.min(rawLeft, window.innerWidth - resolvedWidth - 8));

    setMenuPos({ top, left, width: resolvedWidth, effectivePlacement });
  }, [align, menuWidth, normalized.length, placement, spec.rowHeight]);

  const openMenu = useCallback(() => {
    if (disabled) return;
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    const startIdx =
      selectedIndex >= 0
        ? selectedIndex
        : normalized.findIndex((opt) => !opt.disabled);
    setHighlightedIndex(startIdx);
    setPointerInside(false);
    setMounted(true);
    setOpen(true);
    updateMenuPosition();
    requestAnimationFrame(() => {
      updateMenuPosition();
      setVisible(true);
    });
  }, [disabled, normalized, selectedIndex, updateMenuPosition]);

  const closeMenu = useCallback(() => {
    setOpen(false);
    setVisible(false);
    setPointerInside(false);
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => {
      setMounted(false);
      closeTimerRef.current = null;
    }, closeDuration);
  }, [closeDuration]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, []);

  useLayoutEffect(() => {
    if (!mounted) {
      setPillRect((prev) => (prev.ready ? { top: 0, height: 0, ready: false } : prev));
      return;
    }
    const targetIdx =
      highlightedIndex >= 0 && highlightedIndex < normalized.length
        ? highlightedIndex
        : selectedIndex;
    const rowEl = targetIdx >= 0 ? rowRefs.current[targetIdx] : null;
    if (!rowEl) {
      setPillRect((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }
    setPillRect({
      top: rowEl.offsetTop,
      height: rowEl.offsetHeight,
      ready: true,
    });
  }, [mounted, highlightedIndex, normalized.length, selectedIndex]);

  useEffect(() => {
    if (!open || selectedIndex < 0) return;
    const rowEl = rowRefs.current[selectedIndex];
    if (rowEl && typeof rowEl.scrollIntoView === "function") {
      rowEl.scrollIntoView({ block: "nearest" });
    }
  }, [open, selectedIndex]);

  useEffect(() => {
    if (!mounted) return undefined;

    const handlePointerDown = (e) => {
      if (triggerRef.current?.contains(e.target) || menuRef.current?.contains(e.target)) {
        return;
      }
      closeMenu();
    };

    const handleReposition = (e) => {
      if (e?.target === listRef.current) return;
      if (open) updateMenuPosition();
    };

    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
    };
  }, [mounted, open, closeMenu, updateMenuPosition]);

  const commitSelection = useCallback(
    (option) => {
      if (!option || option.disabled) return;
      if (value === undefined) {
        setUncontrolledValue(option.value);
      }
      if (option.value !== currentValue) {
        onChange?.(option.value, option.raw);
      }
      closeMenu();
      triggerRef.current?.focus();
    },
    [closeMenu, currentValue, onChange, value]
  );

  const moveHighlight = useCallback(
    (delta) => {
      if (!normalized.length) return;
      let idx = highlightedIndex >= 0 ? highlightedIndex : selectedIndex;
      for (let step = 0; step < normalized.length; step++) {
        idx = (idx + delta + normalized.length) % normalized.length;
        if (!normalized[idx].disabled) {
          setHighlightedIndex(idx);
          rowRefs.current[idx]?.scrollIntoView?.({ block: "nearest" });
          return;
        }
      }
    },
    [highlightedIndex, normalized, selectedIndex]
  );

  const handleTriggerKeyDown = (e) => {
    if (disabled) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        openMenu();
      } else {
        moveHighlight(e.key === "ArrowDown" ? 1 : -1);
      }
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (!open) {
        openMenu();
      } else if (highlightedIndex >= 0 && normalized[highlightedIndex]) {
        commitSelection(normalized[highlightedIndex]);
      } else {
        closeMenu();
      }
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      closeMenu();
    } else if (e.key === "Tab" && open) {
      closeMenu();
    }
  };

  const transformOrigin = `${menuPos.effectivePlacement === "top" ? "bottom" : "top"} ${align}`;
  const isRestingOnSelected =
    !pointerInside && highlightedIndex === selectedIndex && selectedIndex >= 0;
  const pillOpacity = !pillRect.ready ? 0 : isRestingOnSelected ? 0.6 : 1;

  return (
    <div
      className={`glide-select-root${fullWidth ? " is-full-width" : ""}${className ? ` ${className}` : ""}`}
      style={{
        "--gs-surface": surfaceColor,
        "--gs-highlight": highlightColor,
        "--gs-accent": accentColor,
        "--gs-text": textColor,
        "--gs-radius": `${radius}px`,
        "--gs-inner-radius": `${innerRadius}px`,
        "--gs-chip-tint": chipTint,
        "--gs-pop-ms": `${open ? popDuration : closeDuration}ms`,
        "--gs-glide-ms": `${glideDuration}ms`,
      }}
    >
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={mounted ? listboxId : undefined}
        disabled={disabled}
        className={`glide-select-trigger${open ? " is-open" : ""}${fullWidth ? " is-full-width" : ""}`}
        style={{
          height: `${spec.height}px`,
          padding: `0 ${spec.padX}px`,
          fontSize: `${spec.fontSize}px`,
          borderRadius: `${innerRadius}px`,
        }}
        onClick={() => (open ? closeMenu() : openMenu())}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className="glide-select-trigger-content">
          {selectedOption?.color && (
            <span
              className="glide-select-dot"
              style={{ background: selectedOption.color }}
              aria-hidden="true"
            />
          )}
          <span className={`glide-select-value${selectedOption ? "" : " is-placeholder"}`}>
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <span className={`glide-select-chevron${open ? " is-open" : ""}`} aria-hidden="true">
          <HugeiconsIcon
            icon={ArrowDown01Icon}
            size={spec.iconSize}
            color={textColor}
            strokeWidth={1.75}
          />
        </span>
      </button>

      {mounted &&
        createPortal(
          <div
            ref={menuRef}
            className={`glide-select-menu${visible ? " is-visible" : ""}`}
            style={{
              top: `${menuPos.top}px`,
              left: `${menuPos.left}px`,
              width: `${menuPos.width}px`,
              transformOrigin,
              "--gs-surface": surfaceColor,
              "--gs-highlight": highlightColor,
              "--gs-accent": accentColor,
              "--gs-text": textColor,
              "--gs-radius": `${radius}px`,
              "--gs-inner-radius": `${innerRadius}px`,
              "--gs-pop-ms": `${open ? popDuration : closeDuration}ms`,
              "--gs-glide-ms": `${glideDuration}ms`,
            }}
          >
            <div
              ref={listRef}
              id={listboxId}
              role="listbox"
              aria-label={ariaLabel}
              className="glide-select-list"
              onMouseEnter={() => setPointerInside(true)}
              onMouseLeave={() => {
                setPointerInside(false);
                if (!rememberPosition) {
                  setHighlightedIndex(selectedIndex);
                }
              }}
            >
              <div
                className="glide-select-pill"
                aria-hidden="true"
                style={{
                  transform: `translate3d(0, ${pillRect.top}px, 0)`,
                  height: `${pillRect.height}px`,
                  opacity: pillOpacity,
                }}
              />

              {normalized.map((opt, idx) => {
                const isSelected = opt.value === currentValue;
                return (
                  <button
                    key={opt.value}
                    ref={(el) => {
                      rowRefs.current[idx] = el;
                    }}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={opt.disabled}
                    className={`glide-select-option${isSelected ? " is-selected" : ""}`}
                    style={{
                      minHeight: `${spec.rowHeight}px`,
                      fontSize: `${spec.fontSize}px`,
                      padding: `4px ${spec.padX}px`,
                    }}
                    onMouseEnter={() => {
                      if (!opt.disabled) {
                        setHighlightedIndex(idx);
                      }
                    }}
                    onClick={() => commitSelection(opt)}
                  >
                    <span className="glide-select-option-main">
                      {opt.color && (
                        <span
                          className="glide-select-dot"
                          style={{ background: opt.color }}
                          aria-hidden="true"
                        />
                      )}
                      <span className="glide-select-option-label">{opt.label}</span>
                    </span>

                    <span className="glide-select-option-meta">
                      {showTags && opt.tag && (
                        <span className="glide-select-tag">{opt.tag}</span>
                      )}
                      <span className="glide-select-check" aria-hidden="true">
                        {isSelected && (
                          <HugeiconsIcon
                            icon={Tick02Icon}
                            size={spec.iconSize}
                            color={accentColor}
                            strokeWidth={2}
                          />
                        )}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
