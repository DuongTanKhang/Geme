import test from "node:test";
import assert from "node:assert/strict";
import { canBuyHomeProduct, collectHomeCards, readHomeRankBatch, vietnamDayKey } from "./home-favorites.js";

test("continues past hidden or unavailable batches and preserves rank order", async () => {
  const ids = Array.from({ length: 20 }, (_, i) => String(i));
  const result = await collectHomeCards(
    async (offset, size) => ids.slice(offset, offset + size),
    async batch => batch.filter(id => Number(id) >= 8).reverse().map(id => ({ id, stock: Number(id) === 8 ? 0 : 1 })),
    canBuyHomeProduct, 4,
  );
  assert.deepEqual(result.map(row => row.id), ["9", "10", "11", "12", "13", "14", "15", "16"]);
});

test("does not fill a short ranked result and propagates read failures", async () => {
  const result = await collectHomeCards(async () => ["a", "b", "c"], async ids => ids.map(id => ({ id })), () => true, 4);
  assert.equal(result.length, 3);
  await assert.rejects(() => collectHomeCards(async () => { throw Error("database unavailable"); }, async () => [], () => true), /database unavailable/);
  assert.throws(() => readHomeRankBatch({} as never, new Date(), [], 64, 0), /missing final return status/);
});

test("availability respects variants, physical items and premium contact-only products", () => {
  assert.equal(canBuyHomeProduct({ stock: 10, variants: [{ stock: 0 }] }), false);
  assert.equal(canBuyHomeProduct({ stock: 0, variants: [{ stock: 1 }] }), true);
  assert.equal(canBuyHomeProduct({ kind: "GEMSTONE", isPremiumGemstone: true, stock: 1 }), false);
  assert.equal(canBuyHomeProduct({ stock: 1, stockKg: 1, _count: { sphereItems: 1 }, sphereItems: [] }), false);
  assert.equal(canBuyHomeProduct({ stock: 1, stockKg: 1, _count: { sphereItems: 1 }, sphereItems: [{ status: "AVAILABLE", weightKg: 1, price: 100, imageUrls: ["image"] }] }), true);
});

test("Vietnam day key rolls over at midnight local time", () => {
  assert.equal(vietnamDayKey(new Date("2026-01-01T16:59:59Z")), "2026-01-01");
  assert.equal(vietnamDayKey(new Date("2026-01-01T17:00:00Z")), "2026-01-02");
});
