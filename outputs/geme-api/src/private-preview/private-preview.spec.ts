import "reflect-metadata";
import test from "node:test";
import assert from "node:assert/strict";
import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { PrivatePreviewService } from "./private-preview.service.js";
import { CollectionsController } from "../collections/collections.controller.js";
import { SitemapController } from "../commerce/sitemap.controller.js";
import { isPreviewFeature, previewOnly } from "./preview-features.js";

const owner = { id: "owner", role: "SUPER_ADMIN", email: "owner@example.invalid", displayName: "Owner" };
function fixture() {
  const admin = { id: owner.id, role: owner.role, isActive: true, authVersion: 1 };
  type Row = { tokenHash:string; adminId:string; authVersion:number; kind:string; feature:string; expiresAt:Date };
  const rows = new Map<string,Row>();
  const settings = new Map<string,unknown>();
  const audits: unknown[] = [];
  function match(row:Row,where:any):boolean {
    if(where.OR) return where.OR.some((w:any)=>match(row,w));
    return Object.entries(where).every(([k,v]:[string,any]) =>
      k==="expiresAt" ? (v.gt ? row.expiresAt>v.gt : row.expiresAt<=v.lte) : row[k as keyof Row]===v);
  }
  const db = {
    siteSetting: {
      findUnique:async({where}:{where:{key:string}})=>settings.has(where.key)?{value:settings.get(where.key)}:null,
      upsert:async({where,create,update}:{where:{key:string};create:{value:unknown};update:{value:unknown}})=>{
        const value=settings.has(where.key)?update.value:create.value; settings.set(where.key,value);return {value};
      }
    },
    auditLog: {create:async(row:unknown)=>{audits.push(row);}},
    adminUser: { findUnique:async()=>admin },
    storefrontPreviewGrant:{
      create:async({data}:{data:Row})=>{rows.set(data.tokenHash,data);return data;},
      findUnique:async({where}:{where:{tokenHash:string}})=>{ const row=rows.get(where.tokenHash); return row?{...row,admin}:null; },
      deleteMany:async({where}:{where:any})=>{let count=0;for(const [key,row] of rows)if(match(row,where)){rows.delete(key);count++;}return {count};}
    },
    $transaction:async(fn:(tx:any)=>unknown)=>fn(db)
  };
  return { admin, rows, settings, audits, service:new PrivatePreviewService(db as never) };
}

test("visibility changes persist, invalidate sessions and fail closed for invalid settings",async()=>{
  const oldFeatures=process.env.GEME_PRIVATE_PREVIEW_FEATURES, oldOwners=process.env.GEME_PRIVATE_PREVIEW_OWNER_IDS;
  process.env.GEME_PRIVATE_PREVIEW_FEATURES="";process.env.GEME_PRIVATE_PREVIEW_OWNER_IDS=owner.id;
  try {
    const {service,settings,rows,audits}=fixture();
    assert.equal(await service.visibility("collections"),"public");
    await assert.rejects(service.setVisibility("collections","bad",owner),BadRequestException);
    await service.setVisibility("collections","private",owner);
    assert.equal(await service.hasAccess("collections",undefined),false);
    const {session}=await service.exchange((await service.issue(owner,"collections")).code);
    assert.equal(await service.hasAccess("collections",session),true);
    await service.setVisibility("collections","hidden",owner);
    assert.equal(rows.size,0);
    assert.equal(await service.hasAccess("collections",session),false);
    await assert.rejects(service.issue(owner,"collections"),ForbiddenException);
    await service.setVisibility("collections","public",owner);
    assert.equal(await service.hasAccess("collections",undefined),true);
    assert.equal(audits.length,3);
    settings.set("storefront.visibility.collections","invalid");
    assert.equal(await service.visibility("collections"),"hidden");
  } finally {
    if(oldFeatures===undefined)delete process.env.GEME_PRIVATE_PREVIEW_FEATURES;else process.env.GEME_PRIVATE_PREVIEW_FEATURES=oldFeatures;
    if(oldOwners===undefined)delete process.env.GEME_PRIVATE_PREVIEW_OWNER_IDS;else process.env.GEME_PRIVATE_PREVIEW_OWNER_IDS=oldOwners;
  }
});

