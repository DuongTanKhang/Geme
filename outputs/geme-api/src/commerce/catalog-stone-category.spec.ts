import test from "node:test";
import assert from "node:assert/strict";
import { catalogPageQuery } from "./catalog-page-query.js";

test("category-only gemstones expose a stone facet and match its descendants", async () => {
  const categories = [
    { id: "root", parentId: null, kind: "GEMSTONE", status: "ACTIVE", usage: "PRODUCT_CATEGORY", level: 1, name: "Đá quý", slug: "da-quy" },
    { id: "stone", parentId: "root", kind: "GEMSTONE", status: "ACTIVE", usage: "GEMSTONE_TYPE", level: 2, name: "Ruby", slug: "ruby" },
    { id: "cut", parentId: "stone", kind: "GEMSTONE", status: "ACTIVE", usage: "PRODUCT_CATEGORY", level: 3, name: "Oval", slug: "oval" },
  ];
  let where: unknown;
  const db = {
    product: {
      groupBy: async () => [{ categoryId: "cut", materialOptionId: null, gemstoneTypeId: null, sphereStoneTypeId: null, _count: { _all: 2 } }],
      count: async (args: { where: unknown }) => { where = args.where; return 0; },
    },
    materialOption: { findMany: async () => [] },
    sphereStoneType: { findMany: async () => [] },
  };
  const result = await catalogPageQuery(db as never, {
    base: {}, categories, scopes: new Map(), categoryScope: new Set(), hasCategory: false,
    kind: "GEMSTONE", stoneSlugs: new Set(["ruby"]), sizes: new Set(), priceRange: "", sort: "newest",
    page: 1, pageSize: 12, facetsOnly: false, search: "", visibility: {}, cacheFacts: (load: () => Promise<unknown>) => load(),
  } as never);
  assert.deepEqual(result.facets.stones, [{ slug: "ruby", count: 2 }]);
  assert.ok(JSON.stringify(where).includes('"categoryId":{"in":["stone","cut"]}'));
});
