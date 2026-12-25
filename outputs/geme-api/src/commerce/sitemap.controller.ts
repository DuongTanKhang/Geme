import { BadRequestException, Controller, Get, Header, Query } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { CatalogReadService } from "./catalog-read.service.js";
import { readVisibility } from "../private-preview/preview-features.js";
import { CUSTOMER_POLICY_DEFAULTS } from "./policy-defaults.js";

@Controller("sitemap")
export class SitemapController {
  constructor(private readonly db: PrismaService, private readonly catalog: CatalogReadService) {}

  @Get("manifest") @Header("Cache-Control", "no-store")
  async manifest() {
    const visibility = await this.catalog.storefrontProductVisibilityWhere();
    const [products, blog, collections, policies] = await Promise.all([
      this.db.product.count({ where: { status: "ACTIVE", AND: [visibility] } }),
      this.db.blogPost.count({ where: { status: "PUBLISHED" } }),
      (await readVisibility(this.db, "collections")) !== "public" ? Promise.resolve(0) : this.db.collection.count({ where: { status: "PUBLISHED", publishedVersion: { not: null }, publishedAt: { not: null } } }),
      this.db.siteSetting.findUnique({ where: { key: "customerPolicies" }, select: { value: true } }),
    ]);
    const stored = Array.isArray(policies?.value) ? policies.value as Array<Record<string, unknown>> : [];
    const bySlug = new Map(stored.map(item => [String(item.slug), item]));
    const publishedPolicies = CUSTOMER_POLICY_DEFAULTS.filter(item =>
      (bySlug.has(item.slug) ? bySlug.get(item.slug)?.status : item.status) === "PUBLISHED"
    ).map(item => item.slug);
    return { products, blog, collections, publishedPolicies };
  }

  @Get("collections") @Header("Cache-Control", "no-store")
  async collections(@Query("offset") offset = "0", @Query("limit") limit = "500") {
    if (!/^\d+$/.test(offset) || !/^\d+$/.test(limit)) throw new BadRequestException();
    const skip = Number(offset), take = Number(limit);
    if (!Number.isSafeInteger(skip) || skip < 0 || take < 1 || take > 500) throw new BadRequestException();
    if (await readVisibility(this.db, "collections") !== "public") return [];
    return this.db.collection.findMany({
      where: { status: "PUBLISHED", publishedVersion: { not: null }, publishedAt: { not: null } },
      select: { slug: true, publishedAt: true }, orderBy: [{ slug: "asc" }, { id: "asc" }], skip, take,
    });
  }
}
