"use client";

import { useRef } from "react";
import type { MouseEvent, PointerEvent } from "react";

export function useGallerySwipe(navigate: (direction: -1 | 1) => void, enabled: boolean, onTap?: () => void) {
  const start = useRef<{ id: number; x: number; y: number } | null>(null);
  const suppressClick = useRef(false);
  function onPointerDown(event: PointerEvent<HTMLElement>) {
    if (!event.isPrimary) { start.current = null; suppressClick.current = true; return; }
    suppressClick.current = false;
    start.current = null;
    if ((!enabled && !onTap) || event.pointerType === "mouse") return;
    start.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
  }
  function onPointerMove(event: PointerEvent<HTMLElement>) {
    const gesture = start.current;
    if (gesture?.id === event.pointerId && (Math.abs(event.clientX - gesture.x) > 10 || Math.abs(event.clientY - gesture.y) > 10)) suppressClick.current = true;
  }
  function onPointerUp(event: PointerEvent<HTMLElement>) {
    const gesture = start.current;
    if (gesture?.id !== event.pointerId) return;
    start.current = null;
    const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
    if (enabled && Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.35) {
      suppressClick.current = true;
      navigate(dx < 0 ? 1 : -1);
    } else if (Math.abs(dx) > 10 || Math.abs(dy) > 10) suppressClick.current = true;
    else if (onTap && !suppressClick.current) {
      suppressClick.current = true;
      requestAnimationFrame(onTap);
    }
  }
  function onPointerCancel(event: PointerEvent<HTMLElement>) {
    if (start.current?.id === event.pointerId) { start.current = null; suppressClick.current = true; }
  }
  return {
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel },
    shouldSuppressClick: (event: MouseEvent<HTMLElement>) => event.detail !== 0 && suppressClick.current,
  };
}
