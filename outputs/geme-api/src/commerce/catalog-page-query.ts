import { Prisma } from "../generated/prisma/client.js";
import type { PrismaService } from "../prisma/prisma.service.js";
import { catalogPriceRanges } from "./catalog-price-range.js";

type Category = { id: string; parentId: string | null; kind: string; status: string; usage: string; level: number; name: string; slug: string };
type Options = {
  base: Prisma.ProductWhereInput;
  categories: Category[];
  scopes: Map<string, Set<string>>;
  categoryScope: Set<string>;
  hasCategory: boolean;
  kind: string;
  stoneSlugs: Set<string>;
  sizes: Set<string>;
  priceRange: string;
  sort: string;
  page: number;
  pageSize: number;
  facetsOnly: boolean;
  search: string;
  visibility: Prisma.ProductWhereInput;
  loadSalesOverview: () => Promise<any>;
  cacheFacts: <T>(load: () => Promise<T>) => Promise<T>;
};

// Search and sales ranking retain their existing implementation until their
// normalization and ranking can be matched by database queries.
export async function catalogPageQuery(db: PrismaService, options: Options) {
  const { categories, scopes, categoryScope, hasCategory, kind, stoneSlugs, sizes, priceRange, sort, page, pageSize, facetsOnly, search } = options;
  let base = options.base;
  const priceRule = Object.hasOwn(catalogPriceRanges, priceRange) ? catalogPriceRanges[priceRange as keyof typeof catalogPriceRanges] : undefined;
  if (kind === "JEWELRY" && priceRule) {
    // Match the storefront's lowest positive variant price, falling back to the product price.
    const lower = priceRule.minInclusive ? Prisma.sql`effective_price >= ${priceRule.min}` : Prisma.sql`effective_price > ${priceRule.min}`;
    const upper = Number.isFinite(priceRule.max)
      ? priceRule.maxInclusive ? Prisma.sql`AND effective_price <= ${priceRule.max}` : Prisma.sql`AND effective_price < ${priceRule.max}`
      : Prisma.empty;
    const rows = await db.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT id FROM (
        SELECT p.id, COALESCE((SELECT MIN(v.price) FROM product_price_variants v
          WHERE v.product_id = p.id AND v.price > 0), p.price, 0) AS effective_price
        FROM products p WHERE p.kind = 'JEWELRY' AND p.status = 'ACTIVE' AND p.is_premium_gemstone = false
      ) priced WHERE ${lower} ${upper}
    `);
    base = { AND: [base, { id: { in: rows.map(row => row.id) } }] };
  } else if (priceRule) {
    base = { AND: [base, { isPremiumGemstone: false, price: {
      ...(priceRule.minInclusive ? { gte: priceRule.min } : { gt: priceRule.min }),
      ...(Number.isFinite(priceRule.max) ? priceRule.maxInclusive ? { lte: priceRule.max } : { lt: priceRule.max } : {}),
    } }] };
  }
  const categoryWhere: Prisma.ProductWhereInput = hasCategory ? { categoryId: { in: [...categoryScope] } } : {};
  // An unknown category leaves the original facet scope unfiltered.
  const facetWhere: Prisma.ProductWhereInput = { AND: [base, categoryScope.size ? categoryWhere : {}] };
  const { groups, materials, spheres, sizeGroups } = await options.cacheFacts(async () => {
    const groups = await db.product.groupBy({
      by: ["categoryId", "materialOptionId", "gemstoneTypeId", "sphereStoneTypeId"],
      where: base, _count: { _all: true },
    });
    const materialIds = [...new Set(groups.flatMap(g => g.materialOptionId ? [g.materialOptionId] : []))];
    const sphereIds = [...new Set(groups.flatMap(g => g.sphereStoneTypeId ? [g.sphereStoneTypeId] : []))];
    const [materials, spheres, sizeGroups] = await Promise.all([
      db.materialOption.findMany({ where: { id: { in: materialIds } }, select: { id: true, name: true, slug: true, kind: true } }),
      db.sphereStoneType.findMany({ where: { id: { in: sphereIds } }, select: { id: true, slug: true } }),
      hasCategory ? db.productPriceVariant.groupBy({
        by: ["productId", "beadSize"], where: { product: facetWhere }, _count: { _all: true },
      }) : Promise.resolve([]),
    ]);
    return { groups, materials, spheres, sizeGroups };
  });
  const materialById = new Map(materials.map(m => [m.id, m]));
  const sphereById = new Map(spheres.map(s => [s.id, s.slug]));
  const categoryById = new Map(categories.map(c => [c.id, c]));
  // Some gemstone products are assigned only to a cut category below the stone.
  const stoneCategory = (id: string | null) => {
    const visited = new Set<string>();
    let category = id ? categoryById.get(id) : undefined;
    while (category && !visited.has(category.id)) {
      visited.add(category.id);
      if (category.kind === "GEMSTONE" && category.level === 2 && category.status === "ACTIVE") return category;
      category = category.parentId ? categoryById.get(category.parentId) : undefined;
    }
    return undefined;
  };
  const categoryCounts = new Map<string, number>(), stoneCounts = new Map<string, number>();
  for (const g of groups) {
    for (const [id, scope] of scopes) if (g.categoryId && scope.has(g.categoryId)) {
      categoryCounts.set(id, (categoryCounts.get(id) || 0) + g._count._all);
    }
    if (categoryScope.size && (!g.categoryId || !categoryScope.has(g.categoryId))) continue;
    const slugs = new Set([
      g.materialOptionId ? materialById.get(g.materialOptionId)?.slug : undefined,
      g.gemstoneTypeId ? categoryById.get(g.gemstoneTypeId)?.slug : undefined,
      g.sphereStoneTypeId ? sphereById.get(g.sphereStoneTypeId) : undefined,
      kind === "GEMSTONE" ? stoneCategory(g.categoryId)?.slug : undefined,
    ].filter((s): s is string => Boolean(s)));
    for (const slug of slugs) stoneCounts.set(slug, (stoneCounts.get(slug) || 0) + g._count._all);
  }
  const sizeCounts = new Map<string, number>();
  const seenSizes = new Set<string>();
  for (const g of sizeGroups) {
    const size = (g.beadSize || "").trim();
    const key = JSON.stringify([g.productId, size]);
    if (size && !seenSizes.has(key)) {
      seenSizes.add(key); sizeCounts.set(size, (sizeCounts.get(size) || 0) + 1);
    }
  }
  const facets = {
    categories: categories.filter(c => c.kind === kind && c.status === "ACTIVE" && c.usage === "PRODUCT_CATEGORY" && c.level > 1)
      .map(c => ({ id: c.id, count: categoryCounts.get(c.id) || 0 })).filter(c => c.count > 0),
    stones: [...stoneCounts].map(([slug, count]) => ({ slug, count })),
    sizes: [...sizeCounts].map(([size, count]) => ({ size, count })).sort((a, b) => a.size.localeCompare(b.size, "vi", { numeric: true })),
  };
  if (facetsOnly) return { facets, total: 0, ids: [] as string[] };
  const conditions: Prisma.ProductWhereInput[] = [base, categoryWhere];
  if (search) {
    // Normalize in PostgreSQL, including variant SKUs. All values are parameters.
    const marks = "[\u0300-\u036f]";
    const matches = await db.$queryRaw<{ id: string }[]>`
      SELECT p.id FROM products p
      WHERE p.kind = CAST(${kind} AS product_kind) AND p.status = 'ACTIVE'
        AND strpos(lower(translate(regexp_replace(normalize(
          concat_ws(' ', p.name, p.sku, coalesce((
            SELECT string_agg(v.sku, ' ' ORDER BY v.sort_order, v.id)
            FROM product_price_variants v WHERE v.product_id = p.id
          ), '')), NFD), ${marks}, '', 'g'), 'đĐ', 'dd')), ${search}) > 0
    `;
    conditions.push({ id: { in: matches.map(row => row.id) } });
  }
  if (stoneSlugs.size) {
    const slugs = [...stoneSlugs];
    const normalized = new Set(slugs.map(slug => slug.toLowerCase()));
    const stoneCategoryIds = kind === "GEMSTONE" ? categories.filter(c => normalized.has(stoneCategory(c.id)?.slug.toLowerCase() || "")).map(c => c.id) : [];
    conditions.push({ OR: [
      { materialOption: { is: { slug: { in: slugs, mode: "insensitive" } } } },
      { gemstoneType: { is: { slug: { in: slugs, mode: "insensitive" } } } },
      { sphereStoneType: { is: { slug: { in: slugs, mode: "insensitive" } } } },
      ...(stoneCategoryIds.length ? [{ categoryId: { in: stoneCategoryIds } }] : []),
    ] });
  }
  if (sizes.size) conditions.push({ variants: { some: { beadSize: { in: [...sizes], mode: "insensitive" } } } });
  const where: Prisma.ProductWhereInput = { AND: conditions };
  const total = await db.product.count({ where });
  const offset = (page - 1) * pageSize;
  if (offset >= total) return { facets, total, ids: [] as string[] };
  if (sort === "best-selling") {
    const { products: sales } = await options.loadSalesOverview();
    const sold = new Map<string, number>(sales.map((s: any) => [String(s.sku), Number(s.sold) || 0]));
    const nonzero = [...sold].filter(([, count]) => count !== 0).map(([sku]) => sku);
    const [matching, featured] = await Promise.all([
      db.product.findMany({ where: { AND: [where, { sku: { in: nonzero } }] }, select: { sku: true } }),
      db.product.findMany({ where: { status: "ACTIVE", isFeatured: true, AND: [options.visibility] },
        select: { id: true }, orderBy: [{ isNew: "desc" }, { createdAt: "desc" }, { id: "asc" }], take: 8 }),
    ]);
    const scores = new Map<number, string[]>();
    for (const row of matching) {
      const score = sold.get(row.sku) || 0;
      if (!score) continue;
      scores.set(score, [...(scores.get(score) || []), row.sku]);
    }
    const positive = [...scores].filter(([score]) => score > 0).sort((a, b) => b[0] - a[0]);
    const negative = [...scores].filter(([score]) => score < 0).sort((a, b) => b[0] - a[0]);
    const positiveSkus = positive.flatMap(([, skus]) => skus);
    const featuredIds = featured.map(row => row.id);
    const buckets: Prisma.ProductWhereInput[] = [
      ...positive.map(([, skus]) => ({ sku: { in: skus } })),
      { id: { in: featuredIds }, sku: { notIn: positiveSkus } },
      { id: { notIn: featuredIds }, sku: { notIn: nonzero } },
      ...negative.map(([, skus]) => ({ sku: { in: skus }, id: { notIn: featuredIds } })),
    ];
    const ids: string[] = [];
    let remaining = offset;
    for (const bucket of buckets) {
      const bucketWhere: Prisma.ProductWhereInput = { AND: [where, bucket] };
      const count = await db.product.count({ where: bucketWhere });
      if (remaining >= count) { remaining -= count; continue; }
      const rows = await db.product.findMany({ where: bucketWhere, select: { id: true },
        orderBy: [{ isNew: "desc" }, { createdAt: "desc" }, { id: "asc" }], skip: remaining, take: pageSize - ids.length });
      ids.push(...rows.map(row => row.id)); remaining = 0;
      if (ids.length === pageSize) break;
    }
    return { facets, total, ids };
  }
  if (sort === "price-asc" || sort === "price-desc") {
    // Null prices compare as zero in the original in-memory ordering.
    const ranges: Prisma.ProductWhereInput[] = [
      { price: { lt: 0 } }, { OR: [{ price: null }, { price: 0 }] }, { price: { gt: 0 } },
    ];
    if (sort === "price-desc") ranges.reverse();
    const ids: string[] = [];
    let remaining = offset;
    for (const premium of [false, true]) for (const range of ranges) {
      const bucket: Prisma.ProductWhereInput = { AND: [where, { isPremiumGemstone: premium }, range] };
      const count = await db.product.count({ where: bucket });
      if (remaining >= count) { remaining -= count; continue; }
      // SQL orders null separately; zero/null share the original stable order.
      const rows = await db.product.findMany({ where: bucket, select: { id: true },
        orderBy: range.OR ? [{ isNew: "desc" }, { createdAt: "desc" }, { id: "asc" }]
          : [{ price: sort === "price-asc" ? "asc" : "desc" }, { isNew: "desc" }, { createdAt: "desc" }, { id: "asc" }],
        skip: remaining, take: pageSize - ids.length });
      ids.push(...rows.map(r => r.id));
      remaining = 0;
      if (ids.length === pageSize) return { facets, total, ids };
    }
    return { facets, total, ids };
  }
  const ranks = await db.product.groupBy({ by: ["isNew", "materialOptionId", "gemstoneTypeId"], where, _count: { _all: true } });
  const nameOf = (r: typeof ranks[number]) => {
    const material = r.materialOptionId ? materialById.get(r.materialOptionId) : undefined;
    return (material?.kind === "STONE" ? material.name : r.gemstoneTypeId ? categoryById.get(r.gemstoneTypeId)?.name || "" : "").trim();
  };
  const compare = (a: string, b: string) => !a && b ? 1 : a && !b ? -1 : a.localeCompare(b, "vi", { sensitivity: "base", numeric: true });
  ranks.sort((a, b) => Number(b.isNew) - Number(a.isNew) || compare(nameOf(a), nameOf(b)));
  const buckets: { name: string; isNew: boolean; count: number; where: Prisma.ProductWhereInput[] }[] = [];
  for (const rank of ranks) {
    const name = nameOf(rank), last = buckets.at(-1);
    const condition = { materialOptionId: rank.materialOptionId, gemstoneTypeId: rank.gemstoneTypeId };
    if (last && last.isNew === rank.isNew && compare(last.name, name) === 0) {
      last.count += rank._count._all; last.where.push(condition);
    } else buckets.push({ name, isNew: rank.isNew, count: rank._count._all, where: [condition] });
  }
  const ids: string[] = [];
  let remaining = offset;
  for (const bucket of buckets) {
    if (remaining >= bucket.count) { remaining -= bucket.count; continue; }
    const rows = await db.product.findMany({ where: { AND: [where, { isNew: bucket.isNew, OR: bucket.where }] },
      select: { id: true }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], skip: remaining, take: pageSize - ids.length });
    ids.push(...rows.map(r => r.id)); remaining = 0;
    if (ids.length === pageSize) break;
  }
  return { facets, total, ids };
}
