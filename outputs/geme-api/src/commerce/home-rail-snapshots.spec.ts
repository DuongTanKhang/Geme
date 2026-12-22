import test from "node:test";
import assert from "node:assert/strict";
import { buildHomeSuggestions, homeRailPage, HomeRailSnapshots } from "./home-rail-snapshots.js";

test("all tagged products paginate in stable groups of 12 without an 8 or 100 limit", () => {
  for (const count of [0, 1, 2, 3, 4, 5, 6, 7, 8, 12, 100, 137]) {
    const ids = Array.from({ length: count }, (_, i) => String(i));
    const result: string[] = [];
    for (let page = 1; ; page++) {
      const slice = homeRailPage(ids, page);
      assert.ok(slice.ids.length <= 12);
      result.push(...slice.ids);
      if (!slice.hasMore) break;
    }
    assert.deepEqual(result, ids);
  }
});

test("suggestions prefer real sales, exclude invalid IDs, avoid overlap and cap at 100", async () => {
  const ranked = ["new-sale", "sale-1", "sale-2", "invalid"];
  const suggestions = Array.from({ length: 130 }, (_, i) => "suggest-" + i);
  const result = await buildHomeSuggestions(new Set(["new-sale", "suggest-0"]),
    async (offset, size) => ranked.slice(offset, offset + size),
    async (offset, size) => suggestions.slice(offset, offset + size),
    async ids => ids.filter(id => id !== "invalid"));
  assert.equal(result.length, 100);
  assert.deepEqual(result.slice(0, 3), ["new-sale", "sale-1", "sale-2"]);
  assert.ok(!result.includes("suggest-0") && !result.includes("invalid"));
  assert.equal(new Set(result).size, result.length);
});

test("empty and small suggestions retain available new products as fallback", async () => {
  for (const count of [0, 1, 8, 12]) {
    const ids = Array.from({ length: count }, (_, i) => String(i));
    const result = await buildHomeSuggestions(new Set(ids), async () => [], async (offset, size) => ids.slice(offset, offset + size), async x => x);
    assert.deepEqual(result, ids);
  }
});

test("snapshot is shared, kind-scoped and remains stable across refresh", async () => {
  const cache = new HomeRailSnapshots();
  let loads = 0;
  const load = async () => { loads++; return ["a", "a", "b"]; };
  const [a, b] = await Promise.all([cache.get("new", "2026-12-22", undefined, load), cache.get("new", "2026-12-22", undefined, load)]);
  assert.equal(loads, 1);
  assert.deepEqual(a?.ids, ["a", "b"]);
  assert.equal(a?.id, b?.id);
  assert.equal(await cache.get("suggested", "2026-12-22", a!.id, load), null);
  assert.equal((await cache.get("new", "2026-12-23", a!.id, load))?.id, a?.id);
});
