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
