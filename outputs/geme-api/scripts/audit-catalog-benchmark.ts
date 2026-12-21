import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { writeFile, unlink } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { CatalogReadService } from "../src/commerce/catalog-read.service.js";

const url = new URL(process.env.DATABASE_URL || "invalid:");
if (!["127.0.0.1", "localhost"].includes(url.hostname) || url.pathname !== "/geme_integration_ci" || process.env.RUN_POSTGRES_INTEGRATION_TESTS !== "1") {
  throw new Error("Benchmark requires the isolated local integration database");
}
const baselinePath = new URL("../src/commerce/.audit-catalog-baseline.ts", import.meta.url);
const baselineSource = execFileSync("git", ["show", "47f0b9408eacba57a33cbf165c9eeaff43c85022:outputs/geme-api/src/commerce/catalog-read.service.ts"], { encoding: "utf8" });
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.href }), log: [{ emit: "event", level: "query" }] });
let queryCount = 0;
let sqlMilliseconds = 0;
prisma.$on("query", (event) => { queryCount++; sqlMilliseconds += event.duration; });
let written = false;
try {
  if (await prisma.product.count() || await prisma.category.count()) throw new Error("Benchmark requires an empty database");
  await writeFile(baselinePath, baselineSource, { flag: "wx" });
  written = true;
  const { CatalogReadService: Baseline } = await import("../src/commerce/.audit-catalog-baseline.js");
  const root = await prisma.category.create({ data: { name: "Trang sức", slug: "audit-jewelry", kind: "JEWELRY" } });
  const categories = Array.from({ length: 12 }, (_, i) => ({ id: randomUUID(), name: `Nhẫn nhóm ${i}`, slug: `audit-category-${i}`, kind: "JEWELRY" as const, level: 2, parentId: root.id }));
  await prisma.category.createMany({ data: categories });
  const products = Array.from({ length: 6000 }, (_, i) => ({
    id: randomUUID(), sku: `AUDIT-${i}`, slug: `audit-product-${i}`, name: `Nhẫn đá quý ${i}`,
    kind: "JEWELRY" as const, status: i % 17 === 0 ? "HIDDEN" as const : "ACTIVE" as const,
    categoryId: categories[i % categories.length].id, price: 100000 + i * 1000,
    isNew: i % 9 === 0, createdAt: new Date(Date.UTC(2026, 0, 1) + Math.floor(i / 5) * 1000),
  }));
  for (let i = 0; i < products.length; i += 500) await prisma.product.createMany({ data: products.slice(i, i + 500) });
  await prisma.productPriceVariant.createMany({ data: products.filter((_, i) => i % 20 === 1).map((p) => ({
    productId: p.id, optionKey: "TEST", quality: "2A", beadSize: "08", sku: `${p.sku}-V`, price: p.price,
  })) });
  const plans = await prisma.$queryRawUnsafe<Array<Record<string, any>>>(
    'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT id FROM products WHERE status = \'ACTIVE\' AND kind = \'JEWELRY\' ORDER BY is_new DESC, created_at DESC, id ASC LIMIT 20001',
  );
  const summarizePlan = (node: any): any => ({
    type: node["Node Type"], rows: node["Actual Rows"], loops: node["Actual Loops"],
    sharedHits: node["Shared Hit Blocks"], sharedReads: node["Shared Read Blocks"],
    children: (node.Plans || []).map(summarizePlan),
  });
  console.log(JSON.stringify({ explain: summarizePlan(plans[0]["QUERY PLAN"][0].Plan), executionMs: plans[0]["QUERY PLAN"][0]["Execution Time"] }));
  const cases: Array<[string, Record<string, string>]> = [
    ["all", {}], ["category", { categoryIds: categories[1].id }],
    ["combined", { categoryIds: categories[1].id, sizes: "08", priceRange: "under2" }],
    ["accent", { search: "nhẫn" }], ["unaccented", { search: "nhan" }],
    ["sku", { search: "AUDIT-101" }], ["variant", { search: "AUDIT-101-V" }],
    ["page2", { page: "2" }], ["deep", { page: "80" }],
    ["price", { sort: "price-asc" }], ["empty", { search: "no-match-xyz" }],
  ];
  const baseline = new Baseline(prisma as never);
  const current = new CatalogReadService(prisma as never);
  const sales = async () => ({ products: [] });
  const signature = (result: any) => JSON.stringify({ ids: result.products.map((p: any) => p.id), total: result.total, facets: result.facets });
  for (const [name, query] of cases) {
    const times: Record<string, Array<Record<string, number>>> = { before: [], after: [] };
    let expected = "";
    for (const [label, service] of [["before", baseline], ["after", current]] as const) {
      service.invalidateProductCache();
      for (let i = 0; i < 3; i++) {
        queryCount = 0;
        sqlMilliseconds = 0;
        const start = performance.now();
        const result = await service.storefrontCatalogPage(query, sales);
        times[label].push({ serviceMs: Math.round((performance.now() - start) * 10) / 10, queryCount, sqlMs: sqlMilliseconds, returned: result.products.length });
        if (label === "before") expected = signature(result);
        else if (signature(result) !== expected) throw new Error(`Result mismatch: ${name}`);
      }
    }
    console.log(JSON.stringify({ case: name, samples: times, samplesPerVersion: 3, resultParity: true }));
  }
} finally {
  await prisma.$disconnect();
  if (written) await unlink(baselinePath);
}
