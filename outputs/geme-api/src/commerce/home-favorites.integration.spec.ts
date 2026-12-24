import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service.js";
import type { Prisma } from "../generated/prisma/client.js";
import { CatalogReadService } from "./catalog-read.service.js";
import { HOME_FINAL_RETURN_STATUSES, readHomeRankBatch, readHomeSuggestionBatch, vietnamDayKey } from "./home-favorites.js";

function dedicatedDatabase() {
  try {
    const url = new URL(process.env.DATABASE_URL || "");
    return url.hostname === "127.0.0.1" && url.pathname === "/geme_home_favorites_test";
  } catch { return false; }
}
const enabled = process.env.RUN_HOME_FAVORITES_TESTS === "1" && dedicatedDatabase();
const now = new Date("2250-06-30T12:00:00Z");
const at = (days: number) => new Date(now.getTime() + days * 86400000);

test("home favorites PostgreSQL contract", { skip: !enabled }, async t => {
  const db = new PrismaService();
  await db.$connect();
  const rollback = Symbol("rollback fixture");
  async function fixture(fn: (tx: Prisma.TransactionClient) => Promise<void>) {
    try {
      await db.$transaction(async tx => { await fn(tx); throw rollback; }, { timeout: 30000 });
      assert.fail("fixture must roll back");
    } catch (error) { if (error !== rollback) throw error; }
  }
  try {
    await t.test("net units, delivery boundaries, returns, visibility and fallback", async () => fixture(async tx => {
      const product = async (name: string, stock = 2, status: "ACTIVE" | "HIDDEN" = "ACTIVE", isNew = false) => {
        const id = randomUUID();
        return tx.product.create({ data: { id, sku: "CI-" + id, slug: "ci-" + id, name, kind: "JEWELRY", status, stock, price: 100, isNew } });
      };
      const a = await product("A"), b = await product("B"), c = await product("C");
      const d = await product("D"), e = await product("E");
      const hidden = await product("Hidden", 1, "HIDDEN"), soldOut = await product("Sold out", 0);
      const variants: Array<{ id: string }> = [];
      for (const key of ["1", "2"]) variants.push(await tx.productPriceVariant.create({
        data: { productId: a.id, optionKey: key, quality: key, sku: a.sku + key, price: 100, stock: 1 },
      }));
      const order = async (status: "DELIVERED" | "CANCELLED" | "PENDING_CONFIRMATION", deliveredAt: Date | null, lines: Array<{ productId: string; quantity: number; variantId?: string }>) => tx.order.create({
        data: { code: randomUUID(), status, customerName: "Fixture", shippingAddress: "Fixture", subtotal: 100, totalAmount: 100,
          placedAt: now, deliveredAt, items: { create: lines.map(line => ({ ...line, productName: "Fixture", productSku: "CI-" + randomUUID(), unitPrice: 100, lineTotal: 100 * line.quantity })) } },
        include: { items: true },
      });
      const sale = await order("DELIVERED", at(-1), [
        { productId: a.id, quantity: 3, variantId: variants[0].id },
        { productId: a.id, quantity: 2, variantId: variants[1].id },
        { productId: b.id, quantity: 3 }, { productId: c.id, quantity: 3 },
        { productId: hidden.id, quantity: 10 }, { productId: soldOut.id, quantity: 9 },
      ]);
      // Prisma does not guarantee the order of included relation rows.
      const saleItem = (productId: string, variantId?: string) => {
        const item = sale.items.find(line => line.productId === productId && (!variantId || line.variantId === variantId));
        assert.ok(item, "Fixture order item must exist");
        return item;
      };
      const returned = async (orderItemId: string, quantity: number, status: string, receivedAt: Date | null) => tx.orderReturn.create({
        data: { code: randomUUID().slice(0, 32), orderId: sale.id, status, receivedAt, reason: "Fixture",
          items: { create: { orderItemId, productName: "Fixture", productSku: "Fixture", quantity } } },
      });
      await returned(saleItem(a.id, variants[0].id).id, 1, "RECEIVED", at(0));
      await returned(saleItem(c.id).id, 1, "RECEIVED", at(0));
      await returned(saleItem(c.id).id, 1, "CLOSED", at(0));
      await returned(saleItem(b.id).id, 2, "REQUESTED", null);
      const exchanged = await product("Exchanged");
      const exchangeSale = await order("DELIVERED", at(-1), [{ productId: exchanged.id, quantity: 2 }]);
      const exchange = await tx.orderReturn.create({ data: {
        code: randomUUID(), orderId: exchangeSale.id, requestType: "EXCHANGE", status: "CLOSED", reason: "Fixture",
        items: { create: { orderItemId: exchangeSale.items[0].id, productName: "Fixture", productSku: "Fixture", quantity: 1 } },
      } });
      await tx.orderReturnExchange.create({ data: {
        returnId: exchange.id, code: randomUUID(), status: "COMPLETED", completedAt: now,
        replacementProductId: a.id, replacementName: a.name, replacementSku: a.sku, replacementPrice: 100, returnValue: 100,
      } });
      await order("DELIVERED", at(-2), [{ productId: d.id, quantity: 3 }]);
      await order("DELIVERED", at(-1), [{ productId: e.id, quantity: 3 }]);
      const payment = await tx.payment.create({ data: { orderId: sale.id, method: "COD", status: "REFUNDED", amount: 100 } });
      await tx.paymentRefund.create({ data: { paymentId: payment.id, idempotencyKey: randomUUID(), amount: 100, note: "Refund without returned goods", createdByAdminId: randomUUID() } });
      const boundary = await product("Boundary");
      await order("DELIVERED", at(-30), [{ productId: boundary.id, quantity: 1 }]);
      await order("DELIVERED", at(-30 - 1 / 86400000), [{ productId: a.id, quantity: 100 }]);
      await order("DELIVERED", null, [{ productId: a.id, quantity: 100 }]);
      await order("DELIVERED", at(1), [{ productId: a.id, quantity: 100 }]);
      await order("CANCELLED", at(-1), [{ productId: a.id, quantity: 100 }]);
      await order("PENDING_CONFIRMATION", at(-1), [{ productId: a.id, quantity: 100 }]);
      const rows = await readHomeRankBatch(tx as never, now, HOME_FINAL_RETURN_STATUSES, 100, 0);
      const units = new Map(rows.map(row => [row.productId, row.netUnits]));
      assert.equal(units.get(a.id), 4n);
      assert.equal(units.get(b.id), 3n);
      assert.equal(units.get(c.id), 1n);
      assert.equal(units.get(exchanged.id), 1n);
      assert.equal(units.get(boundary.id), 1n);
      assert.ok(rows.findIndex(row => row.productId === a.id) < rows.findIndex(row => row.productId === b.id));
      const tied = rows.filter(row => row.netUnits === 3n).map(row => row.productId);
      assert.deepEqual(tied, [...[b.id, e.id].sort(), d.id]);
      const result = await new CatalogReadService(tx as never).homeFavorites(now);
      assert.equal(result.mode, "ranked");
      assert.deepEqual(new Set(result.products.map(row => row.id)), new Set([a.id, b.id, c.id, d.id, e.id, boundary.id, exchanged.id]));
      assert.ok(!result.products.some(row => row.id === hidden.id || row.id === soldOut.id));
    }));
    await t.test("suggestions are stable per Vietnam day and prefer outside homepage new arrivals", async () => fixture(async tx => {
      const ids: string[] = [];
      for (let i = 0; i < 12; i++) {
        const id = randomUUID(); ids.push(id);
        await tx.product.create({ data: { id, sku: "CI-" + id, slug: "ci-" + id, name: "Fixture", kind: "JEWELRY", status: "ACTIVE", price: 100, stock: 1, isNew: i < 4 } });
      }
      const service = new CatalogReadService(tx as never);
      const first = await service.homeFavorites(now), second = await service.homeFavorites(now);
      assert.equal(first.mode, "suggested");
      assert.equal(first.products.length, 8);
      assert.deepEqual(first.products.map(row => row.id), second.products.map(row => row.id));
      assert.ok(first.products.every(row => !ids.slice(0, 4).includes(row.id)));
      const day1 = await readHomeSuggestionBatch(tx as never, vietnamDayKey(now), [], 12, 0);
      const day2 = await readHomeSuggestionBatch(tx as never, vietnamDayKey(at(1)), [], 12, 0);
      assert.notDeepEqual(day1.map(row => row.id), day2.map(row => row.id));
      await tx.product.updateMany({ where: { id: { in: ids } }, data: { stock: 0 } });
      const empty = await service.homeFavorites(now);
      assert.deepEqual(empty, { mode: "empty", products: [] });
    }));
  } finally { await db.$disconnect(); }
});
