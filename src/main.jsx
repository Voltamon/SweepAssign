import "maplibre-gl/dist/maplibre-gl.css";
import { Component, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.jsx";
import "./styles.css";

if (
  typeof window !== "undefined" &&
  "serviceWorker" in navigator &&
  window.location.pathname.toLowerCase().startsWith("/worker")
) {
  navigator.serviceWorker.register("/sw.js", { scope: "/worker" }).catch(() => {});
}

class AppErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="login-screen">
          <div className="login-card access-denied-card">
            <div className="login-head">
              <h1>Unable to load view</h1>
              <p className="muted">
                {this.state.error?.message || "An unexpected rendering error occurred."}
              </p>
            </div>
            <button
              type="button"
              className="primary-btn"
              onClick={() => window.location.reload()}
            >
              Reload
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>
);
