"use client";

import { normalizeApiBaseUrl } from "./api-base";
import { chatgptConsentTime, readChatgptAdsConsent } from "./chatgpt-ads-consent";
import { hasAnalyticsConsent } from "./ga4";

const SESSION_KEY = "geme-marketing-session-v1";
const VISITOR_KEY = "geme-marketing-visitor-v1";
const SESSION_COOKIE = "geme_mkt_session";
const REVOKE_KEY = "geme-marketing-pending-revoke-v1";
const SESSION_TTL = 30 * 60 * 1000;

type StoredSession = { id: string; lastSeenAt: number; lastPath?: string; lastTrackedAt?: number; source?: string; medium?: string; campaign?: string; referrer?: string };

function uuid() {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : "";
}

export function getMarketingSessionId() {
  if (typeof window === "undefined" || !hasMarketingConsent()) return "";
  const now = Date.now();
  let session: StoredSession | null = null;
  try { session = JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null") as StoredSession | null; } catch { session = null; }
  if (!session || !/^[0-9a-f-]{36}$/i.test(session.id) || now - Number(session.lastSeenAt || 0) > SESSION_TTL) {
    const id = uuid();
    if (!id) return "";
    session = { id, lastSeenAt: now };
  } else {
    session.lastSeenAt = now;
  }
  try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(session)); } catch { /* Analytics is optional when browser storage is disabled. */ }
  document.cookie = `${SESSION_COOKIE}=${encodeURIComponent(session.id)}; Path=/; Max-Age=1800; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
  return session.id;
}

function getVisitorId() {
  try {
    let visitorId = localStorage.getItem(VISITOR_KEY) || "";
    if (!/^[0-9a-f-]{36}$/i.test(visitorId)) visitorId = uuid();
    if (visitorId) localStorage.setItem(VISITOR_KEY, visitorId);
    return visitorId;
  } catch { return uuid(); }
}

function hasMarketingConsent() {
  return hasAnalyticsConsent() || readChatgptAdsConsent() === "granted";
}

// Revocation uses only an identifier already created with consent.
type PendingRevoke = { visitorId: string; decisionAt: number };
async function sendRevoke(pending: PendingRevoke) {
  const apiBase = normalizeApiBaseUrl(process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:4000/api/v1");
  try {
    const response = await fetch(`${apiBase}/marketing/ads-consent-revoke`, {
      method: "POST", keepalive: true, credentials: "omit", signal: AbortSignal.timeout(4000),
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(pending),
    });
    if (response.ok) {
      try {
        const stored = JSON.parse(localStorage.getItem(REVOKE_KEY) || "null") as PendingRevoke | null;
        if (stored?.visitorId === pending.visitorId && stored.decisionAt === pending.decisionAt) localStorage.removeItem(REVOKE_KEY);
      } catch { /* Storage may be unavailable. */ }
    }
    return response.ok;
  } catch { return false; }
}

export async function retryOpenaiMarketingRevocation() {
  if (typeof window === "undefined") return false;
  try {
    const pending = JSON.parse(localStorage.getItem(REVOKE_KEY) || "null") as PendingRevoke | null;
    return pending && /^[0-9a-f-]{36}$/i.test(pending.visitorId) && Number.isSafeInteger(pending.decisionAt)
      ? await sendRevoke(pending) : false;
  } catch { return false; }
}

export async function revokeOpenaiMarketingConsent() {
  if (typeof window === "undefined") return false;
  let pending: PendingRevoke | null = null;
  try {
    const visitorId = localStorage.getItem(VISITOR_KEY) || "";
    if (/^[0-9a-f-]{36}$/i.test(visitorId)) {
      pending = { visitorId, decisionAt: Date.now() };
      localStorage.setItem(REVOKE_KEY, JSON.stringify(pending));
    } else pending = JSON.parse(localStorage.getItem(REVOKE_KEY) || "null");
  } catch { /* A pending request can still be attempted in this tab. */ }
  if (!pending || !/^[0-9a-f-]{36}$/i.test(pending.visitorId)) return false;
  return sendRevoke(pending);
}

export function clearUnusedMarketingStorage() {
  if (typeof window === "undefined" || hasMarketingConsent()) return;
  try { sessionStorage.removeItem(SESSION_KEY); localStorage.removeItem(VISITOR_KEY); } catch { /* Storage may be unavailable. */ }
  document.cookie = `${SESSION_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
}

