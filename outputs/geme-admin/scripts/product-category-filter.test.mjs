import test from "node:test";
import assert from "node:assert/strict";
import { categoryAncestors, normalizeProductSearch, productMatchesCategory } from "../app/product-category-filter.ts";

const categories = new Map([
  ["root", { id: "root", name: "Trang sức" }],
  ["bracelet", { id: "bracelet", name: "Vòng tay", parentId: "root" }],
  ["bangle", { id: "bangle", name: "Vòng Kiềng", parentId: "bracelet" }],
  ["beads", { id: "beads", name: "Vòng chuỗi tay", parentId: "bracelet" }],
]);

test("parent filters include descendants and exclude siblings", () => {
  const product = { categoryId: "bangle", category: "Vòng Kiềng" };
  assert.deepEqual(categoryAncestors("bangle", categories).map((c) => c.id), ["root", "bracelet", "bangle"]);
  assert.equal(productMatchesCategory(product, "id:bracelet", categories), true);
  assert.equal(productMatchesCategory(product, "id:bangle", categories), true);
  assert.equal(productMatchesCategory(product, "id:beads", categories), false);
});

test("Vietnamese searches work with and without accents", () => {
  assert.equal(normalizeProductSearch(" Kiềng "), normalizeProductSearch("kieng"));
  assert.equal(normalizeProductSearch("Đá quý"), "da quy");
});

test("legacy categories and cyclic paths remain safe", () => {
  assert.equal(productMatchesCategory({ category: "Nhẫn" }, "name:Nhẫn", categories), true);
  const cycle = new Map([["a", { id: "a", parentId: "b" }], ["b", { id: "b", parentId: "a" }]]);
  assert.equal(categoryAncestors("a", cycle).length, 2);
});

test("a child matches its parent while the category tree is loading", () => {
  const product = { categoryId: "bangle", categoryParentId: "bracelet", category: "Vòng Kiềng" };
  assert.equal(productMatchesCategory(product, "id:bracelet", new Map()), true);
  assert.equal(productMatchesCategory(product, "name:vong tay", categories), true);
  assert.equal(productMatchesCategory(product, "id:beads", categories), false);
});
