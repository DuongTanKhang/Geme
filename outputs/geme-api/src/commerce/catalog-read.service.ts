import { BadRequestException, GoneException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { Prisma } from "../generated/prisma/client.js";
import { canBuyHomeProduct, collectHomeCards, HOME_FINAL_RETURN_STATUSES, readHomeRankBatch, readHomeSuggestionBatch, vietnamDayKey } from "./home-favorites.js";
import { buildHomeSuggestions, HOME_RAIL_PAGE_SIZE, HOME_SUGGESTED_LIMIT, homeRailPage, HomeRailSnapshots, mergeHomeSuggestionPools, type HomeRailKind, type HomeRailScope } from "./home-rail-snapshots.js";
import { catalogPageQuery } from "./catalog-page-query.js";
import {
  includeProduct,
  includeStorefrontProduct,
  includeStorefrontProductDetail,
  mapStorefrontProducts,
  selectAdminProductList,
  selectAdminProductSummary,
  selectStorefrontListing,
} from "./product-read-queries.js";

type Input = Record<string, any>;

@Injectable()
export class CatalogReadService {
  private readonly homeRails = new HomeRailSnapshots();
  private categoryCache: { expiresAt: number; records: any[] } | null = null;
  private categoryLoad: Promise<any[]> | null = null;
  private categoryCacheVersion = 0;
  private readonly productReadCache = new Map<string, { expiresAt: number; records: any[] }>();
  private readonly productReadLoads = new Map<string, Promise<any[]>>();
  private readonly catalogFacts = new Map<string, { expiresAt: number; value: unknown }>();
  private productReadGeneration = 0;

  constructor(private readonly prisma: PrismaService) {}

  invalidateProductCache() {
    this.productReadGeneration += 1;
    this.productReadCache.clear();
    this.productReadLoads.clear();
    this.catalogFacts.clear();
  }

  private async cachedCatalogFacts<T>(key: string, load: () => Promise<T>): Promise<T> {
    const cached = this.catalogFacts.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.value as T;
    const generation = this.productReadGeneration;
    const value = await load();
    if (generation === this.productReadGeneration) {
      this.catalogFacts.set(key, { value, expiresAt: Date.now() + 5_000 });
      while (this.catalogFacts.size > 80) this.catalogFacts.delete(this.catalogFacts.keys().next().value!);
    }
    return value;
  }

  invalidateCategoryCache() {
    this.categoryCacheVersion += 1;
    this.categoryCache = null;
    this.categoryLoad = null;
    this.invalidateProductCache();
  }

  private cachedPublicProductRead(key: string, load: () => Promise<any[]>) {
    const now = Date.now();
    const cached = this.productReadCache.get(key);
    if (cached && cached.expiresAt > now) return Promise.resolve(cached.records);
    if (cached) this.productReadCache.delete(key);
    const active = this.productReadLoads.get(key);
    if (active) return active;
    const generation = this.productReadGeneration;
    let request: Promise<any[]>;
    request = load().then((records) => {
      if (generation !== this.productReadGeneration) return records;
      this.productReadCache.set(key, { expiresAt: Date.now() + 2_000, records });
      while (this.productReadCache.size > 80) {
        const oldestKey = this.productReadCache.keys().next().value;
        if (oldestKey === undefined) break;
        this.productReadCache.delete(oldestKey);
      }
      return records;
    }).finally(() => { if (this.productReadLoads.get(key) === request) this.productReadLoads.delete(key); });
    this.productReadLoads.set(key, request);
    return request;
  }

  private async mapStorefrontProductsWithOfflineReserve(records: any[]) {
    const setting = await this.prisma.siteSetting.findUnique({ where: { key: "pos.offlineStockReserves" }, select: { value: true } });
    const reserveMap = (((setting?.value as any)?.reserves || {}) as Record<string, unknown>);
    const reserve = (sku: string | null | undefined) => Math.max(0, Math.floor(Number(sku ? reserveMap[sku] : 0) || 0));
    const adjusted = records.map((product) => {
      const variants = Array.isArray(product.variants) ? product.variants : [];
      const sphereItems = Array.isArray(product.sphereItems) ? product.sphereItems : [];
      if (variants.length) {
        const reserveTotal = variants.reduce((sum: number, variant: any) => sum + reserve(variant.sku), 0);
        const mappedVariants = variants.map((variant: any) => ({ ...variant, stock: Math.max(0, Number(variant.stock) - reserve(variant.sku)) }));
        return { ...product, variants: mappedVariants, stock: Math.max(0, Number(product.stock) - reserveTotal) };
      }
      if (sphereItems.length) {
        const reserveCount = Math.min(sphereItems.length, reserve(product.sku));
        const held = reserveCount ? sphereItems.slice(-reserveCount) : [];
        const sellable = reserveCount ? sphereItems.slice(0, -reserveCount) : sphereItems;
        const heldKg = held.reduce((sum: number, item: any) => sum + Number(item.weightKg || 0), 0);
        return {
          ...product,
          sphereItems: sellable,
          stock: Math.max(0, Number(product.stock) - reserveCount),
          stockKg: Math.max(0, Number(product.stockKg) - heldKg),
          _count: product._count ? { ...product._count, sphereItems: sellable.length } : product._count,
        };
      }
      const reserveCount = reserve(product.sku);
      return { ...product, stock: Math.max(0, Number(product.stock) - reserveCount) };
    });
    return mapStorefrontProducts(adjusted);
  }

  async publicListingsByIds(ids: string[]) {
    if (!ids.length) return [];
    const visibility = await this.storefrontProductVisibilityWhere();
    const records = await this.prisma.product.findMany({
      where: { id: { in: ids }, status: "ACTIVE", AND: [visibility] },
      select: selectStorefrontListing,
    });
    return this.mapStorefrontProductsWithOfflineReserve(records);
  }

  async categories(publicOnly = false) {
    let records: any[];
    if (this.categoryCache && this.categoryCache.expiresAt > Date.now()) records = this.categoryCache.records;
    else if (this.categoryLoad) records = await this.categoryLoad;
    else {
      const version = this.categoryCacheVersion;
      const load = this.prisma.category.findMany({ include: { _count: { select: { products: true, gemstoneProducts: true } } }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }).then((rows) => {
        const mapped = rows.map((category) => ({ ...category, _count: { ...category._count, products: Math.max(category._count.products, category._count.gemstoneProducts) } }));
        if (version === this.categoryCacheVersion) this.categoryCache = { records: mapped, expiresAt: Date.now() + 2_000 };
        return mapped;
      });
      this.categoryLoad = load;
      try {
        records = await load;
      } finally {
        if (this.categoryLoad === load) this.categoryLoad = null;
      }
    }
    if (!publicOnly) return records;
    const visibleIds = this.activeCategoryTreeIds(records);
    return records.filter((category) => visibleIds.has(category.id));
  }

  private activeCategoryTreeIds(records: any[]) {
    const byId = new Map(records.map((category) => [category.id, category]));
    const visible = new Set<string>();
    const isVisible = (category: any, path = new Set<string>()): boolean => {
      if (!category || category.status !== "ACTIVE" || path.has(category.id)) return false;
      if (!category.parentId) return true;
      const nextPath = new Set(path).add(category.id);
      return isVisible(byId.get(category.parentId), nextPath);
    };
    for (const category of records) if (isVisible(category)) visible.add(category.id);
    return visible;
  }

  async storefrontProductVisibilityWhere(): Promise<Input> {
    const records = await this.categories();
    const visibleCategoryIds = this.activeCategoryTreeIds(records);
    const visibleCutKeys = new Set(records
      .filter((category) => category.kind === "GEMSTONE" && category.usage === "PRODUCT_CATEGORY" && category.level === 3 && category.parentId && visibleCategoryIds.has(category.id))
      .map((category) => `${category.parentId}::${category.name}`));
    const hiddenCuts = records.filter((category) => category.kind === "GEMSTONE" && category.usage === "PRODUCT_CATEGORY" && category.level === 3 && category.parentId && !visibleCutKeys.has(`${category.parentId}::${category.name}`));
    return {
      AND: [
        { OR: [{ categoryId: null }, { categoryId: { in: [...visibleCategoryIds] } }] },
        { OR: [{ gemstoneTypeId: null }, { gemstoneTypeId: { in: [...visibleCategoryIds] } }] },
        { OR: [{ materialOptionId: null }, { materialOption: { active: true } }] },
        ...hiddenCuts.map((cut) => ({ NOT: { kind: "GEMSTONE", gemstoneTypeId: cut.parentId, variants: { some: { quality: cut.name } } } })),
      ],
    };
  }

  async storefrontCatalogPage(query: Record<string, string | string[] | undefined>, loadSalesOverview: () => Promise<any>) {
    const list = (key: string, max = 80) => {
      const raw = query[key];
      const values = (Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(",") : [])
        .flatMap((value) => value.split(","))
        .map((value) => value.trim())
        .filter(Boolean);
      return [...new Set(values)].slice(0, max);
    };
    const categoryIds = list("categoryIds");
    const stoneSlugs = new Set(list("stoneSlugs").map((value) => value.toLocaleLowerCase("vi")));
    const sizes = new Set(list("sizes").map((value) => value.toLocaleLowerCase("vi")));
    const search = (typeof query.search === "string" ? query.search : "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLocaleLowerCase("vi").trim().slice(0, 100);
    const sort = typeof query.sort === "string" ? query.sort : "newest";
    const priceRange = typeof query.priceRange === "string" ? query.priceRange : "";
    const page = Math.max(1, Math.min(10_000, Math.floor(Number(query.page) || 1)));
    const pageSize = 40;
    const kind = ["JEWELRY", "GEMSTONE", "OTHER"].includes(String(query.kind)) ? String(query.kind) : "JEWELRY";
    const categories = await this.categories(true);
    const categoriesById = new Map(categories.map((category) => [category.id, category]));
    const descendants = (roots: string[]) => {
      const found = new Set(roots.filter((id) => categoriesById.has(id)));
      let changed = true;
      while (changed) {
        changed = false;
        for (const category of categories) {
          if (category.parentId && found.has(category.parentId) && !found.has(category.id)) {
            found.add(category.id);
            changed = true;
          }
        }
      }
      return found;
    };
    const categoryScope = descendants(categoryIds);
    const visibility = await this.storefrontProductVisibilityWhere();
    {
      const scopes = new Map(categories.filter(c => c.kind === kind && c.usage === "PRODUCT_CATEGORY" && c.level > 1)
        .map(c => [c.id, descendants([c.id])]));
      const result = await catalogPageQuery(this.prisma, {
        base: { kind: kind as any, status: "ACTIVE", AND: [visibility] },
        categories, scopes, categoryScope, hasCategory: categoryIds.length > 0,
        kind, stoneSlugs, sizes, priceRange, sort, page, pageSize, facetsOnly: query.facetsOnly === "true", search, visibility, loadSalesOverview,
        cacheFacts: (load) => this.cachedCatalogFacts(JSON.stringify([kind, categoryIds.length > 0, [...categoryScope].sort(), priceRange]), load),
      });
      const details = result.ids.length ? await this.prisma.product.findMany({
        where: { id: { in: result.ids }, status: "ACTIVE", AND: [visibility] }, select: selectStorefrontListing,
      }) : [];
      const byId = new Map(details.map(product => [product.id, product]));
      return { products: result.ids.length ? await this.mapStorefrontProductsWithOfflineReserve(result.ids.map(id => byId.get(id)).filter(Boolean)) : [],
        total: result.total, page, pageSize, facets: result.facets };
    }
  }

  async homeRail(query: Record<string, string | undefined>, now = new Date()) {
    if (query.kind !== "new" && query.kind !== "suggested") throw new BadRequestException("Loại danh sách không hợp lệ.");
    const kind: HomeRailKind = query.kind;
    const scope: HomeRailScope = query.scope === undefined || query.scope === "all" ? "all"
      : query.scope === "JEWELRY" || query.scope === "GEMSTONE" ? query.scope
      : (() => { throw new BadRequestException("Bộ lọc gợi ý không hợp lệ."); })();
    if (kind === "new" && scope !== "all") throw new BadRequestException("Bộ lọc không hợp lệ.");
    const page = Number(query.page || 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > 100000 || (page > 1 && !query.snapshot)) {
      throw new BadRequestException("Trang danh sách không hợp lệ.");
    }
    const visibility = await this.storefrontProductVisibilityWhere();
    const hydrate = async (ids: string[]) => {
      if (!ids.length) return [];
      const records = await this.prisma.product.findMany({
        where: { id: { in: ids }, status: "ACTIVE", AND: [visibility] }, select: selectStorefrontListing,
      });
      const mapped = await this.mapStorefrontProductsWithOfflineReserve(records);
      const byId = new Map(mapped.filter(canBuyHomeProduct).map(item => [item.id, item]));
      return ids.flatMap(id => byId.has(id) ? [byId.get(id)!] : []);
    };
    // Snapshot construction only needs availability fields. Full cards and
    // images are loaded for the requested page.
    const setting = await this.prisma.siteSetting.findUnique({ where: { key: "pos.offlineStockReserves" }, select: { value: true } });
    const reserves = ((setting?.value as any)?.reserves || {}) as Record<string, unknown>;
    const reserve = (sku: string | null) => Math.max(0, Math.floor(Number(sku ? reserves[sku] : 0) || 0));
    const eligible = async (ids: string[], desiredKind: HomeRailScope = scope) => {
      if (!ids.length) return [];
      const records = await this.prisma.product.findMany({
        where: { id: { in: ids }, status: "ACTIVE", ...(desiredKind === "all" ? {} : { kind: desiredKind }), AND: [visibility] },
        select: { id: true, sku: true, kind: true, isPremiumGemstone: true, stock: true, stockKg: true,
          variants: { select: { sku: true, stock: true } },
          sphereItems: { where: { status: "AVAILABLE" }, orderBy: { sortOrder: "asc" },
            select: { weightKg: true, price: true, imageUrls: true, status: true } },
          _count: { select: { sphereItems: true } } },
      });
      const allowed = new Set(records.filter(product => {
        const variants = product.variants.map(v => ({ ...v, stock: Math.max(0, Number(v.stock) - reserve(v.sku)) }));
        const held = variants.length ? 0 : Math.min(product.sphereItems.length, reserve(product.sku));
        const sphereItems = held ? product.sphereItems.slice(0, -held) : product.sphereItems;
        const heldKg = held ? product.sphereItems.slice(-held).reduce((sum, item) => sum + Number(item.weightKg), 0) : 0;
        return canBuyHomeProduct({ ...product, variants, sphereItems,
          stock: Math.max(0, Number(product.stock) - (variants.length ? 0 : held || reserve(product.sku))),
          stockKg: Math.max(0, Number(product.stockKg) - heldKg),
          _count: { sphereItems: Math.max(0, product._count.sphereItems - held) } });
      }).map(product => product.id));
      return ids.filter(id => allowed.has(id));
    };
    const snapshot = await this.homeRails.get(kind, vietnamDayKey(now), query.snapshot, async () => {
      const tagged = await this.prisma.product.findMany({
        where: { status: "ACTIVE", isNew: true, OR: [{ newUntil: null }, { newUntil: { gt: now } }], AND: [visibility] },
        select: { id: true }, orderBy: [{ firstPublishedAt: { sort: "desc", nulls: "last" } }, { id: "asc" }],
      });
      const newIds = tagged.map(item => item.id);
      if (kind === "new") {
        const ids: string[] = [];
        for (let i = 0; i < newIds.length; i += 64) ids.push(...await eligible(newIds.slice(i, i + 64)));
        return ids;
      }
      const pool = (poolKind: "JEWELRY" | "GEMSTONE", limit: number) => buildHomeSuggestions(new Set(newIds),
        async (offset, size) => (await readHomeRankBatch(this.prisma, now, HOME_FINAL_RETURN_STATUSES, size, offset, poolKind)).map(row => row.productId),
        async (offset, size) => (await readHomeSuggestionBatch(this.prisma, vietnamDayKey(now), newIds, size, offset, poolKind)).map(row => row.id),
        ids => eligible(ids, poolKind), limit);
      if (scope !== "all") return pool(scope, 100);
      const [jewelry, gemstones] = await Promise.all([pool("JEWELRY", HOME_SUGGESTED_LIMIT), pool("GEMSTONE", HOME_SUGGESTED_LIMIT)]);
      return mergeHomeSuggestionPools(jewelry, gemstones);
    }, scope);
    if (!snapshot) throw new GoneException("Danh sách đã hết hạn. Vui lòng tải lại trang.");
    const { ids, hasMore } = homeRailPage(snapshot.ids, page);
    return { snapshot: snapshot.id, page, pageSize: HOME_RAIL_PAGE_SIZE, total: snapshot.ids.length,
      hasMore, products: await hydrate(ids) };
  }

  async homeFavorites(now = new Date()) {
    const visibility = await this.storefrontProductVisibilityWhere();
    const hydrate = async (ids: string[]) => {
      const records = await this.prisma.product.findMany({
        where: { id: { in: ids }, status: "ACTIVE", AND: [visibility] },
        select: selectStorefrontListing,
      });
      return this.mapStorefrontProductsWithOfflineReserve(records);
    };
    const ranked = await collectHomeCards(
      async (offset, size) => (await readHomeRankBatch(this.prisma, now, HOME_FINAL_RETURN_STATUSES, size, offset)).map(row => row.productId),
      hydrate, canBuyHomeProduct,
    );
    if (ranked.length) return { mode: "ranked" as const, products: ranked };

    // Match the homepage's existing newOnly=true, limit=8 selection.
    const newest = await this.prisma.product.findMany({
      where: { status: "ACTIVE", isNew: true, AND: [visibility] },
      select: { id: true }, orderBy: [{ isNew: "desc" }, { createdAt: "desc" }, { id: "asc" }], take: 8,
    });
    const suggested = await collectHomeCards(
      async (offset, size) => (await readHomeSuggestionBatch(this.prisma, vietnamDayKey(now), newest.map(item => item.id), size, offset)).map(row => row.id),
      hydrate, canBuyHomeProduct,
    );
    if (suggested.length) return { mode: "suggested" as const, products: suggested };
    return { mode: "empty" as const, products: [] as [] };
  }

  async homeBestSellers(loadSalesOverview: () => Promise<{ products: Array<{ sku: string; sold: number }> }>) {
    const visibility = await this.storefrontProductVisibilityWhere();
    const { products: sales } = await loadSalesOverview();
    const sold = new Map(sales.filter((item) => item.sold > 0).map((item) => [item.sku, item.sold]));
    const [purchased, featured] = await Promise.all([
      sold.size ? this.prisma.product.findMany({
        where: { status: "ACTIVE", sku: { in: [...sold.keys()] }, AND: [visibility] },
        select: { id: true, sku: true }, orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      }) : Promise.resolve([] as Array<{ id: string; sku: string }>),
      this.prisma.product.findMany({
        where: { status: "ACTIVE", isFeatured: true, AND: [visibility] },
        select: { id: true }, orderBy: [{ isNew: "desc" }, { createdAt: "desc" }, { id: "asc" }], take: 8,
      }),
    ]);
    purchased.sort((a, b) => (sold.get(b.sku) || 0) - (sold.get(a.sku) || 0));
    const ids = [...new Set([...purchased.map((item) => item.id), ...featured.map((item) => item.id)])].slice(0, 8);
    if (!ids.length) return [];
    const details = await this.prisma.product.findMany({
      where: { id: { in: ids }, status: "ACTIVE", AND: [visibility] }, select: selectStorefrontListing,
    });
    const byId = new Map(details.map((item) => [item.id, item]));
    return this.mapStorefrontProductsWithOfflineReserve(ids.flatMap((id) => byId.has(id) ? [byId.get(id)!] : []));
  }

  async products(query: Record<string, string>) {
    // The endpoint is also reachable without the storefront UI. Keep the
    // database `contains` filters bounded even when a caller sends an
    // unusually large search term directly to the API.
    const search = typeof query.search === "string"
      ? query.search.normalize("NFKC").trim().slice(0, 120)
      : "";
    const where: Input = {};
    if (query.all !== "true") where.status = "ACTIVE";
    if (["JEWELRY", "GEMSTONE"].includes(query.kind)) where.kind = query.kind;
    if (query.categoryId) where.categoryId = query.categoryId;
    if (query.gemstoneTypeId) where.gemstoneTypeId = query.gemstoneTypeId;
    if (query.materialOptionId) where.materialOptionId = query.materialOptionId;
    if (query.new === "true") where.isNew = true;
    if (query.featured === "true") where.isFeatured = true;
    if (search) where.OR = [
      { name: { contains: search, mode: "insensitive" } },
      { sku: { contains: search, mode: "insensitive" } },
      { variants: { some: { sku: { contains: search, mode: "insensitive" } } } },
    ];
    if (query.all !== "true") where.AND = (where.AND || []).concat(await this.storefrontProductVisibilityWhere());
    const orderBy = [{ isNew: "desc" as const }, { createdAt: "desc" as const }, { id: "asc" as const }];
    const productLimit = query.all === "true" ? 5000 : 500;
    const take = Math.min(Math.max(Number(query.limit) || productLimit, 1), productLimit);
    const skip = Math.min(Math.max(Math.floor(Number(query.offset) || 0), 0), query.view === "sitemap" ? 2_000_000_000 : 1_000_000);
    if (query.view === "sitemap") {
      const loadSitemapEntries = () => this.prisma.product.findMany({ where, select: { slug: true, createdAt: true, updatedAt: true }, orderBy: [{ slug: "asc" }, { id: "asc" }], take, skip });
      if (query.all === "true" || search) return loadSitemapEntries();
      const cacheKey = JSON.stringify(Object.entries(query).sort(([left], [right]) => left.localeCompare(right)));
      return this.cachedPublicProductRead(cacheKey, loadSitemapEntries);
    }
    const load = () => query.view === "storefront-list"
      ? this.prisma.product.findMany({ where, select: selectStorefrontListing, orderBy, take, skip }).then((records) => this.mapStorefrontProductsWithOfflineReserve(records))
      : query.view === "admin-summary"
        ? this.prisma.product.findMany({ where, select: selectAdminProductSummary, orderBy, take, skip }).then((records) => records.map((record) => ({ ...record, adminSummary: true })))
        : query.view === "admin-list"
          ? this.prisma.product.findMany({ where, select: selectAdminProductList, orderBy, take, skip }).then(async (records) => {
              if (query.all !== "true" || !records.length) return records.map((record) => ({ ...record, adminSummary: true }));
              const ids = records.map((record) => record.id);
              const [images, prices, descriptions] = await Promise.all([
                this.prisma.product.findMany({ where: {
                  id: { in: ids }, images: { none: { url: { not: "" } } },
                  variants: { none: { imageUrls: { isEmpty: false } } },
                  sphereItems: { none: { imageUrls: { isEmpty: false } } },
                  mediaAssets: { none: { tag: "PRODUCT_IMAGE" } },
                }, select: { id: true } }),
                this.prisma.product.findMany({ where: {
                  id: { in: ids }, OR: [{ price: null }, { price: { lte: 0 } }],
                  variants: { none: { price: { gt: 0 } } }, sphereItems: { none: { price: { gt: 0 } } },
                }, select: { id: true } }),
                this.prisma.$queryRaw<Array<{ id: string }>>`
                  SELECT id FROM products
                  WHERE id::text IN (${Prisma.join(ids)})
                    AND btrim(regexp_replace(coalesce(description, ''), '<[^>]*>', '', 'g')) = ''
                    AND btrim(regexp_replace(coalesce(full_description, ''), '<[^>]*>', '', 'g')) = ''
                `,
              ]);
              const missingImages = new Set(images.map((item) => item.id));
              const missingPrices = new Set(prices.map((item) => item.id));
              const missingDescriptions = new Set(descriptions.map((item) => item.id));
              return records.map((record) => ({ ...record, adminSummary: true, contentQuality: {
                missingImage: missingImages.has(record.id), missingPrice: missingPrices.has(record.id),
                missingDescription: missingDescriptions.has(record.id),
              } }));
            })
        : this.prisma.product.findMany({ where, include: query.view === "storefront" ? includeStorefrontProduct : includeProduct, orderBy, take, skip }).then((records) => query.view === "storefront" ? this.mapStorefrontProductsWithOfflineReserve(records) : records);
    if (query.all === "true" || search || !["storefront", "storefront-list"].includes(query.view)) return load();
    const cacheKey = JSON.stringify(Object.entries(query).sort(([left], [right]) => left.localeCompare(right)));
    return this.cachedPublicProductRead(cacheKey, load);
  }

  async adminProduct(id: string) {
    const product = await this.prisma.product.findUnique({ where: { id }, include: includeProduct });
    if (!product) throw new NotFoundException("Không tìm thấy sản phẩm.");
    return product;
  }

  async product(slug: string) {
    const visibility = await this.storefrontProductVisibilityWhere();
    const record = await this.prisma.product.findFirst({ where: { slug, status: "ACTIVE", ...visibility }, include: includeStorefrontProductDetail });
    if (!record) throw new NotFoundException("Không tìm thấy sản phẩm.");
    return (await this.mapStorefrontProductsWithOfflineReserve([record]))[0];
  }

  async relatedProducts(slug: string, limitInput?: string) {
    const visibility = await this.storefrontProductVisibilityWhere();
    const source = await this.prisma.product.findFirst({
      where: { slug, status: "ACTIVE", ...visibility },
      select: { id: true, kind: true, categoryId: true, materialOptionId: true },
    });
    if (!source) throw new NotFoundException("Không tìm thấy sản phẩm.");
    const matching: Input[] = [];
    if (source.categoryId) matching.push({ categoryId: source.categoryId });
    if (source.materialOptionId) matching.push({ materialOptionId: source.materialOptionId });
    if (!matching.length) return [];
    const limit = Math.min(Math.max(Number(limitInput) || 6, 1), 12);
    const records = await this.prisma.product.findMany({
      where: { id: { not: source.id }, kind: source.kind, status: "ACTIVE", OR: matching, ...visibility },
      include: includeStorefrontProduct,
      orderBy: [{ isNew: "desc" }, { createdAt: "desc" }],
      take: limit,
    });
    return this.mapStorefrontProductsWithOfflineReserve(records);
  }

}
