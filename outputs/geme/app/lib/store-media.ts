/**
 * Product and CMS media routes redirect to the public R2 CDN. The Next image
 * optimizer's internal request handler does not follow that rewrite redirect,
 * so proxy URLs must be loaded directly by the browser.
 */
export function isStoreMediaProxyUrl(source: string | null | undefined) {
  if (!source) return false;
  try {
    const localPath = source.startsWith("/") && !source.startsWith("//");
    const url = localPath ? null : new URL(source.startsWith("//") ? `https:${source}` : source);
    const pathname = localPath ? source.split(/[?#]/, 1)[0] : url?.pathname || "";
    const isMediaPath = pathname === "/media" || pathname.startsWith("/media/") || pathname === "/assets" || pathname.startsWith("/assets/");
    if (!isMediaPath) return false;
    if (localPath) return true;

    // Site/API URLs redirect through the media proxy and must bypass Next's
    // optimizer. Public CDN URLs can be optimized and cached as WebP instead.
    const hostname = url?.hostname.toLowerCase() || "";
    const isPublicMediaCdn = hostname.endsWith(".workers.dev") || hostname.endsWith(".r2.dev") || hostname.endsWith(".r2.cloudflarestorage.com");
    return !isPublicMediaCdn && (hostname === "geme.vn" || hostname.endsWith(".geme.vn") || hostname === "localhost" || hostname === "127.0.0.1");
  } catch {
    return false;
  }
}

/** Bump when the media proxy's delivery behavior changes so cached redirects/errors are bypassed. */
export function storeMediaDeliveryUrl(source: string | null | undefined) {
  if (!source) return source;
  try {
    const localPath = source.startsWith("/") && !source.startsWith("//");
    const url = localPath ? null : new URL(source.startsWith("//") ? `https:${source}` : source);
    const pathname = localPath ? source.split(/[?#]/, 1)[0] : url?.pathname || "";
    const isMediaPath = pathname === "/media" || pathname.startsWith("/media/") || pathname === "/assets" || pathname.startsWith("/assets/");
    if (!isMediaPath) return source;
  } catch {
    return source;
  }
  const hashIndex = source.indexOf("#");
  const base = hashIndex >= 0 ? source.slice(0, hashIndex) : source;
  const hash = hashIndex >= 0 ? source.slice(hashIndex) : "";
  const queryIndex = base.indexOf("?");
  const pathname = queryIndex >= 0 ? base.slice(0, queryIndex) : base;
  const search = queryIndex >= 0 ? base.slice(queryIndex + 1) : "";
  const params = new URLSearchParams(search);
  params.set("media-delivery", "v3");
  return `${pathname}?${params.toString()}${hash}`;
}
