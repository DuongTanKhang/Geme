import test from "node:test";
import assert from "node:assert/strict";
import { mergeAdsSpend } from "../marketing/ads-spend-merge.js";
import { compareOffers, matchGmcOffers } from "./catalog-audit.service.js";
import { spendDays, vietnamDay } from "./ads-spend-sync.service.js";
import { clickThroughRate, marketingRatios } from "../marketing/marketing-metrics.js";
import { GmcCatalogSyncService, newProductCandidate, priceStockCandidate } from "./gmc-catalog-sync.service.js";
import { MarketingService } from "../marketing/marketing.service.js";
import { ChatgptConversionWorker } from "./chatgpt-conversion-worker.service.js";

test("Vietnam reporting days use local midnight and cross month boundaries", () => {
  assert.equal(vietnamDay(new Date("2026-12-16T18:00:00Z")), "2026-12-17");
  assert.deepEqual(spendDays(3, new Date("2026-12-01T01:00:00Z")), ["2026-12-01", "2026-11-30", "2026-11-29"]);
});

test("automatic daily spend supersedes manual spend only for the same source and date", () => {
  const day = new Date("2026-12-17T00:00:00Z");
  const automatic = [{ platform: "google-ads", day, currency: "VND", amount: 100, campaigns: [{ id: "1", name: "A", amount: 90 }], fetchedAt: day, error: null }];
  const manual = [{ spentOn: day, source: "Google Ads", campaign: "A", amount: 80 }, { spentOn: day, source: "Facebook", campaign: "B", amount: 20 }];
  const rows = mergeAdsSpend(automatic, manual);
  assert.equal(rows.reduce((n, r) => n + r.amount, 0), 120);
  assert.equal(rows.find(r => r.campaign === "Chưa gắn chiến dịch")?.amount, 10);
  assert.equal(mergeAdsSpend([{ ...automatic[0], error: "provider_unavailable" }], manual).reduce((n, r) => n + r.amount, 0), 100);
  assert.equal(mergeAdsSpend([{ ...automatic[0], currency: "USD" }], manual).reduce((n, r) => n + r.amount, 0), 100);
});

test("catalog comparison checks exact IDs, prices and availability", () => {
  const result = compareOffers(
    [{ id: "A", price: "100 VND", availability: "in_stock" }, { id: "B" }],
    [{ id: "A", price: { amountMicros: "120000000", currencyCode: "VND" }, availability: "out_of_stock" }, { id: "C" }],
  );
  assert.equal(result.missing, 1); assert.equal(result.extra, 1);
  assert.equal(result.priceDifferences, 1); assert.equal(result.availabilityDifferences, 1);
  assert.deepEqual(result.samples.missing, ["B"]);
});

test("ratios distinguish missing data, zero values and incomplete costs", () => {
  assert.deepEqual(marketingRatios({ spend: 0, spendComplete: true, paidOrders: 2, paidRevenue: 100 }), { cpa: 0, roas: null });
  assert.deepEqual(marketingRatios({ spend: 100, spendComplete: true, paidOrders: 0, paidRevenue: 0 }), { cpa: null, roas: 0 });
  assert.deepEqual(marketingRatios({ spend: 100, spendComplete: false, paidOrders: 2, paidRevenue: 200 }), { cpa: null, roas: null });
  assert.equal(clickThroughRate(0, 100), 0);
  assert.equal(clickThroughRate(null, 100), null);
  assert.equal(clickThroughRate(0, 0), null);
});

test("catalog audit reports unknown values and duplicate offers", () => {
  const result = compareOffers([{ id: "A" }, { id: "A" }], [{ id: "A" }]);
  assert.equal(result.priceUnknown, 1);
  assert.equal(result.availabilityUnknown, 1);
  assert.equal(result.duplicateLocal, 1);
});

