import { Controller, Post, UseGuards } from "@nestjs/common";
import { AdminAuthGuard } from "../admin-auth/admin-auth.guard.js";
import { RequireAdminPermissions } from "../admin-auth/admin-permissions.js";
import { AdsSpendSyncService } from "./ads-spend-sync.service.js";

@Controller("admin/marketing/ads-spend")
@UseGuards(AdminAuthGuard)
@RequireAdminPermissions("marketing.manage")
export class AdsSpendSyncController {
  constructor(private readonly sync: AdsSpendSyncService) {}
  @Post("sync") start() { return this.sync.start(); }
}
