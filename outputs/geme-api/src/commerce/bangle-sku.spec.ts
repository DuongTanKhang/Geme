import assert from "node:assert/strict";
import test from "node:test";
import { bangleQualityCodeSku, bangleVariantIssue } from "./commerce-helpers.js";
import { isUnpricedLegacyChainCatalog, validateZeroStockProduct, validateZeroStockReceiptLine } from "./inventory-zero-stock.js";

test("bangle SKU uses the supplier quality code without a shape token", () => {
  assert.equal(bangleQualityCodeSku("NSBAGW", "31", "51"), "NSBAGW31S51");
  assert.equal(bangleQualityCodeSku("NSBAF", "40", "50 mm"), "NSBAF40S50");
  assert.equal(bangleQualityCodeSku("NSBMO", "3", "51"), "NSBMO3S51");
  assert.equal(bangleVariantIssue("NSBAGW", { sku: "NSBAGW31S51", quality: "3A", beadSize: "51" }), null);
});
test("bangle SKU rejects invalid codes, sizes and mismatched sizes", () => {
  assert.throws(() => bangleQualityCodeSku("NSBAGW", "OVAL", "51"));
  assert.throws(() => bangleQualityCodeSku("NSBAGW", "31", "0"));
  assert.ok(bangleVariantIssue("NSBAGW", { sku: "NSBAGW31S51", quality: "3A", beadSize: "52" }));
});
test("single-quality bangles use the stone prefix and size only", () => {
  assert.equal(bangleQualityCodeSku("NSBMRS", "A", "53 mm"), "NSBMRS53");
  assert.equal(bangleVariantIssue("NSBMRS", { sku: "NSBMRS53", quality: "A", beadSize: "53" }), null);
  assert.ok(bangleVariantIssue("NSBMRS", { sku: "NSBMRS53", quality: "3A", beadSize: "53" }));
  assert.ok(bangleVariantIssue("NSBMRS", { sku: "NSBMRS53", quality: "A", beadSize: "54" }));
  assert.throws(() => bangleQualityCodeSku("NSBMRS", "A", "0"));
});

test("Lam Ngọc preserves only the form prefix present in the supplier SKU", () => {
  for (const form of ["O", "R", "S"]) {
    const sku = `NSB${form}LN03S51`;
    assert.equal(bangleQualityCodeSku("NSBLN", form + "03", "51"), sku);
    assert.equal(bangleVariantIssue("NSBLN", { sku, quality: "3A", beadSize: "51" }), null);
  }
  assert.equal(bangleQualityCodeSku("NSBLN", "03", "51"), "NSBLN03S51");
  assert.throws(() => bangleQualityCodeSku("NSBAFR", "O03", "51"));
});
test("zero-stock bangle variants require supplier codes and zero quantities", () => {
  const item = { quantity: 0, newProduct: { kind: "JEWELRY", zeroStockCatalog: true,
    variants: [{ bangleQualityCode: "31", quantity: 0 }] } };
  assert.equal(validateZeroStockReceiptLine(item), true);
  assert.throws(() => validateZeroStockReceiptLine({ ...item, newProduct: { ...item.newProduct,
    variants: [{ bangleQualityCode: "31", quantity: 1 }] } }));
});
test("only bangle zero-stock records may be saved without a reference price", () => {
  assert.doesNotThrow(() => validateZeroStockProduct({ kind: "JEWELRY", name: "Kiềng", price: null, allowUnpricedBangle: true }));
  assert.throws(() => validateZeroStockProduct({ kind: "JEWELRY", name: "Nhẫn", price: null }));
});
test("unpriced chain catalog is limited to legacy NSB chain SKUs", () => {
  const category = { kind: "JEWELRY", slug: "vong-chuoi-tay" };
  const product = { allowLegacySku: true, legacySku: "NSBAF01S08" };
  assert.equal(isUnpricedLegacyChainCatalog(category, product, []), true);
  assert.equal(isUnpricedLegacyChainCatalog({ ...category, slug: "vong-kieng" }, product, []), false);
  assert.equal(isUnpricedLegacyChainCatalog(category, { ...product, legacySku: "NSB129S08" }, []), false);
  assert.equal(isUnpricedLegacyChainCatalog(category, product, [{}]), false);
});
