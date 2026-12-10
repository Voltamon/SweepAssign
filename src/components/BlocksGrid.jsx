import { useMemo } from "react";
import { BLOCK_COLORS, BUILDING_STYLE } from "../config/mapConfig.js";
import GlideSelect from "./GlideSelect.jsx";

export function BlocksGrid({ blocks, activeBlock, onSelectBlock }) {
  const blockOptions = useMemo(
    () =>
      blocks.map((bf) => {
        const p = bf.properties || {};
        return {
          value: p.block,
          label: `Block ${p.block}`,
          tag: String(p.count ?? 0),
          color: BLOCK_COLORS[p.block] || BUILDING_STYLE.defaultFillColor,
          feature: bf,
        };
      }),
    [blocks]
  );

  const activeFeature = blocks.find((b) => b.properties?.block === activeBlock);

  return (
    <div className="section">
      <div className="section-row">
        <label className="section-label" htmlFor="sidebar-block-select">
          Block
        </label>
        {activeFeature?.properties?.count && (
          <span className="muted">
            {activeFeature.properties.count.toLocaleString()} houses
          </span>
        )}
      </div>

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
        menuWidth={328}
        placement="bottom"
        align="left"
        popDuration={180}
        glideDuration={220}
        rememberPosition
        disabled={blockOptions.length === 0}
        onChange={(_val, opt) => {
          if (opt?.feature) onSelectBlock(opt.feature);
        }}
      />
    </div>
  );
}
