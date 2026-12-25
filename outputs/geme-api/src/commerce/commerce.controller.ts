import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Header, Headers, NotFoundException, Param, Patch, Post, Put, Query, Req, Res, Sse, UseGuards, applyDecorators } from "@nestjs/common";
import { AdminAuthGuard } from "../admin-auth/admin-auth.guard.js";
import { AdminAuthService } from "../admin-auth/admin-auth.service.js";
import { AdminPermissionService, RequireAdminPermissions, type AdminPermission } from "../admin-auth/admin-permissions.js";
import type { AdminIdentity } from "../admin-auth/admin-auth.service.js";
import { CommerceService } from "./commerce.service.js";
import { AdminGlobalSearchService } from "./admin-global-search.service.js";
import { InventoryReadService } from "./inventory-read.service.js";
import { onlineOrderInput, onlineOrderQuoteInput } from "./online-order-input.js";
import { MediaAssetsService } from "../media/media-assets.service.js";
import { SePayBankAccountService } from "../sepay/sepay-bank-account.service.js";
import { LoyaltyService } from "../loyalty/loyalty.service.js";
import { OperationsService } from "../operations/operations.service.js";
import { ProductReviewsService } from "./product-reviews.service.js";
import { OptionalAegisCustomerGuard, type AegisCustomerIdentity } from "../auth/aegis-customer.guard.js";
import { issueOfflinePosGrant, verifyOfflinePosGrant } from "./offline-pos-grant.js";

type MediaResponse = { setHeader(name: string, value: string): void; end(data?: Uint8Array): void; redirect(status: number, url: string): unknown };
type AuthorizationRequest = { headers: { authorization?: string } };
type AdminRequest = { adminIdentity: AdminIdentity };
type StorefrontOrderRequest = { customerIdentity?: AegisCustomerIdentity };

const admin = (...permissions: AdminPermission[]) => permissions.length
  ? applyDecorators(UseGuards(AdminAuthGuard), RequireAdminPermissions(...permissions))
  : UseGuards(AdminAuthGuard);

@Controller()
export class CommerceController {
  @Get("admin/search") @UseGuards(AdminAuthGuard) @RequireAdminPermissions() @Header("Cache-Control", "no-store")
  globalSearch(@Req() request: AdminRequest, @Query("q") q?: string) { return this.globalSearchService.search(request.adminIdentity, q); }
  constructor(private readonly commerce: CommerceService, private readonly adminAuth: AdminAuthService, private readonly adminPermissions: AdminPermissionService, private readonly mediaStore: MediaAssetsService, private readonly sepayBankAccount: SePayBankAccountService, private readonly loyalty: LoyaltyService, private readonly inventoryRead: InventoryReadService, private readonly operations: OperationsService, private readonly productReviews: ProductReviewsService, private readonly globalSearchService: AdminGlobalSearchService) {}

  @Get("categories/public")
  @Header("Cache-Control", "no-store")
  publicCategories() { return this.commerce.categories(true); }

  @Get("categories")
  @admin("catalog.read")
  categories() { return this.commerce.categories(false); }
  @Post("categories") @admin("catalog.write") createCategory(@Body() body: Record<string, any>) { return this.commerce.createCategory(body); }
  @Patch("categories/:id") @admin("catalog.write") updateCategory(@Param("id") id: string, @Body() body: Record<string, any>) { return this.commerce.updateCategory(id, body); }
  @Delete("categories/:id") @admin("catalog.write") deleteCategory(@Param("id") id: string) { return this.commerce.deleteCategory(id); }

  // The sphere hierarchy is intentionally separate from product categories:
  // Quả cầu -> nhóm đá -> loại đá -> SKU/chất lượng.
  @Get("sphere-stones") @admin("catalog.read") sphereStones() { return this.commerce.sphereStoneCatalogAdmin(); }
  @Post("sphere-stones/groups") @admin("catalog.write") createSphereStoneGroup(@Body() body: Record<string, any>) { return this.commerce.saveSphereStoneGroup(body); }
  @Patch("sphere-stones/groups/:id") @admin("catalog.write") updateSphereStoneGroup(@Param("id") id: string, @Body() body: Record<string, any>) { return this.commerce.saveSphereStoneGroup(body, id); }
  @Post("sphere-stones/types") @admin("catalog.write") createSphereStoneType(@Body() body: Record<string, any>) { return this.commerce.saveSphereStoneType(body); }
  @Patch("sphere-stones/types/:id") @admin("catalog.write") updateSphereStoneType(@Param("id") id: string, @Body() body: Record<string, any>) { return this.commerce.saveSphereStoneType(body, id); }

