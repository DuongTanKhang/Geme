/** CSP for server-rendered storefront HTML. */
export function contentSecurityPolicy(nonce: string, env: Record<string, string | undefined> = process.env, preview = false) {
  if (!/^[a-zA-Z0-9+/=_-]{20,}$/.test(nonce)) throw new Error("Invalid CSP nonce");
  const development = env.NODE_ENV !== "production";
  const connect = new Set(["'self'", "blob:"]);
  for (const value of [env.NEXT_PUBLIC_API_BASE_URL, env.MEDIA_PUBLIC_BASE_URL, ...(env.CSP_CONNECT_ORIGINS || "").split(",")]) {
    if (!value?.trim() || value.trim().startsWith("/")) continue;
    const url = new URL(value.trim());
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error("CSP connection origins must be HTTP(S) origins without credentials");
    if (!development && url.protocol !== "https:") throw new Error("Production browser API/media origins must use HTTPS");
    connect.add(url.origin);
  }
  if (development) { connect.add("http:"); connect.add("ws:"); }
  const frameOrigins = new Set(["'self'"]);
  if (preview) {
    for (const value of ["https://geme.vn", ...(env.COLLECTION_PREVIEW_FRAME_ORIGINS || "").split(","), ...(development ? ["http://localhost:3001","http://127.0.0.1:3001"] : [])]) {
      if (!value.trim()) continue;
      const u = new URL(value.trim());
      if ((u.protocol !== "https:" && !(development && u.protocol === "http:" && ["localhost","127.0.0.1"].includes(u.hostname))) || u.username || u.password) throw new Error("Invalid preview origin");
      frameOrigins.add(u.origin);
    }
  }
  return [
    "default-src 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    preview ? "frame-ancestors " + [...frameOrigins].join(" ") : "frame-ancestors 'none'",
    "form-action 'self'",
    "script-src 'self' 'nonce-" + nonce + "' 'strict-dynamic' https://unpkg.com https://www.googletagmanager.com https://bzrcdn.openai.com" + (development ? " 'unsafe-eval'" : ""),
    "script-src-attr 'none'",
    // React uses inline style attributes for gallery sizing and editing previews.
    "style-src 'self' 'unsafe-inline' https://unpkg.com",
    "font-src 'self' data: https://maps.vietmap.vn",
    "img-src 'self' https: data: blob:" + (development ? " http:" : ""),
    "media-src 'self' https: data: blob:" + (development ? " http:" : ""),
    "connect-src " + [...connect, "https://maps.vietmap.vn", "https://www.googletagmanager.com", "https://www.google-analytics.com", "https://region1.google-analytics.com", "https://www.google.com", "https://bzr.openai.com", "https://bzrcdn.openai.com"].join(" "),
    "frame-src 'self' blob: https://www.google.com https://www.googletagmanager.com",
    "worker-src 'self' blob:",
  ].join("; ");
}
