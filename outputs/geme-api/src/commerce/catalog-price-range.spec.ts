import test from "node:test";
import assert from "node:assert/strict";
import { matchesCatalogPrice } from "./catalog-price-range.js";

test("budget boundaries exclude contact prices and premium products", () => {
  const ranges = ["under1", "1to2", "2to5", "over5"];
  for (const [price, expected] of [[0, ""], [999999, "under1"], [1000000, "1to2"], [1999999, "1to2"], [2000000, "2to5"], [5000000, "2to5"], [5000001, "over5"]] as const) {
    assert.deepEqual(ranges.filter(r => matchesCatalogPrice(price, false, r)), expected ? [expected] : []);
    assert.deepEqual(ranges.filter(r => matchesCatalogPrice(price, true, r)), []);
  }
  assert.equal(matchesCatalogPrice(NaN, false, "under1"), false);
  assert.equal(matchesCatalogPrice(5000000, false, "5to10"), false);
  assert.equal(matchesCatalogPrice(10000000, false, "5to10"), true);
  assert.equal(matchesCatalogPrice(10000001, false, "over10"), true);
});
