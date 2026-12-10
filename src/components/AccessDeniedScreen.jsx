import { getDefaultRouteForUser } from "../utils/routeAccess.js";

export function AccessDeniedScreen({ user, route, onNavigate, onLogout }) {
  const defaultRoute = user ? getDefaultRouteForUser(user) : "/";
  const isUnknown = route?.kind === "unknown";
  const signedInCode = user?.username || "";

  let reason = "This route is not recognized.";
  if (!isUnknown && user) {
    if (route?.kind === "supervisor") {
      reason = `Signed in as worker "${signedInCode}". Supervisor portal requires supervisor access.`;
    } else if (route?.kind === "worker") {
      reason = `Signed in as "${signedInCode}". Access to /worker/${route.workerCode} is restricted to ${route.workerCode}.`;
    } else if (route?.kind === "worker-index") {
      reason = `Signed in as "${signedInCode}". Worker portal routes require a worker account.`;
    }
  }

  return (
    <div className="login-screen">
      <div className="login-card access-denied-card">
        <div className="login-head">
          <span className="route-access-badge route-access-denied">
            {isUnknown ? "404 · Route Not Found" : "403 · Access Protected"}
          </span>
          <h1>{isUnknown ? "Invalid Route" : "Access Denied"}</h1>
          <p className="muted">{reason}</p>
        </div>

        <div className="access-denied-meta">
          <span className="section-label">Requested path</span>
          <code>{route?.pathname || "/"}</code>
        </div>

        <div className="access-denied-actions">
          <button
            type="button"
            className="primary-btn"
            onClick={() => onNavigate(defaultRoute)}
          >
            {user ? `Go to ${defaultRoute}` : "Go to Sign In"}
          </button>
          {user && onLogout && (
            <button
              type="button"
              className="secondary-btn"
              onClick={onLogout}
            >
              Sign out
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
