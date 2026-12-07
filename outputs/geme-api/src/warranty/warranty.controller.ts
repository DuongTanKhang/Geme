import { applyDecorators, Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { AdminAuthGuard } from "../admin-auth/admin-auth.guard.js";
import { AdminPermissionService, RequireAdminPermissions, type AdminPermission } from "../admin-auth/admin-permissions.js";
import type { AdminIdentity } from "../admin-auth/admin-auth.service.js";
import { WarrantyService } from "./warranty.service.js";

type AdminRequest = { adminIdentity: AdminIdentity };
const admin = (...permissions: AdminPermission[]) => applyDecorators(UseGuards(AdminAuthGuard), RequireAdminPermissions(...permissions));

@Controller("warranty")
export class WarrantyController {
  constructor(private readonly warranty: WarrantyService, private readonly permissions: AdminPermissionService) {}

  @Get() @admin("returns.read") list(@Query() query: Record<string, string>) { return this.warranty.list(query); }
  @Get("categories") @admin("returns.read") categories() { return this.warranty.categories(); }
  @Get("lookups/customers") @admin("returns.read") customers(@Query("q") query?: string) { return this.warranty.findCustomers(query || ""); }
  @Get("lookups/products") @admin("returns.read") products(@Query("q") query?: string) { return this.warranty.findProducts(query || ""); }
  @Get("lookups/orders") @admin("returns.read") invoices(@Query() query: Record<string, string>) { return this.warranty.findInvoices(query); }
  @Get(":id") @admin("returns.read") get(@Param("id") id: string) { return this.warranty.get(id); }

  @Post() @admin("returns.manage") async create(@Req() request: AdminRequest, @Body() body: Record<string, unknown>) {
    await this.permissions.assertPermissions(request.adminIdentity, ["returns.manage"]);
    return this.warranty.create(body, request.adminIdentity);
  }
  @Patch(":id") @admin("returns.manage") async update(@Req() request: AdminRequest, @Param("id") id: string, @Body() body: Record<string, unknown>) {
    await this.permissions.assertPermissions(request.adminIdentity, ["returns.manage"]);
    return this.warranty.update(id, body);
  }
  @Post("categories") @admin("returns.manage") async createCategory(@Req() request: AdminRequest, @Body() body: Record<string, unknown>) {
    await this.permissions.assertPermissions(request.adminIdentity, ["returns.manage"]);
    return this.warranty.saveCategory(body);
  }
  @Patch("categories/:id") @admin("returns.manage") async updateCategory(@Req() request: AdminRequest, @Param("id") id: string, @Body() body: Record<string, unknown>) {
    await this.permissions.assertPermissions(request.adminIdentity, ["returns.manage"]);
    return this.warranty.saveCategory(body, id);
  }
  @Delete("categories/:id") @admin("returns.manage") async disableCategory(@Req() request: AdminRequest, @Param("id") id: string) {
    await this.permissions.assertPermissions(request.adminIdentity, ["returns.manage"]);
    return this.warranty.disableCategory(id);
  }
}
