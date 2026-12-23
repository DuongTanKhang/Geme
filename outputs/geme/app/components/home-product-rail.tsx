"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { StoreProduct, StorePromotion } from "../lib/store-api";
import { StoreProductCard } from "./store-product-grid";

type WindowRange = { low: number; high: number };
const wrap = (index: number, count: number) => ((index % count) + count) % count;
const HOME_RAIL_SPEED_DESKTOP = 40;
const HOME_RAIL_SPEED_MOBILE = 32;

export function HomeProductRail({ label, products, promotions, hasMore, onMore }: {
  label: string; products: StoreProduct[]; promotions: StorePromotion[]; hasMore: boolean; onMore: () => void;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState<WindowRange>(() => ({ low: 0, high: Math.min(products.length, 12) - 1 }));
  const [center, setCenter] = useState(0);
  const [reduced, setReduced] = useState(true);
  const [active, setActive] = useState(false);
  const [overflow, setOverflow] = useState(false);
  const settings = useRef({ products, hasMore, onMore, range });
  settings.current = { products, hasMore, onMore, range };
  const geometry = useRef({ step: 0, width: 0, max: 0, previousHigh: -1, position: 0, written: 0, initialized: false });
  const interaction = useRef({ hover: false, touch: false, focus: false, until: 0, pending: false });
  const centerRef = useRef(0);

  const measure = () => {
    const el = rail.current;
    if (!el) return;
    const g = geometry.current;
    g.max = Math.max(0, el.scrollWidth - el.clientWidth);
    const cards = el.children;
    if (cards.length > 1) {
      const a = cards[0].getBoundingClientRect();
      const b = cards[1].getBoundingClientRect();
      g.step = b.left - a.left;
      g.width = a.width;
    } else if (cards.length === 1) {
      g.width = cards[0].getBoundingClientRect().width;
      g.step = g.width;
    }
  };

  const refresh = () => {
    const el = rail.current;
    if (!el) return;
    const g = geometry.current;
    const { products: items, hasMore: more, onMore: load, range: r } = settings.current;
    const n = items.length;
    if (!g.step || !n || el.clientWidth <= 0) return;
    const canMove = n * g.step - (g.step - g.width) > el.clientWidth + 1;
    setOverflow(old => old === canMove ? old : canMove);
    const middle = Math.round(r.high - (el.scrollLeft + el.clientWidth / 2 - g.width / 2) / g.step);
    if (middle !== centerRef.current) { centerRef.current = middle; setCenter(middle); }
    const leftIndex = r.high - Math.floor(el.scrollLeft / g.step);
    if (more && leftIndex >= n - Math.ceil(el.clientWidth / g.step) - 4) load();
    if (interaction.current.pending || !canMove) return;
    const visible = Math.ceil(el.clientWidth / g.step);
    const max = el.scrollWidth - el.clientWidth;
    const extendLeft = el.scrollLeft < g.step * 2;
    const extendRight = el.scrollLeft > max - g.step * 2;
    let low = r.low, high = r.high;
    if (extendLeft && (high < n - 1 || !more)) {
      high = more ? Math.min(n - 1, high + 3) : high + 3;
      low = Math.max(low, high - (visible + 5));
    } else if (extendRight && low > 0) {
      low = more ? Math.max(0, low - 3) : low - 3;
      high = Math.min(high, low + visible + 5);
    } else if (extendRight && !more && low === 0 && g.initialized && el.scrollLeft >= max - 1) {
      low = -2;
    }
    if (low !== r.low || high !== r.high) {
      interaction.current.pending = true;
      setRange({ low, high });
    }
  };

  useLayoutEffect(() => {
    const el = rail.current;
    if (!el) return;
    const g = geometry.current;
    const oldStep = g.step;
    measure();
    if (!g.initialized) {
      el.scrollLeft = Math.max(0, el.scrollWidth - el.clientWidth);
      g.position = el.scrollLeft;
      g.initialized = true;
    } else if (g.previousHigh !== range.high) {
      const shift = (range.high - g.previousHigh) * (oldStep || g.step);
      g.position += shift;
      el.scrollLeft = g.position;
    } else {
      g.position = el.scrollLeft;
    }
    g.written = el.scrollLeft;
    el.style.removeProperty("--rail-remainder");
    g.previousHigh = range.high;
    interaction.current.pending = false;
    const frame = requestAnimationFrame(refresh);
    return () => cancelAnimationFrame(frame);
  // Reconcile the scroll position before paint when the rendered window changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, products.length, hasMore]);

  useLayoutEffect(() => {
    const el = rail.current;
    if (!el) return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const motion = () => setReduced(media.matches);
    motion();
    media.addEventListener("change", motion);
    const observer = new IntersectionObserver(([entry]) => setActive(entry.isIntersecting && entry.intersectionRatio >= 0.1), { threshold: [0, 0.1] });
    observer.observe(el);
    const resize = new ResizeObserver(() => {
      const g = geometry.current;
      const previousStep = g.step;
      measure();
      if (previousStep > 0 && Math.abs(g.step - previousStep) > 0.5) {
        g.position = Math.max(0, Math.min(el.scrollWidth - el.clientWidth, g.position * g.step / previousStep));
        el.scrollLeft = g.position;
        g.written = el.scrollLeft;
      }
      refresh();
    });
    resize.observe(el);
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const scroll = () => {
      const g = geometry.current;
      if (Math.abs(el.scrollLeft - g.written) > 2) {
        g.position = el.scrollLeft;
        g.written = el.scrollLeft;
        el.style.removeProperty("--rail-remainder");
        interaction.current.until = performance.now() + 3000;
      }
      // Window updates need geometry checks near card boundaries, not on every frame.
      if (refreshTimer === undefined) {
        refreshTimer = setTimeout(() => { refreshTimer = undefined; refresh(); }, 80);
      }
    };
    const release = () => {
      if (interaction.current.touch) {
        interaction.current.touch = false;
        interaction.current.until = performance.now() + 3000;
      }
    };
    el.addEventListener("scroll", scroll, { passive: true });
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    return () => {
      observer.disconnect(); resize.disconnect(); media.removeEventListener("change", motion);
      if (refreshTimer !== undefined) clearTimeout(refreshTimer);
      el.removeEventListener("scroll", scroll);
      window.removeEventListener("pointerup", release); window.removeEventListener("pointercancel", release);
    };
  // Event handlers read the current settings through refs.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    if (reduced || !active || !overflow) return;
    const el = rail.current;
    if (!el) return;
    let frame = 0;
    let previous: number | null = null;
    const mobile = window.matchMedia("(max-width: 767px)");
    const tick = (now: number) => {
      const state = interaction.current;
      const delta = previous === null ? 0 : Math.min((now - previous) / 1000, 0.05);
      previous = now;
      if (document.hidden || state.hover || state.touch || state.focus || now < state.until || state.pending) {
        previous = null;
      } else {
        const g = geometry.current;
        const speed = mobile.matches ? HOME_RAIL_SPEED_MOBILE : HOME_RAIL_SPEED_DESKTOP;
        g.position = Math.max(0, Math.min(g.max, g.position - speed * delta));
        el.scrollLeft = g.position;
        g.written = el.scrollLeft;
        // Some browsers round scrollLeft to whole pixels. Preserve the fraction
        // visually so the cards move evenly between scroll updates.
        el.style.setProperty("--rail-remainder", `${g.written - g.position}px`);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  // The animation uses refs for changing data and interaction state.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced, active, overflow]);

  const n = products.length;
  const indexes = Array.from({ length: Math.max(0, range.high - range.low + 1) }, (_, i) => range.high - i);
  const nearest = new Map<number, number>();
  for (const index of indexes) {
    const productIndex = wrap(index, n);
    const existing = nearest.get(productIndex);
    if (existing === undefined || Math.abs(index - center) < Math.abs(existing - center)) nearest.set(productIndex, index);
  }
  return <div className="geme-product-rail home-product-rail" role="region" aria-label={label} aria-roledescription="carousel">
    <div ref={rail} data-product-rail className="catalog-product-grid geme-product-rail-track"
      onPointerEnter={e => { if (e.pointerType === "mouse") interaction.current.hover = true; }}
      onPointerLeave={e => { if (e.pointerType === "mouse") interaction.current.hover = false; }}
      onPointerDown={e => { if (e.pointerType !== "mouse") interaction.current.touch = true; }}
      onWheel={() => { interaction.current.until = performance.now() + 3000; }}
      onFocusCapture={() => { interaction.current.focus = true; }}
      onBlurCapture={e => { if (!e.currentTarget.contains(e.relatedTarget)) interaction.current.focus = false; }}>
      {indexes.map(index => {
        const productIndex = wrap(index, n);
        return <StoreProductCard key={index} product={products[productIndex]} promotions={promotions} rail
          virtualIndex={index} buffer={nearest.get(productIndex) !== index} />;
      })}
    </div>
  </div>;
}
