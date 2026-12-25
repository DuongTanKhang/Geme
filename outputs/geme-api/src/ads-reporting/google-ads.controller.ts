import { Body, Controller, Get, Post, Query, Req, UseGuards } from "@nestjs/common";
import { AdminAuthGuard } from "../admin-auth/admin-auth.guard.js";
import { RequireAdminPermissions } from "../admin-auth/admin-permissions.js";
import type { AdminIdentity } from "../admin-auth/admin-auth.service.js";
import { GoogleAdsApiService } from "./google-ads-api.service.js";

type AdminRequest = { adminIdentity: AdminIdentity };

@Controller("admin/marketing/google-ads")
@UseGuards(AdminAuthGuard)
export class GoogleAdsController {
  constructor(private readonly googleAds: GoogleAdsApiService) {}

  @Get("status")
  @RequireAdminPermissions("marketing.read")
  status() { return this.googleAds.connectionStatus(); }

  @Get("accounts")
  @RequireAdminPermissions("marketing.read")
  accounts() { return this.googleAds.accounts(); }

  @Get("api-catalog")
  @RequireAdminPermissions("marketing.read")
  catalog(@Query("search") search?: string) { return this.googleAds.catalog(search); }

  @Post("query")
  @RequireAdminPermissions("marketing.read")
  query(@Req() request: AdminRequest, @Body() body: unknown) { return this.googleAds.query(body, request.adminIdentity); }

  @Post("api-preview")
  @RequireAdminPermissions("marketing.read")
  preview(@Req() request: AdminRequest, @Body() body: unknown) { return this.googleAds.preview(body, request.adminIdentity); }

  @Post("api-execute")
  @RequireAdminPermissions("googleAds.manage")
  execute(@Req() request: AdminRequest, @Body() body: unknown) { return this.googleAds.execute(body, request.adminIdentity); }

  @Post("video-upload")
  @RequireAdminPermissions("marketing.read", "googleAds.manage")
  uploadVideo(@Req() request: AdminRequest, @Body() body: unknown) { return this.googleAds.uploadVideo(body, request.adminIdentity); }
}
