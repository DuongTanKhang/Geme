import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { usesPhysicalItemInventory } from "./physical-item-inventory.js";
import { findInventoryStockIssues } from "./stock-reconciliation.js";
import { chainDisplayName, groupChainDisplayProducts } from "./chain-inventory-display.js";

@Injectable()
export class InventoryReadService {
  constructor(private readonly prisma: PrismaService) {}

  async inventory() {
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);
    const [products, soldItems, movements, reservations, sphereReservations] = await Promise.all([
      this.prisma.product.findMany({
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
        orderBy: [{ updatedAt: "desc" }, { name: "asc" }],
        take: 5000,
      }),
      this.prisma.orderItem.groupBy({
        by: ["productId"],
        where: { order: { placedAt: { gte: monthStart }, status: { not: "CANCELLED" } } },
        _sum: { quantity: true, quantityKg: true },
      }),
      this.inventoryMovements("8"),
      this.prisma.inventoryReservation.groupBy({
        by: ["productId", "variantId"],
        where: { status: "ACTIVE", product: { status: "ACTIVE" } },
        _sum: { quantity: true, quantityKg: true },
      }),
      this.prisma.inventoryReservation.findMany({
        where: { status: "ACTIVE", sphereItemId: { not: null }, product: { status: "ACTIVE" } },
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
    const inventory = await this.inventory();
    const products = inventory.products as any[];
    const kind = String(query.kind || "");
    const categoryId = String(query.categoryId || "");
    const stone = String(query.stone || "");
    const status = String(query.status || "");
    const term = String(query.search || "").trim().toLocaleLowerCase("vi").slice(0, 120);
    const stoneName = (product: any) => product.kind === "GEMSTONE"
      ? product.gemstoneType?.name || product.materialOption?.name || ""
      : product.sphereStoneType?.name || (product.materialOption?.kind === "STONE" ? product.materialOption.name : "");
    const statusOf = (product: any) => {
      if (product.stockCarat != null) return Number(product.stockCarat) > 0 ? "Còn hàng" : "Hết hàng";
      if (usesPhysicalItemInventory(product)) return Number(product.stock) <= 0 || Number(product.stockKg) <= 0 ? "Hết hàng" : "Còn hàng";
      if (Number(product.stock) <= 0) return "Hết hàng";
      return Number(product.stock) <= Number(product.minimumStock) ? "Sắp hết" : "Còn hàng";
    };
    const kindRows = products.filter((product) => !kind || product.kind === kind);
    const categoryOptions = [...new Map(kindRows.map((product) => [product.category?.id || "__uncategorized__", product.category?.name || "Chưa có danh mục"])).entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, "vi"));
    const categoryRows = kindRows.filter((product) => !categoryId || (product.category?.id || "__uncategorized__") === categoryId);
    const stoneOptions = [...new Set(categoryRows.map((product) => stoneName(product) || product.materialOption?.name || "").filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, "vi"));
    const matching = categoryRows.filter((product) => {
      const searchable = `${product.name} ${product.sku} ${product.category?.name || ""} ${product.variants.map((variant: any) => variant.sku || "").join(" ")}`.toLocaleLowerCase("vi");
      return (!term || searchable.includes(term))
        && (!stone || (stoneName(product) || product.materialOption?.name || "__no_stone__") === stone)
        && (!status || statusOf(product) === status);
    });
    const page = Math.max(1, Math.min(10_000, Math.floor(Number(query.page) || 1)));
    const pageSize = 10;
    const all = query.all === "true";
    const displayGroups = query.groupChains === "true" ? groupChainDisplayProducts(matching) : null;
    const pageGroups = displayGroups && !all ? displayGroups.slice((page - 1) * pageSize, page * pageSize) : displayGroups;
    const weightProducts = matching.filter((product) => usesPhysicalItemInventory(product) && (product.sphereStoneType || product.sphereQuality || product.sphereItems?.length));
    const summary = {
      total: products.length,
      available: products.filter((product) => ["Còn hàng", "Sắp hết"].includes(statusOf(product))).length,
      low: products.filter((product) => !usesPhysicalItemInventory(product) && product.stock > 0 && product.stock <= product.minimumStock).length,
      empty: products.filter((product) => statusOf(product) === "Hết hàng").length,
    };
    return {
      products: pageGroups ? pageGroups.map((group) => group.products[0]) : all ? matching : matching.slice((page - 1) * pageSize, page * pageSize),
      chainGroups: pageGroups?.filter((group) => group.parentSku).map((group) => ({ parentSku: group.parentSku, name: chainDisplayName(group.products), products: group.products })) || [],
      total: displayGroups?.length ?? matching.length,
      page,
      pageSize,
      weightProducts,
      categoryOptions,
      stoneOptions,
      summary,
      stockConsistency: inventory.stockConsistency,
      recentMovements: inventory.recentMovements,
      warehouse: inventory.warehouse,
    };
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
