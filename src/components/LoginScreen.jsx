import { useEffect, useState } from "react";
import { getGoogleLoginUrl } from "../services/authService.js";

function GoogleIcon() {
  return (
    <svg className="google-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.5 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12S6.8 21.5 12 21.5c6.9 0 9.1-4.8 9.1-7.3 0-.5-.1-.9-.1-1.3H12z"
      />
      <path
        fill="#4285F4"
        d="M21.1 14.2c0-.5-.1-.9-.1-1.3H12v3.9h5.5c-.3 1.2-1 2.2-2.1 2.9l3.3 2.6c1.9-1.8 2.4-4.5 2.4-8.1z"
      />
      <path
        fill="#FBBC05"
        d="M6 14.3a5.8 5.8 0 0 1 0-4.6L2.7 7.1a9.5 9.5 0 0 0 0 9.8L6 14.3z"
      />
      <path
        fill="#34A853"
        d="M12 21.5c2.6 0 4.8-.9 6.4-2.3l-3.3-2.6c-.9.6-2 .9-3.1.9-2.4 0-4.5-1.6-5.2-3.8l-3.4 2.6C5 19.4 8.2 21.5 12 21.5z"
      />
    </svg>
  );
}

export function LoginScreen({
  apiAvailable,
  apiError,
  route,
  pwaInstall = null,
  onLogin,
}) {
  const lockedUsername =
    route?.kind === "worker"
      ? route.workerCode
      : route?.kind === "supervisor"
        ? "supervisor"
        : route?.kind === "chairperson"
          ? "chairperson"
          : null;

  const [username, setUsername] = useState(lockedUsername || "");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    setUsername(lockedUsername || "");
    setPassword("");
    const params = new URLSearchParams(window.location.search);
    const oauthErr = params.get("auth_error");
    if (oauthErr) {
      setError(oauthErr);
      params.delete("auth_error");
      const qs = params.toString();
      const cleanedUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
      window.history.replaceState(null, "", cleanedUrl);
    } else {
      setError(null);
    }
  }, [lockedUsername, route?.pathname]);

  const effectiveUsername = lockedUsername || username;

  const handleGoogleLogin = () => {
    setError(null);
    const redirectPath = route?.pathname || "/";
    window.location.assign(
      getGoogleLoginUrl({
        redirectPath,
        expectedUsername: lockedUsername,
      })
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    const trimmed = effectiveUsername.trim().toLowerCase();
    if (route?.kind === "worker" && trimmed !== route.workerCode) {
      setError(`This route only allows worker "${route.workerCode}".`);
      return;
    }
    if (route?.kind === "chairperson" && trimmed !== "chairperson") {
      setError("This route only allows chairperson access.");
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

  if (route?.kind === "chairperson") {
    heading = "Chairperson Portal";
    subtitle = "Protected borough route — chairperson account required";
    scopeBadge = "/chairperson";
  } else if (route?.kind === "supervisor") {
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
            Unable to reach API server{apiError ? `: ${apiError}` : "."}
          </p>
        )}

        <button
          type="button"
          className="google-btn"
          disabled={submitting || !apiAvailable}
          onClick={handleGoogleLogin}
        >
          <GoogleIcon />
          <span>Continue with Google</span>
        </button>

        <div className="login-divider" aria-hidden="true">
          <span>or</span>
        </div>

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

        {pwaInstall?.canInstall && (
          <div className="pwa-install-box">
            <button
              type="button"
              className="secondary-btn full-width-btn"
              onClick={pwaInstall.promptInstall}
            >
              Install Worker App
            </button>
            {pwaInstall.showIosHint && (
              <p className="muted pwa-ios-hint">
                In Safari, tap <strong>Share</strong> then{" "}
                <strong>Add to Home Screen</strong>.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
