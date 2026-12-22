import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { randomUUID } from "node:crypto";
import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { AdminPermissionService } from "../admin-auth/admin-permissions.js";
import type { AdminIdentity } from "../admin-auth/admin-auth.service.js";
import { CommerceController } from "./commerce.controller.js";
import { CommerceService } from "./commerce.service.js";
import { OperationsService } from "../operations/operations.service.js";
import { LoyaltyService } from "../loyalty/loyalty.service.js";
import { ContactService } from "../contact/contact.service.js";

function isDedicatedLocalTestDatabase(value: string | undefined) {
  if (!value) return false;
  try {
    const url = new URL(value);
    const hostIsLocal = ["localhost", "127.0.0.1", "::1", "postgres"].includes(url.hostname);
    return hostIsLocal && /(test|integration|ci)/i.test(decodeURIComponent(url.pathname));
  } catch { return false; }
}

const enabled = process.env.RUN_POSTGRES_INTEGRATION_TESTS === "1" && isDedicatedLocalTestDatabase(process.env.DATABASE_URL);
const shouldRunIntegrationCase = (name: string) => !process.env.COMMERCE_INTEGRATION_CASE || process.env.COMMERCE_INTEGRATION_CASE === name;
let prisma: PrismaService | null = null;
const orderIds: string[] = [];
const productIds: string[] = [];
const categoryIds: string[] = [];
const adminIds: string[] = [];
const contactKeys: string[] = [];
const customerPhones: string[] = [];
const actor = (): AdminIdentity => ({ id: adminIds[0], email: "commerce-ci@example.invalid", displayName: "Commerce CI", role: "ADMIN", correlationId: `ci-${randomUUID()}` });

before(async () => {
  if (!enabled) return;
  process.env.CORS_ORIGINS = "http://localhost:3000";
  prisma = new PrismaService();
  await prisma.$connect();
});

after(async () => {
  if (!prisma) return;
  const db = prisma;
  const ids = [...orderIds];
  const cleanupErrors: Error[] = [];
  const cleanup = async (label: string, operation: () => Promise<unknown>) => {
    try { await operation(); }
    catch (error) { cleanupErrors.push(new Error(`Cleanup ${label} thất bại.`, { cause: error })); }
  };
  if (ids.length) {
    await cleanup("payment refunds", () => db.paymentRefund.deleteMany({ where: { payment: { orderId: { in: ids } } } }));
    await cleanup("COD reconciliation batches", () => db.codReconciliationBatch.deleteMany({ where: { items: { some: { orderId: { in: ids } } } } }));
    await cleanup("returns", () => db.orderReturn.deleteMany({ where: { orderId: { in: ids } } }));
    await cleanup("order email outbox", () => db.orderEmailOutbox.deleteMany({ where: { orderId: { in: ids } } }));
    await cleanup("inventory reservations", () => db.inventoryReservation.deleteMany({ where: { orderId: { in: ids } } }));
    await cleanup("orders", () => db.order.deleteMany({ where: { id: { in: ids } } }));
  }
  if (productIds.length) {
    await cleanup("inventory movements", () => db.inventoryMovement.deleteMany({ where: { productId: { in: productIds } } }));
    await cleanup("products", () => db.product.deleteMany({ where: { id: { in: productIds } } }));
  }
  if (categoryIds.length) await cleanup("categories", () => db.category.deleteMany({ where: { id: { in: categoryIds } } }));
  if (contactKeys.length) await cleanup("contact inquiries", () => db.contactInquiry.deleteMany({ where: { idempotencyKey: { in: contactKeys } } }));
  if (customerPhones.length) await cleanup("customers", () => db.customer.deleteMany({ where: { phone: { in: customerPhones } } }));
  if (adminIds.length) {
    await cleanup("audit logs", () => db.auditLog.deleteMany({ where: { adminId: { in: adminIds } } }));
    await cleanup("admin users", () => db.adminUser.deleteMany({ where: { id: { in: adminIds } } }));
  }
  await cleanup("disconnect", () => db.$disconnect());
  if (cleanupErrors.length) throw new AggregateError(cleanupErrors, "PostgreSQL integration test cleanup failed.");
});

async function createAdmin(role: "ADMIN" | "CONTENT_EDITOR" = "ADMIN") {
  const suffix = randomUUID();
  const user = await prisma!.adminUser.create({ data: {
    email: `${suffix}@example.invalid`, passwordHash: "integration-test-only", displayName: "Commerce CI", role,
  } });
  adminIds.push(user.id);
  return { ...user, correlationId: `ci-${randomUUID()}` } as AdminIdentity;
}

async function createOrder(options: {
  status?: "PENDING_PAYMENT" | "PENDING_CONFIRMATION" | "PROCESSING" | "SHIPPING" | "DELIVERED" | "CANCELLED";
  total?: number;
  placedAt?: Date;
  deliveredAt?: Date | null;
  salesChannel?: string;
  salesChannelBuyerRef?: string;
  buyerTypeAtCheckout?: "MEMBER" | "GUEST" | "UNKNOWN";
  customerId?: string;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string | null;
  payment?: { method: "COD" | "BANK_TRANSFER"; amount: number; status: "PENDING" | "PAID" | "PARTIALLY_REFUNDED"; paidAt?: Date }[];
  items?: { quantity: number; unitPrice: number; lineTotal: number; productId?: string; productSku?: string; variantId?: string }[];
  carrierShipmentStatus?: string;
}) {
  const id = randomUUID();
  const now = new Date();
  const order = await prisma!.order.create({ data: {
    id, code: `CI-${id.replaceAll("-", "").slice(0, 30)}`,
    customerId: options.customerId,
    salesChannel: options.salesChannel || "WEBSITE",
    salesChannelBuyerRef: options.salesChannelBuyerRef,
    buyerTypeAtCheckout: options.buyerTypeAtCheckout,
    customerName: options.customerName || "Integration Customer",
    customerEmail: options.customerEmail,
    customerPhone: options.customerPhone === undefined ? `09${String(Date.now()).slice(-8)}` : options.customerPhone,
    shippingAddress: "PostgreSQL integration fixture", subtotal: options.total ?? 10_000,
    totalAmount: options.total ?? 10_000, status: options.status || "DELIVERED",
    carrierShipmentStatus: options.carrierShipmentStatus,
    carrierCodAmount: options.payment?.some((entry) => entry.method === "COD") ? options.total ?? 10_000 : null,
    placedAt: options.placedAt || now,
    deliveredAt: options.deliveredAt !== undefined ? options.deliveredAt : (!options.status || options.status === "DELIVERED" ? now : null),
    payments: { create: (options.payment || []).map((payment) => ({
      method: payment.method, amount: payment.amount, status: payment.status,
      ...(payment.paidAt ? { paidAt: payment.paidAt } : {}),
    })) },
    ...(options.items?.length ? { items: { create: options.items.map((item) => ({
      productId: item.productId || null, variantId: item.variantId || null, productName: "CI fixture item", productSku: item.productSku || `CI-${id.slice(0, 8)}`,
      quantity: item.quantity, unitPrice: item.unitPrice, lineTotal: item.lineTotal,
    })) } } : {}),
  }, include: { items: true, payments: true } });
  orderIds.push(order.id);
  return order;
}

