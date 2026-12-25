import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { createHash } from "node:crypto";
import { ProductCatalogWriteService } from "./product-catalog-write.service.js";
import { InventoryManagementService } from "./inventory-management.service.js";
import type { AdminIdentity } from "../admin-auth/admin-auth.service.js";
import { OrderManagementService } from "./order-management.service.js";
import { CommerceReportsService } from "./commerce-reports.service.js";
import { slugify, enumValue, parsePromotionBoundary, hasMediaSignature, parseDate } from "./commerce-helpers.js";
import { Observable, Subject, interval, merge, map } from "rxjs";
import { PrismaService } from "../prisma/prisma.service.js";
import type { Prisma } from "../generated/prisma/client.js";
import { Pos365Service } from "../pos365/pos365.service.js";
import { MediaAssetsService } from "../media/media-assets.service.js";
import { sanitizeBlogHtml } from "./blog-html.js";
import { CustomerPoliciesService } from "./customer-policies.service.js";
import { LoyaltyService } from "../loyalty/loyalty.service.js";
import { CatalogReadService } from "./catalog-read.service.js";
import { CatalogManagementService } from "./catalog-management.service.js";
import { AdminReadQueries } from "./admin-read-queries.js";

type Input = Record<string, any>;
@Injectable()
export class CommerceService implements OnModuleInit, OnModuleDestroy {
  get adminReads() { return new AdminReadQueries(this.prisma); }
  private readonly catalogChanges = new Subject<{ data: { entity: string; action: string; id?: string; at: string } }>();
  private readonly logger = new Logger(CommerceService.name);
  private soldOutCleanupTimer: ReturnType<typeof setInterval> | null = null;
  private promotionStatusTimer: ReturnType<typeof setInterval> | null = null;
  private orderEmailOutboxTimer: ReturnType<typeof setInterval> | null = null;
  private reservationExpiryTimer: ReturnType<typeof setInterval> | null = null;
  private pos365PaymentReconcileTimer: ReturnType<typeof setInterval> | null = null;
  private readonly catalogWrites: ProductCatalogWriteService;
  private readonly inventoryOperations: InventoryManagementService;
  private readonly orderManagement: OrderManagementService;
  private readonly reports: CommerceReportsService;
  constructor(private readonly prisma: PrismaService, private readonly pos365: Pos365Service, private readonly mediaStore: MediaAssetsService, private readonly loyalty: LoyaltyService, private readonly customerPolicyStore: CustomerPoliciesService = new CustomerPoliciesService(prisma), private readonly catalogReads: CatalogReadService = new CatalogReadService(prisma), private readonly catalogManagement: CatalogManagementService = new CatalogManagementService(prisma, catalogReads)) {
    this.catalogWrites = new ProductCatalogWriteService(prisma, pos365, catalogReads, {
      assertCategoryAllowsMaterial: (...args) => this.assertCategoryAllowsMaterial(...args),
      persistDataImageReference: (...args) => this.persistDataImageReference(...args),
      publishCatalogChange: (...args) => this.publishCatalogChange(...args),
      queueProductStockSync: (...args) => this.queueProductStockSync(...args),
    });
    this.inventoryOperations = new InventoryManagementService(prisma, pos365, {
      assertCategoryAllowsMaterial: (...args) => this.assertCategoryAllowsMaterial(...args),
      publishCatalogChange: (...args) => this.publishCatalogChange(...args),
      queueProductStockSync: (...args) => this.queueProductStockSync(...args),
    });
    this.orderManagement = new OrderManagementService(prisma, pos365, loyalty, catalogReads, {
      publishCatalogChange: (...args) => this.publishCatalogChange(...args),
      queueProductStockSync: (...args) => this.queueProductStockSync(...args),
    });
    this.reports = new CommerceReportsService(prisma);
  }

  private async queueProductStockSync(client: any, productIds: Iterable<string>) {
    const ids = [...new Set(productIds)].filter(Boolean);
    if (!ids.length) return;
    const enabled = this.pos365.isSyncEnabled();
    await client.product.updateMany({
      where: { id: { in: ids } },
      data: {
        pos365StockSyncStatus: enabled ? "PENDING" : "DISABLED",
        pos365StockSyncAttempts: 0,
        pos365StockSyncLastAttemptAt: null,
        pos365StockSyncNextAttemptAt: enabled ? new Date() : null,
        pos365StockSyncedAt: null,
        pos365StockSyncError: null,
      },
    });
  }

  async onModuleInit() {
    // Seed the required jewelry categories once at startup. Doing these
    // upserts inside GET /categories made every storefront page read write to
    // PostgreSQL and amplified traffic spikes into lock contention.
    await this.catalogManagement.ensureRequiredJewelryCategories();
    void this.catalogManagement.backfillMissingJewelryVariantSkus().catch((error) => this.logger.error("Không thể bổ sung SKU còn thiếu cho biến thể trang sức.", error));
    void this.normalizeLegacyProductImages().catch((error) => this.logger.error("Không thể chuyển ảnh sản phẩm sang thư viện media trong database.", error));
    void this.hideExpiredSoldOutListings().catch((error) => this.logger.error("Không thể tự ẩn bài đăng hết hàng đã quá 3 ngày.", error));
    void this.syncPromotionStatuses().catch((error) => this.logger.error("Không thể đồng bộ trạng thái khuyến mãi theo thời gian.", error));
    void this.processOrderEmailOutbox().catch((error) => this.logger.error("Không thể xử lý hàng đợi email xác nhận đơn.", error));
    void this.expireOrderReservations().catch((error) => this.logger.error("Không thể giải phóng tồn kho giữ quá hạn.", error));
    this.soldOutCleanupTimer = setInterval(() => {
      void this.hideExpiredSoldOutListings().catch((error) => this.logger.error("Không thể tự ẩn bài đăng hết hàng đã quá 3 ngày.", error));
    }, 5 * 60_000);
    this.soldOutCleanupTimer.unref?.();
    this.promotionStatusTimer = setInterval(() => {
      void this.syncPromotionStatuses().catch((error) => this.logger.error("Không thể đồng bộ trạng thái khuyến mãi theo thời gian.", error));
    }, 60_000);
    this.promotionStatusTimer.unref?.();
    this.orderEmailOutboxTimer = setInterval(() => {
      void this.processOrderEmailOutbox().catch((error) => this.logger.error("Không thể xử lý hàng đợi email xác nhận đơn.", error));
    }, 5_000);
    this.orderEmailOutboxTimer.unref?.();
    this.reservationExpiryTimer = setInterval(() => {
      void this.expireOrderReservations().catch((error) => this.logger.error("Không thể giải phóng tồn kho giữ quá hạn.", error));
    }, 5_000);
    this.reservationExpiryTimer.unref?.();
    // POS365 does not push payment events to GEME through the current API
    // integration. Re-read outstanding POS orders periodically; only an exact
    // received TotalPayment for the matching code/branch can capture payment.
    void this.reconcilePendingPos365Payments().catch(() => undefined);
    this.pos365PaymentReconcileTimer = setInterval(() => {
      void this.reconcilePendingPos365Payments().catch(() => undefined);
    }, 30_000);
    this.pos365PaymentReconcileTimer.unref?.();
  }

