import { apiRequest } from "./apiClient.js";

export async function fetchWorkerRoute({
  workerId = null,
  includeCompleted = false,
  startTag = null,
} = {}) {
  const params = new URLSearchParams();
  if (workerId !== null && workerId !== undefined) {
    params.set("workerId", String(workerId));
  }
  params.set("includeCompleted", includeCompleted ? "true" : "false");
  if (startTag) {
    params.set("startTag", startTag);
  }
  return apiRequest(`/api/route?${params.toString()}`);
}
