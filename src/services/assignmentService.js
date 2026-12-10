import { apiRequest } from "./apiClient.js";

export async function fetchWorkers(blockCode = null) {
  const qs = blockCode ? `?block=${encodeURIComponent(blockCode)}` : "";
  const data = await apiRequest(`/api/workers${qs}`);
  return data.workers || [];
}

export async function renameWorker(workerId, name) {
  const data = await apiRequest(`/api/workers/${workerId}`, {
    method: "PATCH",
    body: JSON.stringify({ name }),
  });
  return data.worker;
}

export async function fetchAssignments() {
  const data = await apiRequest("/api/assignments");
  return data.assignments || [];
}

export async function batchAssignBuildings({ items, workerId, status = "assigned", overwrite = false }) {
  return apiRequest("/api/assignments/batch", {
    method: "POST",
    body: JSON.stringify({
      action: "assign",
      workerId,
      items,
      status,
      overwrite,
    }),
  });
}

export async function batchUnassignBuildings(tags) {
  return apiRequest("/api/assignments/batch", {
    method: "POST",
    body: JSON.stringify({
      action: "unassign",
      tags,
    }),
  });
}

export async function upsertSingleAssignment(
  tag,
  { blockCode, osmId, workerId, status, wasteType, notes }
) {
  const encoded = encodeURIComponent(tag);
  const data = await apiRequest(`/api/assignments/${encoded}`, {
    method: "PATCH",
    body: JSON.stringify({ blockCode, osmId, workerId, status, wasteType, notes }),
  });
  return data.assignment;
}

export async function updateWorkerBuildingProgress(tag, { status, wasteType, notes }) {
  const encoded = encodeURIComponent(tag);
  const data = await apiRequest(`/api/assignments/${encoded}`, {
    method: "PATCH",
    body: JSON.stringify({ status, wasteType, notes }),
  });
  return data.assignment;
}

export async function deleteSingleAssignment(tag) {
  const encoded = encodeURIComponent(tag);
  return apiRequest(`/api/assignments/${encoded}`, { method: "DELETE" });
}

export function sortAssignmentsByRouteOrder(assignments, orderedTags = []) {
  const stopOrder = new Map();
  if (orderedTags?.length) {
    orderedTags.forEach((tag, idx) => stopOrder.set(tag, idx));
  }
  return [...assignments].sort((a, b) => {
    const sa = stopOrder.get(a.tag);
    const sb = stopOrder.get(b.tag);
    if (sa !== undefined && sb !== undefined) return sa - sb;
    if (sa !== undefined) return -1;
    if (sb !== undefined) return 1;
    return a.tag.localeCompare(b.tag);
  });
}
