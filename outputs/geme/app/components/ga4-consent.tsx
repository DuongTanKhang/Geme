"use client";

import { useEffect, useState } from "react";
import Script from "next/script";
import { GA4_CONSENT_STORAGE_KEY } from "../lib/ga4";

type Consent = "granted" | "denied" | null;

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    dataLayer?: unknown[];
    __gemeGa4MeasurementId?: string;
    __gemeGa4TagReady?: boolean;
    __gemeGa4InitialPageViewSent?: boolean;
  }
}

function startGoogleAnalytics(measurementId: string) {
  window.dataLayer = window.dataLayer || [];
  // Follow Google's gtag.js queue format exactly (`dataLayer.push(arguments)`).
  window.gtag = window.gtag || function () { window.dataLayer!.push(arguments); };
  if (window.__gemeGa4MeasurementId === measurementId) {
    window.gtag("consent", "update", { analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
    return;
  }

  window.__gemeGa4MeasurementId = measurementId;
  window.gtag("consent", "default", { analytics_storage: "denied", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
  window.gtag("js", new Date());
  window.gtag("consent", "update", { analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
  window.gtag("config", measurementId, {
    // Send the first page_view in the script's onReady callback below. This
    // avoids relying on an implicit config-triggered event before gtag.js is ready.
    send_page_view: false,
    page_title: document.title,
    page_location: `${window.location.origin}${window.location.pathname}`,
    page_path: window.location.pathname,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  });
}

export function Ga4Consent({ measurementId, nonce }: { measurementId: string; nonce?: string }) {
  const [consent, setConsent] = useState<Consent>(null);
  const [ready, setReady] = useState(false);
  const [tagReady, setTagReady] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(GA4_CONSENT_STORAGE_KEY);
      if (saved === "granted" || saved === "denied") setConsent(saved);
    } catch { /* Without storage, analytics stays off until this page's visitor opts in. */ }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready || !measurementId) return;
    if (consent === "granted") {
      startGoogleAnalytics(measurementId);
      setTagReady(true);
    }
    else if (consent === "denied" && window.gtag) {
      window.gtag("consent", "update", { analytics_storage: "denied", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
    }
  }, [consent, measurementId, nonce, ready]);

  if (!measurementId || !ready) return null;

  const choose = (value: Exclude<Consent, null>) => {
    setConsent(value);
    try { localStorage.setItem(GA4_CONSENT_STORAGE_KEY, value); } catch { /* Current-page choice still applies. */ }
    if (value === "granted" && measurementId) {
      startGoogleAnalytics(measurementId);
      setTagReady(true);
    }
  };

  return <>
    {tagReady && consent === "granted" && <Script id="geme-ga4-script" src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`} strategy="afterInteractive" nonce={nonce} onReady={() => {
      window.__gemeGa4TagReady = true;
      // Reapply the visitor's analytics choice after gtag.js is ready. This
      // makes the consent update visible to the tag before the first hit.
      window.gtag?.("consent", "update", { analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
      if (!window.__gemeGa4InitialPageViewSent && window.gtag) {
        window.gtag("event", "page_view", {
          page_title: document.title,
          page_location: `${window.location.origin}${window.location.pathname}`,
          page_path: window.location.pathname,
        });
        window.__gemeGa4InitialPageViewSent = true;
      }
    }} onError={() => { window.__gemeGa4TagReady = false; }} />}
    {consent === null && <aside className="ga4-consent" role="dialog" aria-label="Tùy chọn phân tích truy cập">
      <div className="ga4-consent-copy"><strong>GEME cải thiện website</strong><p>Cho phép Google Analytics ghi nhận lượt xem trang và tương tác với sản phẩm. GEME không gửi tên, email, số điện thoại, địa chỉ hoặc thông tin thanh toán sang Google.</p></div>
      <div className="ga4-consent-actions">
        <button type="button" className="ga4-consent-secondary" onClick={() => choose("denied")}>Từ chối</button>
        <button type="button" className="ga4-consent-primary" onClick={() => choose("granted")}>Đồng ý</button>
      </div>
    </aside>}
  </>;
}
