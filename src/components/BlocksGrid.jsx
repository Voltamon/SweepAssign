import { useEffect, useMemo } from "react";
import {
  BLOCK_COLORS,
  BOROUGHS,
  BUILDING_STYLE,
  WARDS,
  getWardForBlock,
} from "../config/mapConfig.js";
import GlideSelect from "./GlideSelect.jsx";

export function BlocksGrid({ blocks, activeBlock, lockedWardId = null, onSelectBlock }) {
  const activeWard = useMemo(
    () =>
      lockedWardId
        ? WARDS.find((w) => w.id === lockedWardId) || WARDS[0]
        : getWardForBlock(activeBlock),
    [lockedWardId, activeBlock]
  );

  const blocksByCode = useMemo(() => {
    const map = new Map();
    for (const bf of blocks) {
      const code = bf.properties?.block;
      if (code) map.set(code, bf);
    }
    return map;
  }, [blocks]);

  const wardOptions = useMemo(
    () =>
      WARDS.map((w) => {
        const houseSum = w.blocks.reduce(
          (sum, code) => sum + (blocksByCode.get(code)?.properties?.count ?? 0),
          0
        );
        return {
          value: w.id,
          label: w.label,
          tag: String(houseSum),
        };
      }),
    [blocksByCode]
  );

  const blockOptions = useMemo(
    () =>
      activeWard.blocks
        .map((code) => blocksByCode.get(code))
        .filter(Boolean)
        .map((bf) => {
          const p = bf.properties || {};
          return {
            value: p.block,
            label: `Block ${p.block}`,
            tag: String(p.count ?? 0),
            color: BLOCK_COLORS[p.block] || BUILDING_STYLE.defaultFillColor,
            feature: bf,
          };
        }),
    [activeWard, blocksByCode]
  );

  const activeFeature = blocksByCode.get(activeBlock);

  useEffect(() => {
    if (!lockedWardId) return;
    if (activeWard.blocks.includes(activeBlock)) return;
    for (const code of activeWard.blocks) {
      const feat = blocksByCode.get(code);
      if (feat) {
        onSelectBlock(feat);
        return;
      }
    }
  }, [lockedWardId, activeWard, activeBlock, blocksByCode, onSelectBlock]);

  const handleWardChange = (wardId) => {
    const nextWard = WARDS.find((w) => w.id === wardId);
    if (!nextWard) return;
    if (nextWard.blocks.includes(activeBlock)) return;
    for (const code of nextWard.blocks) {
      const feat = blocksByCode.get(code);
      if (feat) {
        onSelectBlock(feat);
        return;
      }
    }
  };

  const activeBorough = BOROUGHS[0];

  return (
    <div className="section">
      <div className="section-row">
        <label className="section-label" htmlFor={lockedWardId ? "sidebar-block-select" : "sidebar-ward-select"}>
          {lockedWardId ? `${activeBorough.label} · ${activeWard.label}` : `${activeBorough.label} · Ward & Block`}
        </label>
        {activeFeature?.properties?.count && (
          <span className="muted">
            {activeFeature.properties.count.toLocaleString()} houses
          </span>
        )}
      </div>

      <div className="btn-row">
        {!lockedWardId && (
          <div style={{ flex: 1, minWidth: 0 }}>
            <GlideSelect
              id="sidebar-ward-select"
              options={wardOptions}
              value={activeWard.id}
              placeholder="Select ward"
              ariaLabel="Select active ward"
              showTags
              fullWidth
              accentColor="#8ec07c"
              surfaceColor="#3c3836"
              highlightColor="#504945"
              textColor="#ebdbb2"
              size="md"
              radius={6}
              menuWidth={160}
              placement="bottom"
              align="left"
              popDuration={180}
              glideDuration={220}
              rememberPosition
              disabled={wardOptions.length === 0}
              onChange={(val) => handleWardChange(val)}
            />
          </div>
        )}

        <div style={{ flex: 1, minWidth: 0 }}>
          <GlideSelect
            id="sidebar-block-select"
            options={blockOptions}
            value={activeBlock || ""}
            placeholder="Select block"
            ariaLabel="Select active block"
            showTags
            fullWidth
            accentColor="#8ec07c"
            surfaceColor="#3c3836"
            highlightColor="#504945"
            textColor="#ebdbb2"
            size="md"
            radius={6}
            menuWidth={160}
            placement="bottom"
            align="right"
            popDuration={180}
            glideDuration={220}
            rememberPosition
            disabled={blockOptions.length === 0}
            onChange={(_val, opt) => {
              if (opt?.feature) onSelectBlock(opt.feature);
            }}
          />
        </div>
      </div>
    </div>
  );
}
