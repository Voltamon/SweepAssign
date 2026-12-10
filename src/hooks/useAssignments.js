import { useCallback, useEffect, useMemo, useState } from "react";
import {
  batchAssignBuildings,
  batchUnassignBuildings,
  deleteSingleAssignment,
  fetchAssignments,
  fetchWorkers,
  renameWorker,
  updateWorkerBuildingProgress,
  upsertSingleAssignment,
} from "../services/assignmentService.js";

export function useAssignments(user) {
  const userId = user?.id ?? null;
  const [workers, setWorkers] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [apiAvailable, setApiAvailable] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const refresh = useCallback(async () => {
    if (!userId) {
      setWorkers([]);
      setAssignments([]);
      setError(null);
      return;
    }
    try {
      const [nextWorkers, nextAssignments] = await Promise.all([
        fetchWorkers(),
        fetchAssignments(),
      ]);
      setWorkers(nextWorkers);
      setAssignments(nextAssignments);
      setApiAvailable(true);
      setError(null);
    } catch (err) {
      setApiAvailable(false);
      setError(err.message);
    }
  }, [userId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const assignmentsByTag = useMemo(() => {
    const map = new Map();
    for (const a of assignments) {
      map.set(a.tag, a);
    }
    return map;
  }, [assignments]);

  const runMutation = useCallback(
    async (fn) => {
      setSaving(true);
      setError(null);
      try {
        const res = await fn();
        await refresh();
        return res;
      } catch (err) {
        setError(err.message);
        throw err;
      } finally {
        setSaving(false);
      }
    },
    [refresh]
  );

  const assignFence = useCallback(
    (items, workerId, overwrite) =>
      runMutation(() => batchAssignBuildings({ items, workerId, overwrite })),
    [runMutation]
  );

  const unassignFence = useCallback(
    (tags) => runMutation(() => batchUnassignBuildings(tags)),
    [runMutation]
  );

  const saveSingleAssignment = useCallback(
    (tag, payload) => runMutation(() => upsertSingleAssignment(tag, payload)),
    [runMutation]
  );

  const saveOwnProgress = useCallback(
    (tag, payload) => runMutation(() => updateWorkerBuildingProgress(tag, payload)),
    [runMutation]
  );

  const removeSingleAssignment = useCallback(
    (tag) => runMutation(() => deleteSingleAssignment(tag)),
    [runMutation]
  );

  const updateWorkerName = useCallback(
    (workerId, name) => runMutation(() => renameWorker(workerId, name)),
    [runMutation]
  );

  return {
    workers,
    assignments,
    assignmentsByTag,
    totalAssigned: assignments.length,
    apiAvailable,
    saving,
    error,
    refresh,
    assignFence,
    unassignFence,
    saveSingleAssignment,
    saveOwnProgress,
    removeSingleAssignment,
    updateWorkerName,
  };
}
