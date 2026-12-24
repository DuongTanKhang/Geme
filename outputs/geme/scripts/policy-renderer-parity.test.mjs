import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const normalize = source => source.replace(/\r\n/g, "\n").trim();

test("Admin and Storefront policy renderers remain identical", () => {
  const storefront = readFileSync(new URL("../app/lib/policy-body.tsx", import.meta.url), "utf8");
  const admin = readFileSync(new URL("../../geme-admin/app/policy-body.tsx", import.meta.url), "utf8");
  assert.equal(normalize(storefront), normalize(admin));
});
