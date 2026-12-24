import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service.js";
import { Pos365Service } from "../pos365/pos365.service.js";
import { sanitizeBlogHtml } from "./blog-html.js";
import { assertBangleQualityImages, normalizeBangleQuality, synchronizeBangleVariantMedia } from "./bangle-variant-media.js";
import { weightedProductPublicationIssue } from "./stock-reconciliation.js";
import { CatalogReadService } from "./catalog-read.service.js";
import { includeProduct } from "./product-read-queries.js";
import { bangleVariantIssue, enumValue, gemstoneSkuSuffix, isCaratPricing, isWeightBasedProduct, slugify, variantOptionKey } from "./commerce-helpers.js";
import { usesPhysicalItemInventory } from "./physical-item-inventory.js";
import { jewelryCategoryForSku } from "./jewelry-category-sku.js";
import { normalizeProductMetadata } from "./product-metadata.js";

type Input = Record<string, any>;
type ProductCatalogWriteHooks = {
  assertCategoryAllowsMaterial(client: any, categoryId: string, materialOptionId: string, enforceCategoryApplicability?: boolean): Promise<void>;
  persistDataImageReference(value: string, filename: string, alt?: string | null): Promise<string>;
  publishCatalogChange(entity: string, action: string, id?: string): void;
  queueProductStockSync(client: any, productIds: Iterable<string>): Promise<void>;
};

