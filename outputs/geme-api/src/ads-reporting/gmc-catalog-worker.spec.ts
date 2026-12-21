import test from "node:test";
import assert from "node:assert/strict";
import { catalogDescription } from "./catalog-audit.service.js";
import { gmcPosPriceSuggestions } from "./gmc-catalog-readiness.service.js";
import { GmcCatalogWorker, gmcOfferDigest, gmcRecentlySubmitted, gmcRetryDecision } from "./gmc-catalog-worker.service.js";
import { BadGatewayException } from "@nestjs/common";
import { gmcProductIssues } from "./gmc-catalog-sync.service.js";
import { MerchantApiService } from "./merchant-api.service.js";

test("GMC descriptions use only supplied product facts and preserve existing text", () => {
  assert.equal(catalogDescription("<p>Nhẫn bạc</p>", "Nhẫn", "Nhẫn", "Ruby", "Bạc 925"), "Nhẫn bạc");
  assert.equal(catalogDescription("", "Nhẫn", "Nhẫn", "Ruby", "Bạc 925"),
    "Sản phẩm: Nhẫn. Danh mục: Nhẫn. Loại đá: Ruby. Chất liệu: Bạc 925.");
  assert.equal(catalogDescription("", "Nhẫn", "", "", ""), "Sản phẩm: Nhẫn.");
});

test("POS price suggestions require a unique positive price", () => {
  const result = gmcPosPriceSuggestions(["A", "B", "C", "D"], [
    { sku: "a", price: 120000 }, { sku: "B", price: 10 }, { sku: "b", price: 20 }, { sku: "C", price: 0 },
  ]);
  assert.deepEqual(result.map(x => [x.status, x.price]), [["found", 120000], ["duplicate", null], ["no_price", null], ["not_found", null]]);
});

test("GMC worker suppresses duplicate submissions while allowing changed offers", () => {
  const now = Date.now(), digest = gmcOfferDigest({ id: "A", price: 100 });
  const previous = { createdAt: new Date(now - 1000), after: { digest } };
  assert.equal(gmcRecentlySubmitted(previous, digest, now), true);
  assert.equal(gmcRecentlySubmitted(previous, gmcOfferDigest({ id: "A", price: 200 }), now), false);
  assert.equal(gmcRecentlySubmitted({ ...previous, createdAt: new Date(now - 25 * 3600000) }, digest, now), false);
});

test("retry schedule respects provider errors and allows corrected data immediately", () => {
  const rejected = gmcRetryDecision(new BadGatewayException({ providerStatus: 400 }), 1);
  assert.equal(rejected.pauseBatch, false);
  const limited = gmcRetryDecision(new BadGatewayException({ providerStatus: 429 }), 3);
  assert.equal(limited.pauseBatch, true);
  assert.equal(limited.delay, 20 * 60_000);
  const now = Date.now();
  const previous = { createdAt: new Date(now), after: { digest: "old", retryAt: now + limited.delay } };
  assert.equal(gmcRecentlySubmitted(previous, "old", now), true);
  assert.equal(gmcRecentlySubmitted(previous, "new", now), false);
});

test("missing product diagnostics identify all invalid fields", () => {
  const item = { id: "SKU1", price: "0 VND", availability: "out_of_stock", title: "Nhẫn", description: "", imageLink: "", link: "https://geme.vn/san-pham/nhan" };
  const issues = gmcProductIssues(item as never);
  assert.equal(issues.length, 3);
  assert.ok(issues.some(reason => reason.includes("giá")));
  assert.ok(issues.some(reason => reason.includes("mô tả")));
  assert.ok(issues.some(reason => reason.includes("ảnh")));
});

test("automatic GMC writes require explicit opt-in and the configured source", async () => {
  const oldEnabled = process.env.GMC_CATALOG_AUTOSYNC_ENABLED;
  const oldSource = process.env.GMC_CATALOG_DATA_SOURCE_ID;
  const oldAccount = process.env.GMC_MERCHANT_ID;
  const merchant = new MerchantApiService(null as never, null as never);
  const offer = { action: "insert" as const, id: "SKU1", language: "vi", feedLabel: "VN",
    source: "accounts/123/dataSources/456", price: 100, inStock: true };
  try {
    process.env.GMC_MERCHANT_ID = "123";
    process.env.GMC_CATALOG_DATA_SOURCE_ID = "456";
    process.env.GMC_CATALOG_AUTOSYNC_ENABLED = "false";
    await assert.rejects(merchant.writeOwnedCatalogOffer(offer), /không hợp lệ/);
    process.env.GMC_CATALOG_AUTOSYNC_ENABLED = "true";
    await assert.rejects(merchant.writeOwnedCatalogOffer({ ...offer, source: "accounts/123/dataSources/999" }), /không hợp lệ/);
  } finally {
    for (const [key, value] of Object.entries({ GMC_CATALOG_AUTOSYNC_ENABLED: oldEnabled,
      GMC_CATALOG_DATA_SOURCE_ID: oldSource, GMC_MERCHANT_ID: oldAccount })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test("GMC worker records a submission and skips the same offer on the next run", async () => {
  const previous = process.env.GMC_CATALOG_AUTOSYNC_ENABLED;
  const logs: Array<any> = [];
  let writes = 0;
  const prisma = { auditLog: {
    create: async ({ data }: any) => { logs.unshift({ ...data, createdAt: new Date() }); },
    findMany: async () => logs.filter(x => x.entityType === "GMC_CATALOG_WORKER_OFFER"),
  } };
  const item = { action: "insert", id: "A", source: "accounts/1/dataSources/2", price: 100 };
  const sync = { plan: async () => ({ insertSourceConfigured: true, eligible: [item] }) };
  const merchant = { writeOwnedCatalogOffer: async () => { writes++; } };
  const worker = new GmcCatalogWorker(prisma as never, sync as never, merchant as never);
  Object.assign(worker, { redis: { set: async () => "OK", eval: async () => 1 } });
  try {
    process.env.GMC_CATALOG_AUTOSYNC_ENABLED = "true";
    await worker.run();
    await worker.run();
    assert.equal(writes, 1);
    assert.equal(logs.filter(x => x.action === "GMC_WORKER_ACCEPTED").length, 1);
    assert.equal(logs.filter(x => x.action === "GMC_WORKER_FINISHED").length, 2);
  } finally {
    if (previous === undefined) delete process.env.GMC_CATALOG_AUTOSYNC_ENABLED;
    else process.env.GMC_CATALOG_AUTOSYNC_ENABLED = previous;
  }
});
