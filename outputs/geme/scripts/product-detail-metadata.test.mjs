import test from "node:test";
import assert from "node:assert/strict";
import { formatJewelryDimension, formatPhysicalDimensions, formatProductDetailMetadata } from "../app/lib/product-detail-metadata.ts";

test("jewelry dimensions convert stored cm to mm and label whichever axes exist", () => {
  assert.deepEqual(formatJewelryDimension(0.7, 0.9), { label: "Kích thước", value: "7 × 9 mm" });
  assert.deepEqual(formatJewelryDimension(0.75, 0.92), { label: "Kích thước", value: "7,5 × 9,2 mm" });
  assert.deepEqual(formatJewelryDimension(0.7, null), { label: "Kích thước ngang", value: "7 mm" });
  assert.deepEqual(formatJewelryDimension(null, 0.9), { label: "Kích thước dài", value: "9 mm" });
  assert.equal(formatJewelryDimension(0, -0.9), null);
  assert.equal(formatJewelryDimension(Number.NaN, Infinity), null);
});

test("non-ring product dimensions omit missing, zero and invalid values", () => {
  assert.equal(formatPhysicalDimensions(1.25, 0.5, null), "Dài: 1,25 cm · Rộng: 0,5 cm");
  assert.equal(formatPhysicalDimensions(null, 0, -1), null);
});

test("Storefront jewelry summary includes populated metadata and dimensions and omits blanks", () => {
  assert.equal(formatProductDetailMetadata({ kind: "JEWELRY", metalMaterial: "Bạc 925", stoneName: "Amethyst", stoneShape: "Oval", jewelryDimension: "7 × 9 mm" }), "Bạc 925 · Amethyst · Oval 7 × 9 mm");
  assert.equal(formatProductDetailMetadata({ kind: "JEWELRY", metalMaterial: "", stoneName: null, stoneShape: "", jewelryDimension: null }), "");
  assert.equal(formatProductDetailMetadata({ kind: "JEWELRY", stoneShape: "Round" }), "Round");
  assert.equal(formatProductDetailMetadata({ kind: "GEMSTONE", metalMaterial: "Bạc 925", stoneName: "Amethyst", stoneShape: "Oval", jewelryDimension: "7 × 9 mm" }), "Amethyst");
});
