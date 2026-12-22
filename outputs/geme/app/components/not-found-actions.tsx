"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./geme-not-found.module.css";

const REDIRECT_MS = 3000;

export function NotFoundActions({ product }: { product: boolean }) {
  const router = useRouter();
  const timeout = useRef<number | null>(null);
  const interval = useRef<number | null>(null);
  const [seconds, setSeconds] = useState(3);
  const [stopped, setStopped] = useState(false);
  const clearTimers = useCallback(() => {
    if (timeout.current !== null) window.clearTimeout(timeout.current);
    if (interval.current !== null) window.clearInterval(interval.current);
    timeout.current = null;
    interval.current = null;
  }, []);
  const stop = useCallback(() => { clearTimers(); setStopped(true); }, [clearTimers]);

  useEffect(() => {
    if (!product || stopped) return;
    const deadline = Date.now() + REDIRECT_MS;
    interval.current = window.setInterval(() => setSeconds(Math.max(1, Math.ceil((deadline - Date.now()) / 1000))), 100);
    timeout.current = window.setTimeout(() => { clearTimers(); router.replace("/"); }, REDIRECT_MS);
    // Also stop when the browser restores this document from its back/forward cache.
    window.addEventListener("pagehide", clearTimers);
    return () => { clearTimers(); window.removeEventListener("pagehide", clearTimers); };
  }, [product, stopped, router, clearTimers]);

  return <>
    <div className={styles.actions}>
      <Link href="/san-pham" className={styles.primary} onNavigate={stop}>{product ? "Xem các mẫu khác" : "Khám phá sản phẩm"}</Link>
      <Link href="/" className={styles.home} onNavigate={stop}>Về trang chủ</Link>
    </div>
    {product && <div className={styles.timer}>
      <span>{stopped ? "Đã dừng tự chuyển trang." : `Tự động về trang chủ sau ${seconds} giây.`}</span>
      <button type="button" onClick={stop} disabled={stopped}>Ở lại trang này</button>
    </div>}
  </>;
}
