import test from "node:test";
import assert from "node:assert/strict";
import { NotFoundException } from "@nestjs/common";
import { CatalogReadService } from "./catalog-read.service.js";

test("hidden category and descendants are excluded from storefront lists and detail", async () => {
  const categories = [
    { id: "root", parentId: null, status: "INACTIVE", kind: "OTHER", usage: "PRODUCT_CATEGORY", level: 1 },
    { id: "child", parentId: "root", status: "ACTIVE", kind: "OTHER", usage: "PRODUCT_CATEGORY", level: 2 },
    { id: "other", parentId: null, status: "ACTIVE", kind: "OTHER", usage: "PRODUCT_CATEGORY", level: 1 },
  ];
  const queries: any[] = [];
  const prisma = { category: { findMany: async () => categories.map(c => ({ ...c, _count: { products: 0, gemstoneProducts: 0 } })) }, product: {
    findMany: async (query: any) => { queries.push(query); return []; },
    findFirst: async (query: any) => { queries.push(query); return null; },
  } };
  const catalog = new CatalogReadService(prisma as never);
  await catalog.products({ search: "tượng" });
  await assert.rejects(catalog.product("tuong"), NotFoundException);
  const listVisibility = queries[0].where.AND[0].AND;
  const detailVisibility = queries[1].where.AND;
  for (const conditions of [listVisibility, detailVisibility]) {
    assert.deepEqual(conditions[0].OR[1].categoryId.in, ["other"]);
    assert.deepEqual(conditions[1].OR[1].gemstoneTypeId.in, ["other"]);
  }
  assert.deepEqual((await catalog.categories(true)).map(c => c.id), ["other"]);
});

test("public list, sitemap and direct detail always require the official ACTIVE status", async () => {
  const queries: any[] = [];
  const prisma = {
    category: { findMany: async () => [] },
    siteSetting: { findUnique: async () => null },
    product: {
      findMany: async (query: any) => { queries.push(query); return []; },
      findFirst: async (query: any) => { queries.push(query); return null; },
    },
  };
  const catalog = new CatalogReadService(prisma as never);
  await catalog.products({ view: "sitemap" });
  await catalog.products({ search: "SKU-TEST" });
  await assert.rejects(() => catalog.product("draft-or-hidden"), NotFoundException);
  for (const query of queries) assert.equal(query.where.status, "ACTIVE");
});

test("home recommendations do not fall back to newest products without sales or a featured flag", async () => {
  const queries: any[] = [];
  const prisma = {
    category: { findMany: async () => [] },
    product: { findMany: async (query: any) => { queries.push(query); return []; } },
  };
  const catalog = new CatalogReadService(prisma as never);
  assert.deepEqual(await catalog.homeBestSellers(async () => ({ products: [] })), []);
  assert.equal(queries.length, 1);
  assert.equal(queries[0].where.status, "ACTIVE");
  assert.equal(queries[0].where.isFeatured, true);
  assert.equal(queries[0].take, 8);
});
