import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../dist/generated/prisma/client.js";
import { AdminReadQueries } from "../dist/commerce/admin-read-queries.js";

const url = new URL(process.env.DATABASE_URL || "invalid:");
if (process.env.RUN_ADMIN_BENCHMARK !== "1" || !["127.0.0.1", "localhost"].includes(url.hostname)
    || url.pathname !== "/geme_bench_ci") throw new Error("Dedicated local benchmark database required.");
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.href }) });
const prefix = "QA-" + randomUUID().slice(0, 8) + "-";
const rows = Array.from({ length: 525 }, (_, i) => ({
  id: randomUUID(), code: prefix + String(i).padStart(3, "0"), name: "QA promotion " + i,
  type: i % 2 ? "PERCENTAGE" : "FIXED_AMOUNT", status: i % 2 ? "ACTIVE" : "DRAFT",
  startsAt: new Date("2026-01-01T00:00:00Z"), endsAt: new Date("2027-01-01T00:00:00Z"),
  createdAt: new Date(1700000000000 + i * 1000),
}));
try {
  assert.equal(await db.promotion.count(), 0, "Expected an empty promotions fixture");
  await db.promotion.createMany({ data: rows });
  const reads = new AdminReadQueries(db);
  const last = await reads.promotions({ page: "21", pageSize: "25" });
  assert.equal(last.total, 525);
  assert.equal(last.items.length, 25);
  const search = await reads.promotions({ page: "1", pageSize: "25", search: rows[0].code });
  assert.equal(search.total, 1);
  assert.equal(search.items[0].id, rows[0].id);
  const paused = await reads.promotions({ page: "1", status: "PAUSED" });
  assert.equal(paused.total, 263);
  await assert.rejects(() => reads.promotions({ page: "1", type: "INVALID" }));
  await db.promotion.update({ where: { id: rows[0].id }, data: { name: "QA updated" } });
  assert.equal((await reads.promotions({ page: "1", search: rows[0].code })).items[0].name, "QA updated");
  await db.promotion.delete({ where: { id: rows[0].id } });
  assert.equal((await reads.promotions({ page: "1", search: rows[0].code })).total, 0);
  console.log("Promotions pagination, filters, validation and last-record refresh passed (525 fixtures).");
} finally {
  await db.promotion.deleteMany({ where: { id: { in: rows.map(row => row.id) }, code: { startsWith: prefix } } });
  await db.$disconnect();
}
