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

test("required jewelry categories keep an edited name after maintenance", async () => {
  const rows = new Map<string, any>([
    ["trang-suc", { id: "root", slug: "trang-suc", name: "Trang sức", kind: "JEWELRY", level: 1, status: "ACTIVE", parentId: null }],
    ["day-chuyen", { id: "chain", slug: "day-chuyen", name: "Dây chuyền kèm mặt", kind: "JEWELRY", level: 2, status: "ACTIVE", parentId: "root" }],
  ]);
  const prisma = { category: {
    findUnique: async ({ where }: any) => where.slug ? rows.get(where.slug) : [...rows.values()].find(row => row.id === where.id),
    update: async ({ where, data }: any) => {
      const row = [...rows.values()].find(item => item.id === where.id);
      Object.assign(row, data);
      return row;
    },
    updateMany: async () => ({}),
    upsert: async ({ where, create, update }: any) => {
      const row = rows.get(where.slug) ?? { ...create, id: where.slug };
      if (rows.has(where.slug)) Object.assign(row, update);
      rows.set(where.slug, row);
      return row;
    },
  } };
  const service = new CatalogManagementService(prisma as never, { invalidateCategoryCache() {} } as never);
  await service.updateCategory("chain", { name: "Dây chuyền", slug: "day-chuyen", status: "ACTIVE" });
  await service.ensureRequiredJewelryCategories();
  assert.equal(rows.get("day-chuyen").name, "Dây chuyền");
  assert.equal(rows.get("day-chuyen").slug, "day-chuyen");
  await assert.rejects(() => service.updateCategory("chain", { name: "Dây chuyền", slug: "khac" }), /đường dẫn/);
});
