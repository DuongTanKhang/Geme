import assert from "node:assert/strict";
import test from "node:test";
import { normalizeProductMetadata, normalizeProductMetadataField } from "./product-metadata.js";

test("product metadata accepts canonical jewelry values and explicit null without confusing omission", () => {
  assert.deepEqual(normalizeProductMetadata({ metalMaterial: " Bạc 925 ", stoneShape: "Oval" }, "JEWELRY"), {
    metalMaterial: "Bạc 925",
    stoneShape: "Oval",
  });
  assert.deepEqual(normalizeProductMetadata({ metalMaterial: null, stoneShape: "" }, "JEWELRY"), {
    metalMaterial: null,
    stoneShape: null,
  });
  assert.deepEqual(normalizeProductMetadata({}, "JEWELRY"), {});
  assert.equal(normalizeProductMetadataField("stoneShape", undefined), undefined);
});

test("product metadata rejects wrong types, markup, overlong and non-canonical values", () => {
  for (const value of [[], {}, 925, "<b>Bạc 925</b>", "Bạc 925 ".repeat(12), "Bạc 950"]) {
    assert.throws(() => normalizeProductMetadataField("metalMaterial", value));
  }
  for (const value of ["oval", "Oval ".repeat(10), ["Oval"], { value: "Oval" }]) {
    assert.throws(() => normalizeProductMetadataField("stoneShape", value));
  }
});

test("product metadata cannot be assigned to non-jewelry products", () => {
  assert.throws(() => normalizeProductMetadata({ metalMaterial: "Vàng 18K" }, "GEMSTONE"), /chỉ áp dụng/);
  assert.deepEqual(normalizeProductMetadata({ metalMaterial: null, stoneShape: null }, "GEMSTONE"), {
    metalMaterial: null,
    stoneShape: null,
  });
});
