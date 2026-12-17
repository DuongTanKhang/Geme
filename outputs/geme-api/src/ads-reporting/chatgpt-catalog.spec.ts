import test from "node:test";
import assert from "node:assert/strict";
import { catalogSignature, validCatalogSignature, parseCatalogSelection, csvCell } from "./chatgpt-catalog.js";

test("catalog selection validates identifiers and conflicting overrides", () => {
  const id = "4deec670-3e24-4e52-b739-14c35c450011";
  const selection = { mode: "selected", kinds: ["JEWELRY"], categoryIds: [], productIds: [id, id], excludedProductIds: [] };
  assert.deepEqual(parseCatalogSelection(selection).productIds, [id]);
  assert.throws(() => parseCatalogSelection({ ...selection, excludedProductIds: [id] }));
  assert.throws(() => parseCatalogSelection({ ...selection, productIds: ["not-a-uuid"] }));
  assert.throws(() => parseCatalogSelection({ ...selection, kinds: ["UNKNOWN"] }));
});

test("catalog URLs are bound to the feed and can be revoked by rotating the nonce", () => {
  const previous = process.env.OPENAI_ADS_CREDENTIAL_ENCRYPTION_KEY;
  process.env.OPENAI_ADS_CREDENTIAL_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  try {
    const signature = catalogSignature("fd_123", "first");
    assert.equal(validCatalogSignature("fd_123", signature, "first"), true);
    assert.equal(validCatalogSignature("fd_456", signature, "first"), false);
    assert.equal(validCatalogSignature("fd_123", signature, "second"), false);
    assert.equal(validCatalogSignature("fd_123", "invalid", "first"), false);
  } finally {
    if (previous === undefined) delete process.env.OPENAI_ADS_CREDENTIAL_ENCRYPTION_KEY;
    else process.env.OPENAI_ADS_CREDENTIAL_ENCRYPTION_KEY = previous;
  }
});

test("CSV escapes quotes, commas and line breaks", () => {
  assert.equal(csvCell('Đá, "đẹp"\nđỏ'), '"Đá, ""đẹp""\nđỏ"');
  assert.equal(csvCell("690000 VND"), "690000 VND");
});
