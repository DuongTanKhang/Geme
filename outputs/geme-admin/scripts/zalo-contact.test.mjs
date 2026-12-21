import test from "node:test";
import assert from "node:assert/strict";
import { zaloContactUrl } from "../lib/zalo-contact.ts";

test("normalizes Vietnamese phone formats", () => {
  for (const phone of ["0901234567", "+84 901 234 567", "0084 901234567", "84901234567", "0901.234.567"]) {
    assert.equal(zaloContactUrl(phone), "https://zalo.me/0901234567");
  }
});

test("rejects missing or malformed contact numbers", () => {
  for (const phone of [null, "", "123", "abc0901234567", "https://example.com", "+12025550123", "090123456789012"]) {
    assert.equal(zaloContactUrl(phone), null);
  }
});