test("feature/owner allowlist, single-use grant, cookie session, revocation and expiry", async () => {
  const prevFeatures=process.env.GEME_PRIVATE_PREVIEW_FEATURES,prevOwners=process.env.GEME_PRIVATE_PREVIEW_OWNER_IDS;
  process.env.GEME_PRIVATE_PREVIEW_FEATURES="collections";
  process.env.GEME_PRIVATE_PREVIEW_OWNER_IDS=owner.id;
  try {
    const {service,admin,rows}=fixture();
    assert.equal(isPreviewFeature("constructor"),false);assert.equal(isPreviewFeature("checkout"),false);
    assert.equal(previewOnly("collections"),true);
    assert.equal(await service.hasAccess("collections",undefined),false);
    await assert.rejects(service.issue({...owner,id:"other"},"collections"),ForbiddenException);
    await assert.rejects(service.issue({...owner,role:"STAFF"},"collections"),ForbiddenException);
    await assert.rejects(service.issue(owner,"checkout"),ForbiddenException);
    const {code}=await service.issue(owner,"collections");
    assert.equal(rows.has(code),false);
    assert.equal(await service.hasAccess("collections",code),false);
    const {session}=await service.exchange(code);
    assert.equal(rows.has(session),false);
    await assert.rejects(service.exchange(code),NotFoundException);
    assert.equal(await service.hasAccess("collections",session),true);
    const next=await service.issue(owner,"collections");
    const nextSession=(await service.exchange(next.code)).session;
    assert.equal(await service.hasAccess("collections",session),false);
    assert.equal(await service.hasAccess("collections",nextSession),true);
    admin.authVersion++;
    assert.equal(await service.hasAccess("collections",nextSession),false);
    const third=(await service.exchange((await service.issue(owner,"collections")).code)).session;
    assert.equal(await service.hasAccess("collections",third),true);
    await service.revokeSession(third);
    assert.equal(await service.hasAccess("collections",third),false);
    const fourth=(await service.exchange((await service.issue(owner,"collections")).code)).session;
    for(const row of rows.values()) row.expiresAt=new Date(0);
    assert.equal(await service.hasAccess("collections",fourth),false);
    process.env.GEME_PRIVATE_PREVIEW_FEATURES="";
    assert.equal(await service.hasAccess("collections",undefined),true);
  } finally {
    if(prevFeatures===undefined)delete process.env.GEME_PRIVATE_PREVIEW_FEATURES;else process.env.GEME_PRIVATE_PREVIEW_FEATURES=prevFeatures;
    if(prevOwners===undefined)delete process.env.GEME_PRIVATE_PREVIEW_OWNER_IDS;else process.env.GEME_PRIVATE_PREVIEW_OWNER_IDS=prevOwners;
  }
});

test("all public collection API reads invoke gate, guest menu unavailable", async()=>{
  const data = {
    publicMenu:async()=>({available:true}),publicLanding:()=>({}),publicLookPage:()=>({}),
    publicList:()=>({}),publicProducts:()=>({}),publicDetail:()=>({})
  };
  const gate = {hasAccess:async()=>false,requireAccess:async()=>{throw new NotFoundException();}};
  const controller=new CollectionsController(data as never, gate as never);
  assert.deepEqual(await controller.menu(),{available:false});
  await assert.rejects(controller.publicLanding(),NotFoundException);
  await assert.rejects(controller.landingLook(undefined,"id","1","0"),NotFoundException);
  await assert.rejects(controller.detailLook(undefined,"slug","id","1","0"),NotFoundException);
  await assert.rejects(controller.listPublic(),NotFoundException);
  await assert.rejects(controller.products(undefined,"slug"),NotFoundException);
  await assert.rejects(controller.detail(undefined,"slug"),NotFoundException);
});

test("private collections never enter sitemap regardless of published content",async()=>{
  const previous=process.env.GEME_PRIVATE_PREVIEW_FEATURES;
  process.env.GEME_PRIVATE_PREVIEW_FEATURES="collections";
  try {
    const controller=new SitemapController({
      product:{count:async()=>2},blogPost:{count:async()=>3},
      collection:{count:()=>{throw new Error("private count leaked");},findMany:()=>{throw new Error("private entries leaked");}},
      siteSetting:{findUnique:async()=>null}
    } as never,{storefrontProductVisibilityWhere:async()=>({})} as never);
    assert.equal((await controller.manifest()).collections,0);
    assert.deepEqual(await controller.collections("0","500"),[]);
  } finally {if(previous===undefined)delete process.env.GEME_PRIVATE_PREVIEW_FEATURES;else process.env.GEME_PRIVATE_PREVIEW_FEATURES=previous;}
});
