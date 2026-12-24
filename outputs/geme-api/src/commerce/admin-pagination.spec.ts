import test from "node:test";
import assert from "node:assert/strict";
import { adminPageResult, parseAdminPage, vietnamDayRange } from "./admin-pagination.js";
import { normalizeAdminPhone } from "./admin-read-queries.js";

test("admin pagination bounds and normalizes inputs", () => {
  assert.deepEqual(parseAdminPage({ page: "-1", pageSize: "999", search: "  abc  " }),
    { page: 1, pageSize: 100, skip: 0, take: 100, search: "abc" });
  assert.equal(parseAdminPage({ page: "3", pageSize: "25" }).skip, 50);
  assert.equal(adminPageResult([], 501, 21, 25).totalPages, 21);
  assert.equal(adminPageResult([], 0, 1, 25).totalPages, 0);
});
test("Vietnam day boundaries and invalid dates", () => {
  const { start, end } = vietnamDayRange("2026-12-22");
  assert.equal(start.toISOString(), "2026-12-21T17:00:00.000Z");
  assert.equal(end.toISOString(), "2026-12-22T17:00:00.000Z");
  assert.throws(() => vietnamDayRange("2026-02-30"));
  assert.throws(() => vietnamDayRange("invalid"));
});
test("Vietnam phone search normalization", () => {
  assert.equal(normalizeAdminPhone("+84 943 100 586"), "0943100586");
  assert.equal(normalizeAdminPhone("0943100586"), "0943100586");
});
