import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service.js";
import { CatalogReadService } from "./catalog-read.service.js";

function isLocalTestDatabase() {
  try {
    const url = new URL(process.env.DATABASE_URL || "");
    return ["127.0.0.1", "localhost", "postgres"].includes(url.hostname)
      && /(test|ci)/i.test(url.pathname);
  } catch { return false; }
}

test("catalog pagination, facets, Vietnamese search and ranking", {
  skip: process.env.RUN_POSTGRES_INTEGRATION_TESTS !== "1" || !isLocalTestDatabase(),
}, async () => {
  const db = new PrismaService(), rollback = Symbol("rollback"), token = randomUUID();
  try {
    try {
      await db.$transaction(async tx => {
        const root = await tx.category.create({ data: { name: "QA", slug: "qa-" + token, kind: "JEWELRY" } });
        const category = await tx.category.create({ data: { name: "Nhẫn", slug: "ring-" + token, kind: "JEWELRY", parentId: root.id, level: 2 } });
        const stone = await tx.materialOption.create({ data: { name: "Ngọc Bích", slug: "jade-" + token, scope: "JEWELRY", kind: "STONE" } });
        const products = Array.from({ length: 41 }, (_, i) => ({
          id: randomUUID(), sku: "QA-" + token.slice(0, 8) + "-" + i, slug: "qa-" + token + "-" + i,
          name: "Nhẫn " + i, kind: "JEWELRY" as const, status: "ACTIVE" as const, categoryId: category.id,
          materialOptionId: stone.id, price: i * 250_000, isNew: i % 2 === 0,
        }));
        await tx.product.createMany({ data: products });
        await tx.productPriceVariant.createMany({ data: products.map((p, i) => ({
          productId: p.id, optionKey: "A", quality: "A", beadSize: i % 2 ? "07" : "08",
          sku: "V-" + token.slice(0, 8) + "-" + i, price: 1,
        })) });
        const service = new CatalogReadService(tx as never);
        const sales = async () => ({ products: [{ sku: products[3].sku, sold: 2 }] });
        const read = (q: Record<string, string>) => service.storefrontCatalogPage({ categoryIds: root.id, ...q }, sales);
        const first = await read({ sort: "price-asc" }), second = await read({ sort: "price-asc", page: "2" });
        assert.equal(first.total, 41); assert.equal(first.products.length, 40); assert.equal(second.products.length, 1);
        assert.equal(first.products[0].id, products[0].id); assert.equal(second.products[0].id, products[40].id);
        assert.equal((await read({ search: "nhan", sizes: "07" })).total, 20);
        assert.equal((await read({ search: "V-" + token.slice(0, 8) + "-40" })).total, 1);
        assert.equal((await read({ sort: "best-selling" })).products[0].id, products[3].id);
        assert.equal(first.facets.stones.find((s: any) => s.slug === stone.slug)?.count, 41);
        assert.equal(first.facets.sizes.find((s: any) => s.size === "08")?.count, 21);
        throw rollback;
      }, { timeout: 60000 });
    } catch (error) { if (error !== rollback) throw error; }
  } finally { await db.$disconnect(); }
});
