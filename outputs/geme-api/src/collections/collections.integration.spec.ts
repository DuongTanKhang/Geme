import assert from "node:assert/strict";
import test from "node:test";
import { createHash, randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { CatalogReadService } from "../commerce/catalog-read.service.js";
import { CollectionsService } from "./collections.service.js";
import { createBlock, emptyDocument } from "./collection-contract.js";
import type { AdminIdentity } from "../admin-auth/admin-auth.service.js";

function isolatedDatabase() {
  try {
    const url = new URL(process.env.DATABASE_URL || "");
    return ["localhost","127.0.0.1","postgres"].includes(url.hostname) && /test|integration|ci/i.test(url.pathname);
  } catch { return false; }
}
const enabled = process.env.RUN_POSTGRES_INTEGRATION_TESTS === "1" && isolatedDatabase();

test("banner CTA snapshots resolve only storefront-visible targets", {skip:!enabled}, async()=>{
  const db=new PrismaService();await db.$connect();
  const service=new CollectionsService(db,new CatalogReadService(db));
  const suffix=randomUUID();
  const user=await db.adminUser.create({data:{email:suffix+"@example.invalid",passwordHash:"test-only",displayName:"CTA test",role:"ADMIN"}});
  const actor={id:user.id,email:user.email,displayName:user.displayName,role:"ADMIN",correlationId:suffix} as AdminIdentity;
  const ids:string[]=[],products:string[]=[];
  const make=(name:string)=>{
    const d=emptyDocument();d.name=name;d.slug=name.toLowerCase()+"-"+suffix;
    const b=createBlock("collection-banner",randomUUID());
    if(b.type!=="collection-banner")throw Error("Unexpected block");
    b.config.media={desktopUrl:"/image.webp",alt:"",fit:"cover",focusX:50,focusY:50,aspect:"wide"};
    d.layout.blocks=[b];return {d,b};
  };
  try {
    const target=make("target");
    let tr=await service.create(target.d,actor);ids.push(tr.id);
    const p=await db.product.create({data:{sku:"CTA-"+suffix,slug:"cta-"+suffix,name:"CTA",kind:"JEWELRY",status:"ACTIVE",price:100,stock:1}});products.push(p.id);
    const source=make("source");
    source.b.config.cta={label:"  Khám phá  ",target:{kind:"collection",id:tr.id}};
    let sr=await service.create(source.d,actor);ids.push(sr.id);
    assert.equal(((sr.draft as unknown as typeof source.d).layout.blocks[0] as typeof source.b).config.cta?.label,"Khám phá");
    const missing=make("missing");
    missing.b.config.cta={label:"Không tồn tại",target:{kind:"collection",id:randomUUID()}};
    await assert.rejects(()=>service.create(missing.d,actor),BadRequestException);
    await assert.rejects(()=>service.publish(sr.id,sr.draftVersion,actor),BadRequestException);
    const preview=await service.preview(source.d,sr.id);
    const previewView=await service.previewRead(preview.token);
    assert.equal(previewView.collectionsById[tr.id],undefined);
    tr=await service.publish(tr.id,tr.draftVersion,actor);
    sr=await service.publish(sr.id,sr.draftVersion,actor);
    let view=await service.publicDetail(source.d.slug);
    assert.equal(view.collectionsById[tr.id].slug,target.d.slug);
    assert.equal((view.document.layout.blocks[0] as typeof source.b).config.cta?.label,"Khám phá");
    tr=await service.hide(tr.id,tr.draftVersion,actor);
    view=await service.publicDetail(source.d.slug);
    assert.equal(view.collectionsById[tr.id],undefined);
    assert.equal((view.document.layout.blocks[0] as typeof source.b).config.cta,undefined);
    await assert.rejects(()=>service.publish(sr.id,sr.draftVersion,actor),BadRequestException);
    source.b.config.cta={label:"Sản phẩm",target:{kind:"product",id:p.id}};
    sr=await service.save(sr.id,source.d,sr.draftVersion,actor);
    sr=await service.publish(sr.id,sr.draftVersion,actor);
    assert.ok((await service.publicDetail(source.d.slug)).productsById[p.id]);
    await db.product.update({where:{id:p.id},data:{status:"HIDDEN"}});
    await assert.rejects(()=>service.publish(sr.id,sr.draftVersion,actor),BadRequestException);
    const restored=await service.restore(sr.id,1,sr.draftVersion,actor);
    assert.equal(((restored.draft as unknown as typeof source.d).layout.blocks[0] as typeof source.b).config.cta?.target.kind,"collection");
    const duplicate=structuredClone(restored.draft as unknown as typeof source.d);duplicate.slug="copy-"+suffix;
    const copied=await service.create(duplicate,actor);ids.push(copied.id);
    assert.deepEqual(((copied.draft as unknown as typeof source.d).layout.blocks[0] as typeof source.b).config.cta,
      (duplicate.layout.blocks[0] as typeof source.b).config.cta);
    const self=make("self");
    let selfRow=await service.create(self.d,actor);ids.push(selfRow.id);
    self.b.config.cta={label:"Tự liên kết",target:{kind:"collection",id:selfRow.id}};
    selfRow=await service.save(selfRow.id,self.d,selfRow.draftVersion,actor);
    selfRow=await service.publish(selfRow.id,selfRow.draftVersion,actor);
    assert.ok((await service.publicDetail(self.d.slug)).collectionsById[selfRow.id]);
  } finally {
    await db.collectionPreview.deleteMany({where:{scope:{in:ids}}});
    await db.collection.deleteMany({where:{id:{in:ids}}});
    await db.auditLog.deleteMany({where:{adminId:user.id}});
    await db.product.deleteMany({where:{id:{in:products}}});
    await db.adminUser.delete({where:{id:user.id}});await db.$disconnect();
  }
});

test("collection drafts, published snapshots, references and live catalog stay separate", { skip: !enabled }, async () => {
  const db = new PrismaService();
  await db.$connect();
  const service = new CollectionsService(db, new CatalogReadService(db));
  const suffix = randomUUID();
  const user = await db.adminUser.create({ data: { email: suffix+"@example.invalid", passwordHash: "test-only", displayName: "Collection test", role: "ADMIN" } });
  const actor = { id:user.id, email:user.email, displayName:user.displayName, role:"ADMIN", correlationId:suffix } as AdminIdentity;
  const products: string[] = [], collections: string[] = [], previews: string[] = [];
  try {
    for (let i=0;i<3;i++) {
      const p=await db.product.create({data:{sku:"CT-"+suffix.slice(0,8)+"-"+i,name:"Fixture "+i,slug:"fixture-"+suffix+"-"+i,kind:i===2?"GEMSTONE":"JEWELRY",status:"ACTIVE",price:10000+i,stock:2,isNew:true}});
      products.push(p.id);
    }
    const d=emptyDocument(); d.name="Collection test"; d.slug="test-"+suffix;
    d.membership.productIds=[...products];
    const grid=createBlock("product-grid",randomUUID());
    if(grid.type!=="product-grid") throw new Error("Unexpected block");
    grid.config.source={mode:"current-collection",sort:"curated",limit:24};
    d.layout.blocks=[grid];
    let row=await service.create(d,actor); collections.push(row.id);
    await assert.rejects(()=>service.publicDetail(d.slug),NotFoundException);
    row=await service.publish(row.id,row.draftVersion,actor);
    const published=await service.publicDetail(d.slug);
    assert.deepEqual(published.blockProducts[grid.id],products);
    const hybrid=structuredClone(d);hybrid.slug="hybrid-"+suffix;hybrid.membership={mode:"hybrid",productIds:[products[2],products[0]],rules:{kind:"JEWELRY",isNew:true}};
    let hybridRow=await service.create(hybrid,actor);collections.push(hybridRow.id);
    hybridRow=await service.publish(hybridRow.id,hybridRow.draftVersion,actor);
    const tiles=createBlock("collection-grid",randomUUID());
    if(tiles.type!=="collection-grid")throw new Error("Unexpected block");
    tiles.config.collectionIds=[row.id,hybridRow.id];tiles.config.showCount=true;
    const previewDoc=structuredClone(d);previewDoc.layout.blocks=[tiles];
    const countPreview=await service.preview(previewDoc,row.id);
    const counted=await service.previewRead(countPreview.token);
    assert.equal(counted.collectionsById[row.id].productCount,3);
    assert.equal(counted.collectionsById[hybridRow.id].productCount,3);
    const changed=structuredClone(d);changed.name="Unpublished change";changed.membership.productIds=[products[2],products[0]];
    const saved=await service.save(row.id,changed,row.draftVersion,actor);
    assert.equal((await service.publicDetail(d.slug)).document.name,d.name);
    await assert.rejects(()=>service.save(row.id,changed,row.draftVersion,actor),ConflictException);
    const bad=structuredClone(changed);bad.layout.blocks[0].anchor="bad anchor";
    await assert.rejects(()=>service.save(row.id,bad,saved.draftVersion,actor),BadRequestException);
    const token=await service.preview(changed,row.id);previews.push(token.token);
    assert.equal((await service.previewRead(token.token)).document.name,changed.name);
    await db.product.update({where:{id:products[0]},data:{price:22222,stock:1}});
    assert.equal(Number((await service.publicDetail(d.slug)).productsById[products[0]].price),22222);
    await db.product.update({where:{id:products[1]},data:{status:"HIDDEN"}});
    assert.ok(!(products[1] in (await service.publicDetail(d.slug)).productsById));
    const published2=await service.publish(row.id,saved.draftVersion,actor);
    assert.deepEqual((await service.publicDetail(d.slug)).blockProducts[grid.id],[products[2],products[0]]);
    const restored=await service.restore(row.id,1,published2.draftVersion,actor);
    assert.equal((await service.publicDetail(d.slug)).document.name,changed.name);
    const republished=await service.publish(row.id,restored.draftVersion,actor);
    await service.hide(row.id,republished.draftVersion,actor);
    await assert.rejects(()=>service.publicDetail(d.slug),NotFoundException);
    const second=structuredClone(d);second.slug="copy-"+suffix;
    const copy=await service.create(second,actor);collections.push(copy.id);
    assert.equal(await db.product.count({where:{id:{in:products}}}),3);
  } finally {
    // Only the explicitly isolated test database and records created by this test are touched.
    await db.collectionPreview.deleteMany({where:{scope:{in:collections}}});
    await db.collection.deleteMany({where:{id:{in:collections}}});
    await db.auditLog.deleteMany({where:{adminId:user.id}});
    await db.product.deleteMany({where:{id:{in:products}}});
    await db.adminUser.delete({where:{id:user.id}});
    await db.$disconnect();
  }
});

test("shop-the-look publishes paged public membership and protects draft previews", {skip:!enabled}, async()=>{
  const db=new PrismaService();await db.$connect();
  const catalog=new CatalogReadService(db);
  const service=new CollectionsService(db,catalog);
  const suffix=randomUUID();
  const user=await db.adminUser.create({data:{email:suffix+"@example.invalid",passwordHash:"test-only",displayName:"Look test",role:"ADMIN"}});
  const actor={id:user.id,email:user.email,displayName:user.displayName,role:"ADMIN",correlationId:suffix} as AdminIdentity;
  const productIds=Array.from({length:103},()=>randomUUID());
  const collectionIds:string[]=[];
  try {
    await db.product.createMany({data:productIds.map((id,i)=>({
      id,sku:"LOOK-"+suffix.slice(0,8)+"-"+i,slug:"look-"+suffix+"-"+i,name:"Look "+i,
      kind:"JEWELRY",status:i===101?"HIDDEN":i===102?"DRAFT":"ACTIVE",
      price:100000+i,stock:i===100?0:2
    }))});
    const source=emptyDocument();source.name="Source";source.slug="source-"+suffix;
    source.includeSoldOut=false;source.membership.productIds=productIds;
    const heading=createBlock("page-heading",randomUUID());
    if(heading.type!=="page-heading")throw new Error("Unexpected block");
    heading.config.title="Source";source.layout.blocks=[heading];
    let sourceRow=await service.create(source,actor);collectionIds.push(sourceRow.id);
    sourceRow=await service.publish(sourceRow.id,sourceRow.draftVersion,actor);
    const d=emptyDocument();d.name="Look";d.slug="look-"+suffix;d.membership.productIds=productIds;
    d.includeSoldOut=false;
    const look=createBlock("shop-the-look",randomUUID());
    if(look.type!=="shop-the-look")throw new Error("Unexpected block");
    look.config.media={desktopUrl:"/image.webp",alt:"Look",fit:"cover",focusX:50,focusY:50,aspect:"landscape"};
    look.config.source={mode:"current-collection",sort:"curated",limit:10};
    const manual=structuredClone(look);manual.id=randomUUID();manual.anchor="manual";
    manual.config.source={mode:"manual",productIds:[...productIds.slice(0,10),productIds[101],productIds[102]]};
    const other=structuredClone(look);other.id=randomUUID();other.anchor="other";
    other.config.source={mode:"collection",collectionId:sourceRow.id,sort:"curated",limit:25};
    other.config.rotation!.allProducts=true;
    const feature=createBlock("collection-feature",randomUUID());
    if(feature.type!=="collection-feature")throw new Error("Unexpected block");
    feature.config.media=look.config.media;
    feature.config.source={mode:"manual",productIds:productIds.slice(0,40)};
    feature.config.productSurface={background:{mode:"solid",hex:"#F7F6F2",opacity:100}};
    feature.appearance.customSurface={background:{mode:"solid",hex:"#123F36",opacity:100}};
    d.layout.blocks=[look,manual,other,feature];
    let row=await service.create(d,actor);collectionIds.push(row.id);
    await assert.rejects(()=>service.publicLookPage(d.slug,look.id,1,0),NotFoundException);
    row=await service.publish(row.id,row.draftVersion,actor);
    const view=await service.publicDetail(d.slug);
    assert.equal(view.lookPools[look.id].total,10);
    assert.equal(view.blockProducts[look.id].length,10);
    assert.deepEqual(view.blockProducts[manual.id],productIds.slice(0,10));
    assert.equal(view.lookPools[other.id].total,100);
    assert.equal(view.blockProducts[other.id].length,24);
    assert.equal(view.lookPools[feature.id].total,40);
    assert.equal(view.blockProducts[feature.id].length,24);
    const featurePage=await service.publicLookPage(d.slug,feature.id,1,24);
    assert.deepEqual(featurePage.ids,productIds.slice(24,40));
    const collected:string[]=[];
    for(let offset=0;offset<100;offset+=24) {
      const page=await service.publicLookPage(d.slug,other.id,1,offset);
      assert.equal(page.total,100);assert.ok(page.products.length<=24);
      assert.equal(page.hasMore,offset+24<100);collected.push(...page.ids);
    }
    assert.deepEqual(collected,productIds.slice(0,100));
    const measured=new PrismaClient({adapter:new PrismaPg({connectionString:process.env.DATABASE_URL!}),log:[{emit:"event",level:"query"}]});
    let queries=0;measured.$on("query",()=>{queries++;});
    try {
      const measuredDb=measured as unknown as PrismaService;
      const reader=new CollectionsService(measuredDb,new CatalogReadService(measuredDb));
      const samples:Array<{offset:number;cards:number;queries:number;bytes:number}>=[];
      for(const offset of [0,24,96]) {
        queries=0;
        const page=await reader.publicLookPage(d.slug,other.id,1,offset);
        samples.push({offset,cards:page.products.length,queries,bytes:Buffer.byteLength(JSON.stringify(page))});
        assert.ok(queries<=20,"Unexpected query fan-out: "+queries);
      }
      queries=0;
      const featurePage=await reader.publicLookPage(d.slug,feature.id,1,24);
      console.log("Feature isolated query/payload metrics",JSON.stringify({offset:24,cards:featurePage.products.length,queries,bytes:Buffer.byteLength(JSON.stringify(featurePage))}));
      assert.ok(queries<=20,"Unexpected feature query fan-out: "+queries);
      console.log("Shop-the-look isolated query/payload metrics",JSON.stringify(samples));
    } finally { await measured.$disconnect(); }
    await assert.rejects(()=>service.publicLookPage(d.slug,randomUUID(),1,0),NotFoundException);
    await assert.rejects(()=>service.publicLookPage(d.slug,other.id,2,0),ConflictException);
    await assert.rejects(()=>service.publicLookPage(d.slug,other.id,1,-1),BadRequestException);
    const changed=structuredClone(d);
    if(changed.layout.blocks[0].type!=="shop-the-look")throw new Error("Unexpected block");
    changed.layout.blocks[0].config.rotation!.visibleCount=2;
    const saved=await service.save(row.id,changed,row.draftVersion,actor);
    const preview=await service.preview(changed,row.id);
    assert.equal((await service.previewLookPage(preview.token,other.id,24)).ids.length,24);
    await assert.rejects(()=>service.previewLookPage("bad",other.id,0),NotFoundException);
    const hash=createHash("sha256").update(preview.token).digest("hex");
    await db.collectionPreview.update({where:{tokenHash:hash},data:{expiresAt:new Date(0)}});
    await assert.rejects(()=>service.previewLookPage(preview.token,other.id,0),NotFoundException);
    const published=await service.publish(row.id,saved.draftVersion,actor);
    const restored=await service.restore(row.id,1,published.draftVersion,actor);
    const republished=await service.publish(row.id,restored.draftVersion,actor);
    assert.equal(republished.publishedVersion,3);
    await assert.rejects(()=>service.publicLookPage(d.slug,other.id,1,0),ConflictException);
    await db.product.update({where:{id:productIds[0]},data:{status:"HIDDEN"}});
    const fresh=await service.publicDetail(d.slug);
    assert.ok(!(productIds[0] in fresh.productsById));
  } finally {
    await db.collectionPreview.deleteMany({where:{scope:{in:collectionIds}}});
    await db.collection.deleteMany({where:{id:{in:collectionIds}}});
    await db.auditLog.deleteMany({where:{adminId:user.id}});
    await db.product.deleteMany({where:{id:{in:productIds}}});
    await db.adminUser.delete({where:{id:user.id}});
    await db.$disconnect();
  }
});
