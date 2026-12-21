import { strict as assert } from "node:assert";
import { test } from "node:test";
import { canShareJewelryStoneCode, isLegacyMoissaniteSizeSku, jewelryCategoryForSku, legacyJewelryStonePrefix, skuUrlSuffix } from "./jewelry-category-sku.js";

test("NSSN is a chain with pendant and NSSP is a pendant alone", () => {
  assert.equal(jewelryCategoryForSku("NSSNJA001"), "day-chuyen");
  assert.equal(jewelryCategoryForSku("z-nsspDO001"), "mat-day-chuyen");
  assert.equal(jewelryCategoryForSku("NSSRJA001"), undefined);
});

test("legacy Moissanite size SKUs retain their identity and have URL-safe suffixes", () => {
  assert.equal(isLegacyMoissaniteSizeSku("NSSBMC045S2.5*16"), true);
  assert.equal(isLegacyMoissaniteSizeSku("NSSEMC053S0.5"), true);
  assert.equal(isLegacyMoissaniteSizeSku("NSSBMC045S2*../x"), false);
  assert.equal(skuUrlSuffix("NSSBMC045S2.5*16"), "nssbmc045s2-dot-5-x-16");
});

test("sequential jewelry can share stone codes across distinct materials", () => {
  assert.equal(canShareJewelryStoneCode("JEWELRY", "SEQUENTIAL"), true);
  assert.equal(canShareJewelryStoneCode("GEMSTONE", "SEQUENTIAL"), false);
  assert.equal(canShareJewelryStoneCode("JEWELRY", "BANGLE_SHAPE_QUALITY_SIZE"), false);
});

test("legacy Sapphire and Spinel codes require the matching stone and category", () => {
  assert.equal(legacyJewelryStonePrefix("NSSP", "Sapphire", "NSSPNSP004"), "NSSPNSP");
  assert.equal(legacyJewelryStonePrefix("NSSR", "Spinel", "NSSRPSP001"), "NSSRPSP");
  assert.equal(legacyJewelryStonePrefix("NSSR", "Ruby", "NSSRPSP001"), undefined);
  assert.equal(legacyJewelryStonePrefix("NSSP", "Spinel", "NSSRPSP001"), undefined);
});