function getIncomingAttribution() {
  const query = new URLSearchParams(window.location.search);
  const hasClickId = (...names: string[]) => names.some((name) => Boolean(query.get(name)?.trim()));
  const utmSource = query.get("utm_source")?.trim();
  const utmMedium = query.get("utm_medium")?.trim();
  const campaign = query.get("utm_campaign")?.trim();
  let source = utmSource || "";
  let medium = utmMedium || "";

  // Keep the platform signal from ad click IDs even when a campaign URL has no UTM tags.
  if (!source && hasClickId("gclid", "gbraid", "wbraid")) {
    source = "Google";
    medium = medium || "cpc";
  } else if (!source && hasClickId("dclid")) {
    source = "Google";
    medium = medium || "display";
  } else if (!source && hasClickId("msclkid")) {
    source = "Bing";
    medium = medium || "cpc";
  } else if (!source && hasClickId("ttclid")) {
    source = "TikTok";
    medium = medium || "paid_social";
  } else if (!source && hasClickId("fbclid")) {
    source = "Facebook";
    medium = medium || "social";
  } else if (!source && hasClickId("twclid")) {
    source = "X";
    medium = medium || "paid_social";
  } else if (!source && hasClickId("epik")) {
    source = "Pinterest";
    medium = medium || "paid_social";
  }

  let referrer = "";
  try {
    const referrerUrl = document.referrer ? new URL(document.referrer) : null;
    // Ignore navigation between GEME's own hostnames so it cannot replace the original source.
    if (referrerUrl && !/(^|\.)geme\.vn$/i.test(referrerUrl.hostname)) referrer = referrerUrl.origin;
  } catch { /* Ignore malformed browser referrers. */ }

  return { source, medium, campaign: campaign || "", referrer };
}

export async function trackMarketingPageView(pathname: string, options: { ensure?: boolean } = {}) {
  if (typeof window === "undefined" || !pathname.startsWith("/") || !hasMarketingConsent()) return false;
  const sessionId = getMarketingSessionId();
  if (!sessionId) return false;
  let session: StoredSession;
  try { session = JSON.parse(sessionStorage.getItem(SESSION_KEY) || "{}") as StoredSession; } catch { return false; }
  const alreadyTracked = session.lastPath === pathname && Date.now() - Number(session.lastTrackedAt || 0) < 2000;
  if (alreadyTracked && !options.ensure) return true;
  const visitorId = getVisitorId();
  if (!visitorId) return false;
  const hasPreviousPath = Boolean(session.lastPath);

  const incoming = getIncomingAttribution();
  const hasIncomingSource = Boolean(incoming.source || incoming.referrer);
  const hasKnownSessionSource = Boolean(session.source || session.referrer);
  // A detected source can repair a first page-view that was sent before hydration finished.
  // Otherwise keep the source already captured for this 30-minute visit.
  if (hasIncomingSource && (!hasKnownSessionSource || session.source === "Trực tiếp / chưa gắn nguồn")) {
    session.source = incoming.source || session.source || "";
    session.medium = incoming.medium || session.medium || "";
    session.campaign = incoming.campaign || session.campaign || "";
    session.referrer = incoming.referrer || session.referrer || "";
  } else if (!hasKnownSessionSource) {
    session.source = incoming.source;
    session.medium = incoming.medium;
    session.campaign = incoming.campaign;
    session.referrer = incoming.referrer;
  }
  session.lastPath = pathname;
  session.lastTrackedAt = Date.now();
  try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(session)); } catch { /* Tracking should not interrupt shopping. */ }

  const apiBase = normalizeApiBaseUrl(process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:4000/api/v1");
  const adsConsent = readChatgptAdsConsent();
  const oppref = adsConsent === "granted" ? new URLSearchParams(window.location.search).get("oppref") : null;
  try {
    const response = await fetch(`${apiBase}/marketing/page-view`, {
      method: "POST", keepalive: true, credentials: "omit", signal: AbortSignal.timeout(options.ensure ? 1200 : 4000),
      headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId, visitorId, path: pathname, source: session.source, medium: session.medium, campaign: session.campaign, referrer: session.referrer, ...(adsConsent === "granted" ? { chatgptAdsConsent: adsConsent, adsDecisionAt: chatgptConsentTime() } : {}), ...(oppref && oppref.length <= 512 ? { oppref } : {}), touchOnly: Boolean(options.ensure && hasPreviousPath) }),
    });
    return response.ok;
  } catch { return false; }
}

export async function trackMarketingCartAdd() {
  if (typeof window === "undefined" || !hasMarketingConsent()) return false;
  await trackMarketingPageView(window.location.pathname, { ensure: true });
  const sessionId = getMarketingSessionId();
  if (!sessionId) return false;
  const apiBase = normalizeApiBaseUrl(process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:4000/api/v1");
  try {
    const response = await fetch(`${apiBase}/marketing/cart-add`, {
      method: "POST", keepalive: true, credentials: "omit", signal: AbortSignal.timeout(2500),
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId }),
    });
    return response.ok;
  } catch { return false; }
}
