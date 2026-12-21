import assert from "node:assert/strict";
import test from "node:test";
import { Pos365Service } from "./pos365.service.js";

test("receipt catalog is reused, refreshed on expiry and isolated by tenant", async () => {
  const service = new Pos365Service(null as any) as any;
  let reads = 0;
  service.readProducts = async () => [{ Id: ++reads, Code: "SKU" }];
  const config = { baseUrl: "https://one.example" };
  const first = await service.getReceiptProductCatalog(config, "session");
  assert.equal(await service.getReceiptProductCatalog(config, "session"), first);
  assert.equal(reads, 1);
  first.push({ Id: 99, Code: "NEW" });
  assert.equal((await service.getReceiptProductCatalog(config, "session"))[1].Code, "NEW");
  service.receiptProductCatalog.loadedAt = Date.now() - 120_001;
  assert.notEqual(await service.getReceiptProductCatalog(config, "session"), first);
  await service.getReceiptProductCatalog({ baseUrl: "https://two.example" }, "session");
  assert.equal(reads, 3);
});

test("duplicate POS codes still stop receipt matching", () => {
  const service = new Pos365Service(null as any) as any;
  assert.throws(() => service.findProductByCode([{ Code: "sku" }, { Code: "SKU" }], "SKU"));
});

test("product pages use a stable order and reject repeated IDs", async () => {
  const service = new Pos365Service(null as any) as any;
  const urls: URL[] = [];
  service.requestJson = async (url: URL) => {
    urls.push(url);
    return urls.length === 1
      ? { __count: 2, results: [{ Id: 1, Code: "A" }] }
      : { __count: 2, results: [{ Id: 2, Code: "B" }] };
  };
  const config = { baseUrl: "https://one.example" };
  assert.equal((await service.readProducts(config, "session")).length, 2);
  assert.ok(urls.every(url => url.searchParams.get("$orderby") === "Id asc"));
  assert.equal(urls[1].searchParams.get("$skip"), "1");
  service.requestJson = async () => ({ __count: 2, results: [{ Id: 1, Code: "A" }] });
  await assert.rejects(() => service.readProducts(config, "session"), /lặp mặt hàng/);
});