  @Get("catalog/products/page")
  @Header("Cache-Control", "no-store")
  storefrontCatalogPage(@Query() query: Record<string, string | string[]>) { return this.commerce.storefrontCatalogPage(query); }

  @Get("catalog/home-featured")
  homeBestSellers() { return this.commerce.homeBestSellers(); }

  @Get("catalog/home-favorites")
  @Header("Cache-Control", "no-store")
  homeFavorites() { return this.commerce.homeFavorites(); }

  @Get("catalog/home-rail")
  @Header("Cache-Control", "no-store")
  homeRail(@Query() query: Record<string, unknown>) {
    return this.commerce.homeRail({
      kind: typeof query.kind === "string" ? query.kind : undefined,
      scope: typeof query.scope === "string" ? query.scope : undefined,
      page: typeof query.page === "string" ? query.page : undefined,
      snapshot: typeof query.snapshot === "string" ? query.snapshot : undefined,
    });
  }

  @Get("products")
  products(@Query() query: Record<string, string>) {
    const publicQuery: Record<string, string> = {};
    for (const key of ["kind", "categoryId", "gemstoneTypeId", "materialOptionId", "new", "featured", "search", "limit", "offset"] as const) {
      if (typeof query[key] === "string") publicQuery[key] = query[key];
    }
    publicQuery.view = query.view === "sitemap" ? "sitemap" : query.view === "storefront" ? "storefront" : "storefront-list";
    return this.commerce.products(publicQuery);
  }

  @Get("admin/products/page") @admin("catalog.read") @Header("Cache-Control", "private, no-store") adminProductsPage(@Query() query: Record<string, string>) { return this.commerce.adminReads.products(query); }
  @Get("admin/products") @admin("catalog.read") adminProducts(@Query() query: Record<string, string>) { return this.commerce.products(query); }
  // Keep static paths before the `:id` matcher so "events" isn't parsed as a UUID.
  @Sse("products/events") productEvents() { return this.commerce.catalogEvents(); }
  @Get("products/:id") @admin("catalog.read") adminProduct(@Param("id") id: string) { return this.commerce.adminProduct(id); }
  @Get("products/detail/:slug/related") relatedProducts(@Param("slug") slug: string, @Query("limit") limit?: string) { return this.commerce.relatedProducts(slug, limit); }
  @Get("products/detail/:slug") product(@Param("slug") slug: string) { return this.commerce.product(slug); }
  @Post("products") @admin("catalog.read") async createProduct(@Req() request: AdminRequest, @Body() body: Record<string, any>) { await this.assertProductMutation(request.adminIdentity, body, "create"); return this.commerce.saveProduct(body); }
  @Patch("products/by-sku/:sku") @admin("catalog.read") async updateProductBySku(@Req() request: AdminRequest, @Param("sku") sku: string, @Body() body: Record<string, any>) {
    const full = await this.assertProductMutation(request.adminIdentity, body);
    return full ? this.commerce.saveProductBySku(body, sku) : this.commerce.updateProductFieldsBySku(sku, body, request.adminIdentity);
  }
  @Patch("products/:id") @admin("catalog.read") async updateProduct(@Req() request: AdminRequest, @Param("id") id: string, @Body() body: Record<string, any>) {
    const full = await this.assertProductMutation(request.adminIdentity, body);
    return full ? this.commerce.saveProduct(body, id) : this.commerce.updateProductFields(id, body, request.adminIdentity);
  }
  @Patch("products/:id/sphere-item-prices") @admin("catalog.price.write") updateSphereItemPrices(@Req() request: AdminRequest, @Param("id") id: string, @Body() body: Record<string, any>) {
    if (!body || Object.keys(body).some((key) => key !== "items") || !Array.isArray(body.items)) throw new BadRequestException("Chỉ gửi danh sách items gồm sphereItemId và price để cập nhật giá từng vật phẩm.");
    return this.commerce.updateSphereItemPrices(id, body.items, request.adminIdentity);
  }
  @Delete("products/:id") @admin("catalog.read") async deleteProduct(@Req() request: AdminRequest, @Param("id") id: string, @Body() body?: Record<string, any>) { await this.assertProductMutation(request.adminIdentity, body || {}, "delete"); return this.commerce.deleteProduct(id, body, request.adminIdentity); }
  @Patch("products/:id/unpublish") @admin("catalog.read") async unpublishProduct(@Req() request: AdminRequest, @Param("id") id: string, @Body() body: Record<string, any> = {}) { await this.assertProductMutation(request.adminIdentity, body, "publish"); return this.commerce.updateProductPublication(id, "HIDDEN", request.adminIdentity, body.reason); }
  @Patch("products/:id/publication") @admin("catalog.read") async updateProductPublication(@Req() request: AdminRequest, @Param("id") id: string, @Body() body: Record<string, any>) { await this.assertProductMutation(request.adminIdentity, body, "publish"); return this.commerce.updateProductPublication(id, body.status, request.adminIdentity, body.reason); }
  @Patch("products/:id/new-label") @admin("catalog.publish") async updateProductNewLabel(@Req() request: AdminRequest, @Param("id") id: string, @Body() body: Record<string, any>) {
    if (!body || typeof body.isNew !== "boolean" || Object.keys(body).some((key) => !["isNew", "newUntil"].includes(key))) throw new BadRequestException("Chỉ gửi isNew dạng true/false và tùy chọn newUntil (ISO-8601 hoặc null) để cập nhật nhãn sản phẩm mới.");
    await this.adminPermissions.assertPermissions(request.adminIdentity, ["catalog.publish"]);
    return this.commerce.updateProductNewLabel(id, body.isNew, body.newUntil, request.adminIdentity);
  }

