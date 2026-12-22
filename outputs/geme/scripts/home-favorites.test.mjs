import test from "node:test";
import assert from "node:assert/strict";
import { parseHomeFavorites } from "../app/lib/store-api.ts";

const product = id => ({ id, slug: "product-" + id, name: "Product " + id });
test("home favorites validates modes and maps public cards", () => {
  assert.equal(parseHomeFavorites({ mode: "ranked", products: [product("1")] })?.products[0].id, "1");
  assert.equal(parseHomeFavorites({ mode: "suggested", products: [product("2")] })?.mode, "suggested");
  assert.deepEqual(parseHomeFavorites({ mode: "empty", products: [] }), { mode: "empty", products: [] });
  for (const value of [
    null, { mode: "empty", products: [product("1")] }, { mode: "ranked", products: [] },
    { mode: "suggested", products: Array.from({ length: 9 }, (_, i) => product(String(i))) },
    { mode: "ranked", products: [product("1"), product("1")] }, { mode: "other", products: [product("1")] },
    { mode: "ranked", products: [{ id: "1" }] },
  ]) assert.equal(parseHomeFavorites(value), null);
});
