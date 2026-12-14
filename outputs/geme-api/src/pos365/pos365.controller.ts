import { Body, ConflictException, Controller, Get, Header, Post, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { AdminAuthGuard } from "../admin-auth/admin-auth.guard.js";
import { RequireAdminPermissions } from "../admin-auth/admin-permissions.js";
import { Pos365Service } from "./pos365.service.js";

@ApiTags("integrations")
@Controller("integrations/pos365")
@UseGuards(AdminAuthGuard)
@RequireAdminPermissions("integrations.read")
export class Pos365Controller {
  constructor(private readonly pos365: Pos365Service) {}

  @Get("status")
  @ApiOperation({ summary: "Kiểm tra POS365 đã có cấu hình phía máy chủ chưa" })
  status() {
    return this.pos365.status();
  }

  @Post("test-connection")
  @RequireAdminPermissions("integrations.manage")
  @ApiOperation({ summary: "Đăng nhập POS365 và kiểm tra quyền đọc chi nhánh (chỉ đọc)" })
  testConnection() {
    return this.pos365.testConnection();
  }

  @Get("catalog-preview")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Đối chiếu SKU POS365 tồn 0 với danh mục GEME (chỉ đọc)" })
  previewCatalogImport() {
    return this.pos365.previewCatalogImportFromPos();
  }

  @Post("catalog-import")
  @RequireAdminPermissions("integrations.manage", "catalog.write")
  @ApiOperation({ summary: "Luồng nhập danh mục trực tiếp đã tắt; dùng phiếu nhập kho để lưu lịch sử và xác thực Admin" })
  importCatalog() {
    throw new ConflictException("Luồng nhập danh mục trực tiếp đã tắt. Hãy thêm mã hàng tồn 0 tại Quản lý tồn kho → Nhập hàng để lưu lịch sử phiếu và xác thực Admin.");
  }

  @Post("sync-current-inventory")
  @RequireAdminPermissions("integrations.manage")
  @ApiOperation({ summary: "Đồng bộ số tồn hiện tại sang POS365 bằng phiếu kiểm kê và xác minh SKU" })
  syncCurrentInventory() {
    return this.pos365.syncCurrentInventory();
  }

  @Post("sync-product-prices")
  @RequireAdminPermissions("integrations.manage")
  @ApiOperation({ summary: "Đưa các giá bán đã cấu hình vào hàng đợi đồng bộ POS365" })
  syncProductPrices() {
    return this.pos365.queueAllProductPriceSync();
  }

  @Post("sync-product-images")
  @RequireAdminPermissions("integrations.manage")
  @ApiOperation({ summary: "Đưa ảnh GEME của sản phẩm đã có SKU vào hàng đợi POS365" })
  syncProductImages() {
    return this.pos365.queueAllProductImageSync();
  }

  @Post("product-price-status")
  @RequireAdminPermissions("integrations.read")
  @ApiOperation({ summary: "Đọc trạng thái đồng bộ giá theo mã hồ sơ sản phẩm" })
  productPriceStatuses(@Body("productIds") productIds: unknown) {
    const ids = Array.isArray(productIds) ? productIds.filter((id): id is string => typeof id === "string") : [];
    return this.pos365.productPriceSyncStatuses(ids);
  }

  @Get("sync-summary")
  @ApiOperation({ summary: "Xem trạng thái hàng đợi đồng bộ tồn, giá và đơn hàng POS365" })
  syncSummary() {
    return this.pos365.syncQueueSummary();
  }

  @Post("sync-unsent-orders")
  @RequireAdminPermissions("integrations.manage")
  @ApiOperation({ summary: "Đưa các đơn hàng chưa đồng bộ vào hàng đợi POS365" })
  syncUnsentOrders() {
    return this.pos365.queueUnsentOrders();
  }
}
