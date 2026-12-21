import test from "node:test";
import assert from "node:assert/strict";
import { MerchantApiService } from "./merchant-api.service.js";

test("GMC overview preserves context and paginates reports with a shared cache", async () => {
  const service = new MerchantApiService(null as never, null as never) as any;
  service.merchantId = () => "123";
  service.accessToken = async () => "token";
  const yesterday = new Date(Date.now() + 7 * 3600000 - 86400000);
  let calls = 0;
  service.json = async (url: string, init: RequestInit) => {
    calls++;
    if (url.includes("aggregateProductStatuses")) return { aggregateProductStatuses: [
      { reportingContext: "FREE_LISTINGS", country: "VN", stats: { activeCount: "10", expiringCount: "2" } },
      { reportingContext: "SHOPPING_ADS", country: "VN", stats: { activeCount: "10" } },
    ] };
    const body = JSON.parse(String(init.body));
    assert.match(body.query, /product_performance_view/);
    return body.pageToken ? { results: [] } : { nextPageToken: "next", results: [
      { productPerformanceView: { date: { year: yesterday.getUTCFullYear(), month: yesterday.getUTCMonth() + 1, day: yesterday.getUTCDate() }, clicks: "3", impressions: "20" } },
    ] };
  };
  const [a, b] = await Promise.all([service.overview(7), service.overview(7)]);
  assert.equal(a, b);
  assert.equal(calls, 3);
  assert.equal(a.groups.length, 2);
  assert.equal(a.series.length, 7);
  assert.equal(a.series.reduce((n: number, x: any) => n + x.clicks, 0), 3);
  await service.overview(7);
  assert.equal(calls, 3);
});

test("GMC overview distinguishes unavailable reports from zero activity", async () => {
  const service = new MerchantApiService(null as never, null as never) as any;
  service.merchantId = () => "123";
  service.accessToken = async () => "token";
  service.json = async (url: string) => {
    if (url.includes("reports:search")) throw new Error("Thiếu quyền");
    return { aggregateProductStatuses: [] };
  };
  const result = await service.overview(30);
  assert.equal(result.series, null);
  assert.equal(result.errors.length, 1);
  assert.deepEqual(result.groups, []);
});

test("GMC dashboard reports product status, segmented clicks and comparison", async () => {
  const service = new MerchantApiService(null as never, null as never) as any;
  service.overviewHistory = null;
  service.merchantId = () => "123";
  service.accessToken = async () => "token";
  const yesterday = new Date(Date.now() + 7 * 3600000 - 86400000);
  service.json = async (_url: string, init: RequestInit) => {
    const q = JSON.parse(String(init.body)).query as string;
    if (q.includes("FROM product_view")) return { results: [
      { productView: { id: "A", aggregatedReportingContextStatus: "ELIGIBLE" } },
      { productView: { id: "B", aggregatedReportingContextStatus: "ELIGIBLE_LIMITED" } },
      { productView: { id: "C", aggregatedReportingContextStatus: "PENDING" } },
    ] };
    assert.match(q, /marketing_method = 'ORGANIC'/);
    return { results: [{ productPerformanceView: { date: { year: yesterday.getUTCFullYear(), month: yesterday.getUTCMonth() + 1,
      day: yesterday.getUTCDate() }, marketingMethod: "ORGANIC", clicks: "4", impressions: "20" } }] };
  };
  const result = await service.dashboard({ days: 7, comparison: "period", method: "free", statusDays: 7 });
  assert.equal(result.products.current.total, 3);
  assert.equal(result.products.current.limited, 1);
  assert.equal(result.products.previous, null);
  assert.equal(result.totals.clicks, 4);
  assert.equal(result.series.length, 7);
  assert.equal(result.series[6].methods.ORGANIC, 4);
  await assert.rejects(service.dashboard({ days: 999, comparison: "period", method: "free", statusDays: 7 }));
});

test("GMC dashboard does not present missing performance as zero", async () => {
  const service = new MerchantApiService(null as never, null as never) as any;
  service.overviewHistory = null;
  service.merchantId = () => "123";
  service.accessToken = async () => "token";
  service.json = async () => ({ results: [] });
  const result = await service.dashboard({ days: 28, comparison: "year", method: "all", statusDays: 28 });
  assert.equal(result.totals, null);
  assert.equal(result.series, null);
  assert.equal(result.warnings.length, 2);
});

test("GMC dashboard keeps non-product performance separate from product clicks", async () => {
  const service = new MerchantApiService(null as never, null as never) as any;
  service.overviewHistory = null;
  service.merchantId = () => "123";
  service.accessToken = async () => "token";
  const yesterday = new Date(Date.now() + 7 * 3600000 - 86400000);
  service.json = async (_url: string, init: RequestInit) => {
    const q = JSON.parse(String(init.body)).query as string;
    if (q.includes("FROM non_product_performance_view")) return { results: [{ nonProductPerformanceView: {
      date: { year: yesterday.getUTCFullYear(), month: yesterday.getUTCMonth() + 1, day: yesterday.getUTCDate() },
      clicks: "135", impressions: "18741",
    } }] };
    return { results: [] };
  };
  const result = await service.dashboard({ days: 28, comparison: "period", method: "all", statusDays: 7 });
  assert.equal(result.totals, null);
  assert.equal(result.store.totals.clicks, 135);
  assert.equal(result.store.series.length, 28);
});

test("GMC dashboard preserves aggregate product metrics when daily segments are unavailable", async () => {
  const service = new MerchantApiService(null as never, null as never) as any;
  service.overviewHistory = null;
  service.merchantId = () => "123";
  service.accessToken = async () => "token";
  service.json = async (_url: string, init: RequestInit) => {
    const q = JSON.parse(String(init.body)).query as string;
    if (q.startsWith("SELECT clicks, impressions FROM product_performance_view"))
      return { results: [{ productPerformanceView: { clicks: "12", impressions: "100" } }] };
    return { results: [] };
  };
  const result = await service.dashboard({ days: 7, comparison: "period", method: "all", statusDays: 7 });
  assert.deepEqual(result.totals, { clicks: 12, impressions: 100 });
  assert.equal(result.series, null);
  assert.deepEqual(result.warnings, []);
});
