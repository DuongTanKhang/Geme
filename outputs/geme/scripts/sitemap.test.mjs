import assert from "node:assert/strict";
import { test } from "node:test";
import { createSitemapService } from "../app/lib/sitemap-service.ts";
import { itemEntry, parseSitemapFile, renderSitemapIndex, renderUrlset, sitemapFiles, SITEMAP_SHARD_SIZE } from "../app/lib/sitemap-entries.ts";

process.env.GEME_SITE_URL = "https://geme.vn";
const manifest = (overrides = {}) => ({ products: 2, blog: 1, collections: 1, collectionLanding: true, publishedPolicies: ["mua-hang"], ...overrides });
const locs = xml => [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]);
function fixture(data = manifest()) {
  let time = 0, broken = false, calls = 0;
  const source = {
    async manifest() { calls++; if (broken) throw new Error("timeout"); return data; },
    async collectionLanding() { return data.collectionLanding; },
    async items(group, limit, offset) {
      calls++;
      if (broken) throw new Error("timeout");
      return Array.from({ length: Math.min(limit, data[group] - offset) }, (_, i) => ({
        slug: group + "-" + (offset + i), updatedAt: "2026-01-02", publishedAt: "2025-01-01",
      }));
    },
  };
  return { service: createSitemapService(source, () => time), source, advance: n => { time += n; },
    break: value => { broken = value; }, calls: () => calls, data };
}
test("index links only populated root-level urlsets with unique canonical URLs", async () => {
  const f = fixture();
  const root = await f.service.response("sitemap.xml");
  assert.equal(root.status, 200);
  assert.match(root.headers.get("content-type"), /application\/xml/);
  const index = await root.text();
  assert.match(index, /<sitemapindex xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9">/);
  const urls = new Set();
  for (const child of locs(index)) {
    const response = await f.service.response(new URL(child).pathname.slice(1));
    assert.equal(response.status, 200);
    const xml = await response.text();
    assert.match(xml, /<urlset xmlns=/);
    for (const url of locs(xml)) {
      assert.equal(new URL(url).origin, "https://geme.vn");
      assert.equal(new URL(url).search, "");
      assert(!urls.has(url), "duplicate " + url);
      urls.add(url);
    }
  }
  assert(urls.has("https://geme.vn/san-pham/products-0"));
  assert(urls.has("https://geme.vn/collections"));
  assert(urls.has("https://geme.vn/chinh-sach/mua-hang"));
  assert(!urls.has("https://geme.vn/chinh-sach/doi-tra"));
  assert.equal((await f.service.response("sitemap-unknown.xml")).status, 404);
});
test("empty datasets and unpublished collections do not create empty child files", async () => {
  const f = fixture(manifest({ products: 0, blog: 0, collections: 0, collectionLanding: false, publishedPolicies: [] }));
  const index = await (await f.service.response("sitemap.xml")).text();
  assert.deepEqual(locs(index), ["https://geme.vn/sitemap-categories.xml", "https://geme.vn/sitemap-pages.xml"]);
  assert.equal((await f.service.response("sitemap-collections.xml")).status, 404);
});
test("shards preserve every URL beyond 50,000 without fetching products for the index", async () => {
  const f = fixture(manifest({ products: 50003, blog: 0, collections: 0, collectionLanding: false }));
  const root = await (await f.service.response("sitemap.xml")).text();
  assert.equal(f.calls(), 1);
  const paths = locs(root).filter(x => x.includes("sitemap-products-"));
  assert.equal(paths.length, 6);
  const urls = new Set();
  for (const path of paths) {
    const rows = locs(await (await f.service.response(new URL(path).pathname.slice(1))).text());
    assert(rows.length <= SITEMAP_SHARD_SIZE);
    rows.forEach(x => urls.add(x));
  }
  assert.equal(urls.size, 50003);
  assert.equal(parseSitemapFile("sitemap-products.xml", { ...f.data }), null);
  assert.equal(sitemapFiles({ ...f.data }).filter(x => x.includes("products")).length, 6);
});
test("XML escaping, date validation, URL safety and duplicate suppression", () => {
  const xml = renderUrlset([{ url: "https://geme.vn/a&b", lastModified: "invalid" }, { url: "https://geme.vn/a&b" }]);
  assert.match(xml, /a&amp;b/);
  assert.equal(locs(xml).length, 1);
  assert(!xml.includes("lastmod"));
  assert.match(renderSitemapIndex(["/a&b.xml"]), /a&amp;b/);
  assert.equal(itemEntry("products", { slug: "đá quý", updatedAt: "bad" }).lastModified, undefined);
  assert.throws(() => itemEntry("products", { slug: "../bad" }));
  assert.throws(() => renderUrlset([{ url: "https://evil.test/a" }]));
  assert.throws(() => renderUrlset([{ url: "https://geme.vn/a?preview=1" }]));
  assert.throws(() => renderSitemapIndex(["//evil.test/a"]));
});
test("product and blog modification dates preserve the previous sitemap behavior", () => {
  const product = itemEntry("products", { slug: "nhan-opal", updatedAt: "2026-12-01T00:00:00Z" });
  const blog = itemEntry("blog", { slug: "cam-nang", publishedAt: "2026-11-01T00:00:00Z" });
  assert.equal(product.url, "https://geme.vn/san-pham/nhan-opal");
  assert.equal(product.lastModified.toISOString(), "2026-12-01T00:00:00.000Z");
  assert.equal(blog.url, "https://geme.vn/blog/cam-nang");
  assert.equal(itemEntry("products", { slug: "test", updatedAt: "invalid" }).lastModified, undefined);
});
test("cache deduplicates requests, refreshes changes and fails closed without data", async () => {
  const f = fixture();
  await Promise.all(Array.from({ length: 5 }, () => f.service.response("sitemap-products.xml")));
  const warm = f.calls();
  await f.service.response("sitemap-products.xml");
  assert.equal(f.calls(), warm);
  f.advance(300001);
  f.data.products = 3;
  assert.equal(locs(await (await f.service.response("sitemap-products.xml")).text()).length, 3);
  f.advance(300001);
  f.break(true);
  const stale = await f.service.response("sitemap-products.xml");
  assert.equal(stale.status, 200);
  assert.equal(stale.headers.get("cache-control"), "no-store");
  f.advance(86400001);
  assert.equal((await f.service.response("sitemap.xml")).status, 503);
  const cold = fixture(); cold.break(true);
  assert.equal((await cold.service.response("sitemap.xml")).status, 503);
  cold.break(false);
  assert.equal((await cold.service.response("sitemap.xml")).status, 200);
});