test("GMC matches unique public product links without guessing variant or title identity", () => {
  const link = "https://geme.vn/san-pham/nhan-nss1";
  const local = [{ id: "NSS1", link }, { id: "NSS2", link: "https://geme.vn/san-pham/nhan-nss2" }];
  const remote = [{ id: "123", link: link + "?utm_source=google" }, { id: "456", link: "https://evil.example/san-pham/nhan-nss2" }];
  const result = matchGmcOffers(local, remote);
  assert.equal(result.matchedByLink, 1);
  assert.equal(compareOffers(local, result.offers).missing, 1);
  assert.equal(compareOffers(local, result.offers).extra, 1);
  const ambiguous = matchGmcOffers([...local, { id: "VARIANT", link }], remote);
  assert.equal(ambiguous.matchedByLink, 0);
  assert.equal(ambiguous.possiblyExisting.has("VARIANT"), true);
  assert.equal(matchGmcOffers(local, [{ id: "NSS1", link }]).matchedById, 1);
});

test("GMC price and stock update candidates exclude ambiguous or sale-priced products", () => {
  const local = { id: "SKU1", price: "100 VND", availability: "in_stock" };
  const remote = { id: "SKU1", source: "accounts/1/dataSources/2", language: "vi", feedLabel: "VN",
    price: { currencyCode: "VND", amountMicros: "120000000" }, availability: "OUT_OF_STOCK" };
  assert.equal(priceStockCandidate(local, remote)?.price, 100);
  assert.equal(priceStockCandidate(local, { ...remote, salePrice: {} }), null);
  assert.equal(priceStockCandidate(local, { ...remote, archived: true }), null);
  assert.equal(priceStockCandidate(local, { ...remote, id: "OTHER" }), null);
  assert.equal(priceStockCandidate(local, { ...remote, price: { currencyCode: "USD", amountMicros: "120000000" } }), null);
});

test("new GMC products need complete public listing data", () => {
  const local = { id: "SKU1", price: "100 VND", availability: "out_of_stock", title: "Nhẫn", description: "Nhẫn bạc",
    imageLink: "https://geme.vn/media/image", link: "https://geme.vn/san-pham/nhan", category: "Nhẫn" };
  assert.equal(newProductCandidate(local, "accounts/1/dataSources/2")?.action, "insert");
  assert.equal(newProductCandidate(local, "accounts/1/dataSources/2")?.inStock, false);
  assert.equal(newProductCandidate({ ...local, imageLink: "" }, "source"), null);
  assert.equal(newProductCandidate({ ...local, description: "" }, "source"), null);
});

test("GMC synchronization never writes unverified or changed candidates", async () => {
  let writes = 0;
  const audit = { localGmcOffers: async () => [{ id: "SKU1", price: "100 VND", availability: "in_stock",
    title: "Nhẫn", description: "Nhẫn bạc", imageLink: "https://geme.vn/i", link: "https://geme.vn/p", category: "Nhẫn" }] };
  const merchant = { auditProducts: async () => [{ id: "SKU1", source: "accounts/1/dataSources/2", language: "vi", feedLabel: "VN",
    price: { currencyCode: "VND", amountMicros: "120000000" }, availability: "IN_STOCK" }],
    status: () => ({ merchantId: "1", mutationsEnabled: true }), catalogSource: async () => ({ input: "AUTOFEED" }),
    updateCatalogPriceStock: async () => { writes++; } };
  const previous = process.env.GMC_CATALOG_DATA_SOURCE_ID;
  process.env.GMC_CATALOG_DATA_SOURCE_ID = "2";
  try {
    const sync = new GmcCatalogSyncService(audit as never, merchant as never);
    assert.equal((await sync.preview()).eligible, 0);
    merchant.catalogSource = async () => ({ input: "API", primaryProductDataSource: {} } as any);
    const plan = await sync.preview();
    assert.equal(plan.eligible, 1);
    const result = await sync.apply({ confirmed: true, items: [{ id: "SKU1", fingerprint: "stale" }] }, {} as never);
    assert.equal(result.results[0].success, false);
    assert.equal(writes, 0);
    await sync.apply({ confirmed: true, items: plan.samples }, {} as never);
    assert.equal(writes, 1);
  } finally { if (previous === undefined) delete process.env.GMC_CATALOG_DATA_SOURCE_ID; else process.env.GMC_CATALOG_DATA_SOURCE_ID = previous; }
});

