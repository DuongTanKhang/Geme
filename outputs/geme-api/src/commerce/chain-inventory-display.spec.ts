import test from "node:test";
import assert from "node:assert/strict";
import { chainDisplayName, chainDisplayParent, chainReceiptMetadata, groupChainDisplayProducts } from "./chain-inventory-display.js";

const product = (sku: string, stone = "stone-1", category = "Vòng chuỗi tay", name = "Vòng chuỗi Ngọc Hòa Điền (Lam Ngọc) 10mm") => ({
  id: sku, sku, name, kind: "JEWELRY", category: { name: category }, materialOption: { id: stone }, variants: [],
});
test("groups chain sizes and qualities by parent and stone without changing records", () => {
  const rows = [product("NSBLN02S10"), product("NSBLN01S08"), product("NSBLN03S09", "stone-2"), product("NSBLN04S51", "stone-1", "Vòng Kiềng")];
  const groups = groupChainDisplayProducts(rows);
  assert.deepEqual(groups.map(g => [g.parentSku, g.products.length]), [["NSBLN", 2], ["NSBLN", 1], [null, 1]]);
  assert.equal(groups[0].products[0].sku, "NSBLN01S08");
  assert.equal(chainDisplayName(groups[0].products), "Vòng chuỗi Ngọc Hòa Điền (Lam Ngọc)");
});
test("leaves genuine variants, unclear SKUs and other categories untouched", () => {
  assert.equal(chainDisplayParent({ ...product("NSBLN01S08"), variants: [{}] }), null);
  assert.equal(chainDisplayParent(product("NSB129S08")), null);
  assert.equal(chainDisplayParent(product("NSBLN01S08", "stone-1", "Vòng Kiềng")), null);
});
test("stores source size and quality separately while preserving the source SKU", () => {
  const category = { kind: "JEWELRY", slug: "vong-chuoi-tay" };
  assert.deepEqual(chainReceiptMetadata(category, "NSBAF20S07", { parentSku: "NSBAF", sizeMm: "07", quality: "2A", shape: "ngau nhien" }),
    { chainParentSku: "NSBAF", chainSizeMm: "07", chainQuality: "2A", chainBeadShape: "ngau nhien" });
  assert.deepEqual(chainReceiptMetadata(category, "NSBJDVS0708", { parentSku: "NSBJDV", sizeMm: "7 × 8", quality: "A", shape: "bau" }),
    { chainParentSku: "NSBJDV", chainSizeMm: "7 × 8", chainQuality: "A", chainBeadShape: "bau" });
  assert.throws(() => chainReceiptMetadata(category, "NSBAF20S07", { parentSku: "NSBPR", sizeMm: "07", quality: "2A" }));
  assert.throws(() => chainReceiptMetadata({ ...category, slug: "vong-kieng" }, "NSBAF20S07", { parentSku: "NSBAF", sizeMm: "07", quality: "2A" }));
});
