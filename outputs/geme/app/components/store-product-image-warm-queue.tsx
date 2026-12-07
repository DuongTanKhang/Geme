"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import type { StoreProduct } from "../lib/store-api";
import { isStoreMediaProxyUrl, storeMediaDeliveryUrl } from "../lib/store-media";

type WarmImage = { src: string; alt: string };

const CARD_IMAGE_SIZES = "(max-width: 640px) 48vw, (max-width: 1024px) 33vw, 25vw";

/**
 * Warm the current and next catalog page in order. The actual image response
 * stays in the browser/edge HTTP cache; this never copies media into the app
 * container or changes the R2 object.
 */
export function StoreProductImageWarmQueue({ currentProducts, nextProducts = [] }: {
  currentProducts: StoreProduct[];
  nextProducts?: StoreProduct[];
}) {
  const queueRef = useRef<WarmImage[]>([]);
  const queuedSrcRef = useRef(new Set<string>());
  const activeRef = useRef<WarmImage | null>(null);
  const startNextRef = useRef<() => void>(() => undefined);
  const [activeImage, setActiveImage] = useState<WarmImage | null>(null);
  const [ready, setReady] = useState(false);

  const startNext = useCallback(() => {
    if (!ready || document.hidden || activeRef.current) return;
    const next = queueRef.current.shift();
    if (!next) return;
    activeRef.current = next;
    setActiveImage(next);
  }, [ready]);
  startNextRef.current = startNext;

  useEffect(() => {
    for (const product of [...currentProducts, ...nextProducts]) {
      const image = product.images[0];
      const src = storeMediaDeliveryUrl(image?.url);
      if (!src || queuedSrcRef.current.has(src)) continue;
      queuedSrcRef.current.add(src);
      queueRef.current.push({ src, alt: image?.alt || product.name });
    }
    startNext();
  }, [currentProducts, nextProducts, startNext]);

  useEffect(() => {
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (connection?.saveData || connection?.effectiveType === "slow-2g" || connection?.effectiveType === "2g") return;

    let timer: number | undefined;
    const markReady = () => { timer = window.setTimeout(() => setReady(true), 900); };
    if (document.readyState === "complete") markReady();
    else window.addEventListener("load", markReady, { once: true });

    const onVisibilityChange = () => { if (!document.hidden) startNextRef.current(); };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("load", markReady);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  const finishImage = useCallback((src: string) => {
    if (activeRef.current?.src !== src) return;
    activeRef.current = null;
    setActiveImage(null);
    window.setTimeout(() => startNextRef.current(), 120);
  }, []);

  useEffect(() => {
    if (!activeImage) return;
    const timeout = window.setTimeout(() => finishImage(activeImage.src), 15_000);
    return () => window.clearTimeout(timeout);
  }, [activeImage, finishImage]);

  if (!activeImage) return null;
  const unoptimized = isStoreMediaProxyUrl(activeImage.src);
  return <span className="store-product-image-warm-target" aria-hidden="true">
    <Image
      src={activeImage.src}
      alt={activeImage.alt}
      width={1200}
      height={1200}
      sizes={CARD_IMAGE_SIZES}
      quality={80}
      loading="eager"
      fetchPriority="low"
      unoptimized={unoptimized}
      onLoad={() => finishImage(activeImage.src)}
      onError={() => finishImage(activeImage.src)}
    />
  </span>;
}
