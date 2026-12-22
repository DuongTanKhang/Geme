import { readConsent, writeConsent } from "./consent-storage";

export const CHATGPT_ADS_CONSENT_KEY = "geme-chatgpt-ads-consent-v2";
const DECISION_TIME_KEY = "geme-chatgpt-ads-consent-time-v1";
export const chatgptAdsConsentAvailable = process.env.NEXT_PUBLIC_CHATGPT_ADS_CONSENT_ENABLED === "true";
export type ChatgptAdsConsent = "granted" | "denied";

export function readChatgptAdsConsent(): ChatgptAdsConsent | null {
  if (typeof window === "undefined" || !chatgptAdsConsentAvailable) return null;
  try {
    const value = readConsent(CHATGPT_ADS_CONSENT_KEY);
    if (value) return value;
    return localStorage.getItem("geme-chatgpt-ads-consent-v1") === "denied" ? "denied" : null;
  } catch { return null; }
}

export function saveChatgptAdsConsent(value: ChatgptAdsConsent) {
  const saved = writeConsent(CHATGPT_ADS_CONSENT_KEY, value, DECISION_TIME_KEY);
  window.dispatchEvent(new Event("geme:chatgpt-consent"));
  return saved;
}

export function chatgptConsentTime() {
  try { return Math.max(0, Number(localStorage.getItem(DECISION_TIME_KEY)) || 0); }
  catch { return 0; }
}
