import test from "node:test";
import assert from "node:assert/strict";
import { conversionAutomationConfig, paidConversion } from "./chatgpt-conversion-rules.js";

const env = { OPENAI_ADS_AUTOMATION_ENABLED: "true", OPENAI_ADS_CONVERSION_PIXEL_ID: "pixel_123",
  OPENAI_ADS_CONVERSION_SOURCE_URL: "https://geme.vn", OPENAI_ADS_AUTOMATION_START_AT: "2026-12-01T00:00:00Z" };
const config = conversionAutomationConfig(env)!;
const now = Date.parse("2026-12-17T12:00:00Z");
const order = { id: "order-1", status: "PROCESSING", salesChannel: "WEBSITE", placedAt: new Date(now - 60_000), totalAmount: 100000,
  marketingSession: { openaiAdsConsentAt: new Date(now - 120_000), openaiOppref: "opaque-reference" },
  payments: [{ status: "PAID", amount: 100000, paidAt: new Date(now - 30_000) }] };

test("automation requires explicit activation, a valid pixel, HTTPS and start date", () => {
  assert.ok(config);
  for (const change of [{ OPENAI_ADS_AUTOMATION_ENABLED: "false" }, { OPENAI_ADS_CONVERSION_PIXEL_ID: "" },
    { OPENAI_ADS_CONVERSION_SOURCE_URL: "http://geme.vn" }, { OPENAI_ADS_CONVERSION_SOURCE_URL: "https://geme.vn/?email=x" },
    { OPENAI_ADS_AUTOMATION_START_AT: "" }]) assert.equal(conversionAutomationConfig({ ...env, ...change }), null);
});
test("only fully paid, consented website orders are eligible", () => {
  assert.deepEqual(paidConversion(order, config, now), { orderId: "order-1", paidAt: order.payments[0].paidAt, amount: 100000, oppref: "opaque-reference" });
  for (const change of [
    { status: "CANCELLED" }, { salesChannel: "SHOPEE" }, { marketingSession: null },
    { marketingSession: { openaiAdsConsentAt: new Date(now), openaiOppref: null } },
    { payments: [{ status: "PENDING", amount: 100000, paidAt: null }] },
    { payments: [{ status: "PAID", amount: 99999, paidAt: new Date(now) }] },
    { payments: [...order.payments, { status: "REFUNDED", amount: 100, paidAt: new Date(now) }] },
    { placedAt: new Date("2026-11-30T00:00:00Z") },
    { payments: [{ status: "PAID", amount: 100000, paidAt: new Date(now - 8 * 86400000) }] },
  ]) assert.equal(paidConversion({ ...order, ...change }, config, now), null);
});
