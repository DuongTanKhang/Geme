import { Body, Controller, Get, Post, Req, UseGuards } from "@nestjs/common";
import { AdminAuthGuard } from "../admin-auth/admin-auth.guard.js";
import { RequireAdminPermissions } from "../admin-auth/admin-permissions.js";
import type { AdminIdentity } from "../admin-auth/admin-auth.service.js";
import { GoogleCustomerMatchService } from "./google-customer-match.service.js";

@Controller("admin/marketing/google-ads/customer-match")
@UseGuards(AdminAuthGuard)
@RequireAdminPermissions("marketing.read", "googleAds.sensitive.manage")
export class GoogleCustomerMatchController {
  constructor(private readonly match: GoogleCustomerMatchService) {}
  @Get("status") status() { return this.match.status(); }
  @Get("lists") lists() { return this.match.lists(); }
  @Post("create")
  @RequireAdminPermissions("marketing.read", "googleAds.manage", "googleAds.sensitive.manage")
  create(@Body() body: Record<string, unknown>, @Req() req: { adminIdentity: AdminIdentity }) { return this.match.create(body, req.adminIdentity); }
  @Post("sync")
  @RequireAdminPermissions("marketing.read", "googleAds.manage", "googleAds.sensitive.manage")
  sync(@Body() body: Record<string, unknown>, @Req() req: { adminIdentity: AdminIdentity }) { return this.match.enqueue(body, req.adminIdentity); }
  @Post("retry")
  @RequireAdminPermissions("marketing.read", "googleAds.manage", "googleAds.sensitive.manage")
  retry(@Body() body: Record<string, unknown>, @Req() req: { adminIdentity: AdminIdentity }) { return this.match.retry(body, req.adminIdentity); }
}
