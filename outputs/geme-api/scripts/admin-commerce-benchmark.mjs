import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../dist/generated/prisma/client.js";
import { AdminReadQueries } from "../dist/commerce/admin-read-queries.js";
import { CommerceReportsService } from "../dist/commerce/commerce-reports.service.js";
import { selectAdminOrder } from "../dist/commerce/order-management.service.js";

const url = new URL(process.env.DATABASE_URL || "invalid:");
if (process.env.RUN_ADMIN_BENCHMARK !== "1" || !["127.0.0.1", "localhost"].includes(url.hostname)
    || url.pathname !== "/geme_bench_ci") throw new Error("Dedicated local benchmark database required.");
let queries = 0;
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.href }), log: [{ emit: "event", level: "query" }] });
db.$on("query", () => queries++);
try {
  const products = await db.product.findMany({ select: { id: true, sku: true }, orderBy: { sku: "asc" } });
  if (products.length !== 6000 || products.some(p => !p.sku.startsWith("QA-"))
      || await db.customer.count() || await db.order.count()) throw new Error("Expected only the empty commerce fixture in the benchmark database.");
  const customers = Array.from({ length: 2000 }, (_, i) => ({
    id: randomUUID(), code: "QA-C-" + i, name: "Khách QA " + i, email: "qa-" + i + "@example.invalid",
  }));
  await db.customer.createMany({ data: customers });
  const now = Date.now(), orders = [], items = [], payments = [], refunds = [];
  for (let i = 0; i < 4000; i++) {
    const id = randomUUID(), paymentId = randomUUID(), product = products[i % products.length];
    const status = ["DELIVERED", "PROCESSING", "PENDING_PAYMENT", "CANCELLED", "SHIPPING"][i % 5];
    const paid = status !== "PENDING_PAYMENT" && status !== "CANCELLED";
    const placedAt = new Date(now - (i % 30) * 86400000);
    const customer = customers[i % customers.length], subtotal = 100000, discountAmount = 10000, totalAmount = subtotal - discountAmount;
    orders.push({ id, code: "QA-O-" + i, customerId: customer.id, customerName: customer.name,
      customerEmail: customer.email, shippingAddress: "Địa chỉ QA", status, subtotal, discountAmount, totalAmount, placedAt });
    items.push({ id: randomUUID(), orderId: id, productId: product.id, productSku: product.sku,
      productName: "Sản phẩm QA", quantity: 1, unitPrice: subtotal, lineTotal: totalAmount });
    payments.push({ id: paymentId, orderId: id, method: i % 2 ? "BANK_TRANSFER" : "COD",
      status: paid ? (i % 3 === 0 ? "PARTIALLY_REFUNDED" : "PAID") : "PENDING",
      amount: totalAmount, paidAt: paid ? placedAt : null });
    if (paid && i % 3 === 0) refunds.push({ paymentId, idempotencyKey: "QA-R-" + i,
      amount: 10000, note: "Hoàn tiền QA", createdByAdminId: "00000000-0000-4000-8000-000000000001", createdAt: placedAt });
  }
  for (let i = 0; i < orders.length; i += 500) {
    await db.order.createMany({ data: orders.slice(i, i + 500) });
    await db.orderItem.createMany({ data: items.slice(i, i + 500) });
    await db.payment.createMany({ data: payments.slice(i, i + 500) });
  }
  if (refunds.length) await db.paymentRefund.createMany({ data: refunds });
  const reads = new AdminReadQueries(db), reports = new CommerceReportsService(db);
  const range = { from: new Date(now - 31 * 86400000).toISOString(), to: new Date(now + 86400000).toISOString() };
  async function measure(name, fn) {
    await fn();
    const times = [], bytes = [], counts = [];
    for (let i = 0; i < 5; i++) {
      queries = 0;
      const start = performance.now(), result = await fn();
      times.push(performance.now() - start); counts.push(queries); bytes.push(Buffer.byteLength(JSON.stringify(result)));
    }
    times.sort((a, b) => a - b);
    return { name, p50ms: Math.round(times[2]), p95ms: Math.round(times[4]), bytes: Math.max(...bytes), queries: Math.max(...counts) };
  }
  const results = [];
  results.push(await measure("legacy orders 500", () => db.order.findMany({ select: selectAdminOrder, take: 500, orderBy: { placedAt: "desc" } })));
  results.push(await measure("orders page 25", () => reads.orders({ page: "1", pageSize: "25" })));
  results.push(await measure("legacy customers", () => db.customer.findMany()));
  results.push(await measure("customers page 25", () => reads.customers({ page: "1", pageSize: "25" })));
  results.push(await measure("dashboard overview / report", () => reports.report(range)));
  results.push(await measure("gross profit report", () => reports.grossProfitReport({ ...range, grain: "day" })));
  const plan = await db.$queryRawUnsafe("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT id FROM orders ORDER BY placed_at DESC, id DESC LIMIT 25");
  console.log(JSON.stringify({ fixture: { products: 6000, customers: 2000, orders: 4000, refunds: refunds.length }, results, explain: plan }, null, 2));
} finally { await db.$disconnect(); }
