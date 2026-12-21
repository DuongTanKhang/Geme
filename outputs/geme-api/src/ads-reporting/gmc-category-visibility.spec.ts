import test from "node:test";
import assert from "node:assert/strict";
import { categoryHidesProduct, categoryScope, destinationChange, shoppingDestinations, GmcCategoryVisibilityService } from "./gmc-category-visibility.service.js";

const categories = [
  { id: "root", parentId: null, name: "Vật phẩm", slug: "vat-pham", kind: "OTHER", usage: "PRODUCT_CATEGORY", level: 1 },
  { id: "child", parentId: "root", name: "Tượng", kind: "OTHER", usage: "PRODUCT_CATEGORY", level: 2 },
  { id: "stone", parentId: null, name: "Ruby", kind: "GEMSTONE", usage: "GEMSTONE_TYPE", level: 2 },
  { id: "cut", parentId: "stone", name: "Cushion", kind: "GEMSTONE", usage: "PRODUCT_CATEGORY", level: 3 },
];
const product = { sku: "SKU", kind: "OTHER", categoryId: "child", gemstoneTypeId: null, variants: [] };

test("category visibility follows visible ancestors and gemstone cuts", () => {
  assert.deepEqual([...categoryScope(categories, ["vat-pham"])], ["root", "child"]);
  assert.equal(categoryHidesProduct(product, categories, new Set(["stone", "cut"])), true);
  assert.equal(categoryHidesProduct(product, categories, new Set(["root", "child"])), false);
  assert.equal(categoryHidesProduct({ ...product, kind: "GEMSTONE", categoryId: null, gemstoneTypeId: "stone",
    variants: [{ id: "1", sku: "G1", quality: "Cushion" }] }, categories, new Set(["stone"])), true);
});

test("restoring removes only destinations added by GEME", () => {
  const change = destinationChange(["FREE_LISTINGS", "DISPLAY_ADS"], true, []);
  assert.equal(change.added.includes("FREE_LISTINGS"), false);
  assert.deepEqual(destinationChange(change.destinations, false, change.added).destinations, ["FREE_LISTINGS", "DISPLAY_ADS"]);
  assert.equal(destinationChange([], true, []).destinations.length, shoppingDestinations.length);
});

test("worker excludes only verified API offers and restores its own changes", async () => {
  const old = process.env.GMC_CATEGORY_VISIBILITY_SYNC_ENABLED, oldSource = process.env.GMC_CATALOG_DATA_SOURCE_ID, oldScope = process.env.GMC_CATEGORY_VISIBILITY_ROOT_SLUGS;
  process.env.GMC_CATEGORY_VISIBILITY_SYNC_ENABLED = "true";
  process.env.GMC_CATALOG_DATA_SOURCE_ID = "456";
  process.env.GMC_CATEGORY_VISIBILITY_ROOT_SLUGS = "*";
  let visible = false;
  const logs: any[] = [], writes: any[] = [];
  const remote = [
    { id: "SKU", source: "accounts/123/dataSources/456", language: "vi", feedLabel: "VN", excludedDestinations: ["DISPLAY_ADS"] },
    { id: "OTHER", source: "accounts/123/dataSources/999", language: "vi", feedLabel: "VN" },
  ];
  const products = [{ ...product, id: "p1", slug: "p1", status: "HIDDEN", categoryId: null }, { ...product, id: "p2", slug: "p2", status: "ACTIVE", sku: "OTHER" }];
  const prisma = { product: { findMany: async (query: any) => query.where ? (visible ? products.map(p => ({ id: p.id })) : []) : products }, auditLog: {
    create: async ({ data }: any) => { logs.unshift({ ...data, createdAt: new Date() }); },
    findMany: async () => logs.filter(x => x.entityId),
  } };
  const catalog = { categories: async () => categories, storefrontProductVisibilityWhere: async () => ({}) };
  const merchant = { status: () => ({ merchantId: "123" }), catalogSource: async () => ({ input: "API", primaryProductDataSource: {} }),
    auditProducts: async () => remote, setOwnedExcludedDestinations: async (id: string, source: string, destinations: string[]) => {
      writes.push({ id, source, destinations }); remote[0].excludedDestinations = destinations;
    } };
  const worker = new GmcCategoryVisibilityService(prisma as never, catalog as never, merchant as never);
  Object.assign(worker, { redis: { set: async () => "OK", eval: async () => 1, disconnect: () => {} } });
  try {
    await worker.run(); await worker.run();
    assert.equal(writes.length, 1); assert.equal(writes[0].id, "SKU");
    visible = true; await worker.run();
    assert.equal(writes.length, 2); assert.deepEqual(writes[1].destinations, ["DISPLAY_ADS"]);
  } finally {
    for (const [key, value] of Object.entries({ GMC_CATEGORY_VISIBILITY_SYNC_ENABLED: old, GMC_CATALOG_DATA_SOURCE_ID: oldSource, GMC_CATEGORY_VISIBILITY_ROOT_SLUGS: oldScope })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    worker.onModuleDestroy();
  }
});