  private async assertProductMutation(identity: AdminIdentity, body: Record<string, any>, operation: "write" | "create" | "delete" | "publish" = "write"): Promise<boolean> {
    const required = new Set<string>();
    if (operation === "create") {
      required.add("catalog.write");
      if (body.status === "ACTIVE") required.add("catalog.publish");
      await this.adminPermissions.assertPermissions(identity, [...required]);
      return true;
    }
    if (operation === "delete") {
      required.add("catalog.delete");
      // Deletion currently removes exact matching SKU rows from POS365 as part
      // of the same user action, so both scopes are mandatory.
      required.add("integrations.manage");
      await this.adminPermissions.assertPermissions(identity, [...required]);
      return false;
    }
    if (operation === "publish") {
      required.add("catalog.publish");
      if (Object.keys(body).some((key) => !["status", "reason"].includes(key))) throw new BadRequestException("Chỉ gửi trạng thái xuất bản và lý do vào endpoint này.");
      await this.adminPermissions.assertPermissions(identity, [...required]);
      return false;
    }

    const contentFields = new Set(["name", "description", "fullDescription", "coverVideoUrl", "technicalImageUrl", "technicalVideoUrl", "gallery", "seoTitle", "seoDescription"]);
    const priceFields = new Set(["price", "originalPrice"]);
    const fullFields = new Set(["sku", "kind", "categoryId", "gemstoneTypeId", "materialOptionId", "metalMaterial", "stoneShape", "weightGrams", "lengthCm", "widthCm", "heightCm", "isNew", "isFeatured", "featured", "published"]);
    let usesContent = false;
    let usesPrice = false;
    let needsFullCatalog = false;
    for (const key of Object.keys(body)) {
      if (contentFields.has(key)) { usesContent = true; continue; }
      if (priceFields.has(key)) { usesPrice = true; continue; }
      if (key === "priceVariants") {
        if (!Array.isArray(body.priceVariants)) throw new BadRequestException("Danh sách biến thể không hợp lệ.");
        for (const row of body.priceVariants as Array<Record<string, unknown>>) {
          const keys = Object.keys(row || {});
          if (keys.some((field) => !["id", "sku", "price", "originalPrice", "imageUrls", "videoUrl"].includes(field))) needsFullCatalog = true;
          if (keys.some((field) => ["price", "originalPrice"].includes(field))) usesPrice = true;
          if (keys.some((field) => ["imageUrls", "videoUrl"].includes(field))) usesContent = true;
        }
        continue;
      }
      if (["stock", "minimumStock", "variants"].includes(key)) throw new BadRequestException("Không được sửa tồn kho qua hồ sơ sản phẩm. Dùng mục Quản lý tồn kho để tạo phiếu có kiểm toán.");
      if (key === "status") {
        if (Object.keys(body).length === 1) throw new BadRequestException("Dùng endpoint publication riêng và gửi status cùng lý do.");
        required.add("catalog.publish");
        needsFullCatalog = true;
        continue;
      }
      if (["isNew", "isFeatured", "featured", "published"].includes(key)) required.add("catalog.publish");
      if (fullFields.has(key) || !contentFields.has(key)) needsFullCatalog = true;
    }
    if (usesContent) required.add("catalog.content.write");
    if (usesPrice) required.add("catalog.price.write");
    if (needsFullCatalog) required.add("catalog.write");
    if (!required.size) throw new BadRequestException("Không có trường sản phẩm hợp lệ để cập nhật.");
    await this.adminPermissions.assertPermissions(identity, [...required]);
    return needsFullCatalog;
  }

