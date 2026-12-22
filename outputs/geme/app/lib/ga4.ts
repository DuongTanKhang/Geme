export const GA4_CONSENT_STORAGE_KEY = "geme-ga4-consent-v1";
import { readConsent } from "./consent-storage";

export type Ga4Item = {
  item_id: string;
  item_name: string;
  item_category?: string;
  item_variant?: string;
  price?: number;
  quantity?: number;
};

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    dataLayer?: unknown[];
    __gemeGa4TagReady?: boolean;
    __gemeGa4LastPageView?: { path: string; at: number };
  }
}

export function hasAnalyticsConsent() { return readConsent(GA4_CONSENT_STORAGE_KEY) === "granted"; }

export function trackGa4Event(eventName: string, parameters: Record<string, unknown> = {}) {
  const measurementId = process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID?.trim();
  if (!measurementId || !hasAnalyticsConsent() || typeof window === "undefined" || !window.gtag || !window.__gemeGa4TagReady) return false;
  window.gtag("event", eventName, parameters);
  return true;
}

export function trackGa4PageView(pathname: string) {
  if (typeof window === "undefined" || !pathname.startsWith("/")) return false;
  const now = Date.now();
  const last = window.__gemeGa4LastPageView;
  if (last?.path === pathname && now - last.at < 1_000) return false;
  // Keep query strings out of GA4 URLs so customer-entered values can never leak through them.
  const sent = trackGa4Event("page_view", {
    page_title: document.title,
    page_location: `${window.location.origin}${pathname}`,
    page_path: pathname,
  });
  if (sent) window.__gemeGa4LastPageView = { path: pathname, at: now };
  return sent;
}
