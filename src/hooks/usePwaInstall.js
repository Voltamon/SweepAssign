import { useCallback, useEffect, useState } from "react";

function detectStandalone() {
  if (typeof window === "undefined") return false;
  return Boolean(
    window.matchMedia?.("(display-mode: standalone)")?.matches ||
      window.navigator?.standalone === true
  );
}

function detectIosBrowser() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  const isIosDevice =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return isIosDevice;
}

function syncWorkerManifestTags(enabled) {
  if (typeof document === "undefined") return;
  const existingManifest = document.querySelector('link[rel="manifest"]');
  const existingAppleIcon = document.querySelector('link[rel="apple-touch-icon"]');
  if (enabled) {
    if (!existingManifest) {
      const link = document.createElement("link");
      link.rel = "manifest";
      link.href = "/worker-manifest.webmanifest";
      document.head.appendChild(link);
    }
    if (!existingAppleIcon) {
      const apple = document.createElement("link");
      apple.rel = "apple-touch-icon";
      apple.href = "/icons/apple-touch-icon.png";
      document.head.appendChild(apple);
    }
  } else {
    if (existingManifest) existingManifest.remove();
    if (existingAppleIcon) existingAppleIcon.remove();
  }
}

export function useWorkerPwa(enabled) {
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [isStandalone, setIsStandalone] = useState(detectStandalone);
  const [showIosHint, setShowIosHint] = useState(false);

  const isIos = detectIosBrowser();

  useEffect(() => {
    syncWorkerManifestTags(enabled);
    if (!enabled) {
      setShowIosHint(false);
      return;
    }
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/worker" }).catch(() => {});
    }
  }, [enabled]);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;

    const mq = window.matchMedia?.("(display-mode: standalone)");
    const updateStandalone = () => setIsStandalone(detectStandalone());
    mq?.addEventListener?.("change", updateStandalone);

    const onBeforeInstall = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    const onInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
      setShowIosHint(false);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);

    return () => {
      mq?.removeEventListener?.("change", updateStandalone);
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const promptInstall = useCallback(async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      try {
        const choice = await deferredPrompt.userChoice;
        if (choice?.outcome === "accepted") {
          setDeferredPrompt(null);
        }
      } catch {
      }
      return;
    }
    if (isIos) {
      setShowIosHint((prev) => !prev);
    }
  }, [deferredPrompt, isIos]);

  const canInstall = Boolean(enabled && !isStandalone && (deferredPrompt || isIos));

  return {
    isStandalone,
    canInstall,
    isIos,
    showIosHint,
    promptInstall,
    dismissIosHint: () => setShowIosHint(false),
  };
}
