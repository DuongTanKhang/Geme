import { normalizeApiBaseUrl } from "./api-base";

export type CollectionVisibility = "public" | "private" | "hidden";
export async function collectionVisibility(): Promise<CollectionVisibility> {
  const base = normalizeApiBaseUrl(process.env.GEME_API_BASE_URL || process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:4000/api/v1");
  try {
    const response = await fetch(base + "/collections/public/visibility", { cache:"no-store", signal:AbortSignal.timeout(5000) });
    if (response.ok) {
      const { mode } = await response.json();
      if (mode === "public" || mode === "private" || mode === "hidden") return mode;
    }
  } catch { /* A visibility check failure must never expose private content. */ }
  return "hidden";
}
export function isCollectionPath(path: string) {
  return path === "/collections" || path.startsWith("/collections/");
}
