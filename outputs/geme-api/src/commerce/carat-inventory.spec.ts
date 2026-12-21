import test from "node:test";
import assert from "node:assert/strict";
import { normalizeCaratStock, caratLineTotal } from "./carat-inventory.js";

test("accepts decimal carats and explicit zero", () => {
  assert.equal(normalizeCaratStock("4,062"), 4.062);
  assert.equal(normalizeCaratStock(0, true), 0);
  assert.throws(() => normalizeCaratStock(0));
});

test("rejects negative, invalid and over-precision quantities", () => {
  for (const value of ["-1", "abc", "1.0001", "", "1e3"]) assert.throws(() => normalizeCaratStock(value, true));
});

test("calculates whole-VND cost from carats", () => {
  assert.equal(caratLineTotal(4.62, 1664000), 7687680);
  assert.equal(caratLineTotal(0, 1664000), 0);
  assert.equal(caratLineTotal(1, null), null);
});
