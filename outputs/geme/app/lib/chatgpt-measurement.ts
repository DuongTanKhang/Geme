"use client";

import { readChatgptAdsConsent } from "./chatgpt-ads-consent";

type PixelCall = (...args: unknown[]) => void;
type Content = { id: string; name?: string; content_type: "product" | "page"; quantity?: number; amount?: number; currency?: "VND" };
type EventName = "page_viewed" | "contents_viewed" | "items_added" | "checkout_started";
declare global {
  interface Window { oaiq?: PixelCall & { q?: unknown[][] }; __gemeOpenaiPixel?: string; __gemeOpenaiPixelActive?: boolean }
}
const pixelId = process.env.NEXT_PUBLIC_OPENAI_ADS_PIXEL_ID || "";

export function updateChatgptPixel(nonce?: string, allowed = true) {
  if (typeof window === "undefined" || !/^[A-Za-z0-9._~-]{1,200}$/.test(pixelId)) return false;
  const granted = allowed && readChatgptAdsConsent() === "granted";
  if (!granted) {
    window.__gemeOpenaiPixelActive = false;
    if (window.__gemeOpenaiPixel) {
      // Remove queued events if the SDK has not loaded yet.
      if (window.oaiq?.q) {
        window.oaiq.q.length = 0;
        document.getElementById("geme-openai-measurement")?.remove();
        delete window.__gemeOpenaiPixel;
        delete window.oaiq;
      } else window.oaiq?.("consent", false);
    }
    return false;
  }
  if (!window.__gemeOpenaiPixel) {
    if (!window.oaiq) {
      const queue: PixelCall & { q?: unknown[][] } = (...args) => { queue.q!.push(args); };
      queue.q = [];
      window.oaiq = queue;
    }
    window.oaiq("consent", false);
    window.oaiq("init", { pixelId });
    window.oaiq("consent", true);
    window.__gemeOpenaiPixel = pixelId;
    window.__gemeOpenaiPixelActive = true;
    if (!document.getElementById("geme-openai-measurement")) {
      const script = document.createElement("script");
      script.id = "geme-openai-measurement";
      script.src = "https://bzrcdn.openai.com/sdk/oaiq.min.js";
      script.async = true;
      if (nonce) script.nonce = nonce;
      document.head.appendChild(script);
    }
    window.dispatchEvent(new Event("geme:chatgpt-pixel-ready"));
  } else {
    const wasActive = window.__gemeOpenaiPixelActive;
    window.__gemeOpenaiPixelActive = true;
    window.oaiq?.("consent", true);
    if (!wasActive) window.dispatchEvent(new Event("geme:chatgpt-pixel-ready"));
  }
  return true;
}

// Purchases are sent only by the paid-order server worker.
export function measureChatgptEvent(event: EventName, contents: Content[], amount?: number) {
  if (typeof window === "undefined" || readChatgptAdsConsent() !== "granted" || !window.__gemeOpenaiPixelActive || !contents.length) return false;
  window.oaiq?.("consent", true);
  window.oaiq?.("measure", event, { type: "contents", contents,
    ...(Number.isSafeInteger(amount) && Number(amount) >= 0 ? { amount, currency: "VND" } : {}) });
  return true;
}
