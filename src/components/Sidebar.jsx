import { AccountBar } from "./AccountBar.jsx";
import { BlocksGrid } from "./BlocksGrid.jsx";
import { LayerControls } from "./LayerControls.jsx";
import { SelectionPanel } from "./SelectionPanel.jsx";
import { StatsGrid } from "./StatsGrid.jsx";
import { WorkersPanel } from "./WorkersPanel.jsx";

export function Sidebar({
  user,
  totalBuildings,
  totalAssigned,
  blocks,
  activeBlock,
  activeBlockFeature,
  workers,
  assignments,
  assignmentsByTag,
  focusedWorkerId,
  selectedTag,
  apiAvailable,
  saving,
  selectedFeatures,
  selectedFeature,
  colorMode,
  showBlocks,
  showLabels,
  routeEnabled,
  includeCompleted,
  route,
  routesByWorkerId,
  routeLoading,
  routeError,
  onSelectBlock,
  onFocusWorker,
  onRenameWorker,
  onSelectHouseTag,
  onClearSelection,
  onAssignSelected,
  onUnassignSelected,
  onToggleRoute,
  onToggleIncludeCompleted,
  onChangeColorMode,
  onToggleBlocks,
  onToggleLabels,
  onOpenSettings,
  onOpenWardSupervisors,
  onLogout,
}) {
  const isChairperson = user?.role === "chairperson";
  return (
    <aside className="sidebar" aria-label="Map controls">
      <StatsGrid
        totalBuildings={totalBuildings}
        totalAssigned={apiAvailable ? totalAssigned : null}
        totalBlocks={blocks.length || null}
      />

      <BlocksGrid
        blocks={blocks}
        activeBlock={activeBlock}
        lockedWardId={user?.role === "supervisor" ? user?.ward_id || null : null}
        onSelectBlock={onSelectBlock}
      />

      <WorkersPanel
        workers={workers}
        assignments={assignments}
        activeBlock={activeBlock}
        focusedWorkerId={focusedWorkerId}
        selectedTag={selectedTag}
        apiAvailable={apiAvailable}
        routesByWorkerId={routesByWorkerId}
        routeLoading={routeLoading}
        onFocusWorker={onFocusWorker}
        onRenameWorker={onRenameWorker}
        onSelectHouseTag={onSelectHouseTag}
      />

      {!isChairperson && (
        <SelectionPanel
          activeBlock={activeBlock}
          selectedFeatures={selectedFeatures}
          selectedFeature={selectedFeature}
          workers={workers}
          focusedWorkerId={focusedWorkerId}
          assignmentsByTag={assignmentsByTag}
          apiAvailable={apiAvailable}
          saving={saving}
          onClearSelection={onClearSelection}
          onAssignSelected={onAssignSelected}
          onUnassignSelected={onUnassignSelected}
        />
      )}

      <LayerControls
        colorMode={colorMode}
        showBlocks={showBlocks}
        showLabels={showLabels}
        routeEnabled={routeEnabled}
        route={route}
        routeLoading={routeLoading}
        routeError={routeError}
        includeCompleted={includeCompleted}
        onChangeColorMode={onChangeColorMode}
        onToggleBlocks={onToggleBlocks}
        onToggleLabels={onToggleLabels}
        onToggleRoute={onToggleRoute}
        onToggleIncludeCompleted={onToggleIncludeCompleted}
      />

      {isChairperson && onOpenWardSupervisors && (
        <div className="section">
          <button
            type="button"
            className="mini-btn"
            style={{ width: "100%", padding: "7px 10px", textAlign: "center" }}
            onClick={onOpenWardSupervisors}
          >
            Manage Supervisors
          </button>
        </div>
      )}

      <AccountBar
        user={user}
        onOpenSettings={onOpenSettings}
        onLogout={onLogout}
      />
    </aside>
  );
}
