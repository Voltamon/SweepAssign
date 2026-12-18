import { useCallback, useEffect, useState } from "react";

const GEOLOCATION_OPTIONS = {
  enableHighAccuracy: true,
  maximumAge: 5000,
  timeout: 15000,
};

function mapGeoError(err) {
  if (!err) return { status: "error", message: "Unable to fetch your location." };
  if (err.code === 1) {
    return {
      status: "denied",
      message: "Location permission denied. Allow GPS to mark houses done.",
    };
  }
  if (err.code === 2) {
    return {
      status: "unavailable",
      message: "GPS location unavailable. Check device location settings.",
    };
  }
  if (err.code === 3) {
    return {
      status: "error",
      message: "Location request timed out. Tap Retry.",
    };
  }
  return {
    status: "error",
    message: err.message || "Unable to fetch your location.",
  };
}

export function useWorkerLocation(enabled) {
  const [position, setPosition] = useState(null);
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState(null);
  const [watchKey, setWatchKey] = useState(0);

  const refresh = useCallback(() => {
    setWatchKey((k) => k + 1);
  }, []);

  useEffect(() => {
    if (!enabled) {
      setPosition(null);
      setStatus("idle");
      setError(null);
      return undefined;
    }

    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setPosition(null);
      setStatus("unavailable");
      setError("Geolocation is not supported on this browser.");
      return undefined;
    }

    setStatus((prev) => (prev === "ready" ? "ready" : "locating"));
    setError(null);

    const onSuccess = (pos) => {
      setPosition({
        lat: pos.coords.latitude,
        lon: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
        timestamp: pos.timestamp,
      });
      setStatus("ready");
      setError(null);
    };

    const onError = (err) => {
      const mapped = mapGeoError(err);
      setStatus(mapped.status);
      setError(mapped.message);
      if (mapped.status === "denied") {
        setPosition(null);
      }
    };

    const watchId = navigator.geolocation.watchPosition(
      onSuccess,
      onError,
      GEOLOCATION_OPTIONS
    );
    const intervalId = window.setInterval(() => {
      navigator.geolocation.getCurrentPosition(
        onSuccess,
        onError,
        GEOLOCATION_OPTIONS
      );
    }, 5000);

    return () => {
      navigator.geolocation.clearWatch(watchId);
      window.clearInterval(intervalId);
    };
  }, [enabled, watchKey]);

  return {
    position,
    status,
    error,
    refresh,
  };
}