test("consent through fully paid order produces one conversion and revocation blocks it", async () => {
  const keys = ["OPENAI_ADS_AUTOMATION_ENABLED", "OPENAI_ADS_CONVERSION_PIXEL_ID", "OPENAI_ADS_CONVERSION_SOURCE_URL", "OPENAI_ADS_AUTOMATION_START_AT"];
  const saved = keys.map(k => process.env[k]);
  Object.assign(process.env, { OPENAI_ADS_AUTOMATION_ENABLED: "true", OPENAI_ADS_CONVERSION_PIXEL_ID: "pixel",
    OPENAI_ADS_CONVERSION_SOURCE_URL: "https://geme.vn/", OPENAI_ADS_AUTOMATION_START_AT: "2020-01-01T00:00:00Z" });
  const session: any = {}, deliveries = new Map<string, any>(), sent: string[] = [];
  let consentLedger: any = null;
  const order: any = { id: "order", status: "PROCESSING", salesChannel: "WEBSITE", totalAmount: 100,
    placedAt: new Date(Date.now() + 100), payments: [{ status: "PAID", amount: 100, paidAt: new Date() }] };
  const prisma = {
    $transaction: async (callback: (tx: any) => Promise<unknown>) => callback(prisma),
    marketingAdsConsent: {
      findUnique: async () => consentLedger,
      upsert: async ({ create, update }: any) => { consentLedger = consentLedger ? { ...consentLedger, ...update } : create; },
    },
    marketingSession: {
      findUnique: async () => Object.keys(session).length ? session : null,
      upsert: async ({ create, update }: any) => Object.assign(session, Object.keys(session).length ? update : create),
      updateMany: async ({ data }: any) => Object.assign(session, data),
    },
  $queryRaw: async () => session.openaiAdsConsentAt && !deliveries.size ? [{ id: order.id }] : [],
    order: { findUnique: async () => ({ ...order, marketingSession: session }) },
    chatgptConversionDelivery: {
      createMany: async () => deliveries.set(order.id, { orderId: order.id, attempts: 0, nextAttemptAt: new Date(0) }),
      findMany: async () => [...deliveries.values()].filter(d => !d.sentAt && !d.stoppedAt),
      updateMany: async ({ data }: any) => { const d = deliveries.get(order.id); d.attempts++; d.leaseUntil = data.leaseUntil; return { count: 1 }; },
      update: async ({ data }: any) => Object.assign(deliveries.get(order.id), data),
    },
  };
  try {
    const marketing = new MarketingService(prisma as never);
    const worker = new ChatgptConversionWorker(prisma as never, { sendPaidConversion: async (event: any) => sent.push(event.orderId) } as never);
    const visit = { sessionId: "11111111-1111-4111-8111-111111111111", visitorId: "22222222-2222-4222-8222-222222222222", path: "/" };
    const decisionAt = Date.now() - 1000;
    await marketing.recordPageView({ ...visit, chatgptAdsConsent: "denied", adsDecisionAt: decisionAt });
    await worker.tick(); assert.equal(sent.length, 0);
    await marketing.recordPageView({ ...visit, chatgptAdsConsent: "granted", adsDecisionAt: decisionAt + 1, oppref: "click" });
    order.payments[0].status = "PENDING";
    await worker.tick(); assert.equal(sent.length, 0);
    deliveries.clear(); order.payments[0].status = "PAID";
    await worker.tick(); await worker.tick();
    assert.deepEqual(sent, ["order"]);
    deliveries.clear();
    await marketing.recordPageView({ ...visit, chatgptAdsConsent: "denied", adsDecisionAt: decisionAt + 2 });
    await marketing.recordPageView({ ...visit, chatgptAdsConsent: "granted", adsDecisionAt: decisionAt + 1, oppref: "late" });
    assert.equal(session.openaiAdsConsentAt, null);
    await worker.tick(); assert.deepEqual(sent, ["order"]);
  } finally {
    keys.forEach((key, i) => { if (saved[i] === undefined) delete process.env[key]; else process.env[key] = saved[i]; });
  }
});
