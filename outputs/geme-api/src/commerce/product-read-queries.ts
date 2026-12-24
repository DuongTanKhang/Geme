import type { Prisma } from "../generated/prisma/client.js";
import { isNewLabelActive } from "./new-arrivals.rules.js";

export const includeProduct = { category: true, gemstoneType: true, materialOption: true, sphereStoneType: { select: { id: true, name: true, group: { select: { id: true, name: true } } } }, jewelryStoneGroup: true, images: { orderBy: { sortOrder: "asc" as const } }, variants: { orderBy: { sortOrder: "asc" as const } }, sphereItems: { orderBy: { sortOrder: "asc" as const }, select: { id: true, label: true, weightKg: true, price: true, imageUrls: true, status: true, sortOrder: true } } } satisfies Prisma.ProductInclude;
export const selectAdminProductSummary = {
  id: true, sku: true, name: true, kind: true, categoryId: true, gemstoneTypeId: true, materialOptionId: true, metalMaterial: true, stoneShape: true,
  jewelryStoneGroupId: true, status: true, isNew: true, newUntil: true, firstPublishedAt: true, publicationHistoryKnown: true, isPremiumGemstone: true, price: true, originalPrice: true, stock: true, stockKg: true,
  pos365PriceSyncStatus: true, pos365PriceSyncError: true, pos365PriceSyncedAt: true,
  sphereQuality: true,
  sphereItems: { orderBy: { sortOrder: "asc" as const }, select: { id: true, label: true, weightKg: true, price: true, imageUrls: true, status: true, sortOrder: true } },
  sphereStoneType: { select: { id: true, name: true, group: { select: { id: true, name: true } } } },
  category: { select: { id: true, name: true, kind: true, level: true, parentId: true, pricingMode: true } },
  gemstoneType: { select: { id: true, name: true } },
  materialOption: { select: { id: true, name: true } },
  images: { orderBy: [{ isPrimary: "desc" as const }, { sortOrder: "asc" as const }], take: 1, select: { url: true, alt: true } },
  variants: { orderBy: { sortOrder: "asc" as const }, select: { id: true, sku: true, quality: true, shape: true, beadSize: true, carat: true, gemstoneQuality: true, price: true, originalPrice: true, stock: true, sortOrder: true } },
} satisfies Prisma.ProductSelect;
// Product list rows do not need the full variant graph; product details are
// loaded on demand, while price/order workflows keep using admin-summary.
const { variants: _adminSummaryVariants, sphereItems: adminSummarySphereItems, ...adminProductListBase } = selectAdminProductSummary;
// Keep physical-item rows in the admin product list. Price profiles and
// inventory need per-piece price, kg, status, and media even when the full
// variant graph is intentionally omitted from the list endpoint.
export const selectAdminProductList = { ...adminProductListBase, sphereItems: adminSummarySphereItems };
export const includeStorefrontProduct = {
  category: { select: { id: true, name: true, slug: true, kind: true, usage: true, level: true, parentId: true, status: true, sortOrder: true, pricingMode: true } },
  gemstoneType: { select: { id: true, name: true, slug: true } },
  materialOption: { select: { id: true, name: true, slug: true, scope: true, kind: true, active: true } },
  images: { orderBy: { sortOrder: "asc" as const }, take: 2, select: { url: true, alt: true, sortOrder: true, isPrimary: true } },
  variants: { orderBy: { sortOrder: "asc" as const }, select: { id: true, sku: true, quality: true, shape: true, beadSize: true, carat: true, gemstoneQuality: true, price: true, originalPrice: true, stock: true, imageUrls: true, videoUrl: true, sortOrder: true } },
  sphereItems: { where: { status: "AVAILABLE" }, orderBy: { sortOrder: "asc" as const }, select: { id: true, label: true, weightKg: true, price: true, imageUrls: true, status: true, sortOrder: true } },
  _count: { select: { sphereItems: true } },
} satisfies Prisma.ProductInclude;
export const selectStorefrontListing = {
  id: true,
  sku: true,
  name: true,
  slug: true,
  kind: true,
  categoryId: true,
  gemstoneTypeId: true,
  materialOptionId: true,
  metalMaterial: true,
  stoneShape: true,
  jewelryStoneGroupId: true,
  status: true,
  seoTitle: true,
  seoDescription: true,
  isNew: true,
  newUntil: true,
  firstPublishedAt: true,
  isFeatured: true,
  isPremiumGemstone: true,
  price: true,
  originalPrice: true,
  weightGrams: true,
  lengthCm: true,
  widthCm: true,
  heightCm: true,
  coverVideoUrl: true,
  stock: true,
  stockKg: true,
  sphereQuality: true,
  sphereStoneType: { select: { id: true, name: true, slug: true, group: { select: { id: true, name: true, slug: true } } } },
  createdAt: true,
  updatedAt: true,
  category: { select: { id: true, name: true, slug: true, kind: true, usage: true, level: true, parentId: true, status: true, sortOrder: true, pricingMode: true } },
  gemstoneType: { select: { id: true, name: true, slug: true } },
  materialOption: { select: { id: true, name: true, slug: true, scope: true, kind: true, active: true, sortOrder: true } },
  jewelryStoneGroup: { select: { id: true, name: true, slug: true, active: true, sortOrder: true, pinnedOrder: true } },
  images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 2, select: { url: true, alt: true, sortOrder: true, isPrimary: true } },
  variants: { select: { sku: true, quality: true, shape: true, beadSize: true, carat: true, gemstoneQuality: true, price: true, stock: true } },
  sphereItems: { where: { status: "AVAILABLE" }, orderBy: { sortOrder: "asc" }, select: { id: true, label: true, weightKg: true, price: true, imageUrls: true, status: true, sortOrder: true } },
  _count: { select: { sphereItems: true } },
} satisfies Prisma.ProductSelect;
export const includeStorefrontProductDetail = {
  category: { select: { id: true, name: true, slug: true, kind: true, usage: true, level: true, parentId: true, status: true, sortOrder: true, pricingMode: true } },
  gemstoneType: { select: { id: true, name: true, slug: true } },
  materialOption: { select: { id: true, name: true, slug: true, scope: true, kind: true, active: true } },
  images: { orderBy: { sortOrder: "asc" as const }, select: { url: true, alt: true, sortOrder: true, isPrimary: true } },
  variants: { orderBy: { sortOrder: "asc" as const }, select: { id: true, sku: true, quality: true, shape: true, beadSize: true, carat: true, gemstoneQuality: true, price: true, originalPrice: true, stock: true, imageUrls: true, videoUrl: true, sortOrder: true } },
  sphereItems: { where: { status: "AVAILABLE" }, orderBy: { sortOrder: "asc" as const }, select: { id: true, label: true, weightKg: true, price: true, imageUrls: true, status: true, sortOrder: true } },
  _count: { select: { sphereItems: true } },
  reviews: { where: { status: "APPROVED" as const }, orderBy: { createdAt: "desc" as const }, take: 30, select: { rating: true, title: true, content: true, createdAt: true, orderItemId: true } },
} satisfies Prisma.ProductInclude;
export const withoutPublicPriceForPremiumGemstone = (product: any) => product?.kind === "GEMSTONE" && product?.isPremiumGemstone
  ? {
      ...product,
      price: 0,
      originalPrice: null,
      variants: Array.isArray(product.variants) ? product.variants.map((variant: any) => ({ ...variant, price: 0, originalPrice: null })) : product.variants,
    }
  : product;
export const mapStorefrontProducts = (products: any[]) => {
  const now = new Date();
  return products.map((product) => withoutPublicPriceForPremiumGemstone({
    ...product,
    newLabelActive: isNewLabelActive(product.isNew, product.newUntil, now),
  }));
};
