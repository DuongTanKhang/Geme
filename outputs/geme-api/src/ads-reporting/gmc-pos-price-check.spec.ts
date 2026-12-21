import test from "node:test";
import assert from "node:assert/strict";
import { Pos365Service } from "../pos365/pos365.service.js";
import { GmcCatalogReadinessService } from "./gmc-catalog-readiness.service.js";

test("POS pagination follows capped pages and shares one cached scan", async () => {
  const pos = new Pos365Service(null as never) as any;
  let calls = 0;
  pos.requestJson = async (url: URL) => {
    calls++;
    const skip = Number(url.searchParams.get("$skip"));
    return { __count: 235, results: Array.from({ length: Math.min(100, 235 - skip) },
      (_, i) => ({ Code: `SKU${skip + i}`, Price: 100 })) };
  };
  const config = { baseUrl: "https://example.pos365.vn" };
  const [a, b] = await Promise.all([
    pos.loadProductPriceCatalogSnapshot(config, "session"),
    pos.loadProductPriceCatalogSnapshot(config, "session"),
  ]);
  assert.equal(a, b);
  assert.equal(calls, 3);
  assert.equal(a.byCode.size, 235);
  await pos.loadProductPriceCatalogSnapshot(config, "session");
  assert.equal(calls, 3);
});

test("unknown count continues through short pages; incomplete or repeated pages fail", async () => {
  const pos = new Pos365Service(null as never) as any;
  const config = { baseUrl: "https://example.pos365.vn" };
  pos.requestJson = async (url: URL) => {
    const skip = Number(url.searchParams.get("$skip"));
    return { results: skip < 3 ? [{ Code: `SKU${skip}` }] : [] };
  };
  assert.equal((await pos.readProducts(config, "session")).length, 3);
  pos.requestJson = async () => ({ __count: 3, results: [{ Code: "A" }] });
  await assert.rejects(pos.readProducts(config, "session"), /lặp trang/);
  pos.requestJson = async () => ({ __count: 3, results: [] });
  await assert.rejects(pos.readProducts(config, "session"), /thiếu trang/);
});

test("GMC price lookup includes every missing SKU beyond 2,000", async () => {
  const offers = Array.from({ length: 2105 }, (_, i) => ({ id: `SKU${i}`, price: "0 VND" }));
  const pos = { lookupProductSkusSnapshot: async (skus: string[]) => skus.map(sku => ({ sku, price: 100 })) };
  const service = new GmcCatalogReadinessService({ localGmcOffers: async () => offers } as never, null as never, pos as never);
  const result = await service.posPrices();
  assert.equal(result.total, 2105);
  assert.equal(result.results.length, 2105);
  assert.ok(result.results.every(x => x.status === "found"));
});
