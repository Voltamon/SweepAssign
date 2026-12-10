import { useEffect, useState } from "react";

export function LoginScreen({ apiAvailable, apiError, route, onLogin }) {
  const lockedUsername =
    route?.kind === "worker"
      ? route.workerCode
      : route?.kind === "supervisor"
        ? "supervisor"
        : null;

  const [username, setUsername] = useState(lockedUsername || "");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    setUsername(lockedUsername || "");
    setPassword("");
    setError(null);
  }, [lockedUsername, route?.pathname]);

  const effectiveUsername = lockedUsername || username;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    const trimmed = effectiveUsername.trim().toLowerCase();
    if (route?.kind === "worker" && trimmed !== route.workerCode) {
      setError(`This route only allows worker "${route.workerCode}".`);
      return;
    }
    if (route?.kind === "supervisor" && trimmed !== "supervisor") {
      setError("This route only allows supervisor access.");
      return;
    }
    if (route?.kind === "worker-index" && trimmed === "supervisor") {
      setError("Supervisor accounts must sign in at /supervisor.");
      return;
    }

    setSubmitting(true);
    try {
      await onLogin(trimmed, password);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  let heading = "Field Assignments";
  let subtitle = "Sign in with your supervisor or worker account";
  let scopeBadge = null;

  if (route?.kind === "supervisor") {
    heading = "Supervisor Portal";
    subtitle = "Protected supervisor route — supervisor account required";
    scopeBadge = "/supervisor";
  } else if (route?.kind === "worker") {
    heading = `Worker ${route.workerCode.toUpperCase()}`;
    subtitle = `Sign in as ${route.workerCode} to open assigned houses`;
    scopeBadge = route.pathname;
  } else if (route?.kind === "worker-index") {
    heading = "Worker Portal";
    subtitle = "Sign in with your worker ID (e.g. ca-w1)";
    scopeBadge = "/worker";
  }

  return (
    <div className="login-screen">
      <div className="login-card">
        <div className="login-head">
          {scopeBadge && <span className="route-access-badge">{scopeBadge}</span>}
          <h1>{heading}</h1>
          <p className="muted">{subtitle}</p>
        </div>

        {!apiAvailable && (
          <p className="error-banner">
            API offline{apiError ? `: ${apiError}` : ""}. Start{" "}
            <code>node database/app.js</code>
          </p>
        )}

        <form className="login-form" onSubmit={handleSubmit}>
          <div className="form-row">
            <label className="section-label" htmlFor="login-username">
              Username
            </label>
            <input
              id="login-username"
              type="text"
              className="text-input"
              autoComplete="username"
              placeholder={route?.kind === "worker-index" ? "ca-w1" : "supervisor or ca-w1"}
              value={effectiveUsername}
              onChange={(e) => {
                if (!lockedUsername) setUsername(e.target.value);
              }}
              readOnly={Boolean(lockedUsername)}
              autoFocus={!lockedUsername}
              required
            />
          </div>

          <div className="form-row">
            <label className="section-label" htmlFor="login-password">
              Password
            </label>
            <input
              id="login-password"
              type="password"
              className="text-input"
              autoComplete="current-password"
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoFocus={Boolean(lockedUsername)}
              required
            />
          </div>

          {error && <p className="error-banner">{error}</p>}

          <button type="submit" className="primary-btn" disabled={submitting}>
            {submitting ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </div>
    </div>
  );
}
