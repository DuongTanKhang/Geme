import { Body, Controller, Header, Headers, Post, Req, UseGuards } from "@nestjs/common";
import { AdminAuthGuard } from "../admin-auth/admin-auth.guard.js";
import { RequireAdminPermissions } from "../admin-auth/admin-permissions.js";
import type { AdminIdentity } from "../admin-auth/admin-auth.service.js";
import { PrivatePreviewService } from "./private-preview.service.js";

@Controller()
export class PrivatePreviewController {
  constructor(private readonly preview: PrivatePreviewService) {}

  @Header("Cache-Control", "private, no-store") @Header("X-Robots-Tag", "noindex, nofollow")
  @Post("admin/private-preview/issue") @UseGuards(AdminAuthGuard) @RequireAdminPermissions("settings.manage")
  issue(@Req() req: { adminIdentity: AdminIdentity }, @Body() body: { feature?: unknown }) {
    return this.preview.issue(req.adminIdentity, body?.feature);
  }

  @Header("Cache-Control", "private, no-store") @Header("X-Robots-Tag", "noindex, nofollow")
  @Post("admin/private-preview/revoke") @UseGuards(AdminAuthGuard) @RequireAdminPermissions("settings.manage")
  revokeOwner(@Req() req: { adminIdentity: AdminIdentity }) {
    return this.preview.revokeOwner(req.adminIdentity);
  }

  @Header("Cache-Control", "private, no-store") @Header("X-Robots-Tag", "noindex, nofollow")
  @Post("private-preview/exchange")
  exchange(@Body() body: { code?: unknown }) { return this.preview.exchange(body?.code); }

  @Header("Cache-Control", "private, no-store") @Header("X-Robots-Tag", "noindex, nofollow")
  @Post("private-preview/revoke")
  revoke(@Headers("x-geme-preview-session") session?: string) { return this.preview.revokeSession(session); }
}
