"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { MouseEvent, PointerEvent } from "react";
import type { StoreProduct } from "../lib/store-api";
import { ProductPhoto } from "./product-photo";
import { useGallerySwipe } from "./use-gallery-swipe";

export type GalleryMedia =
  | { kind: "image"; image: StoreProduct["images"][number] }
  | { kind: "variant-video"; url: string };

export function ProductMediaLightbox({ media, index, productName, navigate, onClose }: {
  media: GalleryMedia[]; index: number; productName: string;
  navigate: (direction: -1 | 1) => void; onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const backgroundPointer = useRef<EventTarget | null>(null);
  const touchedControl = useRef<EventTarget | null>(null);
  const closeCallback = useRef(onClose);
  closeCallback.current = onClose;
  const [closing, setClosing] = useState(false);
  const current = media[index];
  const [zoomed, setZoomed] = useState(false);
  const [imageSize, setImageSize] = useState<{ url: string; width: number; height: number; canZoom: boolean } | null>(null);
  const move = (direction: -1 | 1) => {
    if (document.activeElement?.classList.contains("geme-lightbox-zoom")) closeRef.current?.focus({ preventScroll: true });
    setZoomed(false); setImageSize(null); navigate(direction);
  };
  const swipe = useGallerySwipe(move, media.length > 1 && !zoomed);
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (zoomed && stage) {
      stage.scrollLeft = (stage.scrollWidth - stage.clientWidth) / 2;
      stage.scrollTop = (stage.scrollHeight - stage.clientHeight) / 2;
    }
  }, [zoomed]);
  function control(action: () => void) {
    return {
      onPointerDown: (event: PointerEvent<HTMLButtonElement>) => { touchedControl.current = null; },
      onPointerUp: (event: PointerEvent<HTMLButtonElement>) => {
        if (event.pointerType === "touch") { touchedControl.current = event.currentTarget; action(); }
      },
      onClick: (event: MouseEvent<HTMLButtonElement>) => {
        if (event.detail !== 0 && touchedControl.current === event.currentTarget) { touchedControl.current = null; return; }
        action();
      },
    };
  }
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const focus = document.activeElement as HTMLElement | null;
    const x = window.scrollX, y = window.scrollY;
    const body = document.body;
    const old = { position: body.style.position, top: body.style.top, left: body.style.left, width: body.style.width, paddingRight: body.style.paddingRight, overflow: body.style.overflow };
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;
    const padding = parseFloat(getComputedStyle(body).paddingRight) || 0;
    dialog.showModal();
    Object.assign(body.style, { position: "fixed", top: `-${y}px`, left: `-${x}px`, width: "100%", overflow: "hidden", ...(scrollbar > 0 ? { paddingRight: `${padding + scrollbar}px` } : {}) });
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      if (dialog.open) dialog.close();
      Object.assign(body.style, old);
      window.scrollTo(x, y);
      if (focus?.isConnected) focus.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    if (!closing) return;
    const timer = window.setTimeout(() => closeCallback.current(), window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 200);
    return () => window.clearTimeout(timer);
  }, [closing]);
  return <dialog ref={dialogRef} className={`geme-lightbox${closing ? " is-closing" : ""}`} aria-label={`Xem ảnh ${productName}`}
    onCancel={event => { event.preventDefault(); setClosing(true); }}
    onPointerDown={event => { backgroundPointer.current = event.target; }}
    onClick={event => { if (event.target === event.currentTarget && backgroundPointer.current === event.currentTarget) setClosing(true); }}
    onKeyDown={event => {
      if (closing || event.target instanceof HTMLVideoElement || media.length < 2) return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); move(event.key === "ArrowLeft" ? -1 : 1); }
    }}>
    <button ref={closeRef} type="button" className="geme-lightbox-close" aria-label="Đóng ảnh phóng to" {...control(() => setClosing(true))}>×</button>
    <div ref={stageRef} className={`geme-lightbox-stage${zoomed ? " is-zoomed" : ""}`} onClick={event => { if (event.target === event.currentTarget && backgroundPointer.current === event.currentTarget) setClosing(true); }}>
      {current?.kind === "image" ? <div className="geme-lightbox-image" {...swipe.handlers}
        style={zoomed && imageSize ? { width: imageSize.width * 2, height: imageSize.height * 2 } : undefined}>
        <ProductPhoto key={current.image.url} url={current.image.url} alt={current.image.alt || productName} loading="eager" sizes={zoomed ? "200vw" : "150vw"}
          onLoad={event => {
            if (zoomed) return;
            const image = event.currentTarget, width = image.clientWidth, height = image.clientHeight;
            if (width && height) setImageSize({ url: current.image.url, width, height,
              canZoom: image.naturalWidth >= width * 1.5 });
          }} />
      </div> : current?.kind === "variant-video" ? <video key={current.url} src={current.url} controls playsInline preload="metadata" aria-label={`Video ${productName}`} /> : null}
    </div>
    {current?.kind === "image" && imageSize?.url === current.image.url && imageSize.canZoom &&
      <button type="button" className="geme-lightbox-zoom" aria-label={zoomed ? "Thu nhỏ ảnh" : "Phóng ảnh 2 lần"} aria-pressed={zoomed}
        {...control(() => setZoomed(value => !value))}>{zoomed ? "2×" : "1×"}</button>}
    {media.length > 1 && <>
      <button type="button" className="geme-lightbox-arrow is-prev" aria-label="Ảnh trước" {...control(() => { if (!closing) move(-1); })}>‹</button>
      <button type="button" className="geme-lightbox-arrow is-next" aria-label="Ảnh tiếp theo" {...control(() => { if (!closing) move(1); })}>›</button>
      <span className="geme-lightbox-count" aria-live="polite">{index + 1}/{media.length}</span>
    </>}
  </dialog>;
}
