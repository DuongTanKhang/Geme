import test from "node:test";
import assert from "node:assert/strict";
import { overviewTotal, overviewValue } from "../app/chatgpt-overview-metrics.ts";
import { conversionChecks, eventLabel } from "../app/chatgpt-conversion-tools.ts";

test("overview distinguishes missing metrics from zero and weights CTR by impressions", () => {
  assert.equal(overviewValue({ ad_account_spend: 0 }, "spend"), 0);
  assert.equal(overviewValue({ spend: null }, "spend"), null);
  assert.equal(overviewTotal([], "clicks"), null);
  assert.equal(overviewTotal([{ clicks: 1 }, {}], "clicks"), null);
  assert.equal(overviewTotal([{ clicks: 1, impressions: 10 }, { clicks: 9, impressions: 190 }], "ctr"), 0.05);
  assert.equal(overviewTotal([{ clicks: 0, impressions: 0 }], "ctr"), null);
});

test("conversion diagnostics distinguish untested samples from empty samples", () => {
  assert.equal(eventLabel("order_created"), "Đơn hàng");
  const sources = [{ id: "source", pixel_id: "pixel" }];
  const definitions = [{ name: "Đơn hàng", campaigns: [{ id: "campaign" }] }];
  assert.equal(conversionChecks(sources, definitions, null).at(-1).attention, false);
  assert.equal(conversionChecks(sources, definitions, []).at(-1).attention, true);
  assert.equal(conversionChecks(sources, definitions, [{}]).at(-1).attention, false);
  assert.equal(conversionChecks([], [], null).filter((check) => check.attention).length, 2);
});
