export type ConsentValue = "granted" | "denied";

// A failed write must never leave an older granted value active in this tab.
const blocked = new Set<string>();
let writable: boolean | undefined;
export function readConsent(key: string): ConsentValue | null {
  if (typeof window === "undefined" || blocked.has(key)) return null;
  try {
    const value = localStorage.getItem(key);
    if (value !== "granted" && value !== "denied") return null;
    if (value === "granted" && writable === undefined) {
      const probe = "geme-storage-check";
      localStorage.setItem(probe, "1");
      localStorage.removeItem(probe);
      writable = true;
    }
    if (value === "granted" && !writable) return null;
    return value;
  } catch { writable = false; return null; }
}

export function writeConsent(key: string, value: ConsentValue, timeKey?: string): boolean {
  try {
    if (timeKey) localStorage.setItem(timeKey, String(Date.now()));
    localStorage.setItem(key, value);
    writable = true;
    blocked.delete(key);
    return true;
  } catch {
    writable = false;
    blocked.add(key);
    return false;
  }
}

export function blockConsent(key: string) {
  try { localStorage.setItem(key, "denied"); } catch { /* Keep the in-memory block. */ }
  blocked.add(key);
}
