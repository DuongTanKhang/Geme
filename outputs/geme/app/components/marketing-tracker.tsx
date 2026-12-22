"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { trackMarketingPageView } from "../lib/marketing-tracking";
import { GA4_CONSENT_STORAGE_KEY, trackGa4PageView } from "../lib/ga4";
import { CHATGPT_ADS_CONSENT_KEY } from "../lib/chatgpt-ads-consent";

export function MarketingTracker() {
  const pathname = usePathname();
  useEffect(() => {
    const track = () => {
      if (!pathname) return;
      void trackMarketingPageView(pathname);
      trackGa4PageView(pathname);
    };
    track();
    window.addEventListener("geme:cookie-consent", track);
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key === GA4_CONSENT_STORAGE_KEY || event.key === CHATGPT_ADS_CONSENT_KEY) track();
    };
    window.addEventListener("storage", onStorage);
    return () => { window.removeEventListener("geme:cookie-consent", track); window.removeEventListener("storage", onStorage); };
  }, [pathname]);
  return null;
}
