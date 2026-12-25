const CACHE_VERSION = "geme-admin-pos-v3";
const APP_CACHE = `${CACHE_VERSION}-shell`;
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const APP_ROOT = new URL("./", self.registration.scope).pathname;
const APP_BASE = APP_ROOT === "/" ? "" : APP_ROOT.replace(/\/$/, "");
const OFFLINE_PATH = `${APP_BASE}/pos-offline`;

self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => event.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter(key => key.startsWith("geme-admin-pos-") && key !== APP_CACHE && key !== STATIC_CACHE).map(key => caches.delete(key)));
  await self.clients.claim();
})()));

async function prepareOfflineShell() {
  const response = await fetch(OFFLINE_PATH, { cache: "no-store", credentials: "omit", redirect: "error" });
  if (!response.ok || new URL(response.url).pathname !== OFFLINE_PATH) throw new Error("Offline shell unavailable");
  const html = await response.clone().text();
  const assets = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(match => match[1].replace(/&amp;/g, "&"))
    .map(path => new URL(path, self.location.origin))
    .filter(url => url.origin === self.location.origin && url.pathname.startsWith(`${APP_BASE}/_next/static/`));
  const staticCache = await caches.open(STATIC_CACHE);
  await Promise.all([...new Set(assets.map(url => url.href))].map(async url => {
    const asset = await fetch(url, { credentials: "omit" });
    if (!asset.ok) throw new Error("Offline asset unavailable");
    await staticCache.put(url, asset);
  }));
  const cache = await caches.open(APP_CACHE);
  await cache.put(OFFLINE_PATH, response);
}

// The cached document is a generic shell. Give each offline navigation a
// fresh CSP nonce, matching both the HTML and its policy header.
async function offlineDocument() {
  const response = await caches.match(OFFLINE_PATH, { cacheName: APP_CACHE });
  if (!response) return new Response("GEME Admin cần được mở online để chuẩn bị POS offline.", { status: 503 });
  const policy = response.headers.get("Content-Security-Policy") || "";
  const match = policy.match(/'nonce-([^']+)'/);
  if (!match) return new Response("Không mở được POS offline an toàn.", { status: 503 });
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const nonce = btoa(String.fromCharCode(...bytes));
  const html = (await response.text()).split(match[1]).join(nonce);
  const headers = new Headers(response.headers);
  headers.set("Content-Security-Policy", policy.split(match[1]).join(nonce));
  headers.set("Cache-Control", "private, no-store");
  headers.delete("Content-Length"); headers.delete("Content-Encoding");
  return new Response(html, { status: 200, headers });
}

self.addEventListener("message", event => {
  if (event.data?.type === "GEME_PREPARE_POS") event.waitUntil(prepareOfflineShell().catch(() => undefined));
  if (event.data?.type === "GEME_ADMIN_LOGOUT") event.waitUntil(caches.delete(APP_CACHE));
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate" && [APP_ROOT, APP_BASE, OFFLINE_PATH].includes(url.pathname)) {
    event.respondWith(fetch(request).catch(offlineDocument));
    return;
  }
  if (url.pathname.startsWith(`${APP_BASE}/_next/static/`)) {
    event.respondWith((async () => {
      const cache = await caches.open(STATIC_CACHE);
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone());
      return response;
    })());
  }
});
