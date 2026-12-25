import { cookies } from "next/headers";
import { normalizeApiBaseUrl } from "./api-base";
export { privatePreviewPaths, previewOnly } from "./private-preview-features";
export const previewCookie = process.env.NODE_ENV === "production" ? "__Host-geme-preview" : "geme-preview";
export const privatePreviewHeaders = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };
export async function previewSessionHeaders(): Promise<Record<string,string>> {
  const token = (await cookies()).get(previewCookie)?.value;
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? { "x-geme-preview-session": token } : {};
}
export function privatePreviewBase() {
  return normalizeApiBaseUrl(process.env.GEME_API_BASE_URL || process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:4000/api/v1");
}
export function canActivateFrom(origin: string | null) {
  if (!origin) return false;
  const allowed = ["https://geme.vn", "https://gemedashboard.geme.vn", ...(process.env.GEME_PRIVATE_PREVIEW_ADMIN_ORIGINS || "").split(",").map(s=>s.trim())];
  if (process.env.NODE_ENV !== "production") allowed.push("http://localhost:3001", "http://127.0.0.1:3001", "http://localhost:3000");
  return allowed.includes(origin);
}