  @Get("inventory/list") @admin("inventory.read") inventoryProductPage(@Query() query: Record<string, string>) { return this.inventoryRead.inventoryProductPage(query); }
  @Get("inventory") @admin("inventory.read") inventory() { return this.inventoryRead.inventory(); }
  @Get("inventory/movements") @admin("inventory.read") inventoryMovements(@Query("limit") limit?: string) { return this.inventoryRead.inventoryMovements(limit); }
  @Get("inventory/sku-rules") @admin("inventory.read") inventorySkuRules() { return this.inventoryRead.inventorySkuRules(); }
  @Get("inventory/gemstone-cut-rules") @admin("inventory.read") gemstoneCutRules() { return this.commerce.gemstoneCutRules(); }
  @Patch("inventory/gemstone-cut-rules") @admin("inventory.write") saveGemstoneCutRules(@Req() request: AdminRequest, @Body() body: Record<string, any>) { return this.commerce.saveGemstoneCutRules(body, request.adminIdentity); }
  @Get("inventory/spheres/catalog") @admin("inventory.read") sphereInventoryCatalog() { return this.inventoryRead.sphereInventoryCatalog(); }
  @Patch("inventory/sku-rules") @admin("inventory.write") saveInventorySkuRules(@Body() body: Record<string, any>) { return this.commerce.saveInventorySkuRules(body); }
  @Get("inventory/sku-next") @admin("inventory.read") nextInventorySku(@Query("categoryId") categoryId?: string, @Query("materialOptionId") materialOptionId?: string, @Query("sequence") sequence?: string, @Query("bangleShape") bangleShape?: string, @Query("bangleQuality") bangleQuality?: string, @Query("bangleSizeMm") bangleSizeMm?: string, @Query("autoSequence") autoSequence?: string, @Query("standaloneJadeSku") standaloneJadeSku?: string) { return this.commerce.nextInventorySku(categoryId || "", materialOptionId, sequence, { bangleShape, bangleQuality, bangleSizeMm, autoSequence, standaloneJadeSku }); }
  @Get("inventory/receipts/next-number") @admin("inventory.read") nextInventoryReceiptNumber(@Query("date") date?: string) { return this.commerce.nextInventoryReceiptNumber(date); }
  @Get("inventory/receipts") @admin("inventory.read") inventoryReceipts(@Query("limit") limit?: string) { return this.commerce.inventoryReceipts(limit); }
  @Get("inventory/receipts/:id") @admin("inventory.read") inventoryReceipt(@Param("id") id: string) { return this.commerce.inventoryReceipt(id); }
  @Get("inventory/receipt-password") @admin("settings.manage") inventoryReceiptPasswordStatus(@Req() request: AdminRequest) { return this.commerce.inventoryReceiptPasswordStatus(request.adminIdentity); }
  @Patch("inventory/receipt-password") @admin("settings.manage") setInventoryReceiptPassword(@Req() request: AdminRequest, @Body() body: Record<string, any>) { return this.commerce.setInventoryReceiptPassword(body, request.adminIdentity); }
  @Post("inventory/zero-stock-catalog/import") @admin("inventory.write") importZeroStockCatalog() { throw new ConflictException("Luồng nhập danh mục trực tiếp đã tắt. Hãy thêm mã hàng tồn 0 tại Quản lý tồn kho → Nhập hàng để lưu lịch sử phiếu và xác thực Admin."); }
  @Post("inventory/receipts") @admin("inventory.write") createInventoryReceipt(@Req() request: AdminRequest, @Body() body: Record<string, any>) { return this.commerce.createInventoryReceipt(body, request.adminIdentity); }
  @Post("inventory/receipts/reconcile-pos") @admin("inventory.write") reconcileInventoryReceiptsFromPos(@Body("receiptIds") receiptIds: unknown) { return this.commerce.reconcileInventoryReceiptsFromPos(receiptIds); }
  @Get("inventory/issues") @admin("inventory.read") inventoryIssues(@Query() query: Record<string, string>) { return this.commerce.inventoryIssues(query); }
  @Post("inventory/issues") @admin("inventory.write") createInventoryIssue(@Body() body: Record<string, any>) { return this.commerce.createInventoryIssue(body); }
  @Post("inventory/reset/preview") @admin("inventory.read") inventoryResetPreview(@Body() body: Record<string, any>) { return this.commerce.inventoryResetPreview(body); }
  @Post("inventory/reset") @admin("inventory.write") resetInventory(@Body() body: Record<string, any>) { return this.commerce.resetInventory(body); }
  @Patch("inventory/products/:id/minimum-stock") @admin("inventory.write") minimumStock(@Param("id") id: string, @Body() body: Record<string, any>) { return this.commerce.updateMinimumStock(id, body.minimumStock); }
  @Post("inventory/movements") @admin("inventory.write") createInventoryMovement(@Req() request: AdminRequest, @Body() body: Record<string, any>) { return this.commerce.createInventoryMovement(body, request.adminIdentity); }

