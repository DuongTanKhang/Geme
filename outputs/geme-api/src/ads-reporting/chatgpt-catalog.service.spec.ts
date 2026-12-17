import test from "node:test";
import assert from "node:assert/strict";
import { ChatgptCatalogService, validateCatalogRow } from "./chatgpt-catalog.service.js";

const productId = "4deec670-3e24-4e52-b739-14c35c450011";
const categoryId = "4deec670-3e24-4e52-b739-14c35c450012";
const childId = "4deec670-3e24-4e52-b739-14c35c450013";
const selection = { mode: "selected", kinds: [], categoryIds: [categoryId], productIds: [], excludedProductIds: [] };

test("validates the actual OpenAI file fields before export", () => {
  const row = ["SKU-1", "Nhẫn", "Nhẫn bạc 925", "https://geme.vn/san-pham/nhan", "GEME", "https://geme.vn/media/image", "100000 VND", "in_stock", "GEME", "https://geme.vn", "https://geme.vn/chinh-sach/doi-tra", "VN", "VN", "false", "false", "true"];
  assert.doesNotThrow(() => validateCatalogRow(row));
  for (const [index, value] of [[0, " SKU-1"], [2, ""], [3, "http://geme.vn/p"], [5, "not-a-url"], [6, "100,000 VND"], [7, "available"], [11, ""], [15, "yes"]] as const) {
    const invalid = [...row]; invalid[index] = value;
    assert.throws(() => validateCatalogRow(invalid));
  }
  assert.throws(() => validateCatalogRow(row.slice(0, -1)));
});

function fixture(overrides: Record<string, unknown> = {}) {
  let stored: any = null;
  const calls: any[] = [];
  const product = { id: productId, sku: "SKU-1", name: "Nhẫn", slug: "nhan", kind: "JEWELRY", categoryId: childId, gemstoneTypeId: null,
    sphereStoneTypeId: null, isPremiumGemstone: false, description: "Nhẫn bạc", fullDescription: null, price: 100000, originalPrice: null, stock: 1,
    category: { name: "Nhẫn", pricingMode: "FIXED" }, gemstoneType: null, images: [{ url: "/media/nhan.jpg" }], variants: [] };
  const db = {
    product: { findMany: async (args: any) => { calls.push(args); return args.where?.AND?.some((x: any) => x.id?.gt) ? [] : [{ ...product, ...overrides }]; } },
    category: { findMany: async () => [{ id: categoryId, parentId: null }, { id: childId, parentId: categoryId }] },
    promotion: { findMany: async () => [{ id: "promo", value: 10, targets: [{ productId, categoryId: null, excluded: false }] }] },
    siteSetting: { findUnique: async () => ({ value: { reserves: { "SKU-1": 1 } } }) },
    adminIntegrationSecret: { findUnique: async () => stored, upsert: async ({ create, update }: any) => (stored = stored ? { ...stored, ...update } : create),
      update: async ({ data }: any) => (stored = { ...stored, ...data }) },
  };
  const catalog = { storefrontProductVisibilityWhere: async () => ({}) };
  return { service: new ChatgptCatalogService(db as never, catalog as never), calls };
}

test("exports current promotion and available stock, including child categories", async () => {
  const { service, calls } = fixture();
  const result = await service.export(selection as never);
  assert.equal(result.offers, 1);
  assert.match(result.csv, /90000 VND,out_of_stock/);
  assert.match(result.csv, /https:\/\/[^/]+\/media\/nhan\.jpg/);
  assert.ok(JSON.stringify(calls[0].where).includes(childId));
});

test("saved links work until rotated and incomplete catalogs cannot be published", async () => {
  const oldKey = process.env.OPENAI_ADS_CREDENTIAL_ENCRYPTION_KEY;
  process.env.OPENAI_ADS_CREDENTIAL_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString("base64");
  try {
    const { service } = fixture();
    const saved = await service.save("fd_test", selection);
    const signature = saved.url.split("/").at(-2)!;
    assert.match(await service.publicCsv("fd_test", signature), /SKU-1/);
    const rotated = await service.rotate("fd_test");
    assert.notEqual(rotated.url, saved.url);
    await assert.rejects(() => service.publicCsv("fd_test", signature));
    const incomplete = fixture({ images: [] }).service;
    await assert.rejects(() => incomplete.save("fd_test", selection));
  } finally {
    if (oldKey === undefined) delete process.env.OPENAI_ADS_CREDENTIAL_ENCRYPTION_KEY;
    else process.env.OPENAI_ADS_CREDENTIAL_ENCRYPTION_KEY = oldKey;
  }
});
