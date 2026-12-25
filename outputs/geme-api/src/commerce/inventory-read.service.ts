import { BadRequestException, Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { usesPhysicalItemInventory } from "./physical-item-inventory.js";
import { findInventoryStockIssues } from "./stock-reconciliation.js";
import { chainDisplayName, groupChainDisplayProducts } from "./chain-inventory-display.js";
import type { Prisma } from "../generated/prisma/client.js";

@Injectable()
export class InventoryReadService {
  constructor(private readonly prisma: PrismaService) {}

  async inventory(ids?: string[]) {
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);
    const [products, soldItems, movements, reservations, sphereReservations] = await Promise.all([
      this.prisma.product.findMany({
        ...(ids ? { where: { id: { in: ids } } } : {}),
        select: {
          id: true,
          sku: true,
          name: true,
          status: true,
          stock: true,
          stockKg: true,
          stockCarat: true,
          gemstoneCutCode: true,
          gemstoneSize: true,
          gemstoneQuality: true,
          chainParentSku: true,
          chainSizeMm: true,
          chainQuality: true,
          chainBeadShape: true,
          minimumStock: true,
          price: true,
          kind: true,
          category: { select: { id: true, name: true, pricingMode: true } },
          gemstoneType: { select: { id: true, name: true } },
          materialOption: { select: { id: true, name: true, kind: true, scope: true } },
          sphereQuality: true,
          sphereStoneType: { select: { id: true, name: true, group: { select: { id: true, name: true } } } },
          sphereItems: { where: { status: { in: ["AVAILABLE", "RESERVED"] } }, orderBy: { sortOrder: "asc" }, select: { id: true, label: true, weightKg: true, price: true, status: true, sortOrder: true } },
          images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 1, select: { url: true, alt: true } },
          variants: { orderBy: { sortOrder: "asc" }, select: { id: true, sku: true, quality: true, shape: true, beadSize: true, carat: true, gemstoneQuality: true, price: true, stock: true, stockKg: true } },
        },
        orderBy: [{ updatedAt: "desc" }, { name: "asc" }, { id: "asc" }],
        ...(!ids ? { take: 5000 } : {}),
      }),
      this.prisma.orderItem.groupBy({
        by: ["productId"],
        where: { ...(ids ? { productId: { in: ids } } : {}), order: { placedAt: { gte: monthStart }, status: { not: "CANCELLED" } } },
        _sum: { quantity: true, quantityKg: true },
      }),
      this.inventoryMovements("8"),
      this.prisma.inventoryReservation.groupBy({
        by: ["productId", "variantId"],
        where: { ...(ids ? { productId: { in: ids } } : {}), status: "ACTIVE", product: { status: "ACTIVE" } },
        _sum: { quantity: true, quantityKg: true },
      }),
      this.prisma.inventoryReservation.findMany({
        where: { ...(ids ? { productId: { in: ids } } : {}), status: "ACTIVE", sphereItemId: { not: null }, product: { status: "ACTIVE" } },
        select: { productId: true, sphereItemId: true, quantity: true, quantityKg: true },
      }),
    ]);

    const soldByProduct = new Map<string, number>();
    const soldKgByProduct = new Map<string, number>();
    for (const item of soldItems) {
      if (!item.productId) continue;
      soldByProduct.set(item.productId, Number(item._sum.quantity) || 0);
      soldKgByProduct.set(item.productId, Number(item._sum.quantityKg) || 0);
    }

    const reservedByProduct = new Map<string, number>();
    const reservedKgByProduct = new Map<string, number>();
    const reservedByVariant = new Map<string, number>();
    const reservedKgByVariant = new Map<string, number>();
    for (const reservation of reservations) {
      const quantity = Number(reservation._sum.quantity) || 0;
      const quantityKg = Number(reservation._sum.quantityKg) || 0;
      reservedByProduct.set(reservation.productId, (reservedByProduct.get(reservation.productId) || 0) + quantity);
      reservedKgByProduct.set(reservation.productId, (reservedKgByProduct.get(reservation.productId) || 0) + quantityKg);
      if (reservation.variantId) {
        reservedByVariant.set(reservation.variantId, quantity);
        reservedKgByVariant.set(reservation.variantId, quantityKg);
      }
    }

    const sphereReservationsByProduct = new Map<string, typeof sphereReservations>();
    for (const reservation of sphereReservations) {
      const rows = sphereReservationsByProduct.get(reservation.productId) || [];
      rows.push(reservation);
      sphereReservationsByProduct.set(reservation.productId, rows);
    }

    const stockConsistencyIssues = findInventoryStockIssues(products.map((product) => ({
      ...product,
      activeSphereReservations: sphereReservationsByProduct.get(product.id) || [],
    })) as any);

    return {
      stockConsistency: {
        checkedProducts: products.length,
        issueCount: stockConsistencyIssues.length,
        issues: stockConsistencyIssues.slice(0, 100),
      },
      products: products.map((product) => ({
        ...product,
        stock: product.variants.length ? product.variants.reduce((sum, variant) => sum + variant.stock, 0) : product.stock,
        availableStock: product.variants.length ? product.variants.reduce((sum, variant) => sum + variant.stock, 0) : product.stock,
        reservedStock: reservedByProduct.get(product.id) || 0,
        onHandStock: (product.variants.length ? product.variants.reduce((sum, variant) => sum + variant.stock, 0) : product.stock) + (reservedByProduct.get(product.id) || 0),
        stockKg: Number(product.stockKg) || 0,
        stockCarat: product.stockCarat == null ? null : Number(product.stockCarat),
        availableStockKg: Number(product.stockKg) || 0,
        reservedStockKg: reservedKgByProduct.get(product.id) || 0,
        onHandStockKg: (Number(product.stockKg) || 0) + (reservedKgByProduct.get(product.id) || 0),
        sphereItems: product.sphereItems.filter((item) => item.status === "AVAILABLE").map((item) => ({ ...item, weightKg: Number(item.weightKg) || 0 })),
        variants: product.variants.map((variant) => ({
          ...variant,
          availableStock: variant.stock,
          reservedStock: reservedByVariant.get(variant.id) || 0,
          onHandStock: variant.stock + (reservedByVariant.get(variant.id) || 0),
          stockKg: Number(variant.stockKg) || 0,
          availableStockKg: Number(variant.stockKg) || 0,
          reservedStockKg: reservedKgByVariant.get(variant.id) || 0,
          onHandStockKg: (Number(variant.stockKg) || 0) + (reservedKgByVariant.get(variant.id) || 0),
        })),
        soldThisMonth: soldByProduct.get(product.id) || 0,
        soldThisMonthKg: soldKgByProduct.get(product.id) || 0,
      })),
      recentMovements: movements,
      warehouse: "Kho chính",
    };
  }

  async inventoryProductPage(query: Record<string, string | undefined>) {
    if (query.picker === "true") return this.inventoryPickerPage(query);
    const kind = String(query.kind || "");
    if (kind && !["JEWELRY", "GEMSTONE", "OTHER"].includes(kind)) throw new BadRequestException("Loại sản phẩm không hợp lệ.");
    const categoryId = String(query.categoryId || "");
    const stone = String(query.stone || "");
    const status = String(query.status || "");
    const term = String(query.search || "").trim().slice(0, 120);
    const kindWhere: Prisma.ProductWhereInput = kind ? { kind: kind as Prisma.ProductWhereInput["kind"] } : {};
    const categoryWhere: Prisma.ProductWhereInput = categoryId
      ? { categoryId: categoryId === "__uncategorized__" ? null : categoryId } : {};
    const where: Prisma.ProductWhereInput = { ...kindWhere, ...categoryWhere };
    if (term) where.OR = [
      { name: { contains: term, mode: "insensitive" } },
      { sku: { contains: term, mode: "insensitive" } },
      { category: { name: { contains: term, mode: "insensitive" } } },
      { variants: { some: { sku: { contains: term, mode: "insensitive" } } } },
    ];
    // Only lightweight fields are scanned for global counters and legacy chain grouping.
    // Images, individual physical items and reservation aggregates are loaded for selected IDs.
    const metadataSelect = {
      id: true, sku: true, name: true, kind: true, stock: true, stockKg: true, stockCarat: true,
      minimumStock: true, chainParentSku: true, sphereQuality: true,
      category: { select: { id: true, name: true } },
      gemstoneType: { select: { id: true, name: true } },
      materialOption: { select: { id: true, name: true, kind: true } },
      sphereStoneType: { select: { id: true, name: true, group: { select: { id: true, name: true } } } },
      variants: { select: { id: true, sku: true, stock: true } },
      _count: { select: { sphereItems: true } },
    } satisfies Prisma.ProductSelect;
    const [globalRows, kindRows, matchingRows] = await Promise.all([
      this.prisma.product.findMany({ select: metadataSelect }),
      this.prisma.product.findMany({ where: kindWhere, select: {
        category: { select: { id: true, name: true } },
        gemstoneType: { select: { name: true } }, materialOption: { select: { name: true, kind: true } },
        sphereStoneType: { select: { name: true } },
      } }),
      this.prisma.product.findMany({ where, select: { id: true }, orderBy: [{ updatedAt: "desc" }, { name: "asc" }, { id: "asc" }] }),
    ]);
    const byId = new Map(globalRows.map(row => [row.id, row]));
    const normalized = (row: typeof globalRows[number]) => ({
      ...row, stock: row.variants.length ? row.variants.reduce((sum, v) => sum + v.stock, 0) : row.stock,
    });
    const stoneName = (row: typeof globalRows[number]) => row.kind === "GEMSTONE"
      ? row.gemstoneType?.name || row.materialOption?.name || ""
      : row.sphereStoneType?.name || (row.materialOption?.kind === "STONE" ? row.materialOption.name : "");
    const statusOf = (row: ReturnType<typeof normalized>) => {
      if (row.stockCarat != null) return Number(row.stockCarat) > 0 ? "Còn hàng" : "Hết hàng";
      if (usesPhysicalItemInventory(row)) return row.stock <= 0 || Number(row.stockKg) <= 0 ? "Hết hàng" : "Còn hàng";
      return row.stock <= 0 ? "Hết hàng" : row.stock <= row.minimumStock ? "Sắp hết" : "Còn hàng";
    };
    const categoryOptions = [...new Map(kindRows.map(row => [row.category?.id || "__uncategorized__", row.category?.name || "Chưa có danh mục"])).entries()]
      .map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "vi"));
    const stoneOptions = [...new Set(globalRows.filter(row => (!kind || row.kind === kind)
      && (!categoryId || (row.category?.id || "__uncategorized__") === categoryId))
      .map(row => stoneName(row) || row.materialOption?.name || "").filter(Boolean))].sort((a, b) => a.localeCompare(b, "vi"));
    const matching = matchingRows.flatMap(({ id }) => {
      const row = byId.get(id);
      if (!row) return [];
      const item = normalized(row);
      return (!stone || (stoneName(row) || row.materialOption?.name || "__no_stone__") === stone)
        && (!status || statusOf(item) === status) ? [item] : [];
    });
    const page = Math.max(1, Math.min(10_000, Math.floor(Number(query.page) || 1)));
    const pageSize = 10;
    const all = query.all === "true";
    const groups = query.groupChains === "true"
      ? groupChainDisplayProducts(matching)
      : matching.map(row => ({ parentSku: null, products: [row] }));
    const pageGroups = all ? groups : groups.slice((page - 1) * pageSize, page * pageSize);
    const weightIds = matching.filter(row => usesPhysicalItemInventory(row)
      && (row.sphereStoneType || row.sphereQuality || row._count.sphereItems)).map(row => row.id);
    const ids = [...new Set([...pageGroups.flatMap(group => group.products.map(row => row.id)), ...weightIds])];
    const inventory = await this.inventory(ids);
    const hydrated = new Map(inventory.products.map(row => [row.id, row]));
    const hydratedGroups = pageGroups.map(group => ({
      parentSku: group.parentSku,
      products: group.products.flatMap(row => { const product = hydrated.get(row.id); return product ? [product] : []; }),
    })).filter(group => group.products.length);
    const global = globalRows.map(normalized);
    const summary = {
      total: global.length,
      available: global.filter(row => ["Còn hàng", "Sắp hết"].includes(statusOf(row))).length,
      low: global.filter(row => !usesPhysicalItemInventory(row) && row.stock > 0 && row.stock <= row.minimumStock).length,
      empty: global.filter(row => statusOf(row) === "Hết hàng").length,
    };
    return {
      products: hydratedGroups.map(group => group.products[0]),
      chainGroups: hydratedGroups.filter(group => group.parentSku).map(group => ({
        parentSku: group.parentSku!, name: chainDisplayName(group.products), products: group.products,
      })),
      total: groups.length, page, pageSize,
      weightProducts: weightIds.flatMap(id => { const row = hydrated.get(id); return row ? [row] : []; }),
      categoryOptions, stoneOptions, summary,
      stockConsistency: inventory.stockConsistency,
      recentMovements: inventory.recentMovements, warehouse: inventory.warehouse,
    };
  }

  private async inventoryPickerPage(query: Record<string, string | undefined>) {
    const kind = query.kind;
    if (kind !== "JEWELRY" && kind !== "GEMSTONE") throw new BadRequestException("Loại sản phẩm không hợp lệ.");
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    for (const id of [query.categoryId, query.gemstoneTypeId, query.materialOptionId]) {
      if (id && !uuid.test(id)) throw new BadRequestException("Mã danh mục không hợp lệ.");
    }
    if (kind === "JEWELRY" && !query.categoryId || kind === "GEMSTONE" && !query.gemstoneTypeId)
      throw new BadRequestException("Vui lòng chọn danh mục trước.");
    const scope: Prisma.ProductWhereInput = {
      kind, status: { not: "ACTIVE" },
      ...(kind === "JEWELRY" ? { categoryId: query.categoryId } : { gemstoneTypeId: query.gemstoneTypeId }),
      OR: [{ stock: { gt: 0 } }, { variants: { some: { stock: { gt: 0 } } } }],
    };
    const search = String(query.search || "").trim().slice(0, 120);
    const where: Prisma.ProductWhereInput = {
      AND: [scope, ...(query.materialOptionId ? [{ materialOptionId: query.materialOptionId }] : []),
        ...(search ? [{ OR: [{ sku: { contains: search, mode: "insensitive" as const } },
          { name: { contains: search, mode: "insensitive" as const } }] }] : [])],
    };
    const page = Math.max(1, Math.min(10000, Math.floor(Number(query.page) || 1)));
    const pageSize = 25;
    const [products, total, materialGroups] = await Promise.all([
      this.prisma.product.findMany({ where, skip: (page - 1) * pageSize, take: pageSize,
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        select: { id: true, sku: true, name: true, kind: true, status: true, stock: true, price: true,
          categoryId: true, gemstoneTypeId: true, materialOptionId: true, isNew: true,
          category: { select: { id: true, name: true, pricingMode: true } },
          gemstoneType: { select: { id: true, name: true } },
          materialOption: { select: { id: true, name: true } },
          variants: { select: { id: true, stock: true } } } }),
      this.prisma.product.count({ where }),
      this.prisma.product.groupBy({ by: ["materialOptionId"], where: {
        kind, ...(kind === "JEWELRY" ? { categoryId: query.categoryId } : { gemstoneTypeId: query.gemstoneTypeId }),
      } }),
    ]);
    return { products, total, page, pageSize, totalPages: Math.ceil(total / pageSize),
      materialIds: materialGroups.flatMap(row => row.materialOptionId ? [row.materialOptionId] : []) };
  }

  inventoryMovements(limitInput?: string) {
    const limit = Math.min(Math.max(Number(limitInput) || 20, 1), 100);
    return this.prisma.inventoryMovement.findMany({ orderBy: { createdAt: "desc" }, take: limit });
  }

  async sphereInventoryCatalog() {
    return this.prisma.sphereStoneGroup.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        stoneTypes: {
          where: { isActive: true },
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
          select: { id: true, name: true },
        },
      },
    });
  }

  async inventorySkuRules() {
    const setting = await this.prisma.siteSetting.findUnique({ where: { key: "inventory.skuRules" }, select: { value: true } });
    return { rules: Array.isArray(setting?.value) ? setting.value : [] };
  }
}
