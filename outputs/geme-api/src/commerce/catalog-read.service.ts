import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { Prisma } from "../generated/prisma/client.js";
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
  private categoryCache: { expiresAt: number; records: any[] } | null = null;
  private categoryLoad: Promise<any[]> | null = null;
  private categoryCacheVersion = 0;
  private readonly productReadCache = new Map<string, { expiresAt: number; records: any[] }>();
  private readonly productReadLoads = new Map<string, Promise<any[]>>();
  private productReadGeneration = 0;

  constructor(private readonly prisma: PrismaService) {}

  invalidateProductCache() {
    this.productReadGeneration += 1;
    this.productReadCache.clear();
    this.productReadLoads.clear();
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
    const invalidCategoryScope = categoryIds.length > 0 && categoryScope.size === 0;
    const visibility = await this.storefrontProductVisibilityWhere();
    const rows = await this.cachedPublicProductRead(`storefront-catalog-page:${kind}`, () => this.prisma.product.findMany({
      where: { kind: kind as any, status: "ACTIVE", AND: [visibility] },
      select: {
        id: true, sku: true, name: true, kind: true, categoryId: true,
        isNew: true, isFeatured: true, isPremiumGemstone: true, price: true, createdAt: true,
        gemstoneType: { select: { name: true, slug: true } },
        materialOption: { select: { name: true, slug: true, kind: true } },
        sphereStoneType: { select: { slug: true } },
        variants: { select: { sku: true, beadSize: true } },
      },
      orderBy: [{ isNew: "desc" }, { createdAt: "desc" }, { id: "asc" }],
      take: 20_001,
    }));
    if (rows.length > 20_000) throw new BadRequestException("Danh mục sản phẩm vượt giới hạn đọc an toàn; hãy chia theo danh mục rồi thử lại.");

    const stonesOf = (product: typeof rows[number]) => [...new Set([product.materialOption?.slug, product.gemstoneType?.slug, product.sphereStoneType?.slug].filter((value): value is string => Boolean(value)))];
    const categoryMatches = (product: typeof rows[number], scope: Set<string>) => !scope.size || Boolean(product.categoryId && scope.has(product.categoryId));
    const categoryOptions = categories
      .filter((category) => category.kind === kind && category.status === "ACTIVE" && category.usage === "PRODUCT_CATEGORY" && category.level > 1)
      .map((category) => {
        const scope = descendants([category.id]);
        return { id: category.id, count: rows.filter((product) => categoryMatches(product, scope)).length };
      })
      .filter((facet) => facet.count > 0);
    const facetRows = rows.filter((product) => categoryMatches(product, categoryScope));
    const stoneCounts = new Map<string, number>();
    const sizeCounts = new Map<string, number>();
    for (const product of facetRows) {
      for (const slug of stonesOf(product)) stoneCounts.set(slug, (stoneCounts.get(slug) || 0) + 1);
      if (categoryIds.length > 0) {
        for (const size of new Set<string>(product.variants.map((variant) => String(variant.beadSize || "").trim()).filter((size) => size.length > 0))) {
          sizeCounts.set(size, (sizeCounts.get(size) || 0) + 1);
        }
      }
    }
    const facets = {
      categories: categoryOptions,
      stones: [...stoneCounts].map(([slug, count]) => ({ slug, count })),
      sizes: [...sizeCounts].map(([size, count]) => ({ size, count })).sort((a, b) => a.size.localeCompare(b.size, "vi", { numeric: true })),
    };
    if (query.facetsOnly === "true") return { products: [], total: 0, page, pageSize, facets };

    const normalize = (value: unknown) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLocaleLowerCase("vi");
    const matchesPrice = (price: number, premium: boolean) => !priceRange || (!premium && (priceRange === "under2" ? price < 2_000_000 : priceRange === "2to5" ? price >= 2_000_000 && price <= 5_000_000 : priceRange === "5to10" ? price > 5_000_000 && price <= 10_000_000 : price > 10_000_000));
    const matchesSearch = (product: typeof rows[number]) => !search || normalize(`${product.name} ${product.sku} ${product.variants.map((variant) => variant.sku || "").join(" ")}`).includes(search);
    const filtered = rows.filter((product) => {
      const matchesCategory = !categoryIds.length || (!invalidCategoryScope && Boolean(product.categoryId && categoryScope.has(product.categoryId)));
      const matchesStone = !stoneSlugs.size || stonesOf(product).some((slug) => stoneSlugs.has(slug.toLocaleLowerCase("vi")));
      const matchesSize = !sizes.size || product.variants.some((variant) => sizes.has(String(variant.beadSize || "").toLocaleLowerCase("vi")));
      return matchesCategory && matchesStone && matchesSize && matchesPrice(Number(product.price) || 0, product.isPremiumGemstone) && matchesSearch(product);
    });
    if (sort === "price-asc" || sort === "price-desc") {
      filtered.sort((a, b) => Number(a.isPremiumGemstone) - Number(b.isPremiumGemstone) || (sort === "price-asc" ? Number(a.price) - Number(b.price) : Number(b.price) - Number(a.price)));
    } else if (sort === "best-selling") {
      const { products: sales } = await loadSalesOverview();
      const soldBySku = new Map<string, number>(sales.map((item: any) => [String(item.sku), Number(item.sold) || 0]));
      const ranked = [...filtered].sort((a, b) => (soldBySku.get(b.sku) || 0) - (soldBySku.get(a.sku) || 0));
      const featured = await this.prisma.product.findMany({
        where: { status: "ACTIVE", isFeatured: true, AND: [visibility] },
        select: { id: true },
        orderBy: [{ isNew: "desc" }, { createdAt: "desc" }, { id: "asc" }],
        take: 8,
      });
      const featuredIds = new Set(featured.map((product) => product.id));
      const order = new Map<string, typeof filtered[number]>();
      for (const product of [...ranked.filter((item) => (soldBySku.get(item.sku) || 0) > 0), ...filtered.filter((item) => featuredIds.has(item.id)), ...ranked]) order.set(product.id, product);
      filtered.splice(0, filtered.length, ...order.values());
    } else {
      filtered.sort((a, b) => {
        const fresh = Number(b.isNew) - Number(a.isNew);
        if (fresh) return fresh;
        const stoneA = (a.materialOption?.kind === "STONE" ? a.materialOption.name : a.gemstoneType?.name || "").trim();
        const stoneB = (b.materialOption?.kind === "STONE" ? b.materialOption.name : b.gemstoneType?.name || "").trim();
        if (!stoneA && stoneB) return 1;
        if (stoneA && !stoneB) return -1;
        return stoneA.localeCompare(stoneB, "vi", { sensitivity: "base", numeric: true })
          || b.createdAt.getTime() - a.createdAt.getTime()
          || a.id.localeCompare(b.id);
      });
    }
    const total = filtered.length;
    const pageRows = filtered.slice((page - 1) * pageSize, page * pageSize);
    const pageIds = pageRows.map((product) => product.id);
    const detailed = pageIds.length ? await this.prisma.product.findMany({ where: { id: { in: pageIds }, status: "ACTIVE", AND: [visibility] }, select: selectStorefrontListing }) : [];
    const detailedById = new Map(detailed.map((product) => [product.id, product]));
    const orderedDetails = pageIds.map((id) => detailedById.get(id)).filter(Boolean);
    return { products: await this.mapStorefrontProductsWithOfflineReserve(orderedDetails), total, page, pageSize, facets };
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
    const skip = Math.min(Math.max(Math.floor(Number(query.offset) || 0), 0), 1_000_000);
    if (query.view === "sitemap") {
      const loadSitemapEntries = () => this.prisma.product.findMany({ where, select: { slug: true, createdAt: true, updatedAt: true }, orderBy, take, skip });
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