export class ProductCatalogWriteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pos365: Pos365Service,
    private readonly catalogReads: CatalogReadService,
    private readonly hooks: ProductCatalogWriteHooks,
  ) {}

  private productData(input: Input) {
    const name = String(input.name || "").trim();
    const sku = String(input.sku || input.id || "").trim();
    const categoryId = String(input.categoryId || "").trim();
    if (!name || !sku || !categoryId) throw new BadRequestException("Cần có tên, SKU và danh mục sản phẩm.");
    const status = enumValue(input.status, ["DRAFT", "ACTIVE", "HIDDEN", "ARCHIVED"], /đã gỡ|archived/i.test(String(input.status)) ? "ARCHIVED" : /đang hoạt động|đang bán|đã xuất bản|active/i.test(String(input.status)) ? "ACTIVE" : /ẩn|hidden/i.test(String(input.status)) ? "HIDDEN" : "DRAFT");
    const kind = enumValue(input.kind || input.productType, ["JEWELRY", "GEMSTONE", "Trang sức", "Đá quý"], "JEWELRY").replace("Trang sức", "JEWELRY").replace("Đá quý", "GEMSTONE") as "JEWELRY" | "GEMSTONE";
    const isPremiumGemstone = input.isPremiumGemstone === true;
    if (isPremiumGemstone && kind !== "GEMSTONE") throw new BadRequestException("Nhãn Hàng cao cấp chỉ áp dụng cho sản phẩm đá quý.");
    const dimension = (key: "lengthCm" | "widthCm" | "heightCm") => {
      const raw = input[key];
      if (raw === undefined || raw === null || raw === "") return null;
      const value = Number(raw);
      if (!Number.isFinite(value) || value < 0) throw new BadRequestException("Kích thước sản phẩm phải là số không âm.");
      return value;
    };
    const weightGrams = input.weightGrams === undefined || input.weightGrams === null || input.weightGrams === "" ? null : Number(input.weightGrams);
    if (weightGrams !== null && (!Number.isFinite(weightGrams) || weightGrams < 0)) throw new BadRequestException("Khối lượng sản phẩm phải là số không âm.");
    let productMetadata: ReturnType<typeof normalizeProductMetadata>;
    try { productMetadata = normalizeProductMetadata(input, kind); }
    catch (error) { throw new BadRequestException(error instanceof Error ? error.message : "Thông tin trang sức không hợp lệ."); }
    return {
      sku, name, slug: slugify(input.slug || name), kind,
      categoryId, gemstoneTypeId: input.gemstoneTypeId || null, materialOptionId: input.materialOptionId || null,
      ...productMetadata,
      description: input.description || null, fullDescription: input.fullDescription || null,
      ...(Object.prototype.hasOwnProperty.call(input, "coverVideoUrl") ? { coverVideoUrl: typeof input.coverVideoUrl === "string" ? input.coverVideoUrl.trim().slice(0, 2000) || null : null } : {}),
      technicalImageUrl: typeof input.technicalImageUrl === "string" ? input.technicalImageUrl.trim() || null : null,
      ...(Object.prototype.hasOwnProperty.call(input, "technicalVideoUrl") ? { technicalVideoUrl: typeof input.technicalVideoUrl === "string" ? input.technicalVideoUrl.trim().slice(0, 2000) || null : null } : {}),
      weightGrams,
      lengthCm: dimension("lengthCm"), widthCm: dimension("widthCm"), heightCm: dimension("heightCm"),
      status: status as any, isNew: Boolean(input.isNew), isFeatured: Boolean(input.isFeatured), isPremiumGemstone,
      price: Number(input.price) || null, originalPrice: Number(input.originalPrice) || null,
      seoTitle: input.seoTitle || null, seoDescription: input.seoDescription || null,
      kiotVietProductId: input.kiotVietProductId || null,
    };
  }

  async saveProductBySku(input: Input, skuInput: string) {
    const sku = String(skuInput || "").trim();
    if (!sku || String(input.sku || "").trim() !== sku) throw new BadRequestException("SKU trên đường dẫn và hồ sơ sản phẩm không khớp.");
    const product = await this.prisma.product.findUnique({ where: { sku }, select: { id: true } });
    if (!product) throw new NotFoundException(`Không tìm thấy sản phẩm có SKU ${sku}.`);
    return this.saveProduct(input, product.id);
  }

  async updateProductFields(id: string, input: Input, actor: { id: string; correlationId?: string }) {
    const allowed = new Set(["name", "description", "fullDescription", "coverVideoUrl", "technicalImageUrl", "technicalVideoUrl", "gallery", "seoTitle", "seoDescription", "price", "originalPrice", "priceVariants"]);
    const unknown = Object.keys(input).find((key) => !allowed.has(key));
    if (unknown) throw new BadRequestException(`Không thể cập nhật trường ${unknown} qua luồng chỉnh sửa có phạm vi.`);
    const data: Input = {};
    const textFields: Record<string, { max: number; required?: boolean }> = {
      name: { max: 180, required: true }, description: { max: 160 }, fullDescription: { max: 10000 },
      coverVideoUrl: { max: 2000 }, technicalImageUrl: { max: 2000 }, technicalVideoUrl: { max: 2000 },
      seoTitle: { max: 70 }, seoDescription: { max: 160 },
    };
    for (const [field, rule] of Object.entries(textFields)) {
      if (!Object.hasOwn(input, field)) continue;
      const value = typeof input[field] === "string" ? input[field].trim() : "";
      if (rule.required && !value) throw new BadRequestException("Tên sản phẩm không được để trống.");
      if (value.length > rule.max) throw new BadRequestException(`${field} vượt quá ${rule.max} ký tự.`);
      if (field === "fullDescription") data[field] = sanitizeBlogHtml(value) || null;
      else data[field] = value || null;
    }
    let gallery: string[] | undefined;
    if (Object.hasOwn(input, "gallery")) {
      if (!Array.isArray(input.gallery) || input.gallery.length > 100 || input.gallery.some((value: unknown) => typeof value !== "string" || value.trim().length > 2000)) {
        throw new BadRequestException("Thư viện ảnh cần tối đa 100 đường dẫn hợp lệ, mỗi đường dẫn tối đa 2.000 ký tự.");
      }
      gallery = input.gallery.map((value: string) => value.trim()).filter(Boolean);
    }
    for (const field of ["price", "originalPrice"] as const) {
      if (!Object.hasOwn(input, field)) continue;
      const value = Number(input[field]);
      if (!Number.isSafeInteger(value) || value < 0) throw new BadRequestException(`${field === "price" ? "Giá bán" : "Giá gốc"} phải là số nguyên đồng không âm.`);
      data[field] = value || null;
    }
    const priceVariants = Object.hasOwn(input, "priceVariants") ? input.priceVariants : undefined;
    if (priceVariants !== undefined && (!Array.isArray(priceVariants) || priceVariants.length > 500)) throw new BadRequestException("Danh sách biến thể không hợp lệ.");
    const changedProductIds = new Set<string>();
    let imageSyncChanged = false;
    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        const current = await tx.product.findUnique({ where: { id }, include: { category: { select: { slug: true } }, images: { orderBy: { sortOrder: "asc" } }, variants: { orderBy: { sortOrder: "asc" } } } });
        if (!current) throw new NotFoundException("Không tìm thấy sản phẩm trong kho.");
        const before = {
          name: current.name, description: current.description, fullDescription: current.fullDescription,
          coverVideoUrl: current.coverVideoUrl, technicalImageUrl: current.technicalImageUrl, technicalVideoUrl: current.technicalVideoUrl,
          seoTitle: current.seoTitle, seoDescription: current.seoDescription,
          price: Number(current.price || 0), originalPrice: Number(current.originalPrice || 0),
          galleryCount: current.images.length, variantPrices: current.variants.map((row) => ({ sku: row.sku, price: Number(row.price || 0), originalPrice: Number(row.originalPrice || 0) })),
        };
        const variantUpdates: Array<{ id: string; data: Input }> = [];
        if (priceVariants !== undefined) {
          const seen = new Set<string>();
          for (const raw of priceVariants as Input[]) {
            const row = raw && typeof raw === "object" ? raw : {};
            const rowUnknown = Object.keys(row).find((key) => !["id", "sku", "price", "originalPrice", "imageUrls", "videoUrl"].includes(key));
            if (rowUnknown) throw new BadRequestException(`Không thể cập nhật trường biến thể ${rowUnknown} qua luồng chỉnh sửa có phạm vi.`);
            const variant = row.id ? current.variants.find((item) => item.id === String(row.id)) : current.variants.find((item) => item.sku === String(row.sku || ""));
            if (!variant || seen.has(variant.id)) throw new BadRequestException("Biến thể thiếu hoặc trùng mã; tải lại hồ sơ SKU trước khi lưu.");
            seen.add(variant.id);
            const variantData: Input = {};
            for (const field of ["price", "originalPrice"] as const) if (Object.hasOwn(row, field)) {
              const value = Number(row[field]);
              if (!Number.isSafeInteger(value) || value < 0) throw new BadRequestException("Giá biến thể phải là số nguyên đồng không âm.");
              variantData[field] = value || null;
            }
            if (Object.hasOwn(row, "imageUrls")) {
              if (!Array.isArray(row.imageUrls) || row.imageUrls.length > 8 || row.imageUrls.some((value: unknown) => typeof value !== "string" || value.trim().length > 2000)) throw new BadRequestException("Mỗi biến thể được lưu tối đa 8 đường dẫn ảnh hợp lệ.");
              variantData.imageUrls = row.imageUrls.map((value: string) => value.trim()).filter(Boolean);
            }
            if (Object.hasOwn(row, "videoUrl")) {
              const value = typeof row.videoUrl === "string" ? row.videoUrl.trim() : "";
              if (value.length > 2000) throw new BadRequestException("Đường dẫn video biến thể quá dài.");
              variantData.videoUrl = value || null;
            }
            if (Object.keys(variantData).length) variantUpdates.push({ id: variant.id, data: variantData });
          }
        }
        const explicitBangleMediaKeys = new Set<string>();
        if (current.category?.slug === "vong-kieng" && Array.isArray(priceVariants)) for (const raw of priceVariants as Input[]) {
          if (!raw || typeof raw !== "object") continue;
          const variant = raw.id ? current.variants.find((item) => item.id === String(raw.id)) : current.variants.find((item) => item.sku === String(raw.sku || ""));
          if (variant && (Object.hasOwn(raw, "imageUrls") || Object.hasOwn(raw, "videoUrl"))) explicitBangleMediaKeys.add(variant.id);
        }
        if (current.category?.slug === "vong-kieng" && explicitBangleMediaKeys.size) {
          const changedBangleMediaKeys = new Set(variantUpdates.filter((row) => {
            const existing = current.variants.find((variant) => variant.id === row.id);
            if (!existing) return false;
            return (Object.hasOwn(row.data, "imageUrls") && JSON.stringify(row.data.imageUrls) !== JSON.stringify(existing.imageUrls || []))
              || (Object.hasOwn(row.data, "videoUrl") && String(row.data.videoUrl || "") !== String(existing.videoUrl || ""));
          }).map((row) => row.id));
          const updatesById = new Map(variantUpdates.map((row) => [row.id, row.data]));
          const synchronized = changedBangleMediaKeys.size ? synchronizeBangleVariantMedia(current.sku, current.variants.map((variant) => ({
            ...variant,
            ...(updatesById.get(variant.id) || {}),
          })), {
            changedVariantKeys: changedBangleMediaKeys,
            explicitVariantKeys: explicitBangleMediaKeys,
            existingVariants: current.variants,
          }) : current.variants.map((variant) => ({ ...variant, ...(updatesById.get(variant.id) || {}) }));
          if (current.status === "ACTIVE" && changedBangleMediaKeys.size) {
            const touchedQualities = new Set(current.variants.filter((variant) => changedBangleMediaKeys.has(variant.id)).map((variant) => normalizeBangleQuality(variant.quality)));
            assertBangleQualityImages(current.sku, synchronized, touchedQualities);
          }
          const synchronizedUpdates = new Map(variantUpdates.map((row) => [row.id, { ...row.data }]));
          for (const variant of synchronized) {
            const data = synchronizedUpdates.get(variant.id) || {};
            const existing = current.variants.find((row) => row.id === variant.id);
            if (existing && JSON.stringify(existing.imageUrls || []) !== JSON.stringify(variant.imageUrls || [])) data.imageUrls = variant.imageUrls;
            if (existing && String(existing.videoUrl || "") !== String(variant.videoUrl || "")) data.videoUrl = variant.videoUrl;
            if (Object.keys(data).length) synchronizedUpdates.set(variant.id, data);
          }
          variantUpdates.splice(0, variantUpdates.length, ...[...synchronizedUpdates].map(([variantId, data]) => ({ id: variantId, data })));
        }
        const priceChanged = Object.hasOwn(data, "price") || Object.hasOwn(data, "originalPrice") || variantUpdates.some((row) => Object.hasOwn(row.data, "price") || Object.hasOwn(row.data, "originalPrice"));
        imageSyncChanged = gallery !== undefined || variantUpdates.some((row) => Object.hasOwn(row.data, "imageUrls"));
        if (imageSyncChanged) Object.assign(data, {
          pos365ImageSyncStatus: this.pos365.isSyncEnabled() ? "PENDING" : "DISABLED",
          pos365ImageSyncAttempts: 0, pos365ImageSyncLastAttemptAt: null,
          pos365ImageSyncNextAttemptAt: this.pos365.isSyncEnabled() ? new Date() : null,
          pos365ImageSyncedAt: null, pos365ImageSyncError: null,
        });
        if (priceChanged) Object.assign(data, {
          pos365PriceSyncStatus: this.pos365.isSyncEnabled() ? "PENDING" : "DISABLED",
          pos365PriceSyncAttempts: 0, pos365PriceSyncLastAttemptAt: null,
          pos365PriceSyncNextAttemptAt: this.pos365.isSyncEnabled() ? new Date() : null,
          pos365PriceSyncedAt: null, pos365PriceSyncError: null,
        });
        if (gallery) data.images = { deleteMany: {}, create: gallery.map((url, index) => ({ url, alt: data.name || current.name, sortOrder: index, isPrimary: index === 0 })) };
        const meaningful = Object.keys(data).some((key) => !["pos365PriceSyncStatus", "pos365PriceSyncAttempts", "pos365PriceSyncLastAttemptAt", "pos365PriceSyncNextAttemptAt", "pos365PriceSyncedAt", "pos365PriceSyncError", "pos365ImageSyncStatus", "pos365ImageSyncAttempts", "pos365ImageSyncLastAttemptAt", "pos365ImageSyncNextAttemptAt", "pos365ImageSyncedAt", "pos365ImageSyncError"].includes(key)) || variantUpdates.length > 0;
        if (!meaningful) throw new BadRequestException("Không có trường nội dung hoặc giá hợp lệ để cập nhật.");
        await tx.product.update({ where: { id }, data });
        for (const row of variantUpdates) await tx.productPriceVariant.update({ where: { id: row.id }, data: row.data });
        const result = await tx.product.findUniqueOrThrow({ where: { id }, include: includeProduct });
        const after = {
          name: result.name, description: result.description, fullDescription: result.fullDescription,
          coverVideoUrl: result.coverVideoUrl, technicalImageUrl: result.technicalImageUrl, technicalVideoUrl: result.technicalVideoUrl,
          seoTitle: result.seoTitle, seoDescription: result.seoDescription,
          price: Number(result.price || 0), originalPrice: Number(result.originalPrice || 0),
          galleryCount: result.images.length, variantPrices: result.variants.map((row) => ({ sku: row.sku, price: Number(row.price || 0), originalPrice: Number(row.originalPrice || 0) })),
        };
        await tx.auditLog.create({ data: { adminId: actor.id, correlationId: actor.correlationId, action: priceChanged ? "PRODUCT_CONTENT_AND_PRICE_UPDATED" : "PRODUCT_CONTENT_UPDATED", entityType: "PRODUCT", entityId: id, before: before as any, after: after as any } });
        if (priceChanged) changedProductIds.add(id);
        return result;
      }, { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 });
      if (changedProductIds.size && this.pos365.isSyncEnabled()) await this.pos365.syncProductPricesNow(id);
      if (imageSyncChanged) await this.pos365.queueProductImageSync(id);
      this.hooks.publishCatalogChange("product", "updated", id);
      return updated;
    } catch (error: any) {
      if (error?.code === "P2025") throw new NotFoundException("Không tìm thấy sản phẩm hoặc biến thể.");
      if (error?.code === "P2002") throw new ConflictException("SKU hoặc dữ liệu sản phẩm đã tồn tại.");
      throw error;
    }
  }

  async updateProductFieldsBySku(skuInput: string, input: Input, actor: { id: string; correlationId?: string }) {
    const sku = String(skuInput || "").trim();
    if (!sku) throw new BadRequestException("Thiếu SKU sản phẩm.");
    const product = await this.prisma.product.findUnique({ where: { sku }, select: { id: true } });
    if (!product) throw new NotFoundException(`Không tìm thấy sản phẩm có SKU ${sku}.`);
    return this.updateProductFields(product.id, input, actor);
  }

  async updateSphereItemPrices(idInput: string, rowsInput: unknown, actor: { id: string; correlationId?: string }) {
    const productId = String(idInput || "").trim();
    if (!productId) throw new BadRequestException("Thiếu mã sản phẩm.");
    if (!Array.isArray(rowsInput) || rowsInput.length < 1 || rowsInput.length > 2000) throw new BadRequestException("Danh sách giá vật phẩm không hợp lệ.");
    const rows = rowsInput.map((row: Input) => {
      if (!row || Object.keys(row).some((key) => !["sphereItemId", "price"].includes(key))) throw new BadRequestException("Mỗi dòng chỉ gồm sphereItemId và price.");
      const sphereItemId = String(row.sphereItemId || "").trim();
      if (!sphereItemId) throw new BadRequestException("Thiếu mã món vật phẩm trong danh sách giá.");
      const rawPrice = row.price == null || String(row.price).trim() === "" ? 0 : Number(row.price);
      if (!Number.isSafeInteger(rawPrice) || rawPrice < 0 || rawPrice > 1_000_000_000_000) throw new BadRequestException(`Giá của món ${sphereItemId} phải là số nguyên từ 0 đến 1.000.000.000.000 ₫.`);
      return { sphereItemId, price: rawPrice > 0 ? rawPrice : null };
    });
    if (new Set(rows.map((row) => row.sphereItemId)).size !== rows.length) throw new BadRequestException("Mỗi món vật phẩm chỉ được xuất hiện một lần trong danh sách giá.");

    await this.prisma.$transaction(async (tx) => {
      const product = await tx.product.findUnique({ where: { id: productId }, include: { category: true, sphereItems: { select: { id: true, price: true } } } });
      if (!product) throw new NotFoundException("Không tìm thấy sản phẩm.");
      if (product.kind !== "OTHER" || !usesPhysicalItemInventory(product)) throw new BadRequestException("Chỉ sản phẩm Vật Phẩm quản lý tồn theo từng món/kg mới có giá từng món.");
      const existing = new Map(product.sphereItems.map((item) => [item.id, item]));
      for (const row of rows) if (!existing.has(row.sphereItemId)) throw new BadRequestException("Có món không thuộc SKU vật phẩm đang chọn. Tải lại hồ sơ giá rồi thử lại.");
      const before = rows.map((row) => ({ sphereItemId: row.sphereItemId, price: existing.get(row.sphereItemId)?.price?.toString() || null }));
      for (const row of rows) await tx.productSphereItem.update({ where: { id: row.sphereItemId }, data: { price: row.price } });
      await tx.auditLog.create({ data: {
        adminId: actor.id || null,
        correlationId: actor.correlationId,
        action: "WEIGHT_ITEM_PRICES_UPDATED",
        entityType: "PRODUCT",
        entityId: productId,
        before: { sku: product.sku, items: before },
        after: { sku: product.sku, items: rows.map((row) => ({ sphereItemId: row.sphereItemId, price: row.price })) },
      } });
    }, { isolationLevel: "Serializable", maxWait: 10_000, timeout: 60_000 });
    this.hooks.publishCatalogChange("product", "updated", productId);
    return this.catalogReads.adminProduct(productId);
  }

  async updateProductPublication(id: string, statusInput: unknown, actor: { id: string; correlationId?: string }, reasonInput?: unknown) {
    const status = enumValue(statusInput, ["ACTIVE", "HIDDEN"], "");
    const reason = typeof reasonInput === "string" ? reasonInput.trim().slice(0, 1000) : "";
    if (!status) throw new BadRequestException("Chỉ có thể đăng bán hoặc ẩn sản phẩm.");
    try {
      const product = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "products" WHERE "id" = ${id}::uuid FOR UPDATE`;
        const current = await tx.product.findUnique({ where: { id }, include: { category: { select: { slug: true, name: true } }, images: { select: { url: true } }, variants: { select: { sku: true, shape: true, quality: true, beadSize: true, stock: true, price: true, imageUrls: true, videoUrl: true } }, sphereItems: { select: { label: true, weightKg: true, price: true, imageUrls: true, status: true } } } });
        if (!current) throw new NotFoundException("Không tìm thấy sản phẩm.");
        if (status === "ACTIVE") {
          if (current.kind === "JEWELRY" && current.category?.slug === "vong-kieng") {
            if (!current.variants.length) throw new BadRequestException(`Kiềng SKU ${current.sku} chưa có biến thể. Tạo biến thể trong Quản lý tồn kho trước khi đăng bán.`);
            const invalidVariants = current.variants.map((variant) => bangleVariantIssue(current.sku, variant)).filter(Boolean);
            if (invalidVariants.length) throw new BadRequestException(`Không thể đăng bán Kiềng: ${invalidVariants.join(" ")}`);
            assertBangleQualityImages(current.sku, current.variants);
          }
          if (isWeightBasedProduct(current)) {
            const issue = weightedProductPublicationIssue(current);
            if (issue) throw new BadRequestException(`Không thể đăng bán SKU ${current.sku}: ${issue} Cập nhật tồn kho, ảnh và giá riêng từng món trong Hồ sơ giá.`);
          } else {
            const availableStock = current.variants.length ? current.variants.reduce((sum, row) => sum + row.stock, 0) : current.stock;
            if (availableStock <= 0) throw new BadRequestException(`Không thể đăng bán SKU ${current.sku}: tồn kho bằng 0. Hãy nhập kho trong Quản lý tồn kho.`);
            if (!(current.kind === "GEMSTONE" && current.isPremiumGemstone)) {
              const missingPriceSkus = current.variants.filter((row) => Number(row.price) <= 0).map((row) => row.sku || current.sku);
              if (current.variants.length && missingPriceSkus.length) throw new BadRequestException(`Không thể đăng bán: SKU ${missingPriceSkus.join(", ")} chưa có giá bán hợp lệ. Cập nhật tại Hồ sơ giá.`);
              if (!current.variants.length && Number(current.price || 0) <= 0) throw new BadRequestException(`Không thể đăng bán SKU ${current.sku}: chưa có giá bán hợp lệ. Cập nhật tại Hồ sơ giá.`);
            }
          }
        }
        const statusChanged = current.status !== status;
        if (!statusChanged) return current;
        const firstPublishedAt = status === "ACTIVE" && current.publicationHistoryKnown && !current.firstPublishedAt
          ? new Date()
          : current.firstPublishedAt;
        const publicationUpdate: Input = { status: status as any };
        if (firstPublishedAt && !current.firstPublishedAt) publicationUpdate.firstPublishedAt = firstPublishedAt;
        const saved = await tx.product.update({ where: { id }, data: publicationUpdate });
        await tx.auditLog.create({ data: { adminId: actor.id, correlationId: actor.correlationId, action: status === "ACTIVE" ? "PRODUCT_PUBLISHED" : "PRODUCT_UNPUBLISHED", entityType: "PRODUCT", entityId: id, before: { status: current.status, firstPublishedAt: current.firstPublishedAt }, after: { status, firstPublishedAt, ...(reason ? { reason } : {}) } } });
        return saved;
      });
      this.hooks.publishCatalogChange("product", "updated", id);
      return await this.catalogReads.adminProduct(product.id);
    } catch (error: any) {
      if (error?.code === "P2025") throw new NotFoundException("Không tìm thấy sản phẩm.");
      throw error;
    }
  }

  async updateProductNewLabel(id: string, isNewInput: unknown, newUntilInput: unknown, actor: { id: string; correlationId?: string }) {
    if (typeof isNewInput !== "boolean") throw new BadRequestException("Nhãn sản phẩm mới phải là true hoặc false.");
    const hasNewUntil = newUntilInput !== undefined;
    let newUntil: Date | null = null;
    if (hasNewUntil && newUntilInput !== null && newUntilInput !== "") {
      if (typeof newUntilInput !== "string" || !Number.isFinite(Date.parse(newUntilInput))) throw new BadRequestException("Hạn nhãn Mới phải là ngày giờ hợp lệ (ISO-8601). ");
      newUntil = new Date(newUntilInput);
      if (newUntil.getTime() <= Date.now()) throw new BadRequestException("Hạn nhãn Mới phải nằm trong tương lai.");
    }
    const changed = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "products" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const current = await tx.product.findUnique({ where: { id }, select: { id: true, isNew: true, newUntil: true } });
      if (!current) throw new NotFoundException("Không tìm thấy sản phẩm.");
      const resolvedNewUntil = hasNewUntil ? newUntil : current.newUntil;
      const sameUntil = current.newUntil?.getTime() === resolvedNewUntil?.getTime();
      if (current.isNew === isNewInput && sameUntil) return false;
      await tx.product.update({ where: { id }, data: { isNew: isNewInput, ...(hasNewUntil ? { newUntil: resolvedNewUntil } : {}) } });
      await tx.auditLog.create({ data: {
        adminId: actor.id,
        correlationId: actor.correlationId,
        action: "PRODUCT_NEW_LABEL_UPDATED",
        entityType: "PRODUCT",
        entityId: id,
        before: { isNew: current.isNew, newUntil: current.newUntil },
        after: { isNew: isNewInput, newUntil: resolvedNewUntil },
      } });
      return true;
    });
    if (changed) this.hooks.publishCatalogChange("product", "updated", id);
    return this.catalogReads.adminProduct(id);
  }

  async saveProduct(input: Input, id?: string) {
    const existingProduct = id ? await this.prisma.product.findUnique({ where: { id }, include: includeProduct }) : null;
    if (id && !existingProduct) throw new NotFoundException("Không tìm thấy sản phẩm trong kho.");
    const existingInput: Input = existingProduct ? {
      sku: existingProduct.sku, name: existingProduct.name, slug: existingProduct.slug, kind: existingProduct.kind,
      categoryId: existingProduct.categoryId, gemstoneTypeId: existingProduct.gemstoneTypeId, materialOptionId: existingProduct.materialOptionId,
      metalMaterial: existingProduct.metalMaterial, stoneShape: existingProduct.stoneShape,
      description: existingProduct.description, fullDescription: existingProduct.fullDescription,
      coverVideoUrl: existingProduct.coverVideoUrl, technicalImageUrl: existingProduct.technicalImageUrl, technicalVideoUrl: existingProduct.technicalVideoUrl,
      weightGrams: existingProduct.weightGrams, lengthCm: existingProduct.lengthCm, widthCm: existingProduct.widthCm, heightCm: existingProduct.heightCm,
      status: existingProduct.status, isNew: existingProduct.isNew, isFeatured: existingProduct.isFeatured,
      isPremiumGemstone: existingProduct.isPremiumGemstone, price: existingProduct.price, originalPrice: existingProduct.originalPrice,
      seoTitle: existingProduct.seoTitle, seoDescription: existingProduct.seoDescription, kiotVietProductId: existingProduct.kiotVietProductId,
      gallery: existingProduct.images.map((image) => image.url),
      priceVariants: existingProduct.variants.map((variant) => ({
        id: variant.id, sku: variant.sku, quality: variant.quality, shape: variant.shape, beadSize: variant.beadSize,
        carat: variant.carat?.toString() || null, gemstoneQuality: variant.gemstoneQuality,
        price: Number(variant.price || 0), originalPrice: Number(variant.originalPrice || 0), stock: variant.stock,
        imageUrls: variant.imageUrls, videoUrl: variant.videoUrl,
      })),
    } : {};
    const effectiveInput: Input = { ...existingInput, ...input };
    const requestedKind = input.kind ?? input.productType;
    if (existingProduct && requestedKind !== undefined && String(requestedKind).toUpperCase() !== "JEWELRY" && requestedKind !== "Trang sức") {
      for (const field of ["metalMaterial", "stoneShape"] as const) {
        if (!Object.hasOwn(input, field)) effectiveInput[field] = null;
      }
    }
    if (existingProduct && Array.isArray(input.priceVariants)) {
      const submitted = input.priceVariants.filter((variant: unknown): variant is Input => Boolean(variant) && typeof variant === "object" && !Array.isArray(variant));
      const submittedByExistingId = new Map<string, Input>();
      const unmatched: Input[] = [];
      for (const variant of submitted) {
        const existing = existingProduct.variants.find((row) => (variant.id && row.id === String(variant.id)) || (variant.sku && row.sku === String(variant.sku)));
        if (existing) {
          if (submittedByExistingId.has(existing.id)) throw new BadRequestException(`Biến thể SKU ${existing.sku} bị lặp trong dữ liệu cập nhật.`);
          submittedByExistingId.set(existing.id, variant);
        } else unmatched.push(variant);
      }
      effectiveInput.priceVariants = existingProduct.variants.map((variant, index) => ({
        ...(existingInput.priceVariants as Input[])[index],
        ...(submittedByExistingId.get(variant.id) || {}),
      })).concat(unmatched);
    }
    const data = this.productData(effectiveInput);
    const productDataToPersist: Input = { ...data };
    const productFieldInputs: Array<[string, string]> = [
      ["sku", "sku"], ["name", "name"], ["slug", "slug"], ["kind", "kind"], ["categoryId", "categoryId"],
      ["gemstoneTypeId", "gemstoneTypeId"], ["materialOptionId", "materialOptionId"], ["description", "description"],
      ["fullDescription", "fullDescription"], ["coverVideoUrl", "coverVideoUrl"], ["technicalImageUrl", "technicalImageUrl"],
      ["technicalVideoUrl", "technicalVideoUrl"], ["weightGrams", "weightGrams"], ["lengthCm", "lengthCm"],
      ["widthCm", "widthCm"], ["heightCm", "heightCm"], ["status", "status"], ["isNew", "isNew"],
      ["metalMaterial", "metalMaterial"], ["stoneShape", "stoneShape"],
      ["isFeatured", "isFeatured"], ["isPremiumGemstone", "isPremiumGemstone"], ["price", "price"],
      ["originalPrice", "originalPrice"], ["seoTitle", "seoTitle"], ["seoDescription", "seoDescription"],
      ["kiotVietProductId", "kiotVietProductId"],
    ];
    if (existingProduct) for (const [inputKey, dataKey] of productFieldInputs) if (!Object.hasOwn(input, inputKey)) delete productDataToPersist[dataKey];
    const submittedVariantFields = new Map<string, Set<string>>();
    if (existingProduct && Array.isArray(input.priceVariants)) {
      for (const raw of input.priceVariants) {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
        const row = raw as Input;
        const existing = existingProduct.variants.find((variant) => (row.id && variant.id === String(row.id)) || (row.sku && variant.sku === String(row.sku)));
        if (existing) submittedVariantFields.set(existing.id, new Set(Object.keys(row)));
      }
    }
    if (id) {
      const current = existingProduct!;
      if (data.sku !== current.sku) throw new BadRequestException("Không được thay đổi SKU trong Hồ sơ sản phẩm.");
      if (!Object.hasOwn(input, "isPremiumGemstone")) data.isPremiumGemstone = current.isPremiumGemstone;
      if (data.isPremiumGemstone && data.kind !== "GEMSTONE") throw new BadRequestException("Nhãn Hàng cao cấp chỉ áp dụng cho sản phẩm đá quý.");
      // Status is intentionally omitted by the edit form so content/price saves
      // cannot silently publish or hide a product. Keep the persisted state.
      if (!Object.prototype.hasOwnProperty.call(input, "status")) data.status = current.status;
      // Price-profile and admin edits do not carry a slug. Keep the existing
      // public URL instead of deriving a possibly-colliding slug from the name.
      if (typeof input.slug !== "string" || !input.slug.trim()) data.slug = current.slug;
    }
    if (data.kind === "GEMSTONE" && !data.gemstoneTypeId) throw new BadRequestException("Hồ sơ đá quý cần chọn loại đá cấp 2.");
    let gemstonePricingMode = "GEMSTONE_SIZE";
    if (data.gemstoneTypeId) {
      const [category, gemstoneType] = await Promise.all([
        this.prisma.category.findUnique({ where: { id: data.categoryId }, select: { id: true, kind: true, usage: true, level: true, parentId: true, pricingMode: true } }),
        this.prisma.category.findUnique({ where: { id: data.gemstoneTypeId }, select: { kind: true, usage: true, level: true } }),
      ]);
      if (data.kind !== "GEMSTONE" || data.materialOptionId || !category || category.kind !== "GEMSTONE" || category.level !== 2 || category.id !== data.gemstoneTypeId || !gemstoneType || gemstoneType.kind !== "GEMSTONE" || gemstoneType.level !== 2 || !["GEMSTONE_TYPE", "PRODUCT_CATEGORY"].includes(gemstoneType.usage)) {
        throw new BadRequestException("Hồ sơ đá quý cần gắn trực tiếp với danh mục loại đá cấp 2.");
      }
      gemstonePricingMode = category.pricingMode === "GEMSTONE_CARAT" || category.pricingMode === "GEMSTONE_CARAT_AND_QUALITY" ? category.pricingMode : "GEMSTONE_SIZE";
    }
    if (data.materialOptionId) {
      const option = await this.prisma.materialOption.findUnique({ where: { id: data.materialOptionId }, select: { scope: true, active: true } });
      const expectedScope = data.kind === "GEMSTONE" ? "GEMSTONE" : "JEWELRY";
      if (!option || !option.active || option.scope !== expectedScope) throw new BadRequestException("Loại đá hoặc chất liệu không thuộc đúng nhóm sản phẩm, hoặc đã bị ẩn.");
      const previous = id ? await this.prisma.product.findUnique({ where: { id }, select: { categoryId: true, materialOptionId: true } }) : null;
      const unchangedAssociation = previous?.categoryId === data.categoryId && previous.materialOptionId === data.materialOptionId;
      await this.hooks.assertCategoryAllowsMaterial(this.prisma, data.categoryId, data.materialOptionId, !unchangedAssociation);
    }
    const productCategory = await this.prisma.category.findUnique({ where: { id: data.categoryId }, select: { slug: true } });
    const expectedJewelryCategory = data.kind === "JEWELRY" ? jewelryCategoryForSku(data.sku) : undefined;
    if (expectedJewelryCategory && (!existingProduct || Object.hasOwn(input, "categoryId") || Object.hasOwn(input, "sku"))
      && productCategory?.slug !== expectedJewelryCategory) {
      throw new BadRequestException(`SKU ${data.sku}: danh mục không khớp quy ước NSSN/NSSP.`);
    }
    const isBangleProduct = data.kind === "JEWELRY" && productCategory?.slug === "vong-kieng";
    const imageInputs = (Array.isArray(effectiveInput.gallery) ? effectiveInput.gallery : effectiveInput.image ? [effectiveInput.image] : []).filter((url: unknown) => typeof url === "string" && url.length > 0).slice(0, 10) as string[];
    const images = await Promise.all(imageInputs.map((url, index) => url.startsWith("data:image/") ? this.hooks.persistDataImageReference(url, `product-${data.sku}-${index + 1}.webp`, data.name) : url));
    if (data.technicalImageUrl?.startsWith("data:image/")) {
      data.technicalImageUrl = await this.hooks.persistDataImageReference(data.technicalImageUrl, `product-${data.sku}-technical.webp`, data.name);
    }
    const submittedVariants = Array.isArray(effectiveInput.priceVariants) ? effectiveInput.priceVariants as Input[] : [];
    const changedBangleMediaKeys = new Set<string>();
    const explicitBangleMediaKeys = new Set<string>();
    const changedBangleAttributeKeys = new Set<string>();
    if (isBangleProduct && existingProduct) {
      if (Array.isArray(input.priceVariants)) for (const raw of input.priceVariants) {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
        const row = raw as Input;
        const existing = existingProduct.variants.find((variant) => (row.id && variant.id === String(row.id)) || (row.sku && variant.sku === String(row.sku)));
        if (!existing) continue;
        if (Object.hasOwn(row, "imageUrls") || Object.hasOwn(row, "videoUrl")) explicitBangleMediaKeys.add(existing.id);
        if (["shape", "quality", "beadSize"].some((field) => Object.hasOwn(row, field)
          && String(row[field] ?? "").trim().toLocaleUpperCase("en") !== String((existing as any)[field] ?? "").trim().toLocaleUpperCase("en"))) {
          changedBangleAttributeKeys.add(existing.id);
        }
      }
      for (const variant of submittedVariants) {
        const existing = existingProduct.variants.find((row) => (variant.id && row.id === String(variant.id)) || (variant.sku && row.sku === String(variant.sku)));
        if (!existing) continue;
        const submittedImages = Array.isArray(variant.imageUrls) ? variant.imageUrls.map((url: unknown) => String(url || "").trim()).filter(Boolean) : [];
        const existingImages = Array.isArray(existing.imageUrls) ? existing.imageUrls.map((url) => String(url || "").trim()).filter(Boolean) : [];
        const submittedVideo = typeof variant.videoUrl === "string" ? variant.videoUrl.trim() : "";
        const existingVideo = typeof existing.videoUrl === "string" ? existing.videoUrl.trim() : "";
        if (JSON.stringify(submittedImages) !== JSON.stringify(existingImages) || submittedVideo !== existingVideo) changedBangleMediaKeys.add(existing.id);
      }
    }
    const newBangleVariantKeys = new Set(isBangleProduct && existingProduct
      ? submittedVariants.filter((variant) => !existingProduct.variants.some((row) => (variant.id && row.id === String(variant.id)) || (variant.sku && row.sku === String(variant.sku)))).map((variant) => String(variant.id || variant.sku || ""))
      : []);
    const bangleSynchronizationQualities = new Set<string>();
    if (isBangleProduct && existingProduct) for (const id of changedBangleAttributeKeys) {
      const prior = existingProduct.variants.find((variant) => variant.id === id);
      const next = submittedVariants.find((variant) => (variant.id && String(variant.id) === id) || (variant.sku && existingProduct.variants.find((row) => row.id === id)?.sku === String(variant.sku)));
      if (prior) bangleSynchronizationQualities.add(normalizeBangleQuality(prior.quality));
      if (next) bangleSynchronizationQualities.add(normalizeBangleQuality(next.quality));
    }
    const shouldSynchronizeBangle = isBangleProduct && (!existingProduct || changedBangleMediaKeys.size > 0 || newBangleVariantKeys.size > 0 || changedBangleAttributeKeys.size > 0);
    const variants = shouldSynchronizeBangle
      ? synchronizeBangleVariantMedia(data.sku, submittedVariants, {
        changedVariantKeys: changedBangleMediaKeys,
        explicitVariantKeys: explicitBangleMediaKeys,
        synchronizeQualities: bangleSynchronizationQualities,
        existingVariants: existingProduct?.variants,
        synchronizeAll: !existingProduct,
      })
      : submittedVariants;
    const publishingBangle = isBangleProduct && data.status === "ACTIVE" && (!existingProduct || existingProduct.status !== "ACTIVE");
    const touchedBangleQualities = new Set<string>();
    if (isBangleProduct && existingProduct) {
      for (const variant of variants) {
        const key = String(variant.id || variant.sku || "");
        if (changedBangleMediaKeys.has(key) || changedBangleAttributeKeys.has(key) || newBangleVariantKeys.has(key)) {
          touchedBangleQualities.add(normalizeBangleQuality(variant.quality));
        }
      }
      for (const id of changedBangleAttributeKeys) {
        const previous = existingProduct.variants.find((variant) => variant.id === id);
        if (previous) touchedBangleQualities.add(normalizeBangleQuality(previous.quality));
      }
    }
    const persistedVariantImageReferences = new Map<string, Promise<string>>();
    const variantCreate = await Promise.all(variants.map(async (variant: Input, index: number) => {
      const quality = String(variant.quality || "Standard").trim().slice(0, 40);
      const shape = String(variant.shape || "").trim().toLocaleUpperCase("en") || null;
      const beadSize = String(variant.beadSize || "").trim().slice(0, 24) || null;
      const caratValue = variant.carat == null || String(variant.carat).trim() === "" ? null : Number(variant.carat);
      const carat = caratValue == null ? null : String(caratValue);
      const gemstoneQuality = String(variant.gemstoneQuality || "").trim().slice(0, 40) || null;
      const imageUrls = (Array.isArray(variant.imageUrls) ? variant.imageUrls : [])
        .filter((url: unknown) => typeof url === "string" && url.trim())
        .slice(0, 8);
      const savedImageUrls = await Promise.all(imageUrls.map((url: string, imageIndex: number) => {
        if (!url.startsWith("data:image/")) return url;
        let pending = persistedVariantImageReferences.get(url);
        if (!pending) {
          pending = this.hooks.persistDataImageReference(url, `variant-${data.sku}-${index + 1}-${imageIndex + 1}.webp`, data.name);
          persistedVariantImageReferences.set(url, pending);
        }
        return pending;
      }));
      const sku = String(variant.sku || "").trim();
      const videoUrl = String(variant.videoUrl || "").trim().slice(0, 2000) || null;
      const existingVariant = existingProduct?.variants.find((row) => (variant.id && row.id === String(variant.id)) || (variant.sku && row.sku === String(variant.sku)));
      const validateBangleStructure = isBangleProduct && (!existingVariant || publishingBangle || changedBangleAttributeKeys.has(existingVariant.id));
      if (!quality && (!isBangleProduct || validateBangleStructure)) throw new BadRequestException("Mỗi biến thể cần có thông tin chất lượng hoặc phân loại.");
      if (data.kind === "GEMSTONE") {
        if (isCaratPricing(gemstonePricingMode) && (!caratValue || !Number.isFinite(caratValue) || caratValue <= 0 || caratValue > 1000 || Math.round(caratValue * 1000) !== caratValue * 1000)) throw new BadRequestException("Mỗi biến thể đá quý cần carat lớn hơn 0, tối đa 3 chữ số thập phân.");
        if (gemstonePricingMode === "GEMSTONE_SIZE" && !beadSize) throw new BadRequestException("Biến thể đá quý cần có size mặt đá.");
        if (gemstonePricingMode === "GEMSTONE_CARAT_AND_QUALITY" && !gemstoneQuality) throw new BadRequestException("Biến thể đá quý cần có chất lượng.");
      }
      if (isBangleProduct) {
        if (validateBangleStructure) {
          const issue = bangleVariantIssue(data.sku, { sku, shape, quality, beadSize });
          if (issue) throw new BadRequestException(issue);
        }
      } else if (shape) {
        throw new BadRequestException("Chỉ sản phẩm thuộc danh mục Vòng Kiềng mới dùng biến thể dáng.");
      }
      const supplierFormSku = isBangleProduct && data.sku === "NSBLN" && /^NSB[ORS]LN\d{1,6}S\d{1,2}$/i.test(sku);
      if ((!isBangleProduct || validateBangleStructure) && (!sku || (!sku.startsWith(data.sku) && !supplierFormSku) || sku.length > 64 || !/^[A-Za-z0-9]+$/.test(sku))) {
        throw new BadRequestException(`SKU biến thể ${quality}${beadSize ? ` · ${beadSize}` : ""} phải là mã chữ/số bắt đầu bằng SKU mẹ ${data.sku}.`);
      }
      if (data.kind === "GEMSTONE" && sku.toLocaleUpperCase("en") !== `${data.sku}${gemstoneSkuSuffix(quality, gemstonePricingMode, beadSize || "", carat || "", gemstoneQuality || "")}`.toLocaleUpperCase("en")) {
        throw new BadRequestException("SKU biến thể đá quý phải khớp dạng cắt và size hoặc carat/chất lượng đã chọn.");
      }
      return {
        optionKey: isBangleProduct && !shape && (sku.startsWith(data.sku) || supplierFormSku)
          ? `BANGLE::${supplierFormSku ? sku.match(/^NSB([ORS])LN(\d{1,6})S/i)!.slice(1, 3).join("") : sku.slice(data.sku.length).match(/^(\d{1,6})S\d{1,2}$/i)?.[1] || ""}::${beadSize || ""}`
          : variantOptionKey(shape || "", quality, beadSize || "", carat || "", gemstoneQuality || ""),
        quality, shape, beadSize, carat, gemstoneQuality, sku,
        imageUrls: savedImageUrls,
        videoUrl,
        price: Number(variant.price) || 0, originalPrice: Number(variant.originalPrice) || null,
        sortOrder: index,
      };
    }));
    if (isBangleProduct) {
      if (publishingBangle) assertBangleQualityImages(data.sku, variantCreate);
      else if (existingProduct?.status === "ACTIVE" && touchedBangleQualities.size) {
        assertBangleQualityImages(data.sku, variantCreate, touchedBangleQualities);
      }
    }
    if (data.kind === "GEMSTONE") {
      const priceByOption = new Map<string, number>();
      for (const variant of variantCreate) {
        const option = gemstonePricingMode === "GEMSTONE_SIZE"
          ? String(variant.beadSize || "").trim()
          : gemstonePricingMode === "GEMSTONE_CARAT_AND_QUALITY"
            ? String(variant.gemstoneQuality || "").trim()
            : "ALL_CARATS";
        const price = Number(variant.price) || 0;
        const existing = priceByOption.get(option);
        if (existing !== undefined && existing !== price) {
          const basis = gemstonePricingMode === "GEMSTONE_SIZE" ? `size ${option}` : gemstonePricingMode === "GEMSTONE_CARAT_AND_QUALITY" ? `chất lượng ${option}` : "đơn giá 1 ct";
          throw new BadRequestException(`Các biến thể cùng ${basis} phải dùng chung một giá bán.`);
        }
        priceByOption.set(option, price);
      }
    }
    if (new Set(variantCreate.map((variant) => variant.sku.toLocaleUpperCase("en"))).size !== variantCreate.length) {
      throw new BadRequestException("SKU của các biến thể phải khác nhau.");
    }
    try {
      let catalogChanged = !id;
      let imageSyncChanged = false;
      const result = await this.prisma.$transaction(async (tx) => {
        let record: any;
        const hasExplicitStatus = Object.hasOwn(input, "status");
        const isPublishingNow = hasExplicitStatus && data.status === "ACTIVE" && (!existingProduct || existingProduct.status !== "ACTIVE");
        if (isPublishingNow) {
          if (!id) throw new BadRequestException("Để đăng bán, hãy chọn một SKU đã có trong kho.");
          const current = await tx.product.findUnique({ where: { id }, select: { status: true, kind: true, sku: true, name: true, stock: true, stockKg: true, category: { select: { name: true } }, variants: { select: { stock: true } }, sphereItems: { select: { label: true, weightKg: true, price: true, imageUrls: true, status: true } } } });
          if (!current) throw new NotFoundException("Không tìm thấy sản phẩm trong kho.");
          if (isWeightBasedProduct(current)) {
            const issue = weightedProductPublicationIssue(current);
            if (issue) throw new BadRequestException(`Không thể đăng bán SKU ${current.sku}: ${issue} Cập nhật tồn kho, ảnh và giá riêng từng món trong Hồ sơ giá.`);
          } else {
            const availableStock = current.variants.length ? current.variants.reduce((sum, variant) => sum + variant.stock, 0) : current.stock;
            if (current.status !== "ACTIVE" && availableStock <= 0) throw new BadRequestException("Chỉ có thể đăng bán SKU đang còn hàng trong kho.");
          }
          if (!isWeightBasedProduct(current) && !(data.kind === "GEMSTONE" && data.isPremiumGemstone)) {
            const prices = variantCreate.length ? variantCreate.map((variant) => variant.price) : [Number(data.price) || 0];
            if (!prices.length || prices.some((price) => price <= 0)) throw new BadRequestException("Hãy điền giá bán trong Hồ sơ giá trước khi đăng sản phẩm.");
          }
        }
        if (id) {
          await tx.$queryRaw`SELECT "id" FROM "products" WHERE "id" = ${id}::uuid FOR UPDATE`;
          const currentPriceData = await tx.product.findUnique({ where: { id }, select: { sku: true, name: true, kind: true, status: true, publicationHistoryKnown: true, firstPublishedAt: true, categoryId: true, isPremiumGemstone: true, price: true, originalPrice: true, category: { select: { pricingMode: true } }, variants: { select: { id: true, optionKey: true, sku: true, quality: true, shape: true, beadSize: true, price: true, originalPrice: true, carat: true, gemstoneQuality: true, imageUrls: true, videoUrl: true } } } });
          if (!currentPriceData) throw new NotFoundException("Không tìm thấy sản phẩm trong kho.");
          if (data.sku !== currentPriceData.sku) throw new BadRequestException("Không được thay đổi SKU trong Hồ sơ sản phẩm.");
          const currentVariantsByKey = new Map(currentPriceData.variants.map((variant) => [variant.optionKey, variant]));
          const submittedGallery = Object.hasOwn(input, "gallery") || Object.hasOwn(input, "image");
          const galleryChanged = submittedGallery && JSON.stringify(images) !== JSON.stringify(existingProduct?.images.map((image) => image.url) || []);
          const variantImagesChanged = variantCreate.some((variant) => {
            const existing = currentVariantsByKey.get(variant.optionKey);
            return existing && JSON.stringify(variant.imageUrls) !== JSON.stringify(existing.imageUrls || []);
          });
          imageSyncChanged = galleryChanged || variantImagesChanged;
          for (const variant of variantCreate) {
            const existing = currentVariantsByKey.get(variant.optionKey);
            if (existing && variant.sku !== existing.sku) {
              throw new BadRequestException(`Không được thay đổi SKU biến thể ${existing.sku} trong Hồ sơ sản phẩm.`);
            }
          }
          const priceChanged = Number(currentPriceData.price ?? 0) !== Number(data.price ?? 0)
            || currentPriceData.categoryId !== data.categoryId
            || (data.kind === "GEMSTONE" && currentPriceData.category?.pricingMode !== gemstonePricingMode)
            || variantCreate.some((variant) => {
              const existing = currentVariantsByKey.get(variant.optionKey);
              return existing && (Number(existing.price ?? 0) !== Number(variant.price)
                || Number(existing.carat ?? 0) !== Number(variant.carat ?? 0)
                || String(existing.gemstoneQuality || "") !== String(variant.gemstoneQuality || ""));
            });
          const premiumModeChanged = currentPriceData.isPremiumGemstone !== data.isPremiumGemstone;
          const shouldSyncPosPrice = priceChanged;
          catalogChanged = currentPriceData.name !== data.name || priceChanged || premiumModeChanged;
          const posPriceSyncFields = shouldSyncPosPrice ? {
            pos365PriceSyncStatus: this.pos365.isSyncEnabled() ? "PENDING" : "DISABLED",
            pos365PriceSyncAttempts: 0,
            pos365PriceSyncLastAttemptAt: null,
            pos365PriceSyncNextAttemptAt: this.pos365.isSyncEnabled() ? new Date() : null,
            pos365PriceSyncedAt: null,
            pos365PriceSyncError: null,
          } : {};
          const posImageSyncFields = imageSyncChanged ? {
            pos365ImageSyncStatus: this.pos365.isSyncEnabled() ? "PENDING" : "DISABLED",
            pos365ImageSyncAttempts: 0,
            pos365ImageSyncLastAttemptAt: null,
            pos365ImageSyncNextAttemptAt: this.pos365.isSyncEnabled() ? new Date() : null,
            pos365ImageSyncedAt: null,
            pos365ImageSyncError: null,
          } : {};
          const productUpdateData: Input = { ...productDataToPersist, ...posPriceSyncFields, ...posImageSyncFields };
          const statusChanged = hasExplicitStatus && currentPriceData.status !== data.status;
          const firstPublishedAt = statusChanged && data.status === "ACTIVE" && currentPriceData.publicationHistoryKnown && !currentPriceData.firstPublishedAt
            ? new Date()
            : currentPriceData.firstPublishedAt;
          if (statusChanged && data.status === "ACTIVE" && currentPriceData.publicationHistoryKnown && !currentPriceData.firstPublishedAt) productUpdateData.firstPublishedAt = firstPublishedAt;
          if (Object.hasOwn(input, "gallery") || Object.hasOwn(input, "image")) {
            productUpdateData.images = { deleteMany: {}, create: images.map((url: string, index: number) => ({ url, alt: data.name, sortOrder: index, isPrimary: index === 0 })) };
          }
          await tx.product.update({ where: { id }, data: productUpdateData });
          if (statusChanged && data.status === "ACTIVE") {
            await tx.auditLog.create({ data: { action: "PRODUCT_PUBLISHED", entityType: "PRODUCT", entityId: id, before: { status: currentPriceData.status, firstPublishedAt: currentPriceData.firstPublishedAt }, after: { status: data.status, firstPublishedAt } } });
          }
          const existingVariants = await tx.productPriceVariant.findMany({ where: { productId: id }, select: { id: true, optionKey: true } });
          const existingByKey = new Map(existingVariants.map((variant) => [variant.optionKey, variant]));
          for (const variant of variantCreate) {
            const existing = existingByKey.get(variant.optionKey);
            if (existing) {
              if (variant.sku !== currentVariantsByKey.get(variant.optionKey)?.sku) {
                const collision = await tx.productPriceVariant.findUnique({ where: { sku: variant.sku }, select: { id: true } });
                const productCollision = await tx.product.findUnique({ where: { sku: variant.sku }, select: { id: true } });
                if ((collision && collision.id !== existing.id) || productCollision) throw new ConflictException(`SKU biến thể ${variant.sku} đã được sử dụng.`);
              }
              const currentVariant = currentPriceData.variants.find((row) => row.id === existing.id);
              const changedInputFields = submittedVariantFields.get(existing.id) || new Set<string>();
              const variantUpdateData: Input = {};
              for (const field of ["sku", "quality", "shape", "beadSize", "carat", "gemstoneQuality", "price", "originalPrice", "imageUrls", "videoUrl"] as const) {
                if (changedInputFields.has(field)) variantUpdateData[field] = variant[field];
              }
              if (currentVariant && JSON.stringify(currentVariant.imageUrls) !== JSON.stringify(variant.imageUrls)) variantUpdateData.imageUrls = variant.imageUrls;
              if (currentVariant && String(currentVariant.videoUrl || "") !== String(variant.videoUrl || "")) variantUpdateData.videoUrl = variant.videoUrl;
              if (Object.keys(variantUpdateData).length) await tx.productPriceVariant.update({ where: { id: existing.id }, data: variantUpdateData });
            }
          }
          record = await tx.product.findUniqueOrThrow({ where: { id }, include: includeProduct });
        } else {
          throw new BadRequestException("Hãy tạo SKU trong Quản lý tồn kho trước, sau đó chọn SKU đó để tạo bài đăng sản phẩm.");
        }
        return record;
      });
      if (catalogChanged && result.pos365PriceSyncStatus === "PENDING") await this.pos365.syncProductPricesNow(result.id);
      if (imageSyncChanged) await this.pos365.queueProductImageSync(result.id);
      this.hooks.publishCatalogChange("product", id ? "updated" : "created", result.id);
      return await this.prisma.product.findUniqueOrThrow({ where: { id: result.id }, include: includeProduct });
    } catch (error: any) {
      if (error?.code === "P2025") throw new NotFoundException("Không tìm thấy sản phẩm.");
      if (error?.code === "P2002") throw new ConflictException("SKU hoặc đường dẫn sản phẩm đã tồn tại.");
      if (error?.code === "P2003") throw new BadRequestException("Danh mục sản phẩm không tồn tại.");
      throw error;
    }
  }

  async unpublishProduct(id: string) {
    try {
      const product = await this.prisma.product.update({ where: { id }, data: { status: "HIDDEN" }, include: includeProduct });
      this.hooks.publishCatalogChange("product", "updated", id);
      return product;
    }
    catch (error: any) { if (error?.code === "P2025") throw new NotFoundException("Không tìm thấy sản phẩm trong kho."); throw error; }
  }

  async deleteProduct(id: string, input: Input = {}, actor?: { id: string; correlationId?: string }) {
    const product = await this.prisma.product.findUnique({
      where: { id },
      include: { category: true, materialOption: true, gemstoneType: true, variants: { orderBy: { sortOrder: "asc" } } },
    });
    if (!product) throw new NotFoundException("Không tìm thấy sản phẩm trong kho.");
    const skus = [...new Set([product.sku, ...product.variants.map((variant) => variant.sku || "")].map((sku) => sku.trim()).filter(Boolean))];
    if (!this.pos365.status().configured) {
      throw new BadRequestException("POS365 chưa được cấu hình. Hãy kết nối POS365 trước khi xóa để xác nhận SKU bên POS cũng được gỡ.");
    }
    // Match exact SKU/Code and remove POS first. If POS rejects the deletion,
    // retain the local product so the two catalogs cannot silently diverge.
    const posResult = await this.pos365.deleteProductsBySku(skus);
    const reason = String(input.reason || "Xóa cứng sản phẩm theo yêu cầu quản trị").trim().slice(0, 1000);
    const deletedAt = new Date();
    const dateKey = `${deletedAt.getUTCFullYear()}${String(deletedAt.getUTCMonth() + 1).padStart(2, "0")}${String(deletedAt.getUTCDate()).padStart(2, "0")}`;
    const issueId = randomUUID();
    const issueNo = `PX${dateKey}-${issueId.slice(0, 6).toUpperCase()}`;
    let adjustmentIssueNo: string | null = null;
    try {
      await this.prisma.$transaction(async (tx) => {
        const current = await tx.product.findUnique({
          where: { id },
          include: { category: true, materialOption: true, gemstoneType: true, variants: { orderBy: { sortOrder: "asc" } } },
        });
        if (!current) throw new NotFoundException("Sản phẩm đã bị xóa khỏi kho.");
        const currentSkus = [...new Set([current.sku, ...current.variants.map((variant) => variant.sku || "")].map((sku) => sku.trim()).filter(Boolean))].sort();
        if (currentSkus.join("|") !== [...skus].sort().join("|")) {
          throw new ConflictException("SKU sản phẩm vừa thay đổi. Đã gỡ mã cũ khỏi POS; hãy tải lại danh sách và thử lại.");
        }
        const adjustmentNote = `[DELETE] Xóa cứng SKU ${current.sku}; giữ lại lịch sử phiếu. Lý do: ${reason}`;
        const historyRows = current.variants.length
          ? current.variants.filter((variant) => variant.stock > 0).map((variant) => ({
              variant, sku: variant.sku || current.sku,
              label: [variant.quality, variant.beadSize].filter(Boolean).join(" · ") || null,
              quantity: variant.stock,
            }))
          : current.stock > 0 ? [{ variant: null, sku: current.sku, label: null, quantity: current.stock }] : [];
        const totalQuantity = historyRows.reduce((sum, row) => sum + row.quantity, 0);
        if (!Number.isSafeInteger(totalQuantity) || totalQuantity > 2_147_483_647) throw new BadRequestException("Tổng tồn của SKU vượt giới hạn phiếu điều chỉnh.");
        if (historyRows.length) {
          await tx.inventoryIssue.create({ data: {
            id: issueId, issueNo, issuedAt: deletedAt, reason: "OTHER", recipient: "Xóa SKU khỏi hệ thống",
            warehouseName: "Kho chính", status: "COMPLETED", note: adjustmentNote,
            totalQuantity, totalAmount: 0,
          } });
          for (const row of historyRows) {
            const stoneName = current.kind === "GEMSTONE" ? current.gemstoneType?.name || current.materialOption?.name || null : current.materialOption?.name || null;
            await tx.inventoryIssueItem.create({ data: {
              issueId, productId: current.id, variantId: row.variant?.id || null,
              productName: current.name, productSku: row.sku, variantLabel: row.label,
              categoryName: current.category?.name || null, stoneName, kind: current.kind,
              quantity: row.quantity, unitPrice: 0, lineTotal: 0,
            } });
            await tx.inventoryMovement.create({ data: {
              productId: current.id, variantId: row.variant?.id || null,
              productName: current.name, productSku: row.sku, variantLabel: row.label,
              type: "OUT", quantity: row.quantity, stockBefore: row.quantity, stockAfter: 0,
              reference: issueNo, note: adjustmentNote,
            } });
          }
          adjustmentIssueNo = issueNo;
        }
        await tx.auditLog.create({ data: {
          adminId: actor?.id || null, correlationId: actor?.correlationId,
          action: "PRODUCT_HARD_DELETED", entityType: "Product", entityId: current.id,
          before: {
            id: current.id, sku: current.sku, name: current.name, status: current.status, stock: current.stock,
            variants: current.variants.map((variant) => ({ id: variant.id, sku: variant.sku, shape: variant.shape, quality: variant.quality, beadSize: variant.beadSize, stock: variant.stock })),
          },
          after: { deleted: true, reason, pos365DeletedSkus: posResult.deleted },
        } });
        // Historical rows keep their captured name, SKU, quantity and price; FK
        // relations are configured as SET NULL, so deleting catalog rows cannot
        // remove receipt, issue, movement or order history.
        await tx.product.delete({ where: { id: current.id } });
      }, { isolationLevel: "Serializable" });
    } catch (error) {
      // If the database transaction did not complete after POS365 removed the
      // item, queue a catalog stock sync to recreate/repair the still-local SKU.
      await this.hooks.queueProductStockSync(this.prisma, [id]).catch(() => undefined);
      throw error;
    }
    this.hooks.publishCatalogChange("product", "deleted", id);
    return { id, sku: product.sku, deletedPosSkus: posResult.deleted, retainedHistory: true, adjustmentIssueNo };
  }

}
