import test from "node:test";
import assert from "node:assert/strict";
import { FEED_PAGE_SIZE, feedPageInfo, feedProductRows } from "../app/chatgpt-feed-products.ts";

test("feed pagination uses the provider cursor and total count", () => {
  assert.equal(FEED_PAGE_SIZE, 500);
  assert.deepEqual(feedPageInfo({ has_more: true, last_id: "cursor-2", matched_count: 2142 }, null, [null]),
    { nextCursor: "cursor-2", total: 2142 });
  assert.deepEqual(feedPageInfo({ has_more: false, last_id: "end", total_count: 2142 }, "cursor-2", [null, "cursor-2"]),
    { nextCursor: null, total: 2142 });
});
test("feed pagination rejects missing or repeated cursors", () => {
  assert.throws(() => feedPageInfo({ has_more: true }, null, [null]));
  assert.throws(() => feedPageInfo({ has_more: true, last_id: "a" }, "b", [null, "a", "b"]));
});

test("flat query rows never infer a variant ID from the row or offer ID", () => {
  const [row] = feedProductRows([{ product_id: "p1", item_id: "i1", offer_id: "o1", variant: "Silver", title: "Ring" }]);
  assert.equal(row.product_id, "p1");
  assert.equal(row.variant_id, undefined);
  assert.equal(row.variant, "Silver");
});
test("nested variants keep product and variant IDs separate", () => {
  const [row] = feedProductRows([{ id: "p1", title: "Ring", variants: [{ id: "v1", title: "Silver" }] }]);
  assert.equal(row.product_id, "p1");
  assert.equal(row.variant_id, "v1");
  assert.equal(row.product_title, "Ring");
});
