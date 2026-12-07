"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

const CACHE_IDLE_TTL_MS = 10 * 60 * 1000;
const INACTIVE_AT_KEY = "geme:product-cache-inactive-at-v1";

function isProductRoute(pathname: string) {
  return pathname === "/san-pham" || pathname.startsWith("/san-pham/");
}

export function StorefrontCacheLifecycle() {
  const pathname = usePathname();
  const previousPathname = useRef(pathname);

  useEffect(() => {
    const readInactiveAt = () => {
      try {
        const value = Number(sessionStorage.getItem(INACTIVE_AT_KEY));
        return Number.isFinite(value) && value > 0 ? value : 0;
      } catch {
        return 0;
      }
    };
    const clearInactiveAt = () => {
      try { sessionStorage.removeItem(INACTIVE_AT_KEY); } catch { /* Storage may be disabled. */ }
    };
    const markInactive = () => {
      try {
        if (!sessionStorage.getItem(INACTIVE_AT_KEY)) {
          sessionStorage.setItem(INACTIVE_AT_KEY, String(Date.now()));
        }
      } catch { /* Storage may be disabled. */ }
    };
    const expireIfIdle = () => {
      const inactiveAt = readInactiveAt();
      if (!isProductRoute(pathname) || !inactiveAt) return;
      clearInactiveAt();
      if (Date.now() - inactiveAt >= CACHE_IDLE_TTL_MS) {
        window.location.reload();
      }
    };

    const previousPath = previousPathname.current;
    if (isProductRoute(previousPath) && !isProductRoute(pathname)) markInactive();
    if (!isProductRoute(previousPath) && isProductRoute(pathname)) expireIfIdle();
    previousPathname.current = pathname;

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden" && isProductRoute(pathname)) markInactive();
      else expireIfIdle();
    };
    const handlePageHide = () => {
      if (isProductRoute(pathname)) markInactive();
    };
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) expireIfIdle();
      else {
        const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
        if (navigation?.type !== "back_forward") expireIfIdle();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, [pathname]);

  return null;
}