  onModuleDestroy() {
    if (this.soldOutCleanupTimer) clearInterval(this.soldOutCleanupTimer);
    if (this.promotionStatusTimer) clearInterval(this.promotionStatusTimer);
    if (this.orderEmailOutboxTimer) clearInterval(this.orderEmailOutboxTimer);
    if (this.reservationExpiryTimer) clearInterval(this.reservationExpiryTimer);
    if (this.pos365PaymentReconcileTimer) clearInterval(this.pos365PaymentReconcileTimer);
  }

  private async persistDataImageReference(value: string, filename: string, alt?: string | null) {
    const match = value.match(/^data:(image\/(?:png|jpeg|webp|gif|avif));base64,([A-Za-z0-9+/]+={0,2})$/i);
    if (!match) throw new BadRequestException("Dữ liệu ảnh sản phẩm không hợp lệ.");
    const mimeType = match[1].toLocaleLowerCase("en");
    const bytes = Buffer.from(match[2], "base64");
    if (!bytes.length || bytes.length > 8 * 1024 * 1024) throw new BadRequestException("Ảnh sản phẩm sau khi nén phải nhỏ hơn 8 MB.");
    const extension = mimeType === "image/jpeg" ? "jpg" : mimeType.slice("image/".length);
    const digest = createHash("sha256").update(bytes).digest("hex");
    const sourceKey = `assets/products/${digest}.${extension}`;
    const asset = await this.mediaStore.save({ filename, sourceKey, mimeType, bytes, alt: alt ? String(alt).slice(0, 240) : null, updateExisting: true });
    return asset.url;
  }

