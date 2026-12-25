import { Body, Controller, Delete, Get, Header, Headers, Param, Post, Put, Query, Req, UseGuards, applyDecorators } from "@nestjs/common";
import { AdminAuthGuard } from "../admin-auth/admin-auth.guard.js";
import { RequireAdminPermissions, type AdminPermission } from "../admin-auth/admin-permissions.js";
import type { AdminIdentity } from "../admin-auth/admin-auth.service.js";
import { PrivatePreviewService } from "../private-preview/private-preview.service.js";
import { CollectionsService } from "./collections.service.js";

const admin = (...permissions: AdminPermission[]) => applyDecorators(UseGuards(AdminAuthGuard), RequireAdminPermissions(...permissions), Header("Cache-Control","private, no-store"));
type Request = { adminIdentity: AdminIdentity };
type Mutation = { document?: unknown; version?: unknown; revision?: unknown; scope?: string };

@Controller()
export class CollectionsController {
  constructor(private readonly service: CollectionsService, private readonly gate: PrivatePreviewService) {}
  @Get("admin/collections/visibility") @admin("settings.manage")
  async visibility() { return { mode: await this.gate.visibility("collections") }; }
  @Put("admin/collections/visibility") @admin("settings.manage")
  setVisibility(@Body() b: {mode?:unknown}, @Req() r: Request) {
    return this.gate.setVisibility("collections", b?.mode, r.adminIdentity);
  }
  @Get("admin/collections") @admin("collections.read")
  list(@Query() q: Record<string,string>) { return this.service.list(q); }
  @Post("admin/collections") @admin("collections.write","collections.manage-layout","catalog.read")
  create(@Body() b: Mutation, @Req() r: Request) { return this.service.create(b.document,r.adminIdentity); }
  @Get("admin/collections/landing") @admin("collections.read")
  landing() { return this.service.landing(); }
  @Put("admin/collections/landing") @admin("collections.write","collections.manage-layout")
  saveLanding(@Body() b: Mutation, @Req() r: Request) { return this.service.saveLanding(b.document,b.version,r.adminIdentity); }
  @Post("admin/collections/landing/publish") @admin("collections.publish")
  publishLanding(@Body() b: Mutation, @Req() r: Request) { return this.service.publishLanding(b.version,r.adminIdentity); }
  @Get("admin/collections/landing/revisions") @admin("collections.read")
  landingRevisions() { return this.service.landingRevisions(); }
  @Post("admin/collections/landing/restore") @admin("collections.write","collections.manage-layout")
  restoreLanding(@Body() b: Mutation, @Req() r: Request) { return this.service.restoreLanding(b.revision,b.version,r.adminIdentity); }
  @Post("admin/collections/preview") @admin("collections.write","collections.manage-layout")
  preview(@Body() b: Mutation) { return this.service.preview(b.document,b.scope || ""); }
  @Post("admin/collections/references") @admin("collections.read","catalog.read")
  references(@Body() b: {productIds?:unknown;collectionIds?:unknown}) { return this.service.referenceLabels(b.productIds,b.collectionIds); }
  @Get("admin/collections/:id") @admin("collections.read")
  get(@Param("id") id: string) { return this.service.get(id); }
  @Put("admin/collections/:id") @admin("collections.write","collections.manage-layout","catalog.read")
  save(@Param("id") id: string, @Body() b: Mutation, @Req() r: Request) { return this.service.save(id,b.document,b.version,r.adminIdentity); }
  @Post("admin/collections/:id/publish") @admin("collections.publish")
  publish(@Param("id") id: string, @Body() b: Mutation, @Req() r: Request) { return this.service.publish(id,b.version,r.adminIdentity); }
  @Post("admin/collections/:id/hide") @admin("collections.publish")
  hide(@Param("id") id: string, @Body() b: Mutation, @Req() r: Request) { return this.service.hide(id,b.version,r.adminIdentity); }
  @Delete("admin/collections/:id") @admin("collections.delete")
  remove(@Param("id") id: string, @Body() b: Mutation, @Req() r: Request) { return this.service.remove(id,b.version,r.adminIdentity); }
  @Get("admin/collections/:id/revisions") @admin("collections.read")
  revisions(@Param("id") id: string) { return this.service.revisions(id); }
  @Post("admin/collections/:id/restore") @admin("collections.write","collections.manage-layout")
  restore(@Param("id") id: string, @Body() b: Mutation, @Req() r: Request) { return this.service.restore(id,b.revision,b.version,r.adminIdentity); }
  @Get("collections/public/visibility") @Header("Cache-Control","private, no-store")
  async publicVisibility() { return { mode: await this.gate.visibility("collections") }; }
  @Get("collections/public/menu-status") @Header("Cache-Control","private, no-store")
  async menu(@Headers("x-geme-preview-session") token?: string) {
    return await this.gate.hasAccess("collections", token) ? this.service.publicMenu() : { available: false };
  }
  @Get("collections/public/landing") @Header("Cache-Control","private, no-store")
  async publicLanding(@Headers("x-geme-preview-session") token?: string) { await this.gate.requireAccess("collections", token); return this.service.publicLanding(); }
  @Get("collections/public/landing-look/:blockId") @Header("Cache-Control","private, no-store")
  async landingLook(@Headers("x-geme-preview-session") token: string | undefined, @Param("blockId") id:string, @Query("revision") revision:string, @Query("offset") offset:string) {
    await this.gate.requireAccess("collections", token);
    return this.service.publicLookPage(null,id,revision,offset);
  }
  @Get("collections/public/:slug/looks/:blockId") @Header("Cache-Control","private, no-store")
  async detailLook(@Headers("x-geme-preview-session") token: string | undefined, @Param("slug") slug:string, @Param("blockId") id:string, @Query("revision") revision:string, @Query("offset") offset:string) {
    await this.gate.requireAccess("collections", token);
    return this.service.publicLookPage(slug,id,revision,offset);
  }
  @Post("collections/public/preview/looks/:blockId") @Header("Cache-Control","private, no-store") @Header("X-Robots-Tag","noindex, nofollow")
  async previewLook(@Headers("x-geme-preview-session") session:string | undefined, @Param("blockId") id:string, @Body() body:{token?:unknown;offset?:unknown}) {
    await this.gate.requireAccess("collections", session);
    return this.service.previewLookPage(body.token,id,body.offset);
  }
  @Get("collections/public/preview/:token") @Header("Cache-Control","private, no-store") @Header("X-Robots-Tag","noindex, nofollow")
  async previewRead(@Headers("x-geme-preview-session") session:string | undefined, @Param("token") token: string) {
    await this.gate.requireAccess("collections", session);
    return this.service.previewRead(token);
  }
  @Get("collections/public") @Header("Cache-Control","private, no-store")
  async listPublic(@Query("page") page?: string, @Headers("x-geme-preview-session") token?: string) { await this.gate.requireAccess("collections", token); return this.service.publicList(page); }
  @Get("collections/public/:slug/products") @Header("Cache-Control","private, no-store")
  async products(@Headers("x-geme-preview-session") token: string | undefined, @Param("slug") slug: string, @Query("page") page?: string, @Query("sort") sort?: string) { await this.gate.requireAccess("collections", token); return this.service.publicProducts(slug,page,sort); }
  @Get("collections/public/:slug") @Header("Cache-Control","private, no-store")
  async detail(@Headers("x-geme-preview-session") token: string | undefined, @Param("slug") slug: string, @Query("page") page?: string, @Query("sort") sort?: string, @Query("kind") kind?: string, @Query("category") category?: string) { await this.gate.requireAccess("collections", token); return this.service.publicDetail(slug,page,sort,kind,category); }
}
