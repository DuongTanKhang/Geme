import test from "node:test";
import assert from "node:assert/strict";
import { isStandaloneJadeBangle } from "./jade-bangle-single.js";

test("jade bangles preserve a single source SKU without size or quality variants", () => {
  const category = { kind: "JEWELRY", slug: "vong-kieng" };
  assert.equal(isStandaloneJadeBangle(category, "Cẩm Thạch", "NSBJCHQ", []), true);
  assert.equal(isStandaloneJadeBangle(category, "Cẩm Thạch", "NSB230S14", []), true);
  assert.equal(isStandaloneJadeBangle(category, "Cẩm Thạch", "NSBJCHQ", [{}]), false);
  assert.equal(isStandaloneJadeBangle({ ...category, slug: "vong-chuoi-tay" }, "Cẩm Thạch", "NSBJCHQ", []), false);
  assert.equal(isStandaloneJadeBangle(category, "Aquamarine", "NSBJCHQ", []), false);
  assert.equal(isStandaloneJadeBangle(category, "Cẩm Thạch", "NSSP123", []), false);
});