  private async normalizeLegacyProductImages() {
    let migrated = 0;
    while (true) {
      const images = await this.prisma.productImage.findMany({
        where: { url: { startsWith: "data:image/" } },
        select: { id: true, url: true, alt: true },
        take: 100,
      });
      if (!images.length) break;
      let batchMigrated = 0;
      for (const image of images) {
        try {
          const url = await this.persistDataImageReference(image.url, `product-${image.id}.webp`, image.alt);
          const result = await this.prisma.productImage.updateMany({ where: { id: image.id, url: image.url }, data: { url } });
          batchMigrated += result.count;
        } catch (error) {
          this.logger.warn(`Ảnh sản phẩm ${image.id} chưa được chuyển: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      migrated += batchMigrated;
      if (!batchMigrated) break;
    }

    const technicalImages = await this.prisma.product.findMany({
      where: { technicalImageUrl: { startsWith: "data:image/" } },
      select: { id: true, sku: true, technicalImageUrl: true },
      take: 500,
    });
    for (const product of technicalImages) {
      if (!product.technicalImageUrl) continue;
      try {
        const url = await this.persistDataImageReference(product.technicalImageUrl, `product-${product.sku}-technical.webp`, product.sku);
        await this.prisma.product.updateMany({ where: { id: product.id, technicalImageUrl: product.technicalImageUrl }, data: { technicalImageUrl: url } });
        migrated++;
      } catch (error) {
        this.logger.warn(`Ảnh thông số sản phẩm ${product.sku} chưa được chuyển: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (migrated) this.logger.log(`Đã chuyển ${migrated} ảnh sản phẩm sang URL media lưu trong PostgreSQL.`);
  }

  private async hideExpiredSoldOutListings() {
    // Older active listings can have zero stock without a soldOutAt timestamp.
    // Start their grace period now so they do not stay on the storefront forever.
    await this.prisma.product.updateMany({
      where: { status: "ACTIVE", stock: 0, soldOutAt: null },
      data: { soldOutAt: new Date() },
    });
    const cutoff = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    const expired = await this.prisma.product.findMany({
      where: { status: "ACTIVE", stock: 0, soldOutAt: { lte: cutoff } },
      select: { id: true },
      take: 500,
    });
    if (!expired.length) return;
    const result = await this.prisma.product.updateMany({
      where: { id: { in: expired.map((product) => product.id) }, status: "ACTIVE", stock: 0, soldOutAt: { lte: cutoff } },
      data: { status: "HIDDEN" },
    });
    if (result.count) {
      for (const product of expired.slice(0, result.count)) this.publishCatalogChange("product", "updated", product.id);
    }
  }

  private async syncPromotionStatuses() {
    const now = new Date();
    const expired = await this.prisma.promotion.updateMany({
      where: { status: { in: ["ACTIVE", "SCHEDULED", "PAUSED"] }, endsAt: { lte: now } },
      data: { status: "ENDED" },
    });
    const started = await this.prisma.promotion.updateMany({
      where: { status: "SCHEDULED", startsAt: { lte: now }, endsAt: { gt: now } },
      data: { status: "ACTIVE" },
    });
    if (expired.count || started.count) this.publishCatalogChange("promotion", "updated");
  }

  catalogEvents(): Observable<{ data: { entity?: string; action?: string; id?: string; at?: string } | string; type?: string }> {
    const keepAlive = interval(25_000).pipe(map(() => ({ type: "ping", data: "" })));
    return merge(this.catalogChanges.asObservable(), keepAlive);
  }

  private publishCatalogChange(entity: string, action: string, id?: string) {
    if (entity === "product" || entity === "category") this.catalogReads.invalidateProductCache();
    this.catalogChanges.next({ data: { entity, action, ...(id ? { id } : {}), at: new Date().toISOString() } });
  }

  notifyProductImagesUpdated(productId: string) {
    this.publishCatalogChange("product", "updated", productId);
  }

  notifyNewArrivalsConfigurationUpdated() {
    this.publishCatalogChange("category", "updated");
  }

  async categories(publicOnly = false) {
    return this.catalogReads.categories(publicOnly);
  }

  async storefrontCatalogPage(query: Record<string, string | string[] | undefined>) {
    return this.catalogReads.storefrontCatalogPage(query, () => this.storefrontSalesOverview());
  }

  async homeBestSellers() {
    return this.catalogReads.homeBestSellers(() => this.storefrontSalesOverview());
  }

  async homeFavorites() {
    return this.catalogReads.homeFavorites();
  }

  async homeRail(query: Record<string, string | undefined>) {
    return this.catalogReads.homeRail(query);
  }

  async createCategory(input: Input) {
    const category = await this.catalogManagement.createCategory(input);
    this.publishCatalogChange("category", "created", category.id);
    return category;
  }

  async updateCategory(id: string, input: Input) {
    const category = await this.catalogManagement.updateCategory(id, input);
    this.publishCatalogChange("category", "updated", category.id);
    return category;
  }

  async deleteCategory(id: string) {
    const result = await this.catalogManagement.deleteCategory(id);
    this.publishCatalogChange("category", "deleted", id);
    return result;
  }

  async products(query: Record<string, string>) {
    return this.catalogReads.products(query);
  }

  async adminProduct(id: string) {
    return this.catalogReads.adminProduct(id);
  }

  async product(slug: string) {
    return this.catalogReads.product(slug);
  }

  async relatedProducts(slug: string, limitInput?: string) {
    return this.catalogReads.relatedProducts(slug, limitInput);
  }

  async saveProductBySku(input: Input, skuInput: string) {
    return this.catalogWrites.saveProductBySku(input, skuInput);
  }

  async updateProductFields(id: string, input: Input, actor: { id: string; correlationId?: string }) {
    return this.catalogWrites.updateProductFields(id, input, actor);
  }

  async updateProductFieldsBySku(skuInput: string, input: Input, actor: { id: string; correlationId?: string }) {
    return this.catalogWrites.updateProductFieldsBySku(skuInput, input, actor);
  }

  async updateSphereItemPrices(idInput: string, rowsInput: unknown, actor: { id: string; correlationId?: string }) {
    return this.catalogWrites.updateSphereItemPrices(idInput, rowsInput, actor);
  }

  async updateProductPublication(id: string, statusInput: unknown, actor: { id: string; correlationId?: string }, reasonInput?: unknown) {
    return this.catalogWrites.updateProductPublication(id, statusInput, actor, reasonInput);
  }

  async updateProductNewLabel(id: string, isNewInput: unknown, newUntilInput: unknown, actor: { id: string; correlationId?: string }) {
    return this.catalogWrites.updateProductNewLabel(id, isNewInput, newUntilInput, actor);
  }

  async saveProduct(input: Input, id?: string) {
    return this.catalogWrites.saveProduct(input, id);
  }

  async unpublishProduct(id: string) {
    return this.catalogWrites.unpublishProduct(id);
  }

  async deleteProduct(id: string, input: Input = {}, actor?: { id: string; correlationId?: string }) {
    return this.catalogWrites.deleteProduct(id, input, actor);
  }

  async claimOfflinePosDevice(deviceIdInput: unknown) {
    return this.inventoryOperations.claimOfflinePosDevice(deviceIdInput);
  }

  async releaseOfflinePosDevice() {
    return this.inventoryOperations.releaseOfflinePosDevice();
  }

  async isOfflinePosDeviceRegistered(deviceId: string, registeredAt: string) {
    return this.inventoryOperations.isOfflinePosDeviceRegistered(deviceId, registeredAt);
  }

  async offlinePosStockReserves() {
    return this.inventoryOperations.offlinePosStockReserves();
  }

  async saveOfflinePosStockReserves(raw: unknown) {
    return this.inventoryOperations.saveOfflinePosStockReserves(raw);
  }

  async sphereStoneCatalogAdmin() {
    return this.inventoryOperations.sphereStoneCatalogAdmin();
  }

  async saveSphereStoneGroup(input: Input, id?: string) {
    return this.inventoryOperations.saveSphereStoneGroup(input, id);
  }

  async saveSphereStoneType(input: Input, id?: string) {
    return this.inventoryOperations.saveSphereStoneType(input, id);
  }

  async saveInventorySkuRules(input: Input) {
    return this.inventoryOperations.saveInventorySkuRules(input);
  }

  async nextInventoryReceiptNumber(dateInput?: string) {
    return this.inventoryOperations.nextInventoryReceiptNumber(dateInput);
  }

  inventoryReceipts(limitInput?: string) {
    return this.inventoryOperations.inventoryReceipts(limitInput);
  }

  async reconcileInventoryReceiptsFromPos(receiptIdsInput: unknown) {
    return this.inventoryOperations.reconcileInventoryReceiptsFromPos(receiptIdsInput);
  }

  async inventoryReceipt(id: string) {
    return this.inventoryOperations.inventoryReceipt(id);
  }

  async inventoryIssues(query: Record<string, string> = {}) {
    return this.inventoryOperations.inventoryIssues(query);
  }

  async createInventoryIssue(input: Input) {
    return this.inventoryOperations.createInventoryIssue(input);
  }

  async resetInventory(input: Input) {
    return this.inventoryOperations.resetInventory(input);
  }

  async inventoryResetPreview(input: Input) {
    return this.inventoryOperations.inventoryResetPreview(input);
  }

  async nextInventorySku(categoryId: string, materialOptionId?: string, sequence?: string, bangle: { bangleShape?: string; bangleQuality?: string; bangleSizeMm?: string; autoSequence?: string; standaloneJadeSku?: string } = {}) {
    return this.inventoryOperations.nextInventorySku(categoryId, materialOptionId, sequence, bangle);
  }

  async inventoryReceiptPasswordStatus(identity: AdminIdentity) {
    return this.inventoryOperations.inventoryReceiptPasswordStatus(identity);
  }

  gemstoneCutRules() { return this.inventoryOperations.gemstoneCutRules(); }
  saveGemstoneCutRules(input: Input, identity: AdminIdentity) { return this.inventoryOperations.saveGemstoneCutRules(input, identity); }

  async setInventoryReceiptPassword(input: Input, identity: AdminIdentity) {
    return this.inventoryOperations.setInventoryReceiptPassword(input, identity);
  }

  async importZeroStockCatalog(input: Input, identity: AdminIdentity) {
    return this.inventoryOperations.importZeroStockCatalog(input, identity);
  }

  async createInventoryReceipt(input: Input, identity: AdminIdentity) {
    return this.inventoryOperations.createInventoryReceipt(input, identity);
  }

  async updateMinimumStock(id: string, value: unknown) {
    return this.inventoryOperations.updateMinimumStock(id, value);
  }

  async createInventoryMovement(input: Input, actor?: { id: string; correlationId?: string }) {
    return this.inventoryOperations.createInventoryMovement(input, actor);
  }

  private async assertCategoryAllowsMaterial(client: any, categoryId: string, materialOptionId: string, enforceCategoryApplicability = true) {
    const [setting, applicabilitySetting] = await Promise.all([
      client.siteSetting.findUnique({ where: { key: "inventory.skuRules" }, select: { value: true } }),
      client.siteSetting.findUnique({ where: { key: "inventory.materialCategoryApplicability" }, select: { value: true } }),
    ]);
    const rules = Array.isArray(setting?.value) ? setting.value as Input[] : [];
    const applicability = applicabilitySetting?.value && typeof applicabilitySetting.value === "object" && !Array.isArray(applicabilitySetting.value)
      ? applicabilitySetting.value as Record<string, unknown>
      : {};
    const categoryIds = applicability[materialOptionId];
    const hasExplicitApplicability = Object.prototype.hasOwnProperty.call(applicability, materialOptionId) && Array.isArray(categoryIds);
    if (enforceCategoryApplicability && hasExplicitApplicability && !categoryIds.includes(categoryId)) {
      throw new BadRequestException("Loại đá này chưa được áp dụng cho danh mục sản phẩm đã chọn. Hãy chỉnh trong mục Loại đá.");
    }
    const rule = rules.find((candidate) => candidate.categoryId === categoryId);
    // Rules saved before category-specific stone lists remain unrestricted until edited.
    if (!hasExplicitApplicability && rule && Array.isArray(rule.materialOptionIds) && !rule.materialOptionIds.includes(materialOptionId)) {
      throw new BadRequestException("Loại đá này chưa được áp dụng cho danh mục sản phẩm đã chọn.");
    }
  }


  customers(query: Record<string, string>) {
    if (query.phone) {
      let phone = String(query.phone).replace(/\D/g, "");
      if (phone.startsWith("84") && phone.length >= 10) phone = `0${phone.slice(2)}`;
      return this.prisma.customer.findUnique({
        where: { phone },
        select: {
          id: true, name: true, email: true, phone: true, authSubjectId: true,
          defaultAddress: true, status: true, segment: true, avatarUrl: true, note: true,
        },
      }).then((customer) => customer ? [customer] : []);
    }

    const where: Input = {};
    if (query.status === "ACTIVE" || query.status === "INACTIVE") where.status = query.status;
    if (query.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(query.id)) where.id = query.id;
    const search = typeof query.search === "string" ? query.search.normalize("NFKC").trim().slice(0, 120) : "";
    if (search) where.OR = [{ name: { contains: search, mode: "insensitive" } }, { email: { contains: search, mode: "insensitive" } }, { phone: { contains: search, mode: "insensitive" } }];
    return this.prisma.customer.findMany({
      where,
      select: {
        id: true, name: true, email: true, phone: true, defaultAddress: true, status: true,
        segment: true, avatarUrl: true, note: true, createdAt: true,
        _count: { select: { orders: true, reviews: true } },
        orders: {
          orderBy: { placedAt: "desc" }, take: 5,
          select: {
            code: true, placedAt: true, totalAmount: true, status: true,
            items: { select: { productName: true, product: { select: { images: { orderBy: { sortOrder: "asc" }, take: 1, select: { url: true } } } } } },
          },
        },
      },
      orderBy: { createdAt: "desc" }, take: 500,
    });
  }

  async saveCustomer(input: Input, id?: string) {
    const name = String(input.name || "").trim();
    if (!name) throw new BadRequestException("Tên khách hàng không được để trống.");
    let phone = input.phone ? String(input.phone).replace(/\D/g, "") : null;
    if (phone?.startsWith("84") && phone.length >= 10) phone = `0${phone.slice(2)}`;
    const data = {
      name, email: input.email ? String(input.email).trim().toLowerCase() : null,
      phone,
      defaultAddress: input.defaultAddress ?? input.address ?? null,
      status: enumValue(input.status, ["ACTIVE", "INACTIVE"], "ACTIVE") as any,
      segment: input.segment || null, avatarUrl: input.avatarUrl || null, note: input.note || null,
    };
    try { return id ? await this.prisma.customer.update({ where: { id }, data }) : await this.prisma.customer.create({ data }); }
    catch (error: any) { if (error?.code === "P2025") throw new NotFoundException("Không tìm thấy khách hàng."); if (error?.code === "P2002") throw new ConflictException("Email hoặc số điện thoại đã được sử dụng."); throw error; }
  }

  async adminNotifications(adminId: string, query: Record<string, string> = {}) {
    const take = Math.min(Math.max(Number(query.limit) || 30, 1), 100);
    const [rows, unreadCount] = await Promise.all([
      this.prisma.adminNotification.findMany({
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take,
        include: { reads: { where: { adminId }, select: { readAt: true } } },
      }),
      this.prisma.adminNotification.count({ where: { reads: { none: { adminId } } } }),
    ]);
    return {
      items: rows.map(({ reads, ...notification }: any) => ({ ...notification, readAt: reads[0]?.readAt ?? null })),
      unreadCount,
    };
  }

  async markAdminNotificationRead(id: string, adminId: string) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      throw new BadRequestException("Mã thông báo không hợp lệ.");
    }
    const notification = await this.prisma.adminNotification.findUnique({ where: { id }, select: { id: true } });
    if (!notification) throw new NotFoundException("Không tìm thấy thông báo.");
    await this.prisma.adminNotificationRead.upsert({
      where: { notificationId_adminId: { notificationId: id, adminId } },
      create: { notificationId: id, adminId },
      update: { readAt: new Date() },
    });
    return { ok: true };
  }

  async markAllAdminNotificationsRead(adminId: string) {
    const unread = await this.prisma.adminNotification.findMany({
      where: { reads: { none: { adminId } } },
      select: { id: true },
    });
    if (unread.length) {
      await this.prisma.adminNotificationRead.createMany({
        data: unread.map(({ id }: { id: string }) => ({ notificationId: id, adminId })),
        skipDuplicates: true,
      });
    }
    return { markedRead: unread.length };
  }

  publicOrderPaymentStatus(...args: Parameters<OrderManagementService["publicOrderPaymentStatus"]>) { return this.orderManagement.publicOrderPaymentStatus(...args); }

  adminOrderPaymentQr(...args: Parameters<OrderManagementService["adminOrderPaymentQr"]>) { return this.orderManagement.adminOrderPaymentQr(...args); }

  orders(...args: Parameters<OrderManagementService["orders"]>) { return this.orderManagement.orders(...args); }

  shippingDeliveryMap(...args: Parameters<OrderManagementService["shippingDeliveryMap"]>) { return this.orderManagement.shippingDeliveryMap(...args); }

  updateOrderStatus(...args: Parameters<OrderManagementService["updateOrderStatus"]>) { return this.orderManagement.updateOrderStatus(...args); }

  markOrderPaid(...args: Parameters<OrderManagementService["markOrderPaid"]>) { return this.orderManagement.markOrderPaid(...args); }

  confirmBankTransferFromPos365(...args: Parameters<OrderManagementService["confirmBankTransferFromPos365"]>) { return this.orderManagement.confirmBankTransferFromPos365(...args); }

  recordOrderPayment(...args: Parameters<OrderManagementService["recordOrderPayment"]>) { return this.orderManagement.recordOrderPayment(...args); }

  quoteOrder(...args: Parameters<OrderManagementService["quoteOrder"]>) { return this.orderManagement.quoteOrder(...args); }

  startCustomerQrPayment(...args: Parameters<OrderManagementService["startCustomerQrPayment"]>) { return this.orderManagement.startCustomerQrPayment(...args); }

  createOrder(...args: Parameters<OrderManagementService["createOrder"]>) { return this.orderManagement.createOrder(...args); }

  retryOrderConfirmationEmail(...args: Parameters<OrderManagementService["retryOrderConfirmationEmail"]>) { return this.orderManagement.retryOrderConfirmationEmail(...args); }

  private processOrderEmailOutbox() { return this.orderManagement.processOrderEmailOutbox(); }

  private expireOrderReservations() { return this.orderManagement.expireOrderReservations(); }

  private reconcilePendingPos365Payments() { return this.orderManagement.reconcilePendingPos365Payments(); }

  async promotions(query: Record<string, string> = {}) {
    if (query.page !== undefined) return this.adminReads.promotions(query);
    const take = Math.min(Math.max(Number(query.limit) || 500, 1), 500);
    if (query.view === "admin-summary") return this.prisma.promotion.findMany({
      select: { id: true, name: true, code: true, type: true, value: true, status: true, visible: true, startsAt: true, endsAt: true, createdAt: true },
      orderBy: { createdAt: "desc" }, take,
    });
    return this.prisma.promotion.findMany({ include: { targets: { include: { category: true, product: true } }, _count: { select: { usages: true } } }, orderBy: { createdAt: "desc" }, take });
  }

  async storefrontPromotions() {
    const now = new Date();
    const promotions = await this.prisma.promotion.findMany({
      where: { visible: true, status: "ACTIVE", type: "PERCENTAGE" },
      select: { id: true, value: true, startsAt: true, endsAt: true, targets: { select: { categoryId: true, productId: true, excluded: true } } },
      take: 500,
    });
    const categories = await this.prisma.category.findMany({ select: { id: true, parentId: true } });
    const descendantsOf = (roots: string[]) => {
      const ids = new Set(roots);
      let changed = true;
      while (changed) {
        changed = false;
        for (const category of categories) {
          if (category.parentId && ids.has(category.parentId) && !ids.has(category.id)) { ids.add(category.id); changed = true; }
        }
      }
      return [...ids];
    };
    return promotions.map((promotion) => {
      const startsAt = parsePromotionBoundary(promotion.startsAt, "start");
      const endsAt = parsePromotionBoundary(promotion.endsAt, "end");
      const included = promotion.targets.filter((target) => !target.excluded);
      const excluded = promotion.targets.filter((target) => target.excluded);
      return {
        id: promotion.id,
        value: Number(promotion.value) || 0,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        productIds: included.flatMap((target) => target.productId ? [target.productId] : []),
        categoryIds: descendantsOf(included.flatMap((target) => target.categoryId ? [target.categoryId] : [])),
        excludedProductIds: excluded.flatMap((target) => target.productId ? [target.productId] : []),
        excludedCategoryIds: descendantsOf(excluded.flatMap((target) => target.categoryId ? [target.categoryId] : [])),
      };
    }).filter((promotion) => promotion.value > 0 && new Date(promotion.startsAt) <= now && new Date(promotion.endsAt) >= now);
  }

  private promotionData(input: Input) {
    const name = String(input.name || "").trim();
    if (!name) throw new BadRequestException("Tên khuyến mãi không được để trống.");
    const typeValue = String(input.type || "");
    const type = enumValue(typeValue, ["PERCENTAGE", "FIXED_AMOUNT", "FREE_SHIPPING", "GIFT", "POINTS"], /tiền|amount/i.test(typeValue) ? "FIXED_AMOUNT" : /ship/i.test(typeValue) ? "FREE_SHIPPING" : /quà|gift/i.test(typeValue) ? "GIFT" : /điểm|points/i.test(typeValue) ? "POINTS" : "PERCENTAGE");
    const start = parsePromotionBoundary(input.startsAt || input.startAt || input.startDate, "start");
    const end = parsePromotionBoundary(input.endsAt || input.endAt || input.endDate, "end", new Date(start.getTime() + 30 * 86400000));
    const now = new Date();
    const status = enumValue(input.status, ["DRAFT", "SCHEDULED", "ACTIVE", "PAUSED", "ENDED"], start > now ? "SCHEDULED" : end < now ? "ENDED" : "ACTIVE");
    const rawValue = input.value ?? input.discountValue ?? input.discount;
    return { name, description: input.description || null, type: type as any, code: input.code ? String(input.code).trim().toUpperCase() : null, value: Number(String(rawValue || "").replace(/[^0-9.]/g, "")) || null, startsAt: start, endsAt: end, status: status as any, usageLimit: Number(input.usageLimit ?? input.codeLimit) || null, autoEndAtLimit: Boolean(input.autoEndAtLimit ?? input.autoEnd), minimumOrder: Number(input.minimumOrder ?? input.minOrder) || null, conditions: input.conditions ?? undefined, visible: input.visible !== false, imageUrl: input.imageUrl || input.image || null };
  }

  async savePromotion(input: Input, id?: string) {
    const data = this.promotionData(input);
    const productTokens = Array.isArray(input.productIds) ? input.productIds.map(String) : Array.isArray(input.products) ? input.products.map(String) : [];
    const categoryTokens = Array.isArray(input.categoryIds) ? input.categoryIds.map(String) : input.category ? [String(input.category)] : [];
    const excludedProductTokens = Array.isArray(input.excludedProductIds) ? input.excludedProductIds.map(String) : [];
    const excludedCategoryTokens = Array.isArray(input.excludedCategoryIds) ? input.excludedCategoryIds.map(String) : [];
    const [categories, products, excludedCategories, excludedProducts] = await Promise.all([
      categoryTokens.length ? this.prisma.category.findMany({ where: { OR: [{ id: { in: categoryTokens } }, { name: { in: categoryTokens } }] }, select: { id: true } }) : [],
      productTokens.length ? this.prisma.product.findMany({ where: { OR: [{ id: { in: productTokens } }, { sku: { in: productTokens } }, { name: { in: productTokens } }] }, select: { id: true } }) : [],
      excludedCategoryTokens.length ? this.prisma.category.findMany({ where: { OR: [{ id: { in: excludedCategoryTokens } }, { name: { in: excludedCategoryTokens } }] }, select: { id: true } }) : [],
      excludedProductTokens.length ? this.prisma.product.findMany({ where: { OR: [{ id: { in: excludedProductTokens } }, { sku: { in: excludedProductTokens } }, { name: { in: excludedProductTokens } }] }, select: { id: true } }) : [],
    ]);
    const targets = [...categories.map((item) => ({ categoryId: item.id })), ...products.map((item) => ({ productId: item.id })), ...excludedCategories.map((item) => ({ categoryId: item.id, excluded: true })), ...excludedProducts.map((item) => ({ productId: item.id, excluded: true }))];
    try {
      const promotion = id
        ? await this.prisma.promotion.update({ where: { id }, data: { ...data, targets: { deleteMany: {}, ...(targets.length ? { create: targets } : {}) } }, include: { targets: { include: { category: true, product: true } }, _count: { select: { usages: true } } } })
        : await this.prisma.promotion.create({ data: { ...data, ...(targets.length ? { targets: { create: targets } } : {}) }, include: { targets: { include: { category: true, product: true } }, _count: { select: { usages: true } } } });
      this.publishCatalogChange("promotion", id ? "updated" : "created", promotion.id);
      return promotion;
    } catch (error: any) { if (error?.code === "P2025") throw new NotFoundException("Không tìm thấy khuyến mãi."); if (error?.code === "P2002") throw new ConflictException("Mã khuyến mãi đã tồn tại."); throw error; }
  }

  async deletePromotion(id: string) {
    try { await this.prisma.promotion.delete({ where: { id } }); this.publishCatalogChange("promotion", "deleted", id); return { deleted: true }; }
    catch (error: any) { if (error?.code === "P2025") throw new NotFoundException("Không tìm thấy khuyến mãi."); throw error; }
  }

  posts(query: Record<string, string>) {
    const where: Input = {};
    const search = typeof query.search === "string" ? query.search.normalize("NFKC").trim().slice(0, 120) : "";
    if (query.all !== "true") where.status = "PUBLISHED";
    if (query.status) where.status = query.status;
    if (search) where.OR = [{ title: { contains: search, mode: "insensitive" } }, { summary: { contains: search, mode: "insensitive" } }, { content: { contains: search, mode: "insensitive" } }];
    if (query.category) where.category = query.category;
    const take = Math.min(Math.max(Number(query.limit) || 500, 1), 500);
    const skip = Math.min(Math.max(Math.floor(Number(query.offset) || 0), 0), query.view === "sitemap" ? 2_000_000_000 : 1_000_000);
    if (query.view === "storefront-journal") return Promise.all([
      this.prisma.blogPost.findMany({
        where,
        select: { id: true, slug: true, title: true, summary: true, category: true, tags: true, content: true, coverImageUrl: true, publishedAt: true, createdAt: true, views: true, images: { orderBy: { sortOrder: "asc" }, take: 1, select: { url: true, alt: true, sortOrder: true } } },
        orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }, { id: "asc" }], take, skip,
      }),
      this.prisma.blogPost.count({ where }),
      this.prisma.blogPost.groupBy({ by: ["category"], where: { status: "PUBLISHED" }, _count: { _all: true } }),
      this.prisma.siteSetting.findUnique({ where: { key: "blogCategories" }, select: { value: true } }),
    ]).then(([rows, total, categoryRows, savedCategories]) => {
      const categories = new Map<string, number>(categoryRows.map((row) => [row.category?.trim() || "Chuyện GEME", row._count._all]));
      for (const category of Array.isArray(savedCategories?.value) ? savedCategories.value : []) {
        if (typeof category === "string" && category.trim() && !categories.has(category.trim())) categories.set(category.trim(), 0);
      }
      return {
        posts: rows.map(({ content, ...post }) => ({
        ...post,
        readingMinutes: Math.max(1, Math.ceil(content.replace(/<[^>]*>/g, " ").replace(/&nbsp;|&#160;/gi, " ").trim().split(/\s+/).filter(Boolean).length / 200)),
      })),
      total,
      categories: [...categories.entries()].sort(([left], [right]) => left.localeCompare(right, "vi")).map(([name, count]) => ({ name, count })),
      };
    });
    if (query.view === "sitemap") return this.prisma.blogPost.findMany({
      where,
      select: { slug: true, createdAt: true, updatedAt: true, publishedAt: true },
      orderBy: [{ slug: "asc" }, { id: "asc" }], take, skip,
    });
    if (query.view === "storefront-list") return this.prisma.blogPost.findMany({
      where,
      select: { id: true, slug: true, title: true, summary: true, category: true, tags: true, coverImageUrl: true, publishedAt: true, createdAt: true, updatedAt: true, views: true, images: { orderBy: { sortOrder: "asc" }, take: 1, select: { url: true, alt: true, sortOrder: true } } },
      orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }, { id: "asc" }], take, skip,
    });
    if (query.view === "admin-summary") return this.prisma.blogPost.findMany({
      where,
      select: { id: true, title: true, summary: true, category: true, status: true, publishedAt: true, createdAt: true, coverImageUrl: true },
      orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }], take, skip,
    });
    return this.prisma.blogPost.findMany({ where, include: { images: { orderBy: { sortOrder: "asc" } }, author: { select: { displayName: true } } }, orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }], take, skip })
      .then((rows) => rows.map((post) => ({ ...post, content: sanitizeBlogHtml(post.content) })));
  }

  async post(slug: string) {
    const post = await this.prisma.blogPost.findFirst({ where: { slug, status: "PUBLISHED" }, include: { images: { orderBy: { sortOrder: "asc" } }, author: { select: { displayName: true } } } });
    if (!post) throw new NotFoundException("Không tìm thấy bài viết.");
    await this.prisma.blogPost.update({ where: { id: post.id }, data: { views: { increment: 1 } } });
    return { ...post, content: sanitizeBlogHtml(post.content) };
  }

  async blogArticle(slug: string) {
    const [post, recentPosts, categoryRows, savedCategories] = await Promise.all([
      this.prisma.blogPost.findFirst({ where: { slug, status: "PUBLISHED" }, include: { images: { orderBy: { sortOrder: "asc" } }, author: { select: { displayName: true } } } }),
      this.prisma.blogPost.findMany({
        where: { status: "PUBLISHED" },
        select: { id: true, slug: true, title: true, category: true, coverImageUrl: true, publishedAt: true, createdAt: true, images: { orderBy: { sortOrder: "asc" }, take: 1, select: { url: true, alt: true, sortOrder: true } } },
        orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }], take: 6,
      }),
      this.prisma.blogPost.groupBy({ by: ["category"], where: { status: "PUBLISHED" }, _count: { _all: true } }),
      this.prisma.siteSetting.findUnique({ where: { key: "blogCategories" }, select: { value: true } }),
    ]);
    if (!post) throw new NotFoundException("Không tìm thấy bài viết.");
    void this.prisma.blogPost.update({ where: { id: post.id }, data: { views: { increment: 1 } } }).catch(() => undefined);
    const posts = recentPosts
      .filter((item) => item.id !== post.id)
      .sort((a, b) => Number(b.category === post.category) - Number(a.category === post.category))
      .slice(0, 4);
    const categories = new Map<string, number>(categoryRows.map((row) => [row.category?.trim() || "Chuyện GEME", row._count._all]));
    for (const category of Array.isArray(savedCategories?.value) ? savedCategories.value : []) {
      if (typeof category === "string" && !categories.has(category)) categories.set(category, 0);
    }
    return { post: { ...post, content: sanitizeBlogHtml(post.content) }, posts, categories: [...categories.entries()].sort(([a], [b]) => a.localeCompare(b, "vi")).map(([name, count]) => ({ name, count })) };
  }

  async savePost(input: Input, id?: string) {
    const title = String(input.title || input.name || "").trim();
    let content = String(input.content || "");
    if (!title || !content) throw new BadRequestException("Bài viết cần tiêu đề và nội dung.");
    const statusValue = String(input.status || "DRAFT");
    const status = enumValue(statusValue, ["DRAFT", "PUBLISHED", "SCHEDULED", "ARCHIVED"], /xuất bản|published/i.test(statusValue) ? "PUBLISHED" : /lên lịch|scheduled/i.test(statusValue) ? "SCHEDULED" : "DRAFT");
    const storeImage = async (url: string, alt?: string | null) => {
      const match = /^data:(image\/(?:png|jpeg|webp|gif|avif));base64,([A-Za-z0-9+/=]+)$/i.exec(url);
      if (!match) return url;
      const mimeType = match[1].toLocaleLowerCase();
      const bytes = Buffer.from(match[2], "base64");
      if (!bytes.length || bytes.length > 8 * 1024 * 1024) throw new BadRequestException("Ảnh blog phải nhỏ hơn 8 MB.");
      if (!hasMediaSignature(mimeType, bytes)) throw new BadRequestException("Nội dung ảnh blog không khớp định dạng đã khai báo.");
      const digest = createHash("sha256").update(bytes).digest("hex");
      const extension = mimeType === "image/jpeg" ? "jpg" : mimeType.slice("image/".length);
      const asset = await this.mediaStore.save({
        filename: `blog-${digest}.${extension}`,
        sourceKey: `blog/${digest}.${extension}`,
        mimeType,
        bytes,
        alt: alt?.slice(0, 240) || null,
        updateExisting: true,
      });
      return asset.url;
    };
    const rawCover = String(input.coverImageUrl || input.cover || input.images?.[0]?.url || input.images?.[0] || "") || null;
    const imageEntries = (Array.isArray(input.images) ? input.images : rawCover ? [rawCover] : [])
      .map((item: unknown) => typeof item === "string" ? { url: item, alt: "" } : item && typeof item === "object" && typeof (item as Input).url === "string" ? { url: String((item as Input).url), alt: String((item as Input).alt || "") } : null)
      .filter((item): item is { url: string; alt: string } => Boolean(item?.url))
      .slice(0, 12);
    const rawImages = imageEntries.map((item) => item.url);
    const imageAlts = new Map(imageEntries.map((item) => [item.url, item.alt]));
    const inlineImageAlts = new Map<string, string>();
    for (const tag of content.matchAll(/<img\b[^>]*>/gi)) {
      const src = tag[0].match(/\bsrc\s*=\s*(["'])(.*?)\1/i)?.[2];
      const alt = tag[0].match(/\balt\s*=\s*(["'])(.*?)\1/i)?.[2];
      if (src && alt) inlineImageAlts.set(src, alt);
    }
    const images = await Promise.all(rawImages.map((url) => storeImage(url, imageAlts.get(url) || inlineImageAlts.get(url) || title)));
    const imageRows = images.map((url, sortOrder) => ({
      url,
      alt: imageEntries[sortOrder]?.alt?.slice(0, 240) || (rawImages[sortOrder] === rawCover ? String(input.coverImageAlt || "").slice(0, 240) : "") || inlineImageAlts.get(rawImages[sortOrder])?.slice(0, 240) || null,
      sortOrder,
    }));
    const imageSources = new Set([...content.matchAll(/data:image\/(?:png|jpeg|webp|gif|avif);base64,[A-Za-z0-9+/=]+/gi)].map((match) => match[0]));
    const storedSources = new Map<string, string>();
    await Promise.all([...imageSources].map(async (url) => storedSources.set(url, await storeImage(url, title))));
    for (const [source, target] of storedSources) content = content.split(source).join(target);
    const coverAlt = String(input.coverImageAlt || imageAlts.get(rawCover || "") || inlineImageAlts.get(rawCover || "") || title);
    const coverImageUrl = rawCover ? await storeImage(rawCover, coverAlt) : images[0] || null;
    content = sanitizeBlogHtml(content);
    if (content.length > 1_000_000) throw new BadRequestException("Nội dung bài viết vượt quá giới hạn 1 MB.");
    const data = { title, slug: slugify(input.slug || title), summary: input.summary || null, category: input.category || null, tags: Array.isArray(input.tags) ? input.tags.map(String) : [], content, coverImageUrl, status: status as any, seoTitle: input.seoTitle || null, seoDescription: input.seoDescription || null, publishedAt: status === "PUBLISHED" ? parseDate(input.publishedAt || input.date) : null };
    try {
      const post = id
        ? await this.prisma.blogPost.update({ where: { id }, data: { ...data, images: { deleteMany: {}, create: imageRows } }, include: { images: { orderBy: { sortOrder: "asc" } } } })
        : await this.prisma.blogPost.create({ data: { ...data, images: { create: imageRows } }, include: { images: { orderBy: { sortOrder: "asc" } } } });
      this.publishCatalogChange("blog", id ? "updated" : "created", post.id);
      return post;
    } catch (error: any) { if (error?.code === "P2025") throw new NotFoundException("Không tìm thấy bài viết."); if (error?.code === "P2002") throw new ConflictException("Slug bài viết đã tồn tại."); throw error; }
  }

  async deletePost(id: string) {
    try { await this.prisma.blogPost.delete({ where: { id } }); this.publishCatalogChange("blog", "deleted", id); return { deleted: true }; }
    catch (error: any) { if (error?.code === "P2025") throw new NotFoundException("Không tìm thấy bài viết."); throw error; }
  }

  async settings() {
    const rows = await this.prisma.siteSetting.findMany();
    return Object.fromEntries(rows.filter((row) => row.key !== "bankQr" && row.key !== "inventory.receiptCompletionPasswordHash").map((row) => [row.key, row.value]));
  }

  async customerPolicies() {
    return this.customerPolicyStore.list();
  }

  async saveCustomerPolicies(input: unknown, revision?: unknown) {
    const policies = await this.customerPolicyStore.save(input, revision);
    this.publishCatalogChange("settings", "updated");
    return policies;
  }

  async publicCustomerPolicy(slug: string) {
    return this.customerPolicyStore.publicPolicy(slug);
  }

  async registrationPrivacyPolicy() {
    return this.customerPolicyStore.registrationPrivacyPolicy();
  }

  async publicSettings() {
    const publicKeys = ["banners", "footerContent", "catalogEditorialPromos", "newArrivalsMedia", "shopMenuEditorial", "bankQr", "address", "addressNote", "phone", "supportEmail", "openingHours", "socialLinks", "blogCategories"];
    const rows = await this.prisma.siteSetting.findMany({ where: { key: { in: publicKeys } }, select: { key: true, value: true } });
    const settings = Object.fromEntries(rows.map((row) => [row.key, row.value]));
    // Legal entity and tax identifiers remain available to administrators in
    // the private settings endpoint, but must never be exposed publicly.
    if (settings.footerContent && typeof settings.footerContent === "object" && !Array.isArray(settings.footerContent)) {
      const publicFooter: Prisma.JsonObject = { ...(settings.footerContent as Prisma.JsonObject) };
      delete publicFooter.businessName;
      delete publicFooter.taxId;
      settings.footerContent = publicFooter;
    }
    const facebookPage = await this.prisma.socialAccount.findFirst({
      where: { platform: "FACEBOOK_PAGE", active: true, selected: true, connection: { status: "ACTIVE" } },
      select: { remoteAccountId: true, username: true },
      orderBy: { updatedAt: "desc" },
    });
    const facebookHandle = String(facebookPage?.username || facebookPage?.remoteAccountId || "").trim();
    if (/^[A-Za-z0-9._-]{1,100}$/.test(facebookHandle)) {
      settings.facebookMessengerUrl = `https://m.me/${encodeURIComponent(facebookHandle)}`;
    } else {
      delete settings.facebookMessengerUrl;
    }
    const bankQr = settings.bankQr && typeof settings.bankQr === "object" ? settings.bankQr as Record<string, unknown> : null;
    const bankCode = typeof bankQr?.bankCode === "string" ? bankQr.bankCode.trim() : "";
    const accountNumber = typeof bankQr?.accountNumber === "string" ? bankQr.accountNumber.trim() : "";
    const accountName = typeof bankQr?.accountName === "string" ? bankQr.accountName.trim().slice(0, 100) : "";
    if (bankQr?.enabled === true && /^[a-z0-9.-]{2,20}$/i.test(bankCode) && /^[0-9]{6,19}$/.test(accountNumber) && accountName) {
      settings.bankQr = { enabled: true, bankCode, accountNumber, accountName };
    } else {
      delete settings.bankQr;
    }
    return settings;
  }

  async storefrontSalesOverview() {
    const from = new Date(Date.now() - 30 * 86400000);
    const to = new Date();
    const products = await this.prisma.$queryRaw<Array<{ sku: string; sold: number }>>`
      SELECT i.product_sku AS sku, COALESCE(SUM(i.quantity), 0)::int AS sold
      FROM order_items i
      JOIN orders o ON o.id = i.order_id
      WHERE o.placed_at >= ${from} AND o.placed_at <= ${to} AND o.status::text <> 'CANCELLED'
      GROUP BY i.product_sku
    `;
    return { products };
  }

  mediaAssets() {
    return this.prisma.mediaAsset.findMany({
      select: { id: true, filename: true, sourceKey: true, mimeType: true, size: true, alt: true, createdAt: true },
      orderBy: { createdAt: "desc" },
    });
  }

  async saveMedia(input: Input) {
    const filename = String(input.filename || "image.webp").replace(/[\\/\r\n\0]/g, "_").slice(0, 240);
    const mimeType = String(input.mimeType || "").toLocaleLowerCase();
    if (!/^image\/(png|jpeg|webp|gif|avif)$/.test(mimeType) && !/^video\/(mp4|webm)$/.test(mimeType) && mimeType !== "application/pdf") throw new BadRequestException("Chỉ chấp nhận ảnh PNG, JPG, WebP, GIF, AVIF, video MP4/WebM hoặc PDF.");
    const raw = String(input.base64 || input.data || "");
    const encoded = raw.includes(",") ? raw.slice(raw.indexOf(",") + 1) : raw;
    if (!encoded || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) throw new BadRequestException("Dữ liệu media không hợp lệ.");
    const bytes = Buffer.from(encoded, "base64");
    if (!bytes.length || bytes.length > 8 * 1024 * 1024) throw new BadRequestException("Tệp phải nhỏ hơn hoặc bằng 8 MB.");
    if (!hasMediaSignature(mimeType, bytes)) throw new BadRequestException("Nội dung tệp không khớp với định dạng đã khai báo.");

    const sourceKey = input.sourceKey ? String(input.sourceKey).replace(/^\/+/, "").slice(0, 500) : null;
    const isPrivate = input.isPrivate === true || mimeType === "application/pdf";
    const asset = await this.mediaStore.save({
      filename,
      sourceKey,
      mimeType,
      isPrivate,
      bytes,
      alt: input.alt ? String(input.alt).slice(0, 240) : null,
      updateExisting: true,
    });
    return asset;
  }

  async saveSettings(input: Record<string, unknown>) {
    if (Object.prototype.hasOwnProperty.call(input, "bankQr")) throw new BadRequestException("Thông tin QR được lấy tự động từ SePay và không còn cấu hình trong Admin.");
    if (Object.prototype.hasOwnProperty.call(input, "inventory.receiptCompletionPasswordHash")) throw new BadRequestException("Mật khẩu chốt phiếu phải được quản lý qua mục bảo mật nhập kho.");
    await this.prisma.$transaction(Object.entries(input).map(([key, value]) => this.prisma.siteSetting.upsert({ where: { key }, create: { key, value: value as any }, update: { value: value as any } })));
    this.publishCatalogChange("settings", "updated");
    return this.settings();
  }

  grossProfitReport(...args: Parameters<CommerceReportsService["grossProfitReport"]>) { return this.reports.grossProfitReport(...args); }

  report(...args: Parameters<CommerceReportsService["report"]>) { return this.reports.report(...args); }

  customerDetailReport(...args: Parameters<CommerceReportsService["customerDetailReport"]>) { return this.reports.customerDetailReport(...args); }

}


