const CACHE_VERSION = "geme-admin-pos-v2";
const APP_CACHE = `${CACHE_VERSION}-shell`;
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const APP_ROOT = new URL("./", self.registration.scope).pathname;
const APP_BASE = APP_ROOT === "/" ? "" : APP_ROOT.replace(/\/$/, "");
const APP_HOME = APP_ROOT;

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith("geme-admin-pos-") && key !== APP_CACHE && key !== STATIC_CACHE).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "GEME_ADMIN_LOGOUT") {
    event.waitUntil(caches.delete(APP_CACHE));
  }
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith(`${APP_BASE}/api/`) || url.pathname.startsWith(`${APP_BASE}/media/`)) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok && (url.pathname === APP_HOME || url.pathname === APP_BASE)) {
          const cache = await caches.open(APP_CACHE);
          await cache.put(APP_HOME, response.clone());
        }
        return response;
      } catch {
        const cached = await caches.match(APP_HOME, { cacheName: APP_CACHE });
        return cached || new Response("GEME Admin cần được mở online ít nhất một lần trên thiết bị POS này trước khi dùng offline.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
      }
    })());
    return;
  }

  if (url.pathname.startsWith(`${APP_BASE}/_next/static/`)) {
    event.respondWith((async () => {
      const cache = await caches.open(STATIC_CACHE);
      const cached = await cache.match(request);
      const network = fetch(request).then((response) => {
        if (response.ok) void cache.put(request, response.clone());
        return response;
      }).catch(() => undefined);
      return cached || await network || new Response("Tài nguyên GEME Admin chưa được lưu trên thiết bị này.", { status: 503 });
    })());
  }
});
