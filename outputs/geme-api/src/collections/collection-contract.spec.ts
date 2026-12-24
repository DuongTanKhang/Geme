import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { blockTypes, createBlock, emptyDocument, safeInternal, safeMediaUrl, validateDocument, validateLayout, validatePublish } from "./collection-contract.js";
test("all block presets validate with required media and identifiers", () => {
  const blocks = blockTypes.map(type=>createBlock(type,randomUUID()));
  for (const b of blocks) {
    if (b.type === "product-spotlight") b.config.productId = randomUUID();
    if (b.type === "video") b.config.url = "https://example.com/video.mp4";
  }
  assert.equal(validateLayout({ schemaVersion: 1, blocks }),null);
  assert.equal(validateLayout({ schemaVersion: 1, blocks: [blocks[0],blocks[0]] }) !== null,true);
});
test("incomplete blocks can be saved but cannot be published", () => {
  const d=emptyDocument(); d.name="Test"; d.slug="test";
  for (const type of ["video","product-spotlight"] as const) {
    d.layout.blocks=[createBlock(type,randomUUID())];
    assert.equal(validateDocument(d),null);
    assert.notEqual(validatePublish(d),null);
    d.layout.blocks[0].enabled=false;
    assert.notEqual(validatePublish(d),null);
  }
});
test("reject duplicate anchors and out-of-range grid settings", () => {
  const a=createBlock("product-grid",randomUUID()), b=createBlock("product-grid",randomUUID());
  a.anchor="same";b.anchor="same";
  assert.notEqual(validateLayout({schemaVersion:1,blocks:[a,b]}),null);
  b.anchor="different";
  if(b.type!=="product-grid") throw new Error("Unexpected block");
  (b.config.grid as {desktop:number}).desktop=7;
  assert.notEqual(validateLayout({schemaVersion:1,blocks:[a,b]}),null);
});
test("reject unsafe URLs, invalid rules, duplicate references and excessive layouts", () => {
  for (const s of ["javascript:alert(1)","data:image/svg+xml,x","//evil.test/x","https://u:p@evil.test/x"]) assert.equal(safeMediaUrl(s),false);
  assert.equal(safeInternal("/collections/a"),true);
  assert.equal(safeInternal("//evil.test"),false);
  const d=emptyDocument(); d.name="Test"; d.slug="test";
  assert.equal(validateDocument(d),null);
  d.membership.rules = { categoryId: "bad" };
  assert.notEqual(validateDocument(d),null);
  assert.notEqual(validateLayout({ schemaVersion: 1, blocks: Array(101).fill({}) }),null);
});
