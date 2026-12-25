import { performance } from "node:perf_hooks";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../dist/generated/prisma/client.js";
import { AdminReadQueries } from "../dist/commerce/admin-read-queries.js";
import { InventoryReadService } from "../dist/commerce/inventory-read.service.js";
import { selectAdminProductList } from "../dist/commerce/product-read-queries.js";

const url = new URL(process.env.DATABASE_URL || "invalid:");
if (process.env.RUN_ADMIN_BENCHMARK !== "1" || !["127.0.0.1", "localhost"].includes(url.hostname)
    || url.pathname !== "/geme_bench_ci") throw new Error("Dedicated local benchmark database required.");
let queries = 0;
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.href }), log: [{ emit: "event", level: "query" }] });
db.$on("query", () => queries++);
try {
  if (await db.product.count() || await db.category.count()) throw new Error("Benchmark database must be empty.");
  const categories = await Promise.all([
    ["Nhẫn QA", "qa-nhan", "JEWELRY"], ["Đá quý QA", "qa-da", "GEMSTONE"], ["Quả cầu", "qa-cau", "OTHER"],
  ].map(([name, slug, kind]) => db.category.create({ data: { name, slug, kind } })));
  const size = 6000;
  for (let start = 0; start < size; start += 500) {
    await db.product.createMany({ data: Array.from({ length: Math.min(500, size - start) }, (_, j) => {
      const i = start + j, kind = ["JEWELRY", "GEMSTONE", "OTHER"][i % 3], physical = kind === "OTHER" && i % 30 === 2;
      return { sku: "QA-" + i, slug: "qa-product-" + i, name: (physical ? "Quả cầu" : kind === "GEMSTONE" ? "Đá quý" : "Nhẫn") + " QA " + i,
        kind, categoryId: categories[i % 3].id, status: "ACTIVE", price: 100000 + i, stock: physical ? 1 : 5,
        stockKg: physical ? 0.5 : 0, ...(kind === "GEMSTONE" ? { stockCarat: 2.5 } : {}),
        description: "Mô tả kiểm thử ".repeat(30), isNew: i % 4 === 0 };
    }) });
  }
  const physical = await db.product.findMany({ where: { kind: "OTHER", stockKg: { gt: 0 } }, select: { id: true } });
  await db.productSphereItem.createMany({ data: physical.map(p => ({ productId: p.id, weightKg: 0.5 })) });
  const reads = new AdminReadQueries(db), inventory = new InventoryReadService(db);
  async function measure(name, fn, repetitions = 5) {
    const times = [], sizes = [], counts = [];
    for (let i = 0; i < repetitions; i++) {
      queries = 0;
      const start = performance.now(), value = await fn();
      times.push(performance.now() - start); counts.push(queries); sizes.push(Buffer.byteLength(JSON.stringify(value)));
    }
    times.sort((a, b) => a - b);
    return { name, p50ms: Math.round(times[Math.floor(times.length / 2)]), p95ms: Math.round(times[Math.ceil(times.length * .95) - 1]),
      bytes: Math.max(...sizes), queries: Math.max(...counts), heapMiB: Math.round(process.memoryUsage().heapUsed / 1048576) };
  }
  const results = [];
  results.push(await measure("baseline product catalog", () => db.product.findMany({ select: selectAdminProductList })));
  results.push(await measure("product page 25", () => reads.products({ page: "1", pageSize: "25" })));
  results.push(await measure("legacy inventory 5000", () => inventory.inventory(), 3));
  results.push(await measure("inventory page 10", () => inventory.inventoryProductPage({ page: "1", groupChains: "true" }), 3));
  results.push(await measure("orders page 25", () => reads.orders({ page: "1", pageSize: "25" })));
  results.push(await measure("customers page 25", () => reads.customers({ page: "1", pageSize: "25" })));
  const plan = await db.$queryRawUnsafe("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT id FROM products WHERE status::text = 'ACTIVE' ORDER BY updated_at DESC, id ASC LIMIT 25");
  console.log(JSON.stringify({ fixtureProducts: size, physicalProducts: physical.length, repetitions: "5 (inventory 3)", results, explain: plan }, null, 2));
} finally { await db.$disconnect(); }
