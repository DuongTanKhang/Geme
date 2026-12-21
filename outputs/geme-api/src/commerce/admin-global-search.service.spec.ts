import test from "node:test";
import assert from "node:assert/strict";
import { AdminGlobalSearchService } from "./admin-global-search.service.js";

test("short searches do not query permissions or data", async () => {
  const service = new AdminGlobalSearchService({} as never, {} as never);
  assert.deepEqual(await service.search({} as never, " a "), []);
});

test("search only queries permitted collections and limits results", async () => {
  const calls: unknown[] = [];
  const prisma = {
    order: { findMany: async (query: unknown) => { calls.push(query); return [{ id: "1", code: "DH01", customerName: "An", status: "DELIVERED" }]; } },
  };
  const permissions = { getEffectivePermissions: async () => ["orders.read"] };
  const service = new AdminGlobalSearchService(prisma as never, permissions as never);
  const results = await service.search({} as never, " DH01 ");
  assert.equal(calls.length, 1);
  assert.equal((calls[0] as { take: number }).take, 8);
  assert.deepEqual(results, [{ type: "order", id: "1", key: "DH01", title: "DH01", subtitle: "An" }]);
});

test("catalog page permissions restrict product kinds", async () => {
  let query: any;
  const prisma = { product: { findMany: async (value: unknown) => { query = value; return []; } } };
  const permissions = { getEffectivePermissions: async () => ["catalog.read", "catalog.accessories.read"] };
  const service = new AdminGlobalSearchService(prisma as never, permissions as never);
  await service.search({} as never, "đá");
  assert.deepEqual(query.where.kind.in, ["OTHER"]);
  assert.equal(query.where.status.not, "ARCHIVED");
});
