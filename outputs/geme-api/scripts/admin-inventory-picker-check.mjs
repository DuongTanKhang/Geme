import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../dist/generated/prisma/client.js";
import { InventoryReadService } from "../dist/commerce/inventory-read.service.js";

const url = new URL(process.env.DATABASE_URL || "invalid:");
if (process.env.RUN_ADMIN_BENCHMARK !== "1" || !["127.0.0.1", "localhost"].includes(url.hostname)
    || url.pathname !== "/geme_bench_ci") throw new Error("Dedicated local benchmark database required.");
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.href }) });
const id = randomUUID(), sku = "QA-PICKER-" + id;
try {
  const sample = await db.product.findFirst({ where: { sku: { startsWith: "QA-" }, kind: "JEWELRY",
    categoryId: { not: null } }, select: { categoryId: true } });
  assert.ok(sample?.categoryId);
  await db.product.create({ data: { id, sku, slug: sku.toLowerCase(), name: "QA picker",
    kind: "JEWELRY", categoryId: sample.categoryId, status: "DRAFT", stock: 3 } });
  const reads = new InventoryReadService(db);
  const result = await reads.inventoryProductPage({ picker: "true", kind: "JEWELRY",
    categoryId: sample.categoryId, search: sku, page: "1" });
  assert.equal(result.total, 1);
  assert.equal(result.products[0]?.id, id);
  assert.equal((await reads.inventoryProductPage({ picker: "true", kind: "JEWELRY",
    categoryId: sample.categoryId, search: "QA-NO-MATCH-" + id })).total, 0);
  await assert.rejects(() => reads.inventoryProductPage({ picker: "true", kind: "JEWELRY", categoryId: "invalid" }));
  console.log("Inventory picker scoped search and validation passed.");
} finally {
  await db.product.deleteMany({ where: { id, sku } });
  await db.$disconnect();
}
