"use client";

import { useEffect } from "react";

export function HomeMotion() {
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    let observer: IntersectionObserver | undefined;
    const nodes = Array.from(document.querySelectorAll<HTMLElement>(".home-page [data-geme-reveal]"));
    const start = () => {
      observer?.disconnect();
      if (media.matches) return;
      observer = new IntersectionObserver(entries => {
        for (const entry of entries) if (entry.isIntersecting) {
          entry.target.classList.add("geme-reveal-in");
          observer?.unobserve(entry.target);
        }
      }, { threshold: 0.15 });
      nodes.filter(node => !node.classList.contains("geme-reveal-in")).forEach(node => observer?.observe(node));
    };
    start();
    media.addEventListener("change", start);
    return () => { observer?.disconnect(); media.removeEventListener("change", start); };
  }, []);
  return null;
}
