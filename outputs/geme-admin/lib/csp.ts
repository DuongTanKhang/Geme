/** CSP for server-rendered admin HTML. */
export function contentSecurityPolicy(nonce: string, env: Record<string, string | undefined> = process.env) {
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
  const previewOrigins = new Set(["https://geme.vn"]);
  for (const value of [env.NEXT_PUBLIC_GEME_STOREFRONT_URL, ...(development ? ["http://localhost:3000","http://127.0.0.1:3000"] : [])]) {
    if (!value) continue;
    const url = new URL(value);
    if (url.username || url.password || (url.protocol !== "https:" && !(development && url.protocol === "http:" && ["localhost","127.0.0.1"].includes(url.hostname)))) throw new Error("Invalid collection preview origin");
    previewOrigins.add(url.origin);
  }
  return [
    "default-src 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self' " + [...previewOrigins].join(" "),
    "script-src 'self' 'nonce-" + nonce + "' 'strict-dynamic' https://unpkg.com" + (development ? " 'unsafe-eval'" : ""),
    "script-src-attr 'none'",
    // React uses inline style attributes for gallery sizing and editing previews.
    "style-src 'self' 'unsafe-inline' https://unpkg.com",
    "font-src 'self' data: https://maps.vietmap.vn",
    "img-src 'self' https: data: blob:" + (development ? " http:" : ""),
    "media-src 'self' https: data: blob:" + (development ? " http:" : ""),
    "connect-src " + [...connect, "https://maps.vietmap.vn"].join(" "),
    "frame-src 'self' blob: https://www.google.com https://ads.openai.com " + [...previewOrigins].join(" "),
    "worker-src 'self' blob:",
  ].join("; ");
}
