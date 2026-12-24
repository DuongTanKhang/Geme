import "reflect-metadata";
import assert from "node:assert/strict";
import test from "node:test";
import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { GUARDS_METADATA } from "@nestjs/common/constants.js";
import { AdminAuthGuard } from "../admin-auth/admin-auth.guard.js";
import { ADMIN_PERMISSION_KEY, AdminPermissionService } from "../admin-auth/admin-permissions.js";
import { CollectionsController } from "./collections.controller.js";

test("collection admin routes require explicit permissions and reject unauthorized roles", async () => {
  const routes: Record<string,string>={list:"collections.read",create:"collections.write",landing:"collections.read",
    saveLanding:"collections.manage-layout",publishLanding:"collections.publish",landingRevisions:"collections.read",
    restoreLanding:"collections.write",preview:"collections.manage-layout",references:"catalog.read",get:"collections.read",
    save:"collections.write",publish:"collections.publish",hide:"collections.publish",remove:"collections.delete",
    revisions:"collections.read",restore:"collections.write"};
  const permissions=new AdminPermissionService({adminPermissionGrant:{findMany:async()=>[]},auditLog:{create:async()=>({})}} as never);
  for(const [name,required] of Object.entries(routes)) {
    const handler=CollectionsController.prototype[name as keyof CollectionsController] as Function;
    assert.ok(Reflect.getMetadata(GUARDS_METADATA,handler)?.includes(AdminAuthGuard),name);
    assert.ok(Reflect.getMetadata(ADMIN_PERMISSION_KEY,handler)?.includes(required),name);
    const context=(authorization?:string)=>({switchToHttp:()=>({getRequest:()=>({headers:{authorization}})}),
      getHandler:()=>handler,getClass:()=>CollectionsController}) as never;
    const identity={id:"editor",role:"CONTENT_EDITOR",email:"editor@example.invalid",displayName:"Editor"};
    const guard=new AdminAuthGuard({authenticateAuthorization:async(value?:string)=>value?identity:null} as never,permissions,new Reflector());
    await assert.rejects(guard.canActivate(context()),UnauthorizedException,name);
    if (["collections.publish","collections.delete"].includes(required)) await assert.rejects(guard.canActivate(context("token")),ForbiddenException,name);
    else assert.equal(await guard.canActivate(context("token")),true,name);
  }
});
