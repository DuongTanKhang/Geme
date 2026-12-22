import test from "node:test";
import assert from "node:assert/strict";
import { categorySubtreeCounts } from "../app/category-subtree-counts.ts";

test("parent totals include all levels and direct products", () => {
  const counts = categorySubtreeCounts([
    { id: "j", products: 0 },
    { id: "ring", parentId: "j", products: 12 },
    { id: "bracelet", parentId: "j", products: 2 },
    { id: "bangle", parentId: "bracelet", products: 7 },
    { id: "other", products: 50 }
  ]);
  assert.equal(counts.get("j"), 21);
  assert.equal(counts.get("bracelet"), 9);
  assert.equal(counts.get("ring"), 12);
  assert.equal(counts.get("other"), 50);
});

test("malformed cycles terminate", () => {
  const counts = categorySubtreeCounts([{ id: "a", parentId: "b", products: 2 }, { id: "b", parentId: "a", products: 3 }]);
  assert.equal(counts.get("a"), 5);
  assert.equal(counts.get("b"), 5);
});
