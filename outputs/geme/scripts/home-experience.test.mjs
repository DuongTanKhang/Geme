import test from "node:test";
import assert from "node:assert/strict";
import { gemstoneChoices } from "../app/lib/gemstone-choices.ts";

test("active public gemstone choices are deduplicated and ordered without invented images", () => {
  const categories = Array.from({length: 10}, (_, i) => ({id: String(i), name: "Stone " + i, slug: "stone-" + i, kind: "GEMSTONE", usage: "PRODUCT_CATEGORY", level: 2, parentId: "root", status: "ACTIVE", sortOrder: i}));
  const materials = [{id:"m", name:"Stone 0", slug:"stone-0", scope:"GEMSTONE", kind:"STONE", active:true, sortOrder:0, imageUrl:"/media/verified"}];
  for (const n of [0,1,8,10]) {
    const slugs = new Set(categories.slice(0,n).map(x => x.slug));
    const result = gemstoneChoices(categories, materials, slugs);
    assert.equal(result.length, n);
    assert.equal(result.slice(0,8).length, Math.min(n,8));
    if (n) assert.equal(result[0].image, "/media/verified");
    if (n > 1) assert.equal(result[1].image, "");
  }
});
