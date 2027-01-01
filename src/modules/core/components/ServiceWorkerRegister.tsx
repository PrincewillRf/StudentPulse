"use client";

import { useEffect } from "react";
import {
  SERVICE_WORKER_PATH,
  shouldRegisterServiceWorker,
} from "../pwa";

/**
 * Registers the production service worker after page load so it never competes
 * with first paint on low-end phones. Registration failures are swallowed —
 * the app must work identically with or without a worker.
 */
export function ServiceWorkerRegister() {
  useEffect(() => {
    const supported = shouldRegisterServiceWorker({
      isProduction: process.env.NODE_ENV === "production",
      hasServiceWorker:
        typeof navigator !== "undefined" && "serviceWorker" in navigator,
      isSecureContext:
        typeof window !== "undefined" && window.isSecureContext,
    });
    if (!supported) return;

    const register = () => {
      navigator.serviceWorker
        .register(SERVICE_WORKER_PATH, { scope: "/", updateViaCache: "none" })
        .catch(() => {
          // Non-fatal: offline support is progressive enhancement only.
        });
    };

    if (document.readyState === "complete") {
      register();
      return;
    }
    window.addEventListener("load", register, { once: true });
    return () => window.removeEventListener("load", register);
  }, []);

  return null;
}
