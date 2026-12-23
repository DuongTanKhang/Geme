"use client";

import Image from "next/image";
import type { SyntheticEvent } from "react";
import { isStoreMediaProxyUrl, storeMediaDeliveryUrl } from "../lib/store-media";

export function ProductPhoto({ url, alt, className = "", loading = "lazy", sizes = "(max-width: 760px) 100vw, 50vw", onLoad, onError }: {
  url?: string; alt: string; className?: string; loading?: "eager" | "lazy"; sizes?: string;
  onLoad?: (event: SyntheticEvent<HTMLImageElement>) => void;
  onError?: (event: SyntheticEvent<HTMLImageElement>) => void;
}) {
  const imageUrl = storeMediaDeliveryUrl(url);
  return url
    ? <Image className={className} src={imageUrl || url} alt={alt} width={1200} height={1200} sizes={sizes} quality={80} loading={loading} fetchPriority={loading === "eager" ? "high" : undefined} unoptimized={isStoreMediaProxyUrl(imageUrl || url)} onLoad={onLoad} onError={onError} />
    : <div className={`${className} detail-photo-empty`} role="img" aria-label={`${alt} — chưa có ảnh`}>Chưa có ảnh</div>;
}
