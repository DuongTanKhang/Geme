import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { AdminAuthGuard } from "../admin-auth/admin-auth.guard.js";
import { RequireAdminPermissions } from "../admin-auth/admin-permissions.js";
import type { AdminIdentity } from "../admin-auth/admin-auth.service.js";
import { GoogleAdsSavedReportsService } from "./google-ads-saved-reports.service.js";
type Request = {adminIdentity:AdminIdentity};
@Controller("admin/marketing/google-ads/saved-reports")
@UseGuards(AdminAuthGuard)
export class GoogleAdsSavedReportsController {
  constructor(private service:GoogleAdsSavedReportsService) {}
  @Get() @RequireAdminPermissions("marketing.read")
  list(@Req() r:Request,@Query("customerId") customerId:string) { return this.service.list(r.adminIdentity,customerId); }
  @Post() @RequireAdminPermissions("marketing.manage")
  create(@Req() r:Request,@Body() b:unknown) { return this.service.create(r.adminIdentity,b); }
  @Patch(":id") @RequireAdminPermissions("marketing.manage")
  update(@Req() r:Request,@Param("id") id:string,@Body("enabled") enabled:boolean) { return this.service.update(r.adminIdentity,id,enabled); }
  @Get(":id/runs/:runId") @RequireAdminPermissions("marketing.read")
  download(@Req() r:Request,@Param("id") id:string,@Param("runId") runId:string) { return this.service.download(r.adminIdentity,id,runId); }
  @Post(":id/run") @RequireAdminPermissions("marketing.manage")
  run(@Req() r:Request,@Param("id") id:string) { return this.service.runNow(r.adminIdentity,id); }
}

