import { BadRequestException, Body, Controller, Get, Header, Param, Post, Req, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { AdminAuthGuard } from "../admin-auth/admin-auth.guard.js";
import { RequireAdminPermissions } from "../admin-auth/admin-permissions.js";
import type { AdminIdentity } from "../admin-auth/admin-auth.service.js";
import { ChatgptAdsService, type AdsFile } from "./chatgpt-ads.service.js";
import { ChatgptCatalogService } from "./chatgpt-catalog.service.js";
import { ChatgptCatalogSyncService } from "./chatgpt-catalog-sync.service.js";
import { ChatgptConversionWorker } from "./chatgpt-conversion-worker.service.js";

type AdminRequest = { adminIdentity: AdminIdentity };
const fileOptions = { limits: { fileSize: 20 * 1024 * 1024, files: 1 } };

@Controller("admin/marketing/chatgpt-ads")
@UseGuards(AdminAuthGuard)
export class ChatgptAdsController {
  constructor(private readonly ads: ChatgptAdsService, private readonly catalog: ChatgptCatalogService, private readonly sync: ChatgptCatalogSyncService, private readonly conversion: ChatgptConversionWorker) {}

  @Get("measurement/health")
  @RequireAdminPermissions("marketing.read")
  measurementHealth() { return this.conversion.health(); }

  @Get("catalog/categories")
  @RequireAdminPermissions("marketing.read")
  catalogCategories() { return this.catalog.categories(); }

  @Post("catalog/search")
  @RequireAdminPermissions("marketing.read")
  catalogSearch(@Body() body: unknown) { return this.catalog.search(body); }

  @Post("catalog/preview")
  @RequireAdminPermissions("marketing.read")
  catalogPreview(@Body() body: unknown) { return this.catalog.preview(body); }

  @Get("catalog/config/:feedId")
  @RequireAdminPermissions("chatgptAds.manage")
  catalogConfig(@Param("feedId") id: string) { return this.catalog.configuration(id); }

  @Post("catalog/config/:feedId")
  @RequireAdminPermissions("chatgptAds.manage")
  async saveCatalog(@Param("feedId") id: string, @Body() body: unknown) {
    const result = await this.sync.saveSelection(id, body);
    this.sync.requestSync(id);
    return result;
  }

  @Get("catalog/sync/:feedId")
  @RequireAdminPermissions("chatgptAds.manage", "chatgptAds.sensitive.manage")
  syncStatus(@Param("feedId") id: string) { return this.sync.status(id); }

  @Post("catalog/sync/:feedId/setup")
  @RequireAdminPermissions("chatgptAds.manage", "chatgptAds.sensitive.manage")
  syncSetup(@Param("feedId") id: string, @Body("confirm") confirm: unknown, @Req() request: AdminRequest) {
    return this.sync.setup(id, confirm === true, request.adminIdentity);
  }

  @Post("catalog/sync/:feedId/enable")
  @RequireAdminPermissions("chatgptAds.manage", "chatgptAds.sensitive.manage")
  syncEnable(@Param("feedId") id: string, @Body("fingerprint") fingerprint: unknown, @Body("confirm") confirm: unknown, @Body("mode") mode: unknown, @Req() request: AdminRequest) {
    if (mode !== "availability" && mode !== "replacement") throw new BadRequestException("Chọn cách đồng bộ sản phẩm.");
    return this.sync.enable(id, typeof fingerprint === "string" ? fingerprint : "", confirm === true, request.adminIdentity, mode);
  }

  @Post("catalog/sync/:feedId/disable")
  @RequireAdminPermissions("chatgptAds.manage", "chatgptAds.sensitive.manage")
  syncDisable(@Param("feedId") id: string) { return this.sync.disable(id); }

  @Post("catalog/sync/:feedId/recheck")
  @RequireAdminPermissions("chatgptAds.manage", "chatgptAds.sensitive.manage")
  syncRecheck(@Param("feedId") id: string) { return this.sync.recheck(id); }

  @Post("catalog/sync/:feedId/run")
  @RequireAdminPermissions("chatgptAds.manage", "chatgptAds.sensitive.manage")
  syncRun(@Param("feedId") id: string) { return this.sync.sync(id); }

  @Post("catalog/config/:feedId/rotate")
  @RequireAdminPermissions("chatgptAds.manage")
  rotateCatalog(@Param("feedId") id: string) { return this.catalog.rotate(id); }

  @Get("status")
  @RequireAdminPermissions("marketing.read")
  status() { return this.ads.status(); }

  @Post("read")
  @RequireAdminPermissions("marketing.read")
  read(@Body() body: unknown, @Req() request: AdminRequest) { return this.ads.read(body as never, request.adminIdentity); }

  @Post("manage")
  @RequireAdminPermissions("marketing.read")
  manage(@Body() body: unknown, @Req() request: AdminRequest) { return this.ads.manage(body as never, request.adminIdentity); }

  @Post("creative-upload")
  @RequireAdminPermissions("marketing.read")
  @UseInterceptors(FileInterceptor("file", fileOptions))
  uploadCreative(@UploadedFile() file: AdsFile | undefined, @Body("imageUrl") imageUrl: string | undefined, @Req() request: AdminRequest) {
    return this.ads.uploadCreative(file, imageUrl, request.adminIdentity);
  }

  @Post("audience-upload")
  @RequireAdminPermissions("marketing.read")
  @UseInterceptors(FileInterceptor("file", fileOptions))
  uploadAudience(@UploadedFile() file: AdsFile | undefined, @Req() request: AdminRequest) {
    return this.ads.uploadAudience(file, request.adminIdentity);
  }

  @Post("favicon-upload")
  @RequireAdminPermissions("marketing.read")
  @UseInterceptors(FileInterceptor("file", fileOptions))
  uploadAccountIcon(@UploadedFile() file: AdsFile | undefined, @Req() request: AdminRequest) {
    return this.ads.uploadAccountIcon(file, request.adminIdentity);
  }

  @Post("feeds/:feedId/sftp-access")
  @RequireAdminPermissions("marketing.read")
  createFeedSftpAccess(@Param("feedId") feedId: string, @Body() body: unknown, @Req() request: AdminRequest) {
    return this.ads.createFeedSftpAccess(feedId, body, request.adminIdentity);
  }

  @Post("conversion-key")
  @RequireAdminPermissions("marketing.read")
  createConversionKey(@Body("name") name: unknown, @Req() request: AdminRequest) {
    return this.ads.createCapiKey(name, request.adminIdentity);
  }

  @Post("send-conversions")
  @RequireAdminPermissions("marketing.read")
  sendConversions(@Body() body: unknown, @Req() request: AdminRequest) {
    return this.ads.sendCapiEvents(body, request.adminIdentity);
  }
}

@Controller("chatgpt-ads/catalog")
export class ChatgptCatalogPublicController {
  constructor(private readonly catalog: ChatgptCatalogService) {}

  @Get(":feedId/:signature/catalog.csv")
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Cache-Control", "private, no-store")
  @Header("Referrer-Policy", "no-referrer")
  async csv(@Param("feedId") id: string, @Param("signature") signature: string) {
    return this.catalog.publicCsv(id, signature);
  }
}
