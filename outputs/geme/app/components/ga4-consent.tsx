"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Script from "next/script";
import { GA4_CONSENT_STORAGE_KEY, hasAnalyticsConsent, trackGa4PageView } from "../lib/ga4";
import { CHATGPT_ADS_CONSENT_KEY, chatgptAdsConsentAvailable, readChatgptAdsConsent, saveChatgptAdsConsent } from "../lib/chatgpt-ads-consent";
import { blockConsent, readConsent, writeConsent, type ConsentValue } from "../lib/consent-storage";
import { clearUnusedMarketingStorage, retryOpenaiMarketingRevocation, revokeOpenaiMarketingConsent } from "../lib/marketing-tracking";

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    dataLayer?: unknown[];
    __gemeGa4MeasurementId?: string;
    __gemeGa4TagReady?: boolean;
    __gemeGa4InitialPageViewSent?: boolean;
  }
}

const deniedAds = { ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" };
function disableAnalytics(id: string) {
  if (!id || typeof window === "undefined") return;
  (window as unknown as Record<string, unknown>)["ga-disable-" + id] = true;
  window.__gemeGa4TagReady = false;
  window.gtag?.("consent", "update", { analytics_storage: "denied", ...deniedAds });
  for (const name of document.cookie.split(";").map(part => part.trim().split("=")[0])) {
    if (!/^(_ga(?:_|$)|_gid$|_gat(?:_|$))/.test(name)) continue;
    for (const domain of ["", location.hostname, ".geme.vn"]) {
      document.cookie = `${name}=; Path=/; Max-Age=0; SameSite=Lax${domain ? `; Domain=${domain}` : ""}`;
    }
  }
}

function startGoogleAnalytics(id: string) {
  if (!hasAnalyticsConsent()) return;
  (window as unknown as Record<string, unknown>)["ga-disable-" + id] = false;
  window.dataLayer = window.dataLayer || [];
  window.gtag = window.gtag || function () { window.dataLayer!.push(arguments); };
  if (window.__gemeGa4MeasurementId === id) {
    window.gtag("consent", "update", { analytics_storage: "granted", ...deniedAds });
    return;
  }
  window.__gemeGa4MeasurementId = id;
  window.gtag("consent", "default", { analytics_storage: "denied", ...deniedAds });
  window.gtag("js", new Date());
  window.gtag("consent", "update", { analytics_storage: "granted", ...deniedAds });
  window.gtag("config", id, { send_page_view: false, page_title: document.title,
    page_location: location.origin + location.pathname, page_path: location.pathname,
    allow_google_signals: false, allow_ad_personalization_signals: false });
}

export function CookieSettingsButton() {
  if (!process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID && !chatgptAdsConsentAvailable) return null;
  return <button type="button" className="footer-cookie-settings" onClick={() => window.dispatchEvent(new Event("geme:open-cookie-settings"))}>Cài đặt cookie</button>;
}

export function Ga4Consent({ measurementId, nonce }: { measurementId: string; nonce?: string }) {
  const [ready, setReady] = useState(false);
  const [ga, setGa] = useState<ConsentValue | null>(null);
  const [ads, setAds] = useState<ConsentValue | null>(null);
  const [gaChoice, setGaChoice] = useState(false);
  const [adsChoice, setAdsChoice] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tagReady, setTagReady] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const previousAds = useRef<ConsentValue | null>(null);
  const enabled = Boolean(measurementId) || chatgptAdsConsentAvailable;

  const sync = useCallback(() => {
    const nextGa = measurementId ? readConsent(GA4_CONSENT_STORAGE_KEY) : null;
    const nextAds = readChatgptAdsConsent();
    if (previousAds.current === "granted" && nextAds !== "granted") {
      void revokeOpenaiMarketingConsent();
    }
    previousAds.current = nextAds;
    setGa(nextGa); setAds(nextAds);
    if (measurementId && nextGa !== "granted") {
      disableAnalytics(measurementId);
      setTagReady(false);
    }
    clearUnusedMarketingStorage();
  }, [measurementId]);

  useEffect(() => {
    if (!enabled) return;
    sync(); setReady(true);
    const retry = () => { void retryOpenaiMarketingRevocation(); };
    retry();
    const open = () => {
      setGaChoice(readConsent(GA4_CONSENT_STORAGE_KEY) === "granted");
      setAdsChoice(readChatgptAdsConsent() === "granted");
      setError(""); setSettingsOpen(true);
    };
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key.startsWith("geme-ga4-consent") || event.key.startsWith("geme-chatgpt-ads-consent")) sync();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("online", retry);
    window.addEventListener("geme:open-cookie-settings", open);
    return () => { window.removeEventListener("storage", onStorage); window.removeEventListener("online", retry); window.removeEventListener("geme:open-cookie-settings", open); };
  }, [enabled, sync]);

  useEffect(() => {
    if (!settingsOpen || !dialog.current) return;
    const element = dialog.current;
    const previous = document.activeElement as HTMLElement | null;
    element.showModal();
    return () => { element.close(); previous?.focus(); };
  }, [settingsOpen]);

  useEffect(() => {
    if (ready && measurementId && ga === "granted" && hasAnalyticsConsent()) {
      startGoogleAnalytics(measurementId); setTagReady(true);
    }
  }, [ready, measurementId, ga]);

  function choose(nextGa: ConsentValue, nextAds: ConsentValue, overwriteExisting = false) {
    let saved = true;
    const updateGa = Boolean(measurementId) && (overwriteExisting || readConsent(GA4_CONSENT_STORAGE_KEY) === null);
    const updateAds = chatgptAdsConsentAvailable && (overwriteExisting || readChatgptAdsConsent() === null);
    if (updateGa) saved = writeConsent(GA4_CONSENT_STORAGE_KEY, nextGa) && saved;
    if (updateAds && readChatgptAdsConsent() !== nextAds) {
      saved = saveChatgptAdsConsent(nextAds) && saved;
    }
    if (!saved) {
      if (updateGa) blockConsent(GA4_CONSENT_STORAGE_KEY);
      if (updateAds) {
        blockConsent(CHATGPT_ADS_CONSENT_KEY);
        window.dispatchEvent(new Event("geme:chatgpt-consent"));
      }
    }
    // Record withdrawals before removing shared measurement identifiers.
    if (updateAds && (nextAds === "denied" || !saved)) {
      void revokeOpenaiMarketingConsent();
      previousAds.current = null;
    }
    sync();
    window.dispatchEvent(new Event("geme:cookie-consent"));
    if (saved) { setSettingsOpen(false); setError(""); }
    else setError("Không lưu được lựa chọn trên thiết bị. Các tính năng tùy chọn đã được tắt. Vui lòng kiểm tra cài đặt trình duyệt.");
  }

  const pending = ready && ((Boolean(measurementId) && ga === null) || (chatgptAdsConsentAvailable && ads === null));
  if (!enabled || !ready) return null;
  return <>
    {tagReady && ga === "granted" && <Script id="geme-ga4-script" src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`} strategy="afterInteractive" nonce={nonce} onReady={() => {
      if (!hasAnalyticsConsent()) { disableAnalytics(measurementId); return; }
      window.__gemeGa4TagReady = true;
      window.gtag?.("consent", "update", { analytics_storage: "granted", ...deniedAds });
      if (!window.__gemeGa4InitialPageViewSent) {
        trackGa4PageView(location.pathname);
        window.__gemeGa4InitialPageViewSent = true;
      }
      window.dispatchEvent(new Event("geme:ga4-ready"));
    }} onError={() => { window.__gemeGa4TagReady = false; }} />}
    {pending && <aside className="ga4-consent geme-cookie-banner" aria-labelledby="geme-cookie-title">
      <div className="ga4-consent-copy">
        <h2 id="geme-cookie-title">Cookie và quyền riêng tư</h2>
        <p>{measurementId && chatgptAdsConsentAvailable
          ? "GEME sử dụng cookie để phân tích lượt truy cập và đo lường hiệu quả quảng cáo. Bạn có thể lựa chọn cho phép hoặc chỉ dùng cookie cần thiết."
          : measurementId ? "Bạn có cho phép GEME dùng cookie và dữ liệu tương tác để đo lượt truy cập không?"
          : "Bạn có cho phép GEME dùng cookie và dữ liệu tương tác để đo hiệu quả quảng cáo không?"}</p>
        <div className="geme-cookie-links">
          <button type="button" className="geme-cookie-details" onClick={() => window.dispatchEvent(new Event("geme:open-cookie-settings"))}>Tùy chọn cookie</button>
          <a href="/chinh-sach/bao-mat">Chính sách bảo mật và cookie</a>
        </div>
      </div>
      <div className="ga4-consent-actions">
        <button type="button" className="ga4-consent-secondary" onClick={() => choose("denied", "denied")}>Chỉ dùng cookie cần thiết</button>
        <button type="button" className="ga4-consent-primary" onClick={() => choose("granted", "granted")}>{measurementId && chatgptAdsConsentAvailable ? "Đồng ý cả hai" : "Đồng ý"}</button>
      </div>
      {error && <p role="status">{error}</p>}
    </aside>}
    {settingsOpen && <dialog ref={dialog} className="geme-cookie-dialog" aria-labelledby="geme-cookie-settings-title" onCancel={() => setSettingsOpen(false)}>
      <h2 id="geme-cookie-settings-title">Cài đặt cookie</h2>
      <p>Cookie cần thiết giúp duy trì giỏ hàng, đăng nhập, bảo mật và thanh toán.</p>
      {measurementId && <div className="geme-cookie-option">
        <label><input type="checkbox" checked={gaChoice} onChange={e => setGaChoice(e.target.checked)}/> Phân tích lượt truy cập · Google Analytics</label>
        <p>Đo lượt xem trang, sản phẩm, thêm giỏ, checkout và mua hàng qua cookie và dữ liệu tương tác gửi tới Google Analytics.</p>
      </div>}
      {chatgptAdsConsentAvailable && <div className="geme-cookie-option">
        <label><input type="checkbox" checked={adsChoice} onChange={e => setAdsChoice(e.target.checked)}/> Đo hiệu quả quảng cáo · OpenAI</label>
        <p>Gửi lượt xem sản phẩm, thêm giỏ, bắt đầu thanh toán, giá trị đơn đã thanh toán và mã nhấp quảng cáo nếu có tới OpenAI. Pixel dùng cookie và có thể tự nhận diện, băm thông tin liên hệ để đối sánh khi tính năng đó được bật.</p>
      </div>}
      <p><a href="/chinh-sach/bao-mat">Chính sách bảo mật GEME</a></p>
      <div className="ga4-consent-actions">
        <button type="button" onClick={() => setSettingsOpen(false)}>Hủy</button>
        <button type="button" className="ga4-consent-primary" onClick={() => choose(gaChoice ? "granted" : "denied", adsChoice ? "granted" : "denied", true)}>Lưu tùy chọn</button>
      </div>
      {error && <p role="status">{error}</p>}
    </dialog>}
  </>;
}
