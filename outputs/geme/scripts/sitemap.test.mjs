import assert from "node:assert/strict";
import { test } from "node:test";
import { buildStoreSitemap } from "../app/lib/sitemap-entries.ts";

process.env.GEME_SITE_URL = "https://geme.vn";

test("sitemap includes canonical pages and unique public content with real dates", () => {
  const entries = buildStoreSitemap([
    { slug: "nhan-opal", updatedAt: "2026-12-01T00:00:00Z" },
    { slug: "nhan-opal", updatedAt: "2026-12-01T00:00:00Z" },
    { slug: " " },
  ], [{ slug: "cam-nang", publishedAt: "2026-11-01T00:00:00Z" }]);
  assert.equal(entries.length, 9);
  assert.equal(entries.find((item) => item.url.endsWith("/san-pham/nhan-opal")).lastModified.toISOString(), "2026-12-01T00:00:00.000Z");
  assert.ok(entries.some((item) => item.url === "https://geme.vn/blog/cam-nang"));
  assert.equal(entries[0].lastModified, undefined);
});

test("sitemap omits invalid modification dates", () => {
  assert.equal(buildStoreSitemap([{ slug: "test", updatedAt: "invalid" }], []).at(-1).lastModified, undefined);
});
