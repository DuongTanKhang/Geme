import test from "node:test";
import assert from "node:assert/strict";
import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { defaultGemstoneCutRules, validateGemstoneCutRules, gemstoneSizeValue, codedGemstoneSkuSuffix } from "./gemstone-cut-rules.js";
import { validateZeroStockProduct, validateZeroStockReceiptLine } from "./inventory-zero-stock.js";
import { InventoryManagementService } from "./inventory-management.service.js";

test("default gemstone cut codes are editable and unique", () => {
  assert.deepEqual(defaultGemstoneCutRules.map(r => r.code), ["A","H","O","R","C","T","M"]);
  assert.equal(validateGemstoneCutRules([{ id: "new", code: "xy", name: "Mới" }])[0].code, "XY");
  assert.throws(() => validateGemstoneCutRules([...defaultGemstoneCutRules, { id: "other", code: "A", name: "Khác" }]), BadRequestException);
  assert.deepEqual(validateGemstoneCutRules([]), []);
});
test("all three size modes require valid dimensions and produce stable SKU suffixes", () => {
  assert.equal(gemstoneSizeValue("FREE"), "FREE");
  assert.equal(gemstoneSizeValue("WIDTH_HEIGHT", "5,5", "7"), "5.5X7MM");
  assert.equal(gemstoneSizeValue("DIAMETER", "6"), "D6MM");
  assert.throws(() => gemstoneSizeValue("", "5"), BadRequestException);
  assert.throws(() => gemstoneSizeValue("WIDTH_HEIGHT", "5", "0"), BadRequestException);
  assert.throws(() => gemstoneSizeValue("DIAMETER", "-2"), BadRequestException);
  assert.equal(codedGemstoneSkuSuffix("A", "D5.5MM", "GEMSTONE_CARAT", "1.2", ""), "CASD5P5MMCT1P2");
  assert.equal(codedGemstoneSkuSuffix("A", "FREE", "GEMSTONE_CARAT", "1.2", ""), "CACT1P2");
  assert.equal(codedGemstoneSkuSuffix("O", "FREE", "GEMSTONE_SIZE", "", ""), "CO");
});
test("zero-stock gemstone requires zero for every variant and a reference price", () => {
  const line = { quantity: 0, newProduct: { kind: "GEMSTONE", zeroStockCatalog: true, variants: [{ quantity: 0 }] } };
  assert.equal(validateZeroStockReceiptLine(line), true);
  assert.throws(() => validateZeroStockReceiptLine({ ...line, newProduct: { ...line.newProduct, variants: [{ quantity: 1 }] } }), BadRequestException);
  assert.doesNotThrow(() => validateZeroStockProduct({ kind: "GEMSTONE", name: "Citrine", price: 1000 }));
  assert.throws(() => validateZeroStockProduct({ kind: "GEMSTONE", name: "Citrine", price: 0 }), BadRequestException);
});
test("cut selection and SKU are checked on the server", async () => {
  const service = new InventoryManagementService(null as never, null as never, null as never) as any;
  const client = { siteSetting: { findUnique: async () => null } };
  const variant = { cutRuleId: "A", quality: "Tròn", sizeMode: "DIAMETER", diameterMm: "6", beadSize: "D6MM", sku: "NCTCT1CASD6MM" };
  await assert.doesNotReject(service.validateGemstoneVariant(client, variant, "GEMSTONE_SIZE", "NCTCT1"));
  await assert.rejects(service.validateGemstoneVariant(client, { ...variant, cutRuleId: "missing" }, "GEMSTONE_SIZE", "NCTCT1"), BadRequestException);
  await assert.rejects(service.validateGemstoneVariant(client, { ...variant, sku: "NCTCT1OTHER" }, "GEMSTONE_SIZE", "NCTCT1"), BadRequestException);
  await assert.rejects(service.saveGemstoneCutRules({ rules: [] }, { id: "staff", role: "STAFF" }), ForbiddenException);
});

test("gemstone sequence is allocated from existing product and variant SKUs", async () => {
  const prisma = {
    siteSetting: { findUnique: async () => ({ value: [{ categoryId: "stone" }] }) },
    category: { findUnique: async () => ({ kind: "GEMSTONE", level: 2 }) },
    product: { findMany: async () => [{ sku: "NCTPA0003CACT1" }, { sku: "NCTPA0007" }] },
    productPriceVariant: { findMany: async () => [{ sku: "NCTPA0011COSD6MM" }] },
  };
  const service = new InventoryManagementService(prisma as never, null as never, null as never) as any;
  service.skuPrefixFor = async () => "NCTPA";
  const result = await service.nextInventorySku("stone", undefined, undefined, { autoSequence: "true" });
  assert.equal(result.sku, "NCTPA0012");
  assert.equal(result.sequence, "0012");
});