  @Get("notifications") @admin("dashboard.read") notifications(@Req() request: AdminRequest, @Query() query: Record<string, string>) { return this.commerce.adminNotifications(request.adminIdentity.id, query); }
  @Patch("notifications/read-all") @admin("dashboard.read") markAllNotificationsRead(@Req() request: AdminRequest) { return this.commerce.markAllAdminNotificationsRead(request.adminIdentity.id); }
  @Patch("notifications/:id/read") @admin("dashboard.read") markNotificationRead(@Req() request: AdminRequest, @Param("id") id: string) { return this.commerce.markAdminNotificationRead(id, request.adminIdentity.id); }

  @Get("admin/customers/page") @admin("customers.read") @Header("Cache-Control", "private, no-store") adminCustomersPage(@Query() query: Record<string, string>) { return this.commerce.adminReads.customers(query); }
  @Get("admin/customers/:id") @admin("customers.read") @Header("Cache-Control", "private, no-store") adminCustomer(@Param("id") id: string) { return this.commerce.adminReads.customer(id); }
  @Get("admin/customers/:id/orders") @admin("customers.read") @Header("Cache-Control", "private, no-store") customerOrders(@Param("id") id: string, @Query() query: Record<string, string>) { return this.commerce.adminReads.orders({ ...query, customerId: id }); }
  @Get("customers") @admin("customers.read") customers(@Query() query: Record<string, string>) { return this.commerce.customers(query); }
  @Post("customers") @admin("customers.write") createCustomer(@Body() body: Record<string, any>) { return this.commerce.saveCustomer(body); }
  @Patch("customers/:id") @admin("customers.write") updateCustomer(@Param("id") id: string, @Body() body: Record<string, any>) { return this.commerce.saveCustomer(body, id); }

  @Get("loyalty") @admin("customers.read") loyaltyOverview(@Query("limit") limit?: string) { return this.loyalty.adminOverview(limit); }
  @Patch("loyalty/settings") @admin("customers.write") saveLoyaltySettings(@Req() request: AdminRequest, @Body() body: Record<string, unknown>) { return this.loyalty.saveSettings(body, request.adminIdentity); }
  @Post("loyalty/customers/:customerId/adjustment") @admin("customers.write") adjustLoyaltyPoints(@Req() request: AdminRequest, @Param("customerId") customerId: string, @Body() body: Record<string, unknown>) { return this.loyalty.adjustCustomer(customerId, body.points, body.note, request.adminIdentity); }

