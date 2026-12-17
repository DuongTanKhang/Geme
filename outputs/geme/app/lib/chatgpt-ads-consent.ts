export const CHATGPT_ADS_CONSENT_KEY = "geme-chatgpt-ads-consent-v2";
export const chatgptAdsConsentAvailable = process.env.NEXT_PUBLIC_CHATGPT_ADS_CONSENT_ENABLED === "true";
export type ChatgptAdsConsent = "granted" | "denied";

export function readChatgptAdsConsent(): ChatgptAdsConsent | null {
  if (typeof window === "undefined" || !chatgptAdsConsentAvailable) return null;
  try {
    const value = localStorage.getItem(CHATGPT_ADS_CONSENT_KEY);
    if (value === "granted" || value === "denied") return value;
    return localStorage.getItem("geme-chatgpt-ads-consent-v1") === "denied" ? "denied" : null;
  } catch { return null; }
}

export function saveChatgptAdsConsent(value: ChatgptAdsConsent) {
  try { localStorage.setItem(CHATGPT_ADS_CONSENT_KEY, value); window.dispatchEvent(new Event("geme:chatgpt-consent")); } catch { return false; }
  return true;
}
