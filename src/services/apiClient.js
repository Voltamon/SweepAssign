const unauthorizedListeners = new Set();

export function subscribeUnauthorized(listener) {
  unauthorizedListeners.add(listener);
  return () => unauthorizedListeners.delete(listener);
}

export async function apiRequest(url, options = {}) {
  const { suppressUnauthorizedEvent = false, ...fetchOpts } = options;
  const resp = await fetch(url, {
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(fetchOpts.headers || {}),
    },
    ...fetchOpts,
  });

  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    if (resp.status === 401 && !suppressUnauthorizedEvent) {
      for (const listener of unauthorizedListeners) {
        listener();
      }
    }
    throw new Error(payload.error || `API request failed (HTTP ${resp.status})`);
  }
  return payload;
}
