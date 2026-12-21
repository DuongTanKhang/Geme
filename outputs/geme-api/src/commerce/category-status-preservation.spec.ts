import test from "node:test";
import assert from "node:assert/strict";
import { CatalogManagementService } from "./catalog-management.service.js";

test("required category maintenance preserves the visibility of existing categories", async () => {
  const updates: any[] = [];
  const prisma = { category: {
    findUnique: async () => ({ id: "root" }),
    update: async (args: any) => { updates.push(args); },
    updateMany: async (args: any) => { updates.push(args); },
    upsert: async (args: any) => { updates.push(args); },
  } };
  await new CatalogManagementService(prisma as never, null as never).ensureRequiredJewelryCategories();
  const physical = updates.find(x => x.where?.slug === "vat-pham" && x.update);
  assert.ok(physical);
  assert.equal(physical.create.status, "ACTIVE");
  assert.equal("status" in physical.update, false);
});
