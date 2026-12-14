"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { trackMarketingPageView } from "../lib/marketing-tracking";
import { trackGa4PageView } from "../lib/ga4";

export function MarketingTracker() {
  const pathname = usePathname();
  useEffect(() => {
    if (pathname) {
      void trackMarketingPageView(pathname);
      trackGa4PageView(pathname);
    }
  }, [pathname]);
  return null;
}
