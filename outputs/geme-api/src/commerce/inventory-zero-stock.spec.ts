import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { BadRequestException, ConflictException } from "@nestjs/common";
import { hash } from "bcryptjs";
import { InventoryManagementService } from "./inventory-management.service.js";
import { CommerceController } from "./commerce.controller.js";
import { Pos365Controller } from "../pos365/pos365.controller.js";
import { Pos365Service } from "../pos365/pos365.service.js";
import { validateZeroStockProduct, validateZeroStockReceiptLine } from "./inventory-zero-stock.js";

const validLine = {
  quantity: 0,
  unitCost: null,
  newProduct: { zeroStockCatalog: true, variants: [] },
};


test("zero-stock catalog line is accepted only as one new SKU with quantity zero", () => {
  assert.equal(validateZeroStockReceiptLine(validLine), true);
  assert.equal(validateZeroStockReceiptLine({ quantity: 1, newProduct: {} }), false);
});

test("zero-stock receipt rejects nonzero quantity, existing products, and variants", () => {
  for (const line of [
    { ...validLine, quantity: 1 },
    { ...validLine, productId: "existing-product" },
    { ...validLine, newProduct: { ...validLine.newProduct, variants: [{ sku: "SKU1" }] } },
  ]) {
    assert.throws(() => validateZeroStockReceiptLine(line), BadRequestException);
  }
});

test("zero-stock receipt rejects kg and physical-item quantities", () => {
  assert.throws(() => validateZeroStockReceiptLine({ ...validLine, quantityKg: 0 }), BadRequestException);
  assert.throws(() => validateZeroStockReceiptLine({ ...validLine, sphereItems: [{ weightKg: 0 }] }), BadRequestException);
});

test("zero-stock catalog product requires jewelry, a name, and a positive reference sale price", () => {
  assert.doesNotThrow(() => validateZeroStockProduct({ kind: "JEWELRY", name: "Lắc Citrine", price: 1000000 }));
  for (const product of [
    { kind: "OTHER", name: "Lắc Citrine", price: 1000000 },
    { kind: "JEWELRY", name: "", price: 1000000 },
    { kind: "JEWELRY", name: "Lắc Citrine", price: 0 },
  ]) {
    assert.throws(() => validateZeroStockProduct(product), BadRequestException);
  }
});

test("receipt completion requires an Admin and a configured matching password before saving", async () => {
  const correctPassword = "test-only-admin-password";
  const passwordDigest = createHash("sha256").update(correctPassword, "utf8").digest("hex");
  let transactionCalls = 0;
  let syncChecks = 0;
  const service = (storedValue: string | null) => new InventoryManagementService(
    { siteSetting: { findUnique: async () => ({ value: storedValue }) }, $transaction: async () => { transactionCalls += 1; } } as never,
    { isSyncEnabled: () => { syncChecks += 1; return false; } } as never,
    {} as never,
  );
  const admin = { id: "admin-1", role: "ADMIN", correlationId: "test", email: "admin@example.test", displayName: "Test admin" } as const;

  await assert.rejects(service(null).createInventoryReceipt({ items: [] }, admin), /Chưa thiết lập mật khẩu chốt phiếu/);
  const wrongPasswordHash = await hash(createHash("sha256").update("another-password", "utf8").digest("hex"), 4);
  await assert.rejects(service(wrongPasswordHash).createInventoryReceipt({ items: [], authorizationPassword: correctPassword }, admin), /Mật khẩu chốt phiếu không đúng/);
  await assert.rejects(service(null).createInventoryReceipt({ items: [] }, { ...admin, role: "STAFF" } as never), /Chỉ tài khoản Admin/);

  const validPasswordHash = await hash(passwordDigest, 4);
  await assert.rejects(service(validPasswordHash).createInventoryReceipt({ items: [], authorizationPassword: correctPassword }, admin), /Phiếu nhập cần ít nhất một mặt hàng/);
  assert.equal(syncChecks, 1, "only an authorized request should proceed beyond password verification");
  assert.equal(transactionCalls, 0, "invalid or incomplete requests must not start a database transaction");
});

test("legacy direct catalog-import endpoints are blocked in favor of the receipt flow", () => {
  assert.throws(() => CommerceController.prototype.importZeroStockCatalog(), ConflictException);
  assert.throws(() => Pos365Controller.prototype.importCatalog(), ConflictException);
});

test("a zero-quantity receipt creates or recognizes the POS catalog item without posting a zero-value purchase", async () => {
  const service = Object.create(Pos365Service.prototype) as any;
  const createdSkus: string[] = [];
  let purchaseOrderRequests = 0;
  service.readConfiguration = () => ({ baseUrl: "https://pos.example", branchId: 1 });
  service.authenticate = async () => "session";
  service.readProducts = async () => [];
  service.findProductByCode = () => null;
  service.findRemoteProductByCode = async () => null;
  service.createProduct = async (_config: unknown, _session: unknown, sku: string) => {
    createdSkus.push(sku);
    return { Id: 42, Code: sku, OnHand: 0, TotalOnHand: 0 };
  };
  service.requestJson = async () => { purchaseOrderRequests += 1; throw new Error("unexpected purchase-order request"); };

  const result = await service.sendPurchaseReceipt({
    receiptNo: "PN-TEST-001",
    receivedAt: new Date().toISOString(),
    items: [{ productSku: "NSSBCT019", productName: "Lắc thạch anh vàng 4×6mm bạc 925", quantity: 0, unitCost: null, product: { name: "Lắc thạch anh vàng 4×6mm bạc 925", price: 1000000, kind: "JEWELRY" } }],
  });

  assert.deepEqual(createdSkus, ["NSSBCT019"]);
  assert.equal(result, "CATALOG-ONLY-PN-TEST-001");
  assert.equal(purchaseOrderRequests, 0, "catalog-only imports must not create a zero-value POS purchase order");
});
