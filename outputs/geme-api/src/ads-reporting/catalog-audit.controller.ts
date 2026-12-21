import { Body, Controller, Get, Param, Post, Req, UseGuards } from "@nestjs/common";
import type { AdminIdentity } from "../admin-auth/admin-auth.service.js";
import { GmcCatalogSyncService } from "./gmc-catalog-sync.service.js";
import { GmcCatalogWorker } from "./gmc-catalog-worker.service.js";
import { GmcCategoryVisibilityService } from "./gmc-category-visibility.service.js";
import { GmcCatalogReadinessService } from "./gmc-catalog-readiness.service.js";
import { GmcPosPriceCheckJob } from "./gmc-pos-price-check.job.js";
import { AdminAuthGuard } from "../admin-auth/admin-auth.guard.js";
import { RequireAdminPermissions } from "../admin-auth/admin-permissions.js";
import { CatalogAuditService } from "./catalog-audit.service.js";

@Controller("admin/marketing/catalog-audit")
@UseGuards(AdminAuthGuard)
@RequireAdminPermissions("marketing.read")
export class CatalogAuditController {
  constructor(private readonly audit: CatalogAuditService, private readonly sync: GmcCatalogSyncService,
    private readonly worker: GmcCatalogWorker, private readonly readiness: GmcCatalogReadinessService,
    private readonly priceCheck: GmcPosPriceCheckJob, private readonly categoryVisibility: GmcCategoryVisibilityService) {}
  @Get("gmc") gmc() { return this.audit.gmc(); }
  @Get("chatgpt/:feedId") chatgpt(@Param("feedId") feedId: string) { return this.audit.chatgpt(feedId); }
  @Get("gmc/sync-preview") syncPreview() { return this.sync.preview(); }
  @Get("gmc/worker") workerStatus() { return this.worker.status(); }
  @Get("gmc/category-visibility") categoryVisibilityStatus() { return this.categoryVisibility.status(); }
  @Get("gmc/issues") issues() { return this.readiness.issues(); }
  @Get("gmc/pos-price-check") @RequireAdminPermissions("gmc.manage") priceStatus() { return this.priceCheck.status(); }
  @Post("gmc/pos-price-check") @RequireAdminPermissions("gmc.manage") posPrices() { return this.priceCheck.start(); }
  @Post("gmc/sync") @RequireAdminPermissions("gmc.manage") syncApply(@Body() body: Record<string, unknown>, @Req() req: { adminIdentity: AdminIdentity }) {
    return this.sync.apply(body, req.adminIdentity);
  }
}