test("PostgreSQL services protect COD, refunds, inventory races, permissions, reports and contact idempotency", { skip: !enabled }, async (t) => {
  if (!prisma) throw new Error("PostgreSQL test service did not initialize.");
  const operations = new OperationsService(prisma, new LoyaltyService(prisma));
  const financeActor = await createAdmin();

  await t.test("online checkout rejects draft and subsequently hidden products", { skip: !shouldRunIntegrationCase("publication") }, async () => {
    const id = randomUUID();
    const product = await prisma!.product.create({ data: {
      id, sku: `CI-PUB-${id.slice(0, 8)}`, name: "Publication fixture", slug: `ci-publication-${id}`,
      kind: "JEWELRY", status: "DRAFT", price: 10_000, stock: 2,
    } });
    productIds.push(id);
    const commerce = new CommerceService(prisma!, { isSyncEnabled: () => false } as any, {} as any, new LoyaltyService(prisma!));
    const checkout = () => commerce.createOrder({
      customerName: "CI buyer", phone: "0900000000", shippingAddress: "CI isolated address",
      paymentMethod: "BANK_TRANSFER", expectedTotalAmount: 10_000, items: [{ productId: product.id, quantity: 1 }],
    }, undefined, false, `checkout-${randomUUID()}`);
    await assert.rejects(checkout);
    await prisma!.product.update({ where: { id }, data: { status: "ACTIVE" } });
    const order = await checkout();
    orderIds.push(order.id);
    await prisma!.product.update({ where: { id }, data: { status: "HIDDEN" } });
    await assert.rejects(checkout);
  });

  await t.test("unpaid QR orders wait for payment and POS confirmation moves them to admin review", { skip: !shouldRunIntegrationCase("qr-payment") }, async () => {
    const productId = randomUUID();
    const product = await prisma!.product.create({ data: {
      id: productId, sku: `CI-${productId.slice(0, 10)}`, name: "QR payment fixture", slug: `ci-qr-payment-${productId}`,
      kind: "JEWELRY", status: "ACTIVE", price: 1_000, stock: 1,
    } });
    productIds.push(product.id);
    const phone = `09${String(Date.now()).slice(-8)}`;
    customerPhones.push(phone);
    const pos365 = {
      isSyncEnabled: () => false,
      verifyOrderPayment: async (_code: string, expectedAmount: number) => ({ receivedAmount: expectedAmount, remoteOrderId: "CI-POS-QR-1" }),
    };
    const commerce = new CommerceService(prisma!, pos365 as any, {} as any, new LoyaltyService(prisma!));
    const unpaid = await commerce.createOrder({
      customerName: "QR payment fixture", phone, shippingAddress: "PostgreSQL integration fixture",
      paymentMethod: "BANK_TRANSFER", expectedTotalAmount: 1_000, items: [{ productId, quantity: 1 }],
    }, undefined, false, `checkout-${randomUUID()}`);
    orderIds.push(unpaid.id);
    assert.equal(unpaid.status, "PENDING_PAYMENT");
    assert.equal(unpaid.payments[0].status, "PENDING");
    await assert.rejects(() => commerce.updateOrderStatus(unpaid.id, "PENDING_CONFIRMATION", financeActor), /chưa được thanh toán đủ/i);

    const confirmed = await commerce.confirmBankTransferFromPos365(unpaid.id, financeActor, `pos-qr-${randomUUID()}`);
    assert.ok(confirmed);
    assert.equal(confirmed.status, "PENDING_CONFIRMATION");
    assert.equal(confirmed.payments[0].status, "PAID");
    assert.equal(Number(confirmed.payments[0].amount), 1_000);
  });
  const statementDate = new Date().toISOString().slice(0, 10);

  await t.test("COD variances close at the wider state width, concurrent close is single-writer, and reversal preserves collected payment evidence", { skip: !shouldRunIntegrationCase("cod") }, async () => {
    const underCollected = await createOrder({ total: 10_000, payment: [{ method: "COD", amount: 10_000, status: "PENDING" }] });
    const underBatch = await operations.createCodReconciliation(financeActor, {
      externalReference: `ci-under-${randomUUID()}`, statementDate,
      entries: [{ orderId: underCollected.id, receivedAmount: 9_000, carrierFee: 500, remittedAmount: 8_000 }],
    });
    const closedUnder = await operations.reconcileCod(underBatch.id, financeActor, { note: "Test xác nhận chênh lệch khách trả" });
    assert.equal(closedUnder.status, "RECONCILED_WITH_VARIANCE");
    assert.equal((await prisma!.payment.findFirstOrThrow({ where: { orderId: underCollected.id } })).status, "PENDING");

    const exactCustomer = await createOrder({ total: 10_000, payment: [{ method: "COD", amount: 10_000, status: "PENDING" }] });
    const exactBatch = await operations.createCodReconciliation(financeActor, {
      externalReference: `ci-exact-${randomUUID()}`, statementDate,
      entries: [{ orderId: exactCustomer.id, receivedAmount: 10_000, carrierFee: 500, remittedAmount: 9_000 }],
    });
    const closeResults = await Promise.allSettled([
      operations.reconcileCod(exactBatch.id, financeActor, { note: "Đóng kiểm thử lần một" }),
      operations.reconcileCod(exactBatch.id, financeActor, { note: "Đóng kiểm thử lần hai" }),
    ]);
    assert.equal(closeResults.filter((result) => result.status === "fulfilled").length, 1);
    assert.equal(closeResults.filter((result) => result.status === "rejected").length, 1);
    const closedExact = await prisma!.codReconciliationBatch.findUniqueOrThrow({ where: { id: exactBatch.id } });
    assert.equal(closedExact.status, "RECONCILED_WITH_VARIANCE");
    assert.equal((await prisma!.payment.findFirstOrThrow({ where: { orderId: exactCustomer.id } })).status, "PAID");
    const reverseCalls = await Promise.allSettled(Array.from({ length: 3 }, () => operations.reverseCod(exactBatch.id, financeActor, { reason: "Đảo phiếu kiểm thử để nhập lại" })));
    assert.equal(reverseCalls.filter((result) => result.status === "fulfilled").length, 3);
    const reversed = await operations.reverseCod(exactBatch.id, financeActor, { reason: "Đảo phiếu kiểm thử để nhập lại" });
    assert.equal(reversed.status, "REVERSED");
    assert.ok(reversed.items.every((item: any) => item.status === "REVERSED"));
    assert.equal(await prisma!.auditLog.count({ where: { action: "COD_RECONCILIATION_REVERSED", entityType: "COD_RECONCILIATION", entityId: exactBatch.id } }), 1);
    assert.equal((await prisma!.payment.findFirstOrThrow({ where: { orderId: exactCustomer.id } })).status, "PAID");
    assert.ok((await operations.codEligibleOrders("200")).some((row: any) => row.id === exactCustomer.id));
  });

  await t.test("manual inventory movements atomically add and subtract stock and require a variant when variants exist", { skip: !shouldRunIntegrationCase("inventory") }, async () => {
    const commerce = new CommerceService(prisma!, { isSyncEnabled: () => false } as any, {} as any, new LoyaltyService(prisma!));
    const productId = randomUUID();
    const sku = `CI${productId.replaceAll("-", "").slice(0, 12)}`;
    await prisma!.product.create({ data: {
      id: productId, sku, name: "Inventory movement fixture", slug: `ci-inventory-${productId}`,
      kind: "JEWELRY", status: "HIDDEN", price: 10_000, stock: 10,
    } });
    productIds.push(productId);

    const inbound = await Promise.all([
      commerce.createInventoryMovement({ productId, type: "IN", quantity: 3 }),
      commerce.createInventoryMovement({ productId, type: "IN", quantity: 4 }),
    ]);
    assert.equal((await prisma!.product.findUniqueOrThrow({ where: { id: productId } })).stock, 17);
    const inboundRows = inbound.map(({ stockBefore, stockAfter, quantity }) => ({ stockBefore, stockAfter, quantity })).sort((a, b) => a.stockBefore - b.stockBefore);
    assert.equal(inboundRows[0].stockBefore, 10);
    assert.equal(inboundRows[0].stockAfter, inboundRows[1].stockBefore);
    assert.equal(inboundRows[1].stockAfter, 17);
    assert.ok(inboundRows.every((row) => row.stockAfter - row.stockBefore === row.quantity));

    const outboundId = randomUUID();
    const outboundSku = `CI${outboundId.replaceAll("-", "").slice(0, 12)}`;
    await prisma!.product.create({ data: {
      id: outboundId, sku: outboundSku, name: "Outbound race fixture", slug: `ci-outbound-${outboundId}`,
      kind: "JEWELRY", status: "HIDDEN", price: 10_000, stock: 5,
    } });
    productIds.push(outboundId);
    const outbound = await Promise.allSettled([
      commerce.createInventoryMovement({ productId: outboundId, type: "OUT", quantity: 4 }),
      commerce.createInventoryMovement({ productId: outboundId, type: "OUT", quantity: 4 }),
    ]);
    assert.equal(outbound.filter((result) => result.status === "fulfilled").length, 1);
    assert.equal(outbound.filter((result) => result.status === "rejected").length, 1);
    assert.equal((await prisma!.product.findUniqueOrThrow({ where: { id: outboundId } })).stock, 1);
    assert.equal(await prisma!.inventoryMovement.count({ where: { productId: outboundId, type: "OUT" } }), 1);

    const variantProductId = randomUUID();
    const variantProductSku = `CI${variantProductId.replaceAll("-", "").slice(0, 12)}`;
    const variantProduct = await prisma!.product.create({ data: {
      id: variantProductId, sku: variantProductSku, name: "Variant inventory fixture", slug: `ci-variant-inventory-${variantProductId}`,
      kind: "JEWELRY", status: "HIDDEN", price: 10_000, stock: 5,
      variants: { create: [
        { optionKey: "QUALITY::2A", quality: "2A", sku: `${variantProductSku}A`, price: 10_000, stock: 2 },
        { optionKey: "QUALITY::3A", quality: "3A", sku: `${variantProductSku}B`, price: 11_000, stock: 3 },
      ] },
    }, include: { variants: true } });
    productIds.push(variantProductId);
    const [firstVariant, secondVariant] = variantProduct.variants;
    await assert.rejects(() => commerce.createInventoryMovement({ productId: variantProductId, type: "IN", quantity: 1 }), BadRequestException);
    await Promise.all([
      commerce.createInventoryMovement({ productId: variantProductId, variantId: firstVariant.id, type: "IN", quantity: 2 }),
      commerce.createInventoryMovement({ productId: variantProductId, variantId: secondVariant.id, type: "IN", quantity: 4 }),
    ]);
    const variantOut = await Promise.allSettled([
      commerce.createInventoryMovement({ productId: variantProductId, variantId: firstVariant.id, type: "OUT", quantity: 3 }),
      commerce.createInventoryMovement({ productId: variantProductId, variantId: firstVariant.id, type: "OUT", quantity: 3 }),
    ]);
    assert.equal(variantOut.filter((result) => result.status === "fulfilled").length, 1);
    assert.equal(variantOut.filter((result) => result.status === "rejected").length, 1);
    const afterVariantMoves = await prisma!.product.findUniqueOrThrow({ where: { id: variantProductId }, include: { variants: true } });
    assert.equal(afterVariantMoves.stock, 8);
    assert.equal(afterVariantMoves.stock, afterVariantMoves.variants.reduce((sum, row) => sum + row.stock, 0));
    assert.equal(await prisma!.inventoryMovement.count({ where: { productId: variantProductId } }), 3);

    const mismatchId = randomUUID();
    const mismatchSku = `CI${mismatchId.replaceAll("-", "").slice(0, 12)}`;
    const mismatched = await prisma!.product.create({ data: {
      id: mismatchId, sku: mismatchSku, name: "Legacy stock mismatch fixture", slug: `ci-stock-mismatch-${mismatchId}`,
      kind: "JEWELRY", status: "HIDDEN", price: 10_000, stock: 0,
      variants: { create: [{ optionKey: "QUALITY::2A", quality: "2A", sku: `${mismatchSku}A`, price: 10_000, stock: 5 }] },
    }, include: { variants: true } });
    productIds.push(mismatchId);
    const reconciledMove = await commerce.createInventoryMovement({ productId: mismatchId, variantId: mismatched.variants[0].id, type: "OUT", quantity: 1 }, actor());
    const reconciled = await prisma!.product.findUniqueOrThrow({ where: { id: mismatchId }, include: { variants: true } });
    assert.equal(reconciledMove.stockBefore, 5);
    assert.equal(reconciledMove.stockAfter, 4);
    assert.equal(reconciled.stock, 4);
    assert.equal(reconciled.variants[0].stock, 4);
    const reconcileAudit = await prisma!.auditLog.findFirstOrThrow({ where: { action: "INVENTORY_PARENT_STOCK_RECONCILED", entityId: mismatchId } });
    assert.equal((reconcileAudit.before as any).productStock, 0);
    assert.equal((reconcileAudit.before as any).variantStockTotal, 5);
    assert.equal((reconcileAudit.after as any).productStock, 4);
  });

  await t.test("return requests after 24 hours are rejected", { skip: !shouldRunIntegrationCase("refunds") }, async () => {
    const order = await createOrder({
      status: "DELIVERED", deliveredAt: new Date(Date.now() - 25 * 60 * 60 * 1000),
      items: [{ quantity: 1, unitPrice: 5_000, lineTotal: 5_000 }],
    });
    await assert.rejects(() => operations.createReturn(order.id, financeActor, {
      reason: "Yêu cầu quá hạn", idempotencyKey: `return-${randomUUID()}`,
      items: [{ orderItemId: order.items[0].id, quantity: 1 }],
    }), /24 giờ/);
  });

  await t.test("return refunds split over multiple captures, enforce returned value and replay idempotently", { skip: !shouldRunIntegrationCase("refunds") }, async () => {
    const order = await createOrder({
      total: 10_000, status: "DELIVERED", deliveredAt: new Date(Date.now() - 60 * 60 * 1000),
      payment: [
        { method: "BANK_TRANSFER", amount: 6_000, status: "PAID", paidAt: new Date() },
        { method: "BANK_TRANSFER", amount: 4_000, status: "PAID", paidAt: new Date() },
      ],
      items: [{ quantity: 2, unitPrice: 5_000, lineTotal: 10_000 }],
    });
    const returnCase = await operations.createReturn(order.id, financeActor, {
      reason: "Khách gửi trả đủ hai món", idempotencyKey: `return-${randomUUID()}`,
      items: [{ orderItemId: order.items[0].id, quantity: 2 }],
    });
    await operations.updateReturnStatus(returnCase.id, financeActor, { status: "APPROVED" });
    await operations.updateReturnStatus(returnCase.id, financeActor, { status: "RECEIVED", items: [{ id: returnCase.items[0].id, restock: false, conditionNote: "Chưa nhập kho trong fixture" }] });

    const firstRequest = { amount: 2_500, externalReference: `bank-${randomUUID()}`, note: "Hoàn một phần theo sao kê", idempotencyKey: `refund-${randomUUID()}` };
    const repeated = await Promise.all([
      operations.recordRefund(returnCase.id, financeActor, firstRequest),
      operations.recordRefund(returnCase.id, financeActor, firstRequest),
    ]);
    assert.equal(repeated.reduce((sum, result: any) => sum + result.refunds.reduce((rowSum: number, row: any) => rowSum + Number(row.amount), 0), 0), 5_000);
    const second = await operations.recordRefund(returnCase.id, financeActor, {
      amount: 7_500, externalReference: `bank-${randomUUID()}`, note: "Hoàn phần còn lại theo sao kê", idempotencyKey: `refund-${randomUUID()}`,
    });
    assert.equal(second.refunds.reduce((sum: number, row: any) => sum + Number(row.amount), 0), 7_500);
    const refundRows = await prisma!.paymentRefund.findMany({ where: { returnId: returnCase.id } });
    assert.equal(refundRows.reduce((sum, row) => sum + Number(row.amount), 0), 10_000);
    assert.equal((await prisma!.orderReturn.findUniqueOrThrow({ where: { id: returnCase.id } })).refundStatus, "REFUNDED");
    await assert.rejects(() => operations.recordRefund(returnCase.id, financeActor, {
      amount: 1, externalReference: `bank-${randomUUID()}`, note: "Không được hoàn vượt giá trị", idempotencyKey: `refund-${randomUUID()}`,
    }), /vượt|Vượt/);
  });

  await t.test("two checkouts cannot reserve the last item; payment and cancel serialize without losing stock or money evidence", { skip: !shouldRunIntegrationCase("payment-cancel") }, async () => {
    const productId = randomUUID();
    const product = await prisma!.product.create({ data: {
      id: productId, sku: `CI-${productId.slice(0, 10)}`, name: "Fixture ring", slug: `ci-${productId}`,
      kind: "JEWELRY", status: "ACTIVE", price: 10_000, stock: 1,
    } });
    productIds.push(product.id);
    const commerce = new CommerceService(prisma!, { isSyncEnabled: () => false } as any, {} as any, new LoyaltyService(prisma!));
    const makeCheckout = () => commerce.createOrder({
      customerName: "Race Customer", phone: `09${String(Date.now() + Math.random()).replace(/\D/g, "").slice(-8)}`,
      shippingAddress: "CI local only", paymentMethod: "BANK_TRANSFER", expectedTotalAmount: 10_000,
      items: [{ productId, quantity: 1 }],
    }, undefined, false, `checkout-${randomUUID()}`);
    const checkoutResults = await Promise.allSettled([makeCheckout(), makeCheckout()]);
    orderIds.push(...checkoutResults.filter((entry): entry is PromiseFulfilledResult<any> => entry.status === "fulfilled").map((entry) => entry.value.id));
    assert.equal(checkoutResults.filter((entry) => entry.status === "fulfilled").length, 1);
    assert.equal((await prisma!.product.findUniqueOrThrow({ where: { id: productId } })).stock, 0);
    assert.equal(await prisma!.inventoryReservation.count({ where: { productId, status: "ACTIVE" } }), 1);
    const order = (checkoutResults.find((entry) => entry.status === "fulfilled") as PromiseFulfilledResult<any>).value;

    const phone = `09${String(Date.now()).slice(-8)}`;
    customerPhones.push(phone);
    await prisma!.order.update({ where: { id: order.id }, data: { customerPhone: phone } });
    const idempotencyKey = `payment-${randomUUID()}`;
    const outcomes = await Promise.allSettled([
      commerce.recordOrderPayment(order.id, financeActor, { amount: 10_000, method: "OTHER", providerRef: `ci-${randomUUID()}`, note: "Khoản thu kiểm thử race" }, idempotencyKey),
      commerce.updateOrderStatus(order.id, "CANCELLED", financeActor, "Kiểm thử race giữa hủy và thu tiền"),
    ]);
    assert.ok(outcomes.some((outcome) => outcome.status === "fulfilled"));
    assert.equal(outcomes[0].status, "fulfilled", "Tiền đã nhận phải được ghi nhận, kể cả khi đơn vừa bị hủy.");
    const current = await prisma!.order.findUniqueOrThrow({ where: { id: order.id }, include: { payments: true, inventoryReservations: true } });
    const paid = current.payments.some((payment) => ["PAID", "PARTIALLY_REFUNDED", "REFUNDED"].includes(payment.status));
    assert.equal(current.payments.filter((payment) => payment.idempotencyKey === idempotencyKey).length, 1);
    assert.equal(await prisma!.inventoryMovement.count({ where: { reference: order.code, type: "OUT" } }), 1);
    if (current.status === "CANCELLED") {
      assert.equal(current.inventoryReleasedAt == null, false);
      assert.equal((await prisma!.product.findUniqueOrThrow({ where: { id: productId } })).stock, 1);
      assert.equal(await prisma!.inventoryMovement.count({ where: { reference: order.code, type: "IN" } }), 1);
      assert.equal(paid, true); // late payment is retained for a separate refund, stock stays released
    } else {
      assert.equal(paid, true);
      assert.equal((await prisma!.product.findUniqueOrThrow({ where: { id: productId } })).stock, 0);
      assert.equal(await prisma!.inventoryMovement.count({ where: { reference: order.code, type: "IN" } }), 0);
    }
  });

  await t.test("payment and cancellation behavior is deterministic in both orders and payment replay is idempotent", { skip: !shouldRunIntegrationCase("payment-cancel") }, async () => {
    const commerce = new CommerceService(prisma!, { isSyncEnabled: () => false } as any, {} as any, new LoyaltyService(prisma!));
    const makeReservedOrder = async (label: string) => {
      const productId = randomUUID();
      await prisma!.product.create({ data: { id: productId, sku: `CI-${productId.slice(0, 10)}`, name: label, slug: `ci-${label.toLocaleLowerCase().replaceAll(" ", "-")}-${productId}`, kind: "JEWELRY", status: "ACTIVE", price: 10_000, stock: 1 } });
      productIds.push(productId);
      const result = await commerce.createOrder({
        customerName: "Payment order fixture", phone: `09${String(Date.now() + Math.random()).replace(/\D/g, "").slice(-8)}`,
        shippingAddress: "CI local only", paymentMethod: "BANK_TRANSFER", expectedTotalAmount: 10_000,
        items: [{ productId, quantity: 1 }],
      }, undefined, false, `checkout-${randomUUID()}`);
      orderIds.push(result.id);
      const phone = `09${String(Date.now() + Math.random()).replace(/\D/g, "").slice(-8)}`;
      customerPhones.push(phone);
      await prisma!.order.update({ where: { id: result.id }, data: { customerPhone: phone } });
      return { productId, order: result };
    };

    const cancelFirst = await makeReservedOrder("Cancel then payment fixture");
    await commerce.updateOrderStatus(cancelFirst.order.id, "CANCELLED", financeActor, "Khách đã yêu cầu hủy đơn");
    const latePayment = { amount: 10_000, method: "BANK_TRANSFER", providerRef: `late-${randomUUID()}`, note: "Chuyển khoản đến sau khi đơn hủy" };
    const lateKey = `late-payment-${randomUUID()}`;
    const lateRecorded = await commerce.recordOrderPayment(cancelFirst.order.id, financeActor, latePayment, lateKey);
    assert.ok(lateRecorded);
    await commerce.recordOrderPayment(cancelFirst.order.id, financeActor, latePayment, lateKey);
    const lateCurrent = await prisma!.order.findUniqueOrThrow({ where: { id: cancelFirst.order.id }, include: { payments: true } });
    assert.equal(lateCurrent.status, "CANCELLED");
    assert.equal(lateCurrent.payments.filter((row) => row.idempotencyKey === lateKey).length, 1);
    assert.equal(lateRecorded.payments.filter((row: any) => row.idempotencyKey === lateKey).length, 1);
    assert.equal((await prisma!.product.findUniqueOrThrow({ where: { id: cancelFirst.productId } })).stock, 1);
    assert.equal(await prisma!.inventoryMovement.count({ where: { reference: cancelFirst.order.code, type: "OUT" } }), 1);
    assert.equal(await prisma!.inventoryMovement.count({ where: { reference: cancelFirst.order.code, type: "IN" } }), 1);

    const paymentFirst = await makeReservedOrder("Payment then cancel fixture");
    const payment = { amount: 10_000, method: "OTHER", providerRef: `paid-${randomUUID()}`, note: "Đã nhận khoản thu đơn hàng" };
    const paymentKey = `paid-payment-${randomUUID()}`;
    await commerce.recordOrderPayment(paymentFirst.order.id, financeActor, payment, paymentKey);
    await commerce.recordOrderPayment(paymentFirst.order.id, financeActor, payment, paymentKey);
    await assert.rejects(() => commerce.updateOrderStatus(paymentFirst.order.id, "CANCELLED", financeActor, "Yêu cầu hủy sau khi đã thu tiền"), /còn tiền chưa hoàn hết/i);
    const paidCurrent = await prisma!.order.findUniqueOrThrow({ where: { id: paymentFirst.order.id }, include: { payments: true } });
    assert.equal(paidCurrent.status, "PENDING_CONFIRMATION");
    assert.equal(paidCurrent.payments.filter((row) => row.idempotencyKey === paymentKey).length, 1);
    assert.equal((await prisma!.product.findUniqueOrThrow({ where: { id: paymentFirst.productId } })).stock, 0);
    assert.equal(await prisma!.inventoryMovement.count({ where: { reference: paymentFirst.order.code, type: "OUT" } }), 1);
    assert.equal(await prisma!.inventoryMovement.count({ where: { reference: paymentFirst.order.code, type: "IN" } }), 0);
  });

  await t.test("content editor API handler rejects direct price, stock, delete and SKU payloads", { skip: !shouldRunIntegrationCase("permissions") }, async () => {
    const editor = await createAdmin("CONTENT_EDITOR");
    const calls: string[] = [];
    const commerceStub = {
      updateProductFields: async () => { calls.push("id"); return { ok: true }; },
      updateProductFieldsBySku: async () => { calls.push("sku"); return { ok: true }; },
      deleteProduct: async () => { calls.push("delete"); return { ok: true }; },
    };
    const controller = new CommerceController(commerceStub as any, {} as any, new AdminPermissionService(prisma!), {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as never);
    const request = { adminIdentity: editor };
    assert.deepEqual(await controller.updateProduct(request, randomUUID(), { description: "Updated content" }), { ok: true });
    await assert.rejects(() => controller.updateProduct(request, randomUUID(), { price: 99 }), (error: unknown) => error instanceof ForbiddenException);
    await assert.rejects(() => controller.updateProduct(request, randomUUID(), { stock: 999 }), (error: unknown) => error instanceof BadRequestException);
    await assert.rejects(() => controller.updateProductBySku(request, "CI-SKU", { sku: "NEW-SKU" }), (error: unknown) => error instanceof ForbiddenException);
    await assert.rejects(() => controller.deleteProduct(request, randomUUID(), { reason: "Test delete" }), (error: unknown) => error instanceof ForbiddenException);
    assert.deepEqual(calls, ["id"]);
  });

  await t.test("full bangle edit shares media by shape and quality while preserving omitted fields and inventory links", { skip: !shouldRunIntegrationCase("bangle") }, async () => {
    let category = await prisma!.category.findUnique({ where: { slug: "vong-kieng" } });
    if (!category) {
      category = await prisma!.category.create({ data: {
        name: "Vòng Kiềng CI", slug: "vong-kieng", kind: "JEWELRY", usage: "PRODUCT_CATEGORY", level: 1,
        pricingMode: "QUALITY_AND_BEAD_SIZE", status: "ACTIVE",
      } });
      categoryIds.push(category.id);
    }
    const id = randomUUID();
    const sku = `CIBANGLE${id.replaceAll("-", "").slice(0, 12)}`;
    const variantSku = `${sku}R02S54`;
    const product = await prisma!.product.create({ data: {
      id, sku, name: "Kiềng Aquamarine trước sửa", slug: `ci-bangle-${id}`, fullDescription: "<p>Thông tin đầy đủ đã có</p>", seoTitle: "Tiêu đề cũ",
      kind: "JEWELRY", status: "HIDDEN", categoryId: category.id, price: 2_000_000, stock: 2,
      images: { create: [{ url: "https://cdn.example.test/bangle-original.webp", alt: "Kiềng", isPrimary: true }] },
      variants: { create: [
        { optionKey: "BANGLE::ROUND::2A::54", quality: "2A", shape: "ROUND", beadSize: "54", sku: variantSku, price: 2_000_000, stock: 2, imageUrls: ["https://cdn.example.test/bangle-2a.webp"] },
        { optionKey: "BANGLE::ROUND::2A::56", quality: "2A", shape: "ROUND", beadSize: "56", sku: `${sku}R02S56`, price: 2_000_000, stock: 3, imageUrls: [] },
        { optionKey: "BANGLE::OVAL::2A::54", quality: "2A", shape: "OVAL", beadSize: "54", sku: `${sku}O02S54`, price: 2_000_000, stock: 1, imageUrls: [] },
        { optionKey: "BANGLE::ROUND::3A::54", quality: "3A", shape: "ROUND", beadSize: "54", sku: `${sku}R03S54`, price: 2_200_000, stock: 1, imageUrls: ["https://cdn.example.test/bangle-3a.webp"] },
      ] },
    } });
    productIds.push(product.id);
    const variant = await prisma!.productPriceVariant.findUniqueOrThrow({ where: { sku: variantSku } });
    const sameQualitySize = await prisma!.productPriceVariant.findUniqueOrThrow({ where: { sku: `${sku}R02S56` } });
    const sameQualityShape = await prisma!.productPriceVariant.findUniqueOrThrow({ where: { sku: `${sku}O02S54` } });
    const order = await createOrder({ total: 2_000_000, items: [{ productId: product.id, productSku: variantSku, variantId: variant.id, quantity: 1, unitPrice: 2_000_000, lineTotal: 2_000_000 }] });
    const commerce = new CommerceService(prisma!, {
      isSyncEnabled: () => false,
      queueProductImageSync: async () => undefined,
      syncProductPricesNow: async () => undefined,
    } as any, {} as any, new LoyaltyService(prisma!));

    const saved = await commerce.saveProduct({
      sku, name: "Kiềng Aquamarine đã sửa", kind: "JEWELRY", categoryId: category.id, status: "HIDDEN",
      price: 2_100_000, description: "Mô tả đã cập nhật",
      priceVariants: [
        { id: variant.id, sku: variantSku, shape: "ROUND", quality: "2A", beadSize: "54", price: 2_100_000, stock: 2, imageUrls: ["https://cdn.example.test/bangle-2a.webp"], videoUrl: null },
        { id: sameQualitySize.id, sku: `${sku}R02S56`, shape: "ROUND", quality: "2A", beadSize: "56", price: 2_100_000, stock: 3, imageUrls: [], videoUrl: null },
      ],
    }, product.id);
    const updatedVariant = await prisma!.productPriceVariant.findUniqueOrThrow({ where: { id: variant.id } });
    const updatedSameQualitySize = await prisma!.productPriceVariant.findUniqueOrThrow({ where: { id: sameQualitySize.id } });
    const differentQuality = await prisma!.productPriceVariant.findUniqueOrThrow({ where: { sku: `${sku}R03S54` } });
    const orderItem = await prisma!.orderItem.findFirstOrThrow({ where: { orderId: order.id } });

    assert.equal(saved.name, "Kiềng Aquamarine đã sửa");
    assert.equal(saved.description, "Mô tả đã cập nhật");
    assert.equal(Number(saved.price), 2_100_000);
    assert.equal(saved.images[0].url, "https://cdn.example.test/bangle-original.webp");
    assert.equal(saved.fullDescription, "<p>Thông tin đầy đủ đã có</p>");
    assert.equal(saved.seoTitle, "Tiêu đề cũ");
    assert.equal(updatedVariant.id, variant.id);
    assert.equal(updatedVariant.sku, variantSku);
    assert.equal(updatedVariant.shape, "ROUND");
    assert.equal(updatedVariant.beadSize, "54");
    assert.equal(updatedVariant.stock, 2);
    assert.deepEqual(updatedVariant.imageUrls, ["https://cdn.example.test/bangle-2a.webp"]);
    assert.deepEqual(updatedSameQualitySize.imageUrls, [], "unrelated edits preserve a legacy media conflict without silently overwriting it");
    assert.deepEqual(differentQuality.imageUrls, ["https://cdn.example.test/bangle-3a.webp"]);
    assert.equal(updatedSameQualitySize.id, sameQualitySize.id);
    assert.equal(updatedSameQualitySize.sku, `${sku}R02S56`);
    assert.equal(updatedSameQualitySize.stock, 3);
    assert.equal(orderItem.productId, product.id);
    assert.equal(orderItem.variantId, variant.id);

    await commerce.updateProductFields(product.id, { priceVariants: [
      { id: variant.id, imageUrls: ["https://cdn.example.test/bangle-2a.webp"] },
      { id: sameQualitySize.id, imageUrls: ["https://cdn.example.test/bangle-2a.webp"] },
      { id: sameQualityShape.id, imageUrls: ["https://cdn.example.test/bangle-2a.webp"] },
    ] }, actor());
    const alignedQuality = await prisma!.productPriceVariant.findMany({ where: { productId: product.id, quality: "2A" }, orderBy: { sku: "asc" } });
    assert.ok(alignedQuality.every((row) => row.imageUrls.length === 1 && row.imageUrls[0] === "https://cdn.example.test/bangle-2a.webp"));

    await commerce.updateProductFields(product.id, { description: "PATCH chỉ sửa mô tả" }, actor());
    const afterOmittedMedia = await prisma!.product.findUniqueOrThrow({ where: { id: product.id }, include: { images: true, variants: true } });
    assert.equal(afterOmittedMedia.description, "PATCH chỉ sửa mô tả");
    assert.equal(afterOmittedMedia.images[0]?.url, "https://cdn.example.test/bangle-original.webp");
    assert.deepEqual(afterOmittedMedia.variants.find((row) => row.id === variant.id)?.imageUrls, ["https://cdn.example.test/bangle-2a.webp"]);

    await commerce.updateProductFields(product.id, { priceVariants: [{ id: variant.id, imageUrls: [] }] }, actor());
    const afterExplicitClear = await prisma!.product.findUniqueOrThrow({ where: { id: product.id }, include: { images: true, variants: true } });
    assert.equal(afterExplicitClear.images[0]?.url, "https://cdn.example.test/bangle-original.webp");
    assert.deepEqual(afterExplicitClear.variants.filter((row) => row.quality === "2A").map((row) => row.imageUrls), [[], [], []]);
    assert.deepEqual(afterExplicitClear.variants.find((row) => row.sku === `${sku}R03S54`)?.imageUrls, ["https://cdn.example.test/bangle-3a.webp"]);
    await assert.rejects(() => commerce.updateProductPublication(product.id, "ACTIVE", actor()), /chất lượng: 2A/i);
    await commerce.updateProductFields(product.id, { priceVariants: [
      { id: variant.id, imageUrls: ["https://cdn.example.test/bangle-2a.webp"] },
      { id: sameQualitySize.id, imageUrls: ["https://cdn.example.test/bangle-2a.webp"] },
      { id: sameQualityShape.id, imageUrls: ["https://cdn.example.test/bangle-2a.webp"] },
    ] }, actor());
    await commerce.updateProductPublication(product.id, "ACTIVE", actor());
    await assert.rejects(() => commerce.updateProductFields(product.id, { priceVariants: [{ id: sameQualitySize.id, imageUrls: [] }] }, actor()), /chất lượng: 2A/i);
    const activeImages = await prisma!.productPriceVariant.findMany({ where: { productId: product.id, quality: "2A" } });
    assert.ok(activeImages.every((row) => row.imageUrls.length === 1 && row.imageUrls[0] === "https://cdn.example.test/bangle-2a.webp"));

    const legacyId = randomUUID();
    const legacySku = `CILEGACY${legacyId.replaceAll("-", "").slice(0, 10)}`;
    const legacy = await prisma!.product.create({ data: {
      id: legacyId, sku: legacySku, name: "Kiềng legacy thiếu dáng và size", slug: `ci-bangle-legacy-${legacyId}`,
      kind: "JEWELRY", status: "ACTIVE", categoryId: category.id, price: 1_000_000, stock: 1,
      variants: { create: [{ optionKey: "LEGACY::2A", quality: "2A", shape: null, beadSize: null, sku: `${legacySku}BAD`, price: 1_000_000, stock: 1, imageUrls: [] }] },
    }, include: { variants: true } });
    productIds.push(legacy.id);
    const legacySaved = await commerce.saveProduct({ name: "Kiềng legacy tên đã sửa" }, legacy.id);
    assert.equal(legacySaved.name, "Kiềng legacy tên đã sửa");
    const legacyVariant = await prisma!.productPriceVariant.findUniqueOrThrow({ where: { id: legacy.variants[0].id } });
    assert.equal(legacyVariant.shape, null);
    assert.equal(legacyVariant.beadSize, null);
    const hiddenLegacy = await commerce.updateProductPublication(legacy.id, "HIDDEN", actor());
    assert.equal(hiddenLegacy.status, "HIDDEN");
  });

  await t.test("report separates pending orders, collections, refunds, returned goods and unverified COD", { skip: !shouldRunIntegrationCase("report") }, async () => {
    const reportAt = new Date(Date.UTC(2250, 5, 15, 12));
    const day = reportAt.toISOString().slice(0, 10);
    const reporting = new CommerceService(prisma!, { isSyncEnabled: () => false } as any, {} as any, new LoyaltyService(prisma!));
    const before = await reporting.report({ from: day, to: day });
    await createOrder({ status: "PENDING_CONFIRMATION", total: 1_000, placedAt: reportAt, payment: [{ method: "BANK_TRANSFER", amount: 1_000, status: "PENDING" }] });
    await createOrder({ status: "PROCESSING", total: 10_000, placedAt: reportAt, payment: [{ method: "BANK_TRANSFER", amount: 10_000, status: "PAID", paidAt: reportAt }] });
    await createOrder({ status: "DELIVERED", total: 5_000, placedAt: reportAt, payment: [{ method: "COD", amount: 5_000, status: "PENDING" }] });
    const returned = await createOrder({ status: "DELIVERED", total: 4_000, placedAt: reportAt, payment: [{ method: "BANK_TRANSFER", amount: 4_000, status: "PARTIALLY_REFUNDED", paidAt: reportAt }], items: [{ quantity: 2, unitPrice: 2_000, lineTotal: 4_000 }] });
    const returnRow = await prisma!.orderReturn.create({ data: {
      code: `CI-RET-${randomUUID().slice(0, 8)}`, orderId: returned.id, status: "RECEIVED", reason: "report fixture", receivedAt: reportAt,
      items: { create: [{ orderItemId: returned.items[0].id, productName: "CI fixture item", productSku: returned.items[0].productSku, quantity: 1 }] },
    } });
    await prisma!.paymentRefund.create({ data: {
      returnId: returnRow.id, paymentId: returned.payments[0].id, idempotencyKey: `report-refund-${randomUUID()}`,
      amount: 1_000, note: "fixture refund", externalReference: `bank-${randomUUID()}`, createdByAdminId: financeActor.id, createdAt: reportAt,
    } });
    await createOrder({ status: "CANCELLED", total: 999, placedAt: reportAt, payment: [{ method: "BANK_TRANSFER", amount: 999, status: "PENDING" }] });

    const report = await reporting.report({ from: day, to: day });
    assert.equal(report.grossOrderValue - before.grossOrderValue, 20_000);
    assert.equal(report.capturedPayments - before.capturedPayments, 14_000);
    assert.equal(report.refundAmount - before.refundAmount, 1_000);
    assert.equal(report.revenue - before.revenue, 13_000);
    assert.equal(report.returnedGoodsValue - before.returnedGoodsValue, 2_000);
    assert.equal(report.codUnreconciled - before.codUnreconciled, 5_000);
    assert.equal(report.orderCount - before.orderCount, 4);
  });

  await t.test("customer detail report classifies real paid buyers by channel, account and phone identity", { skip: !shouldRunIntegrationCase("customer-detail-report") }, async () => {
    const reportAt = new Date(Date.UTC(2250, 6, 15, 12));
    const day = reportAt.toISOString().slice(0, 10);
    const beforePeriod = new Date(Date.UTC(2250, 6, 1, 12));
    const reporting = new CommerceService(prisma!, { isSyncEnabled: () => false } as any, {} as any, new LoyaltyService(prisma!));

    // Registered member who previously bought in person. Different phone formats must resolve to one buyer.
    const memberId = randomUUID();
    const memberPhone = `09${String(Date.now()).slice(-8)}`;
    customerPhones.push(memberPhone);
    const member = await prisma!.customer.create({ data: {
      id: memberId, authSubjectId: randomUUID(), name: "CI member", email: `${memberId}@example.invalid`, phone: memberPhone,
    } });
    await createOrder({ salesChannel: "DIRECT", customerId: member.id, customerName: member.name, customerPhone: memberPhone, total: 2_000,
      placedAt: beforePeriod, payment: [{ method: "COD", amount: 2_000, status: "PAID", paidAt: beforePeriod }] });
    await createOrder({ salesChannel: "DIRECT", customerName: member.name, customerPhone: `+84${memberPhone.slice(1)}`, total: 3_000,
      placedAt: reportAt, payment: [{ method: "COD", amount: 3_000, status: "PAID", paidAt: reportAt }] });

    // Guest website buyer is identified by email, while a new member is linked to a registered account.
    const guestEmail = `guest-${randomUUID()}@example.invalid`;
    await createOrder({ salesChannel: "WEBSITE", buyerTypeAtCheckout: "GUEST", customerName: "CI guest", customerEmail: guestEmail,
      total: 4_000, placedAt: reportAt, payment: [{ method: "BANK_TRANSFER", amount: 4_000, status: "PAID", paidAt: reportAt }] });
    const webMemberId = randomUUID();
    const webMemberPhone = `08${String(Date.now() + 1).slice(-8)}`;
    customerPhones.push(webMemberPhone);
    const webMember = await prisma!.customer.create({ data: {
      id: webMemberId, authSubjectId: randomUUID(), name: "CI web member", email: `${webMemberId}@example.invalid`, phone: webMemberPhone,
    } });
    await createOrder({ salesChannel: "WEBSITE", buyerTypeAtCheckout: "MEMBER", customerId: webMember.id, customerName: webMember.name,
      customerPhone: webMemberPhone, total: 5_000, placedAt: reportAt,
      payment: [{ method: "BANK_TRANSFER", amount: 5_000, status: "PAID", paidAt: reportAt }] });

    // Other platforms group by their platform buyer reference. A paid order with no usable identifier remains anonymous.
    await createOrder({ salesChannel: "SHOPEE", salesChannelBuyerRef: `buyer-${randomUUID()}`, buyerTypeAtCheckout: "GUEST",
      customerName: "CI marketplace", total: 6_000, placedAt: reportAt,
      payment: [{ method: "BANK_TRANSFER", amount: 6_000, status: "PAID", paidAt: reportAt }] });
    await createOrder({ salesChannel: "WEBSITE", buyerTypeAtCheckout: "UNKNOWN", customerName: "CI anonymous", customerPhone: "", total: 7_000,
      placedAt: reportAt, payment: [{ method: "BANK_TRANSFER", amount: 7_000, status: "PAID", paidAt: reportAt }] });
    await createOrder({ salesChannel: "WEBSITE", buyerTypeAtCheckout: "GUEST", customerName: "CI unpaid", customerEmail: `unpaid-${randomUUID()}@example.invalid`,
      total: 8_000, placedAt: reportAt, payment: [{ method: "BANK_TRANSFER", amount: 8_000, status: "PENDING" }] });

    const result = await reporting.customerDetailReport({ from: day, to: day, page: "1", pageSize: "100" });
    const findSegment = (channel: string, cohort: string, detailType: string) => result.segments.find((row: any) =>
      row.channel === channel && row.cohort === cohort && row.detailType === detailType);
    const requireSegment = (channel: string, cohort: string, detailType: string) => {
      const row = findSegment(channel, cohort, detailType);
      assert.ok(row, `Expected ${channel}/${cohort}/${detailType} report segment`);
      return row;
    };
    const directReturningMember = requireSegment("DIRECT", "RETURNING", "MEMBER");
    assert.deepEqual({ customers: directReturningMember.customers, orders: directReturningMember.orders, captured: directReturningMember.captured,
      netSpend: directReturningMember.netSpend }, { customers: 1, orders: 1, captured: 3_000, netSpend: 3_000 });
    assert.deepEqual({ customers: requireSegment("WEBSITE", "NEW", "GUEST").customers, captured: requireSegment("WEBSITE", "NEW", "GUEST").captured },
      { customers: 1, captured: 4_000 });
    assert.deepEqual({ customers: requireSegment("WEBSITE", "NEW", "MEMBER").customers, captured: requireSegment("WEBSITE", "NEW", "MEMBER").captured },
      { customers: 1, captured: 5_000 });
    assert.deepEqual({ customers: requireSegment("SHOPEE", "NEW", "ALL").customers, captured: requireSegment("SHOPEE", "NEW", "ALL").captured },
      { customers: 1, captured: 6_000 });
    assert.deepEqual(result.anonymous.find((row: any) => row.channel === "WEBSITE"),
      { channel: "WEBSITE", orders: 1, captured: 7_000, refunded: 0, netSpend: 7_000 });
    assert.equal(result.customerTotal, 4);
    assert.equal(result.customers.some((row: any) => row.name === "CI unpaid"), false);
    assert.equal(result.customers.some((row: any) => row.phone || row.email), false, "PII fields should be masked before leaving the service");

    // Reconcile report totals with a direct, read-only aggregate over the exact fixture order ids.
    const fixtureIds = orderIds.slice(-7);
    const source = await prisma!.$queryRaw<Array<{ orders: number; captured: bigint }>>`
      SELECT COUNT(DISTINCT o.id)::int AS orders, COALESCE(SUM(p.amount), 0)::bigint AS captured
      FROM orders o JOIN payments p ON p.order_id = o.id
      WHERE o.id IN (${Prisma.join(fixtureIds)}) AND p.paid_at >= ${result.from} AND p.paid_at <= ${result.to}
        AND p.status::text IN ('PAID', 'PARTIALLY_REFUNDED', 'REFUNDED')
    `;
    const reportCaptured = result.segments.reduce((sum: number, row: any) => sum + row.captured, 0)
      + result.anonymous.reduce((sum: number, row: any) => sum + row.captured, 0);
    assert.equal(reportCaptured, Number(source[0].captured));
    assert.equal(source[0].orders, 5, "unpaid order is excluded from the paid-capture source total");
  });

  await t.test("contact submission persists once, replays the same payload and conflicts on altered replay", { skip: !shouldRunIntegrationCase("contact") }, async () => {
    const contacts = new ContactService(prisma!);
    const key = `contact-ci-${randomUUID()}`;
    contactKeys.push(key);
    const body = { name: "Integration Test", email: "ci@example.invalid", phone: "0912345678", subject: "Khác", message: "PostgreSQL integration message" };
    const first = await contacts.submit(body, "http://localhost:3000", key);
    const replay = await contacts.submit(body, "http://localhost:3000", key);
    assert.equal(first.replayed, false);
    assert.equal(replay.replayed, true);
    assert.equal(first.id, replay.id);
    await assert.rejects(() => contacts.submit({ ...body, message: `${body.message} altered` }, "http://localhost:3000", key));
    const row = await prisma!.contactInquiry.findUniqueOrThrow({ where: { idempotencyKey: key } });
    assert.equal(row.status, "NEW");
  });
});
