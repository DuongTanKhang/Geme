import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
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
