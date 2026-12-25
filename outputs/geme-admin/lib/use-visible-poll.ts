"use client";

import { useEffect, useRef } from "react";

/** Poll only while the page is visible and online. Slow requests never overlap. */
export function useVisiblePoll(enabled: boolean, interval: number, refresh: () => Promise<void>) {
  const latest = useRef(refresh);
  useEffect(() => { latest.current = refresh; }, [refresh]);
  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let running = false;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      if (stopped || running || document.hidden || !navigator.onLine) return;
      running = true;
      try { await latest.current(); failures = 0; } catch { failures = Math.min(failures + 1, 4); }
      finally {
        running = false;
        if (!stopped && !document.hidden && navigator.onLine) timer = setTimeout(tick, Math.min(interval * 2 ** failures, 120_000));
      }
    };
    const wake = () => {
      clearTimeout(timer);
      if (!document.hidden && navigator.onLine) void tick();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    window.addEventListener("offline", wake);
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      window.removeEventListener("offline", wake);
    };
  }, [enabled, interval]);
}