  @Get("admin/orders/page") @admin("orders.read") @Header("Cache-Control", "private, no-store") adminOrdersPage(@Query() query: Record<string, string>) { return this.commerce.adminReads.orders(query, query.view === "export"); }
  @Get("admin/orders/:id") @admin("orders.read") @Header("Cache-Control", "private, no-store") adminOrder(@Param("id") id: string) { return this.commerce.adminReads.order(id); }
  @Get("orders") @admin("orders.read") orders(@Query() query: Record<string, string>) { return this.commerce.orders(query); }
  @Post("admin/pos/offline-device") @admin("orders.write") @Header("Cache-Control", "private, no-store")
  async claimOfflinePosDevice(@Body("deviceId") deviceId: unknown, @Req() request: AdminRequest) {
    const registration = await this.commerce.claimOfflinePosDevice(deviceId);
    if (typeof registration.registeredAt !== "string") throw new ConflictException("Không xác minh được thiết bị POS.");
    return { ...registration, grant: issueOfflinePosGrant(request.adminIdentity.id, registration.deviceId, registration.registeredAt) };
  }
  @Post("admin/pos/offline-device/verify") @admin("orders.write") @Header("Cache-Control", "private, no-store")
  async verifyOfflinePosDevice(@Body("token") token: unknown, @Req() request: AdminRequest) {
    const grant = verifyOfflinePosGrant(token, request.adminIdentity.id);
    if (!grant || !await this.commerce.isOfflinePosDeviceRegistered(grant.deviceId, grant.registeredAt)) {
      throw new ForbiddenException("Quyền POS offline đã hết hạn hoặc bị thu hồi.");
    }
    return { authorized: true };
  }
  @Delete("admin/pos/offline-device") @admin("orders.write") releaseOfflinePosDevice() { return this.commerce.releaseOfflinePosDevice(); }
  @Get("admin/pos/offline-stock-reserves") @admin("orders.read") offlinePosStockReserves() { return this.commerce.offlinePosStockReserves(); }
  @Put("admin/pos/offline-stock-reserves") @admin("inventory.write") saveOfflinePosStockReserves(@Body("reserves") reserves: unknown) { return this.commerce.saveOfflinePosStockReserves(reserves); }
  @Get("admin/orders/:id/payment-qr") @admin("orders.read")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async adminOrderPaymentQr(@Param("id") id: string) {
    const snapshot = await this.commerce.adminOrderPaymentQr(id);
    const bankQr = snapshot.qrState === "READY" ? await this.sepayBankAccount.getPublicQrSettings() : null;
    // Re-read after fetching the account: payment may have arrived in the meantime.
    const current = bankQr ? await this.commerce.adminOrderPaymentQr(id) : snapshot;
    return { ...current, bankQr: current.qrState === "READY" ? bankQr : null };
  }
  @Get("shipping/delivery-map") @admin("shipping.read") shippingDeliveryMap() { return this.commerce.shippingDeliveryMap(); }
  @Get("orders/:code/payment-status")
  @Header("Cache-Control", "private, no-store, max-age=0")
  publicOrderPaymentStatus(@Param("code") code: string, @Headers("idempotency-key") idempotencyKey?: string) {
    return this.commerce.publicOrderPaymentStatus(code, idempotencyKey);
  }
  // Guest checkout remains public. POS orders use the separately protected admin route below.
  @Post("orders/quote") quoteStoreOrder(@Body() body: Record<string, any>) {
    return this.commerce.quoteOrder(onlineOrderQuoteInput(body));
  }
  @Post("orders") @UseGuards(OptionalAegisCustomerGuard) createStoreOrder(@Req() request: StorefrontOrderRequest, @Body() body: Record<string, any>, @Headers("idempotency-key") idempotencyKey?: string) {
    return this.commerce.createOrder(onlineOrderInput(body), undefined, false, idempotencyKey, request.customerIdentity);
  }
  @Post("admin/orders") @admin("orders.write") async createAdminOrder(@Body() body: Record<string, any>, @Req() request: AdminRequest, @Headers("idempotency-key") idempotencyKey?: string) {
    if (body.offlineClientOrderId) {
      const grant = verifyOfflinePosGrant(body.offlineGrant, request.adminIdentity.id);
      if (!grant || !await this.commerce.isOfflinePosDeviceRegistered(grant.deviceId, grant.registeredAt)) {
        throw new ForbiddenException("Quyền POS offline đã hết hạn hoặc bị thu hồi. Kiểm tra thiết bị trước khi đồng bộ.");
      }
    }
    const { offlineGrant: _grant, ...input } = body;
    return this.commerce.createOrder(input, undefined, true, idempotencyKey);
  }
  @Patch("orders/:id/status") @admin("orders.write") orderStatus(@Param("id") id: string, @Req() request: AdminRequest, @Body() body: Record<string, any>) { return this.commerce.updateOrderStatus(id, body.status, request.adminIdentity, body.reason); }
  @Patch("orders/:id/payment") @admin("finance.manage") orderPayment(@Param("id") id: string, @Body() body: Record<string, any>) { return this.commerce.markOrderPaid(id, body.status); }
  @Post("orders/:id/payments") @admin("finance.manage") recordOrderPayment(@Param("id") id: string, @Req() request: AdminRequest, @Body() body: Record<string, any>, @Headers("idempotency-key") idempotencyKey?: string) {
    return this.commerce.recordOrderPayment(id, request.adminIdentity, body, idempotencyKey);
  }
  @Post("orders/:id/payments/confirm-pos365") @admin("finance.manage") confirmBankTransferFromPos365(@Param("id") id: string, @Req() request: AdminRequest, @Headers("idempotency-key") idempotencyKey?: string) {
    return this.commerce.confirmBankTransferFromPos365(id, request.adminIdentity, idempotencyKey);
  }
  @Post("orders/:id/email/retry") @admin("orders.write") retryOrderEmail(@Param("id") id: string) { return this.commerce.retryOrderConfirmationEmail(id); }

