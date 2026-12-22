"use client";

import { useRef } from "react";
import { useViewportAutoplayVideo } from "./use-viewport-video";

type Props = {
  src: string;
  poster?: string;
  className?: string;
  ariaLabel?: string;
};

export default function ViewportVideo({ src, poster, className = "", ariaLabel }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useViewportAutoplayVideo(videoRef);

  return <video
    ref={videoRef}
    className={className}
    src={src}
    poster={poster}
    muted
    loop
    playsInline
    preload="none"
    aria-label={ariaLabel}
    aria-hidden={ariaLabel ? undefined : true}
    tabIndex={-1}
  />;
}
