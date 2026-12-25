import assert from "node:assert/strict";
import { test } from "node:test";
import { SitemapController } from "./sitemap.controller.js";
import { CUSTOMER_POLICY_DEFAULTS } from "./policy-defaults.js";

test("manifest counts public resources and respects saved policy publication", async () => {
  const visibility = { AND: [{ categoryId: "visible" }] };
  const seen: unknown[] = [];
  const count = (n: number) => async (query: unknown) => { seen.push(query); return n; };
  const db = {
    product: { count: count(42) }, blogPost: { count: count(3) }, collection: { count: count(2) },
    siteSetting: { findUnique: async ({where}:{where:{key:string}}) => where.key === "customerPolicies"
      ? { value: [{ slug: "mua-hang", status: "DRAFT" }, { slug: "doi-tra", status: "PUBLISHED" }] } : null },
  };
  const controller = new SitemapController(db as never, { storefrontProductVisibilityWhere: async () => visibility } as never);
  const result = await controller.manifest();
  assert.equal(result.products, 42);
  assert.equal(result.blog, 3);
  assert.equal(result.collections, 2);
  assert(!result.publishedPolicies.includes("mua-hang"));
  assert(result.publishedPolicies.includes("doi-tra"));
  assert(result.publishedPolicies.every(slug => CUSTOMER_POLICY_DEFAULTS.some(p => p.slug === slug)));
  assert.deepEqual(seen[0], { where: { status: "ACTIVE", AND: [visibility] } });
});

test("collection pages select published data only and reject invalid pagination", async () => {
  let query: unknown;
  const db = { siteSetting: { findUnique: async () => null }, collection: { findMany: (q: unknown) => { query = q; return []; } } };
  const controller = new SitemapController(db as never, {} as never);
  await controller.collections("500", "100");
  assert.deepEqual(query, {
    where: { status: "PUBLISHED", publishedVersion: { not: null }, publishedAt: { not: null } },
    select: { slug: true, publishedAt: true }, orderBy: [{ slug: "asc" }, { id: "asc" }], skip: 500, take: 100,
  });
  await assert.rejects(() => controller.collections("-1", "500"));
  await assert.rejects(() => controller.collections("0", "501"));
});