  @Get("promotions/storefront") storefrontPromotions() { return this.commerce.storefrontPromotions(); }
  @Get("promotions") @admin("promotions.read") promotions(@Query() query: Record<string, string>) { return this.commerce.promotions(query); }
  @Post("promotions") @admin("promotions.write") createPromotion(@Body() body: Record<string, any>) { return this.commerce.savePromotion(body); }
  @Patch("promotions/:id") @admin("promotions.write") updatePromotion(@Param("id") id: string, @Body() body: Record<string, any>) { return this.commerce.savePromotion(body, id); }
  @Delete("promotions/:id") @admin("promotions.write") deletePromotion(@Param("id") id: string) { return this.commerce.deletePromotion(id); }

  @Get("blog") posts(@Query() query: Record<string, string>) {
    const publicQuery: Record<string, string> = {};
    for (const key of ["search", "category", "limit", "offset"] as const) if (typeof query[key] === "string") publicQuery[key] = query[key];
    publicQuery.view = query.view === "sitemap" ? "sitemap" : query.view === "storefront-journal" ? "storefront-journal" : "storefront-list";
    return this.commerce.posts(publicQuery);
  }
  @Get("admin/blog") @admin("content.read") adminPosts(@Query() query: Record<string, string>) { return this.commerce.posts(query); }
  @Get("blog/article/:slug") blogArticle(@Param("slug") slug: string) { return this.commerce.blogArticle(slug); }
  @Get("blog/:slug") post(@Param("slug") slug: string) { return this.commerce.post(slug); }
  @Post("blog") @admin("content.write") createPost(@Body() body: Record<string, any>) { return this.commerce.savePost(body); }
  @Patch("blog/:id") @admin("content.write") updatePost(@Param("id") id: string, @Body() body: Record<string, any>) { return this.commerce.savePost(body, id); }
  @Delete("blog/:id") @admin("content.write") deletePost(@Param("id") id: string) { return this.commerce.deletePost(id); }

  @Get("media") @admin("content.read") mediaAssets() { return this.commerce.mediaAssets(); }
  @Post("media") @admin("content.write") saveMedia(@Body() body: Record<string, any>) { return this.commerce.saveMedia(body); }

  @Get("admin/product-reviews") @admin("reviews.read") productReviewsList(@Query() query: Record<string, string>) { return this.productReviews.list(query); }
  @Patch("admin/product-reviews/:id") @admin("reviews.manage") moderateProductReview(@Param("id") id: string, @Req() request: AdminRequest, @Body() body: Record<string, unknown>) { return this.productReviews.moderate(id, body, request.adminIdentity); }

  @Post("returns/evidence") @admin("returns.create") saveReturnEvidence(@Body() body: Record<string, any>) {
    return this.commerce.saveMedia({ ...body, isPrivate: true, sourceKey: null });
  }

  @Get("returns/:id/evidence/:assetId") @admin("returns.read")
  async returnEvidence(@Param("id") id: string, @Param("assetId") assetId: string, @Res() response: MediaResponse) {
    if (!(await this.operations.returnEvidenceAttached(id, assetId))) throw new NotFoundException("Không tìm thấy tệp minh chứng của yêu cầu này.");
    const asset = await this.mediaStore.findById(assetId);
    if (!asset.isPrivate) throw new NotFoundException("Không tìm thấy tệp minh chứng của yêu cầu này.");
    const bytes = await this.mediaStore.read(asset);
    response.setHeader("Cache-Control", "private, no-store");
    response.setHeader("Content-Type", asset.mimeType);
    response.setHeader("Content-Length", String(asset.size));
    response.end(bytes);
  }

