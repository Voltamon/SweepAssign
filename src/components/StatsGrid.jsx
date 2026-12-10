export function StatsGrid({ totalBuildings, totalAssigned, totalBlocks }) {
  return (
    <div className="stats-grid stats-grid-3" aria-label="Dataset summary">
      <div className="stat-card">
        <span className="stat-label">Buildings</span>
        <strong className="stat-value">
          {totalBuildings !== null ? totalBuildings.toLocaleString() : "—"}
        </strong>
      </div>
      <div className="stat-card">
        <span className="stat-label">Assigned</span>
        <strong className="stat-value">
          {totalAssigned !== null ? totalAssigned.toLocaleString() : "—"}
        </strong>
      </div>
      <div className="stat-card">
        <span className="stat-label">Blocks</span>
        <strong className="stat-value">
          {totalBlocks !== null ? totalBlocks.toLocaleString() : "—"}
        </strong>
      </div>
    </div>
  );
}
