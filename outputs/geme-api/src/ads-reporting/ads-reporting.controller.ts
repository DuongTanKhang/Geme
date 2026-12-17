import { Controller, Get, Param, Query, UseGuards } from "@nestjs/common";
import { AdminAuthGuard } from "../admin-auth/admin-auth.guard.js";
import { RequireAdminPermissions } from "../admin-auth/admin-permissions.js";
import { AdsReportingService, type AdsPlatform } from "./ads-reporting.service.js";

@Controller("admin/marketing/ads")
@UseGuards(AdminAuthGuard)
@RequireAdminPermissions("marketing.read")
export class AdsReportingController {
  constructor(private readonly reporting: AdsReportingService) {}

  @Get(":platform/status")
  status(@Param("platform") platform: string) {
    return this.reporting.status(platform);
  }

  @Get(":platform/report")
  report(@Param("platform") platform: string, @Query("from") from?: string, @Query("to") to?: string) {
    return this.reporting.report(platform as AdsPlatform, from, to);
  }
}