  @Get("media/assets/:key")
  @Header("Cache-Control", "public, max-age=3600, stale-while-revalidate=86400")
  async staticMedia(@Param("key") key: string, @Res() response: MediaResponse) {
    const asset = await this.mediaStore.findPublicByAssetKey(key);
    const publicUrl = this.mediaStore.publicDeliveryUrl(asset);
    if (publicUrl) {
      response.setHeader("Cache-Control", "public, max-age=3600, stale-while-revalidate=86400");
      return response.redirect(302, publicUrl);
    }
    const bytes = await this.mediaStore.read(asset);
    response.setHeader("Content-Type", asset.mimeType);
    response.setHeader("Content-Length", String(asset.size));
    response.end(bytes);
  }

  @Get("media/assets/:folder/:key")
  @Header("Cache-Control", "public, max-age=3600, stale-while-revalidate=86400")
  async nestedStaticMedia(@Param("folder") folder: string, @Param("key") key: string, @Res() response: MediaResponse) {
    const asset = await this.mediaStore.findPublicByAssetKey(`${folder}/${key}`);
    const publicUrl = this.mediaStore.publicDeliveryUrl(asset);
    if (publicUrl) {
      response.setHeader("Cache-Control", "public, max-age=3600, stale-while-revalidate=86400");
      return response.redirect(302, publicUrl);
    }
    const bytes = await this.mediaStore.read(asset);
    response.setHeader("Content-Type", asset.mimeType);
    response.setHeader("Content-Length", String(asset.size));
    response.end(bytes);
  }

  @Get("media/:id")
  @Header("Cache-Control", "public, max-age=3600, stale-while-revalidate=86400")
  async media(@Param("id") id: string, @Req() request: AuthorizationRequest, @Res() response: MediaResponse) {
    const asset = await this.mediaStore.findById(id);
    if (asset.isPrivate) {
      const identity = await this.adminAuth.authenticateAuthorization(request.headers.authorization);
      if (!identity) throw new NotFoundException("Không tìm thấy ảnh trong thư viện.");
      await this.adminPermissions.assertPermissions(identity, ["content.read"]);
    }
    const publicUrl = this.mediaStore.publicDeliveryUrl(asset);
    // Public SKU image objects are served by the media Worker through a strict
    // `product-images/{SKU}/{SKU}-{sequence}.{image}` allowlist. Redirecting
    // here avoids requiring API-side R2 credentials just to render a catalog
    // image; private assets still pass the authorization check above and are
    // never given a public delivery URL.
    if (publicUrl) {
      response.setHeader("Cache-Control", "public, max-age=3600, stale-while-revalidate=86400");
      return response.redirect(302, publicUrl);
    }
    const bytes = await this.mediaStore.read(asset);
    response.setHeader("Content-Type", asset.mimeType);
    response.setHeader("Content-Length", String(asset.size));
    if (asset.isPrivate) response.setHeader("Cache-Control", "private, no-store");
    response.end(bytes);
  }

  @Get("settings/public") async publicSettings() {
    const settings = await this.commerce.publicSettings();
    const bankQr = await this.sepayBankAccount.getPublicQrSettings();
    if (bankQr) settings.bankQr = bankQr;
    return settings;
  }
  @Get("policies/public/registration-consent") @Header("Cache-Control", "no-store") registrationPrivacyPolicy() { return this.commerce.registrationPrivacyPolicy(); }
  @Get("policies/public/:slug") @Header("Cache-Control", "no-store") publicCustomerPolicy(@Param("slug") slug: string) { return this.commerce.publicCustomerPolicy(slug); }
  @Get("policies") @admin("settings.manage") customerPolicies() { return this.commerce.customerPolicies(); }
  @Patch("policies") @admin("settings.manage") saveCustomerPolicies(@Body() body: { policies?: unknown; revision?: unknown }) { return this.commerce.saveCustomerPolicies(body?.policies, body?.revision); }
  @Get("settings") @admin("settings.manage") settings() { return this.commerce.settings(); }
  @Patch("settings") @admin("settings.manage") saveSettings(@Body() body: Record<string, unknown>) { return this.commerce.saveSettings(body); }
  @Get("reports/storefront") storefrontReport() { return this.commerce.storefrontSalesOverview(); }
  @Get("reports/overview") @admin("dashboard.read") report(@Query() query: Record<string, string>) { return this.commerce.report(query); }
  @Get("reports/customer-detail") @admin("finance.read", "customers.read") customerDetailReport(@Query() query: Record<string, string>) { return this.commerce.customerDetailReport(query); }
  @Get("reports/gross-profit") @admin("finance.read") grossProfitReport(@Query() query: Record<string, string>) { return this.commerce.grossProfitReport(query); }
}
