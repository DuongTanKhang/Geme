import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service.js";
import { CatalogReadService } from "../commerce/catalog-read.service.js";
import type { AdminIdentity } from "../admin-auth/admin-auth.service.js";
import type { Prisma } from "../generated/prisma/client.js";
import { normalizeLookRotation, validateDocument, validatePublish, uuid, type CollectionDocument, type ProductSource, type Rules, type Sort, type Target } from "./collection-contract.js";

type Tx = Prisma.TransactionClient;
const json = (value: unknown) => value as Prisma.InputJsonValue;
const doc = (value: unknown) => value as CollectionDocument;
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const requireId = (id: string) => { if (!uuid(id)) throw new NotFoundException("Không tìm thấy bộ sưu tập."); };
const check = (value: unknown, landing = false) => {
  const error = validateDocument(value, landing);
  if (error) throw new BadRequestException(error);
  const document=structuredClone(doc(value));
  for(const block of document.layout.blocks) if("cta" in block.config && block.config.cta) block.config.cta.label=block.config.cta.label.trim();
  return document;
};
const version = (v: unknown) => {
  if (!Number.isSafeInteger(v) || Number(v) < 1) throw new BadRequestException("Thiếu phiên bản bản nháp.");
  return Number(v);
};
const conflict = () => new ConflictException("Bản nháp đã được người khác cập nhật. Hãy tải lại và đối chiếu thay đổi.");
const order = (sort: Sort): Prisma.ProductOrderByWithRelationInput[] => sort === "price-asc"
  ? [{ price: "asc" }, { id: "asc" }] : sort === "price-desc" ? [{ price: "desc" }, { id: "asc" }]
  : [{ firstPublishedAt: "desc" }, { id: "asc" }];
const ruleWhere = (r: Rules): Prisma.ProductWhereInput => ({
  ...(r.kind ? { kind: r.kind } : {}), ...(r.categoryId ? { categoryId: r.categoryId } : {}),
  ...(r.stoneId ? { OR: [{ gemstoneTypeId: r.stoneId }, { materialOptionId: r.stoneId }] } : {}),
  ...(r.isNew !== undefined ? { isNew: r.isNew } : {}), ...(r.inStock !== undefined ? { stock: r.inStock ? { gt: 0 } : { lte: 0 } } : {}),
});

@Injectable()
export class CollectionsService {
  constructor(private readonly db: PrismaService, private readonly catalog: CatalogReadService) {}

  private async audit(tx: Tx, actor: AdminIdentity, action: string, id: string, revision?: number) {
    await tx.auditLog.create({ data: { adminId: actor.id, correlationId: actor.correlationId, action, entityType: "COLLECTION", entityId: id, after: { ...(revision ? { revision } : {}) } } });
  }
  private async references(tx: Tx, document: CollectionDocument) {
    const productIds = new Set(document.membership.productIds);
    const collectionIds = new Set<string>();
    const target = (t?: Target) => { if (t?.kind === "product") productIds.add(t.id); if (t?.kind === "collection") collectionIds.add(t.id); };
    for (const b of document.layout.blocks) {
      const c = b.config;
      if ("source" in c) {
        if (c.source.mode === "manual") c.source.productIds.forEach(id => productIds.add(id));
        if (c.source.mode === "collection") collectionIds.add(c.source.collectionId);
      }
      if ("collectionIds" in c) c.collectionIds.forEach(id => collectionIds.add(id));
      if ("productId" in c && c.productId) productIds.add(c.productId);
      if ("hotspots" in c) c.hotspots.forEach(h => productIds.add(h.productId));
      if ("items" in c) c.items.forEach(i => target(i.target));
    }
    const [products, collections] = await Promise.all([
      tx.product.count({ where: { id: { in: [...productIds] } } }),
      tx.collection.count({ where: { id: { in: [...collectionIds] } } }),
    ]);
    if (products !== productIds.size || collections !== collectionIds.size) throw new BadRequestException("Có sản phẩm hoặc bộ sưu tập tham chiếu không còn tồn tại.");
  }
  private async validateCtaTargets(tx: Tx, document: CollectionDocument, publishingId?: string) {
    const targets=document.layout.blocks.filter(b=>b.enabled && (b.type!=="collection-feature" || b.config.showBanner))
      .flatMap(b=>"cta" in b.config && b.config.cta ? [b.config.cta.target] : []);
    const collectionIds=[...new Set(targets.flatMap(t=>t.kind==="collection" && t.id!==publishingId ? [t.id] : []))];
    const productIds=[...new Set(targets.flatMap(t=>t.kind==="product" ? [t.id] : []))];
    const [collections, products]=await Promise.all([
      tx.collection.findMany({where:{id:{in:collectionIds},status:"PUBLISHED"},select:{id:true,publishedVersion:true,revisions:{orderBy:{version:"desc"},take:1,select:{version:true}}}}),
      tx.product.findMany({where:{id:{in:productIds},status:"ACTIVE",AND:productIds.length ? [await this.catalog.storefrontProductVisibilityWhere()] : []},select:{id:true}})
    ]);
    if(collections.filter(r=>r.publishedVersion && r.revisions[0]?.version===r.publishedVersion).length!==collectionIds.length)
      throw new BadRequestException("Bộ sưu tập đích chưa được đăng hoặc đang ẩn nên nút chưa thể hiển thị trên Storefront.");
    if(products.length!==productIds.length) throw new BadRequestException("Sản phẩm đích không còn hiển thị trên Storefront. Hãy chọn sản phẩm khác.");
  }
  private async validateNewCtaReferences(tx: Tx, document: CollectionDocument, previous?: CollectionDocument) {
    const targets=(d?:CollectionDocument)=>d?.layout.blocks.flatMap(b=>
      "cta" in b.config && b.config.cta ? [b.config.cta.target] : []) || [];
    const key=(t:Target)=>t.kind==="internal" ? "" : t.kind+":"+t.id;
    const existing=new Set(targets(previous).map(key));
    const added=targets(document).filter(t=>t.kind!=="internal" && !existing.has(key(t)));
    const p=[...new Set(added.flatMap(t=>t.kind==="product"?[t.id]:[]))];
    const c=[...new Set(added.flatMap(t=>t.kind==="collection"?[t.id]:[]))];
    const [products,collections]=await Promise.all([
      tx.product.count({where:{id:{in:p}}}),tx.collection.count({where:{id:{in:c}}})
    ]);
    if(products!==p.length || collections!==c.length) throw new BadRequestException("Đích nút liên kết không tồn tại. Hãy chọn đích khác.");
  }
  async list(q: Record<string, string | undefined>) {
    const page = Math.max(1, Math.min(100000, Number(q.page) || 1) | 0);
    const limit = Math.max(1, Math.min(100, Number(q.limit) || 20) | 0);
    const status = ["DRAFT","PUBLISHED","HIDDEN"].includes(q.status || "") ? q.status as "DRAFT"|"PUBLISHED"|"HIDDEN" : undefined;
    const needle = q.search?.trim().slice(0,100);
    const where: Prisma.CollectionWhereInput = { ...(status ? { status } : {}), ...(needle ? { OR: [
      { slug: { contains: needle, mode: "insensitive" } },
      { draft: { path: ["name"], string_contains: needle, mode: "insensitive" } }
    ] } : {}) };
    const [rows,total] = await Promise.all([this.db.collection.findMany({ where, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], skip: (page-1)*limit, take: limit, include: { _count: { select: { products: true } } } }), this.db.collection.count({ where })]);
    return { rows, total, page, limit };
  }
  async get(id: string) {
    requireId(id);
    const row = await this.db.collection.findUnique({ where: { id } });
    if (!row) throw new NotFoundException("Không tìm thấy bộ sưu tập.");
    return row;
  }
  async create(value: unknown, actor: AdminIdentity) {
    const d = check(value);
    try {
      return await this.db.$transaction(async tx => {
        const row = await tx.collection.create({ data: { slug: d.slug, draft: json(d) } });
        await this.references(tx, d);
        await this.validateNewCtaReferences(tx,d);
        if (d.membership.productIds.length) await tx.collectionProduct.createMany({ data: d.membership.productIds.map((productId, sortOrder) => ({ collectionId: row.id, productId, sortOrder })) });
        await this.audit(tx, actor, "COLLECTION_CREATED", row.id);
        return row;
      });
    } catch (e) { if ((e as {code?:string}).code === "P2002") throw new ConflictException("Đường dẫn đã được sử dụng."); throw e; }
  }
  async save(id: string, value: unknown, expected: unknown, actor: AdminIdentity) {
    requireId(id); const d = check(value); const v = version(expected);
    try {
      return await this.db.$transaction(async tx => {
        const current = await tx.collection.findUnique({ where: { id } });
        if (!current) throw new NotFoundException();
        if (current.publishedVersion && current.slug !== d.slug) throw new BadRequestException("Đường dẫn đã xuất bản được giữ cố định.");
        const changed = await tx.collection.updateMany({ where: { id, draftVersion: v }, data: { slug: d.slug, draft: json(d), draftVersion: { increment: 1 } } });
        if (!changed.count) throw conflict();
        await this.references(tx, d);
        await this.validateNewCtaReferences(tx,d,doc(current.draft));
        await tx.collectionProduct.deleteMany({ where: { collectionId: id } });
        if (d.membership.productIds.length) await tx.collectionProduct.createMany({ data: d.membership.productIds.map((productId, sortOrder) => ({ collectionId: id, productId, sortOrder })) });
        await this.audit(tx, actor, "COLLECTION_DRAFT_SAVED", id);
        return tx.collection.findUniqueOrThrow({ where: { id } });
      });
    } catch (e) { if ((e as {code?:string}).code === "P2002") throw new ConflictException("Đường dẫn đã được sử dụng."); throw e; }
  }
  async publish(id: string, expected: unknown, actor: AdminIdentity) {
    requireId(id); const v = version(expected);
    return this.db.$transaction(async tx => {
      const row = await tx.collection.findUnique({ where: { id } });
      if (!row) throw new NotFoundException();
      if (row.draftVersion !== v) throw conflict();
      const d = check(row.draft); const error=validatePublish(d); if(error) throw new BadRequestException(error); await this.references(tx, d); await this.validateCtaTargets(tx,d,id);
      const next = (row.publishedVersion || 0) + 1;
      const changed = await tx.collection.updateMany({ where: { id, draftVersion: v }, data: { status: "PUBLISHED", publishedVersion: next, publishedAt: new Date(), draftVersion: { increment: 1 } } });
      if (!changed.count) throw conflict();
      await tx.collectionRevision.create({ data: { collectionId: id, version: next, snapshot: json(d) } });
      await this.audit(tx, actor, "COLLECTION_PUBLISHED", id, next);
      return tx.collection.findUniqueOrThrow({ where: { id } });
    });
  }
  async hide(id: string, expected: unknown, actor: AdminIdentity) {
    requireId(id); const v = version(expected);
    return this.db.$transaction(async tx => {
      const changed = await tx.collection.updateMany({ where: { id, draftVersion: v }, data: { status: "HIDDEN", draftVersion: { increment: 1 } } });
      if (!changed.count) throw conflict();
      await this.audit(tx, actor, "COLLECTION_HIDDEN", id);
      return tx.collection.findUniqueOrThrow({ where: { id } });
    });
  }
  async remove(id: string, expected: unknown, actor: AdminIdentity) {
    requireId(id); const v = version(expected);
    return this.db.$transaction(async tx => {
      const changed = await tx.collection.deleteMany({ where: { id, draftVersion: v } });
      if (!changed.count) throw conflict();
      await this.audit(tx, actor, "COLLECTION_DELETED", id); return { ok: true };
    });
  }
  async revisions(id: string) { requireId(id); return this.db.collectionRevision.findMany({ where: { collectionId: id }, orderBy: { version: "desc" }, select: { version: true, createdAt: true } }); }
  async restore(id: string, rev: unknown, expected: unknown, actor: AdminIdentity) {
    requireId(id); const n = version(rev);
    const r = await this.db.collectionRevision.findUnique({ where: { collectionId_version: { collectionId: id, version: n } } });
    if (!r) throw new NotFoundException("Không tìm thấy phiên bản.");
    return this.save(id, r.snapshot, expected, actor);
  }
  async landing() { return this.db.collectionLanding.findUniqueOrThrow({ where: { key: "collections" } }); }
  async saveLanding(value: unknown, expected: unknown, actor: AdminIdentity) {
    const d = check(value, true); const v = version(expected);
    return this.db.$transaction(async tx => {
      const current=await tx.collectionLanding.findUniqueOrThrow({where:{key:"collections"}});
      await this.references(tx, d);
      await this.validateNewCtaReferences(tx,d,doc(current.draft));
      const changed = await tx.collectionLanding.updateMany({ where: { key: "collections", draftVersion: v }, data: { draft: json(d), draftVersion: { increment: 1 } } });
      if (!changed.count) throw conflict();
      await this.audit(tx, actor, "COLLECTION_LANDING_SAVED", "collections");
      return tx.collectionLanding.findUniqueOrThrow({ where: { key: "collections" } });
    });
  }
  async publishLanding(expected: unknown, actor: AdminIdentity) {
    const v = version(expected);
    return this.db.$transaction(async tx => {
      const row = await tx.collectionLanding.findUniqueOrThrow({ where: { key: "collections" } });
      if (row.draftVersion !== v) throw conflict();
      const d = check(row.draft, true); const error=validatePublish(d,true); if(error) throw new BadRequestException(error); await this.references(tx, d); await this.validateCtaTargets(tx,d);
      const next = (row.publishedVersion || 0) + 1;
      const changed = await tx.collectionLanding.updateMany({ where: { key: "collections", draftVersion: v }, data: { publishedVersion: next, draftVersion: { increment: 1 } } });
      if (!changed.count) throw conflict();
      await tx.collectionLandingRevision.create({ data: { key: "collections", version: next, snapshot: json(d) } });
      await this.audit(tx, actor, "COLLECTION_LANDING_PUBLISHED", "collections", next);
      return tx.collectionLanding.findUniqueOrThrow({ where: { key: "collections" } });
    });
  }
  async landingRevisions() { return this.db.collectionLandingRevision.findMany({ where: { key: "collections" }, orderBy: { version: "desc" }, select: { version: true, createdAt: true } }); }
  async restoreLanding(rev: unknown, expected: unknown, actor: AdminIdentity) {
    const r = await this.db.collectionLandingRevision.findUnique({ where: { key_version: { key: "collections", version: version(rev) } } });
    if (!r) throw new NotFoundException("Không tìm thấy phiên bản.");
    return this.saveLanding(r.snapshot, expected, actor);
  }
  async preview(value: unknown, scope: string) {
    if (scope !== "landing" && scope !== "new" && !uuid(scope)) throw new BadRequestException("Phạm vi xem trước không hợp lệ.");
    if (scope !== "landing" && scope !== "new") await this.get(scope);
    const d = check(value, scope === "landing");
    await this.references(this.db, d);
    const token = randomBytes(32).toString("base64url");
    await this.db.$transaction([
      this.db.collectionPreview.deleteMany({ where: { expiresAt: { lt: new Date() } } }),
      this.db.collectionPreview.create({ data: { tokenHash: hash(token), scope, snapshot: json(d), expiresAt: new Date(Date.now()+15*60*1000) } }),
    ]);
    return { token, expiresIn: 900 };
  }
  async previewRead(token: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new NotFoundException();
    const row = await this.db.collectionPreview.findUnique({ where: { tokenHash: hash(token) } });
    if (!row || row.expiresAt <= new Date()) throw new NotFoundException("Phiên xem trước đã hết hạn.");
    return this.resolve(doc(row.snapshot), row.scope, true, 0);
  }
  async referenceLabels(products: unknown, collections: unknown) {
    const clean = (value: unknown) => Array.isArray(value) && value.length <= 1000 && value.every(uuid) ? [...new Set(value as string[])] : null;
    const p=clean(products), c=clean(collections);
    if (!p || !c) throw new BadRequestException("Danh sách tham chiếu không hợp lệ.");
    const [ps,cs] = await Promise.all([
      this.db.product.findMany({ where:{id:{in:p}}, select:{id:true,name:true,sku:true,price:true,stock:true,status:true,images:{take:1,orderBy:{sortOrder:"asc"},select:{url:true}}} }),
      this.db.collection.findMany({ where:{id:{in:c}}, select:{id:true,slug:true,draft:true,status:true,publishedVersion:true,revisions:{orderBy:{version:"desc"},take:1,select:{version:true}}} }),
    ]);
    const visible= p.length ? await this.db.product.findMany({where:{id:{in:p},status:"ACTIVE",AND:[await this.catalog.storefrontProductVisibilityWhere()]},select:{id:true}}) : [];
    const visibleIds=new Set(visible.map(r=>r.id));
    return {products:ps.map(r=>({...r,storefrontVisible:visibleIds.has(r.id)})),collections:cs.map(r=>({
      id:r.id,slug:r.slug,name:doc(r.draft).name,status:r.status,
      storefrontVisible:r.status==="PUBLISHED" && Boolean(r.publishedVersion) && r.revisions[0]?.version===r.publishedVersion
    }))};
  }
  private async published(id?: string, slug?: string) {
    const row = await this.db.collection.findFirst({ where: { ...(id ? { id } : {}), ...(slug ? { slug } : {}), status: "PUBLISHED" }, select: { id: true, slug: true, publishedVersion: true, revisions: { orderBy: { version: "desc" }, take: 1 } } });
    if (!row?.publishedVersion || row.revisions[0]?.version !== row.publishedVersion) throw new NotFoundException();
    return row;
  }
  private async publicSummaries(ids: string[], countIds = new Set<string>()) {
    if (!ids.length) return [];
    const rows = await this.db.collection.findMany({ where: { id: { in: ids }, status: "PUBLISHED" }, select: { id: true, slug: true, publishedVersion: true, revisions: { orderBy: { version: "desc" }, take: 1 } } });
    const visible=rows.filter(r=>r.publishedVersion && r.revisions[0]?.version===r.publishedVersion);
    const counted=visible.filter(r=>countIds.has(r.id));
    const counts=await this.publicCounts(counted.map(r=>doc(r.revisions[0].snapshot)));
    const byId=new Map(counted.map((r,i)=>[r.id,counts[i]]));
    return visible.map(r=>({id:r.id,...this.summary(r.slug,doc(r.revisions[0].snapshot)),...(byId.has(r.id)?{productCount:byId.get(r.id)}:{})}));
  }
  // Aggregate catalog facts once for all requested tiles, including hybrid deduplication.
  private async publicCounts(documents: CollectionDocument[]) {
    if(!documents.length)return [];
    const visibility=await this.catalog.storefrontProductVisibilityWhere();
    const base:Prisma.ProductWhereInput={status:"ACTIVE",AND:[visibility]};
    const pins=[...new Set(documents.flatMap(d=>d.membership.mode==="rules"?[]:d.membership.productIds))];
    const needsRules=documents.some(d=>d.membership.mode!=="manual");
    const needsTree=documents.some(d=>Boolean(d.membership.rules.categoryId));
    const fields=["kind","categoryId","gemstoneTypeId","materialOptionId","isNew"] as const;
    const select={id:true,kind:true,categoryId:true,gemstoneTypeId:true,materialOptionId:true,isNew:true,stock:true} as const;
    const [pinned,positive,unavailable,categories]=await Promise.all([
      pins.length?this.db.product.findMany({where:{AND:[base,{id:{in:pins}}]},select}):Promise.resolve([]),
      needsRules?this.db.product.groupBy({by:[...fields],where:{AND:[base,{stock:{gt:0}}]},_count:{_all:true}}):Promise.resolve([]),
      needsRules?this.db.product.groupBy({by:[...fields],where:{AND:[base,{stock:{lte:0}}]},_count:{_all:true}}):Promise.resolve([]),
      needsTree?this.db.category.findMany({select:{id:true,parentId:true}}):Promise.resolve([])
    ]);
    const parent=new Map<string,string|null>(categories.map(c=>[c.id,c.parentId] as const));
    const belongs=(categoryId:string|null,ancestor:string)=>{
      const seen=new Set<string>();let id=categoryId;
      while(id&&!seen.has(id)){if(id===ancestor)return true;seen.add(id);id=parent.get(id) || null;}
      return false;
    };
    type Facts={kind:string;categoryId:string|null;gemstoneTypeId:string|null;materialOptionId:string|null;isNew:boolean};
    const matches=(p:Facts,stock:boolean,r:Rules,includeSoldOut:boolean)=>
      (includeSoldOut||stock)&&(!r.kind||p.kind===r.kind)&&(!r.categoryId||belongs(p.categoryId,r.categoryId))&&
      (!r.stoneId||p.gemstoneTypeId===r.stoneId||p.materialOptionId===r.stoneId)&&
      (r.isNew===undefined||p.isNew===r.isNew)&&(r.inStock===undefined||stock===r.inStock);
    const groups=[...positive.map(p=>({...p,available:true})),...unavailable.map(p=>({...p,available:false}))];
    const pinnedById=new Map<string,typeof pinned[number]>(pinned.map(p=>[p.id,p] as const));
    return documents.map(d=>{
      const selected=d.membership.mode==="rules"?[]:d.membership.productIds;
      const visible=selected.flatMap(id=>{const p=pinnedById.get(id);return p&&(d.includeSoldOut||p.stock>0)?[p]:[];});
      if(d.membership.mode==="manual")return visible.length;
      const r=d.membership.rules;
      const count=groups.reduce((n,p)=>n+(matches(p,p.available,r,d.includeSoldOut)?p._count._all:0),0);
      const overlap=visible.filter(p=>matches(p,p.stock>0,r,d.includeSoldOut)).length;
      return visible.length+count-overlap;
    });
  }
  async publicList(pageInput?: string) {
    const page = Math.max(1, Math.min(100000, Number(pageInput) || 1) | 0);
    const limit = 100;
    const rows = await this.db.collection.findMany({ where: { status: "PUBLISHED" }, orderBy: [{ slug: "asc" }, { id: "asc" }], skip: (page-1)*limit, take: limit+1, select: { id: true, slug: true, publishedVersion: true, revisions: { orderBy: { version: "desc" }, take: 1 } } });
    const items = rows.slice(0,limit).flatMap(r => r.publishedVersion && r.revisions[0]?.version === r.publishedVersion ? [{ id: r.id, ...this.summary(r.slug, doc(r.revisions[0].snapshot)) }] : []);
    return { items, nextPage: rows.length > limit ? page+1 : null };
  }
  private summary(slug: string, d: CollectionDocument) {
    return { slug, name: d.name, summary: d.summary, coverUrl: d.coverUrl, desktopBannerUrl: d.desktopBannerUrl, mobileBannerUrl: d.mobileBannerUrl, featured: d.featured, sortOrder: d.sortOrder };
  }
  async publicMenu() {
    const [page, count] = await Promise.all([this.db.collectionLanding.findUnique({ where: { key: "collections" }, select: { publishedVersion: true } }), this.db.collection.count({ where: { status: "PUBLISHED", publishedVersion: { not: null } } })]);
    if (!page?.publishedVersion || !count) return { available: false };
    const revision = await this.db.collectionLandingRevision.findUnique({ where: { key_version: { key: "collections", version: page.publishedVersion } } });
    return { available: Boolean(revision && doc(revision.snapshot).layout.blocks.some(b=>b.enabled)) };
  }
  async publicLanding() {
    const page = await this.db.collectionLanding.findUnique({ where: { key: "collections" } });
    if (!page?.publishedVersion) throw new NotFoundException();
    const rev = await this.db.collectionLandingRevision.findUnique({ where: { key_version: { key: "collections", version: page.publishedVersion } } });
    if (!rev) throw new NotFoundException();
    return this.resolve(doc(rev.snapshot), "landing", false, rev.version);
  }
  async publicDetail(slug: string, pageInput?: string, sortInput?: string, kind?: string, category?: string) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 160) throw new NotFoundException();
    const row = await this.published(undefined, slug);
    const page = Math.max(1,Math.min(100000,Number(pageInput)||1)|0);
    const sort = (["curated","newest","price-asc","price-desc"].includes(sortInput || "") ? sortInput : undefined) as Sort | undefined;
    const d=doc(row.revisions[0].snapshot);
    const filters=d.showFilters ? {kind: ["JEWELRY","GEMSTONE","OTHER"].includes(kind || "") ? kind as Rules["kind"] : undefined, categoryId: uuid(category) ? category : undefined} : undefined;
    return this.resolve(d, row.id, false, row.publishedVersion!, page, sort, filters);
  }
  private async categoryScope(id: string) {
    const rows=await this.db.category.findMany({select:{id:true,parentId:true}});
    const ids=new Set([id]);let changed=true;
    while(changed){changed=false;for(const r of rows)if(r.parentId && ids.has(r.parentId) && !ids.has(r.id)){ids.add(r.id);changed=true;}}
    return [...ids];
  }
  private async memberIds(d: CollectionDocument, sort: Sort, limit: number, offset = 0, inStock = false, filters?: Pick<Rules,"kind"|"categoryId">) {
    const visibility = await this.catalog.storefrontProductVisibilityWhere();
    const categoryIds=filters?.categoryId ? await this.categoryScope(filters.categoryId) : undefined;
    const base: Prisma.ProductWhereInput = { status: "ACTIVE", ...(filters?.kind ? {kind:filters.kind} : {}), ...(categoryIds ? {categoryId:{in:categoryIds}} : {}), AND: [visibility, ...(inStock || !d.includeSoldOut ? [{ stock: { gt: 0 } }] : [])] };
    const pinned = d.membership.mode === "rules" ? [] : d.membership.productIds;
    const pinnedRows = pinned.length ? await this.db.product.findMany({ where: { ...base, id: { in: pinned } }, select: { id: true, price: true, firstPublishedAt: true } }) : [];
    const map = new Map(pinnedRows.map(p => [p.id,p]));
    let ordered = pinned.filter(id => map.has(id));
    if (sort !== "curated") ordered = [...ordered].sort((a,b) => {
      const x=map.get(a)!, y=map.get(b)!;
      const delta = sort === "newest" ? Number(y.firstPublishedAt?.getTime() || 0)-Number(x.firstPublishedAt?.getTime() || 0) : (Number(x.price)-Number(y.price))*(sort === "price-asc" ? 1 : -1);
      return delta || a.localeCompare(b);
    });
    const useRules = d.membership.mode !== "manual";
    const rules=ruleWhere(d.membership.rules);
    if(d.membership.rules.categoryId)rules.categoryId={in:await this.categoryScope(d.membership.rules.categoryId)};
    const where: Prisma.ProductWhereInput = { AND: [base, rules, ...(pinned.length ? [{ id: { notIn: pinned } }] : [])] };
    const ruleCount = useRules ? await this.db.product.count({ where }) : 0;
    const selected = ordered.slice(offset, offset+limit);
    if (useRules && selected.length < limit) {
      const rows = await this.db.product.findMany({ where, select: { id: true }, orderBy: order(sort), skip: Math.max(0,offset-ordered.length), take: limit-selected.length });
      selected.push(...rows.map(r=>r.id));
    }
    return { ids: selected, total: ordered.length+ruleCount };
  }
  async publicProducts(slug: string, pageInput?: string, sortInput?: string) {
    const row = await this.published(undefined, slug);
    const d = doc(row.revisions[0].snapshot);
    const page = Math.max(1,Math.min(100000,Number(pageInput)||1)|0);
    const sort = (["curated","newest","price-asc","price-desc"].includes(sortInput || "") ? sortInput : "curated") as Sort;
    const result = await this.memberIds(d,sort,24,(page-1)*24);
    const products = await this.catalog.publicListingsByIds(result.ids);
    const byId = new Map(products.map(p=>[p.id,p]));
    return { products: result.ids.flatMap(id=>byId.has(id)?[byId.get(id)!]:[]), total: result.total, page, pageSize: 24 };
  }
  private async lookIds(d: CollectionDocument, scope: string, source: ProductSource, all: boolean, offset: number, inStock=false) {
    const size=24;
    if (source.mode==="manual") {
      const rows=source.productIds.length ? await this.db.product.findMany({
        where:{id:{in:source.productIds},status:"ACTIVE",AND:[await this.catalog.storefrontProductVisibilityWhere(), ...(inStock?[{stock:{gt:0}}]:[])]}, select:{id:true}
      }) : [];
      const visible=new Set(rows.map(r=>r.id));
      const ids=[...new Set(source.productIds)].filter(id=>visible.has(id));
      return {ids:ids.slice(offset,offset+size),total:ids.length};
    }
    let selected:CollectionDocument;
    if(source.mode==="current-collection") {
      if(scope==="landing") return {ids:[],total:0};
      selected=d;
    } else {
      try { const row=await this.published(source.collectionId); selected=doc(row.revisions[0].snapshot); }
      catch(e) { if(e instanceof NotFoundException) return {ids:[],total:0}; throw e; }
    }
    const limit=all ? size : Math.min(size,Math.max(0,source.limit-offset));
    const result=await this.memberIds(selected,source.sort,limit,offset,inStock);
    const total=all ? result.total : Math.min(result.total,source.limit);
    return {ids:offset>=total ? [] : result.ids.slice(0,total-offset),total};
  }
  private async lookPage(d:CollectionDocument, scope:string, revision:number, blockId:string, offsetInput:unknown) {
    const offset=Number(offsetInput);
    if(!uuid(blockId) || !Number.isSafeInteger(offset) || offset<0 || offset>2_000_000_000) throw new BadRequestException("Trang sản phẩm không hợp lệ.");
    const block=d.layout.blocks.find(b=>b.id===blockId && b.enabled);
    if(!block || (block.type!=="shop-the-look" && block.type!=="collection-feature") || !block.config.rotation ||
      (block.type==="collection-feature" && !block.config.showProducts)) throw new NotFoundException();
    const result=await this.lookIds(d,scope,block.config.source,normalizeLookRotation(block.config.rotation).allProducts,offset,
      block.type==="collection-feature" && block.config.inStock);
    const products=await this.catalog.publicListingsByIds(result.ids);
    const visible=new Set(products.map(p=>p.id));
    const ids=result.ids.filter(id=>visible.has(id));
    const nextOffset=offset+result.ids.length;
    return {ids,products,total:result.total,nextOffset,hasMore:nextOffset<result.total && result.ids.length>0,revision};
  }
  async publicLookPage(slug:string|null, blockId:string, revisionInput:unknown, offset:unknown) {
    let d:CollectionDocument, scope:string, revision:number;
    if(slug===null) {
      const landing=await this.db.collectionLanding.findUnique({where:{key:"collections"},select:{publishedVersion:true}});
      if(!landing?.publishedVersion) throw new NotFoundException();
      const rev=await this.db.collectionLandingRevision.findUnique({where:{key_version:{key:"collections",version:landing.publishedVersion}}});
      if(!rev) throw new NotFoundException();
      d=doc(rev.snapshot); scope="landing"; revision=rev.version;
    } else {
      if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length>160) throw new NotFoundException();
      const row=await this.published(undefined,slug);
      d=doc(row.revisions[0].snapshot); scope=row.id; revision=row.publishedVersion!;
    }
    if(Number(revisionInput)!==revision) throw new ConflictException("Phiên bản bộ sưu tập đã thay đổi.");
    return this.lookPage(d,scope,revision,blockId,offset);
  }
  async previewLookPage(token:unknown, blockId:string, offset:unknown) {
    if(typeof token!=="string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw new NotFoundException();
    const row=await this.db.collectionPreview.findUnique({where:{tokenHash:hash(token)}});
    if(!row || row.expiresAt<=new Date()) throw new NotFoundException();
    return this.lookPage(doc(row.snapshot),row.scope,0,blockId,offset);
  }
  private async resolve(d: CollectionDocument, scope: string, preview: boolean, revision: number, page = 1, sortOverride?: Sort, filters?: Pick<Rules,"kind"|"categoryId">) {
    const collectionIds = new Set<string>(), countIds = new Set<string>();
    const target = (t?: Target) => { if (t?.kind === "collection") collectionIds.add(t.id); };
    for (const b of d.layout.blocks.filter(b=>b.enabled)) {
      const c=b.config;
      if ("collectionIds" in c) c.collectionIds.forEach(id=>{collectionIds.add(id);if ("showCount" in c && c.showCount) countIds.add(id);});
      if ("source" in c && c.source.mode === "collection") collectionIds.add(c.source.collectionId);
      if ("cta" in c) target(c.cta?.target);
      if ("items" in c) c.items.forEach(i=>target(i.target));
    }
    const summaries = await this.publicSummaries([...collectionIds], countIds);
    const byCollection = new Map(summaries.map(c=>[c.id,c]));
    const needed = new Set<string>();
    const blockProducts: Record<string,string[]> = {};
    const blockPages: Record<string,{page:number; total:number; pageSize:number}> = {};
    const lookPools:Record<string,{total:number;loadedCount:number;pageSize:number;hasMore:boolean}> = {};
    const sources = new Map<string, Promise<string[]>>();
    const sourceIds = async (source: ProductSource, limit: number, inStock: boolean): Promise<string[]> => {
      const key = JSON.stringify([source,limit,inStock]);
      if (!sources.has(key)) sources.set(key,(async()=>{
        if (source.mode === "manual") {
          const visibility = await this.catalog.storefrontProductVisibilityWhere();
          const rows = await this.db.product.findMany({ where: { id: { in: source.productIds }, status: "ACTIVE", AND: [visibility, ...(inStock ? [{ stock: { gt: 0 } }] : [])] }, select: { id: true } });
          const valid = new Set(rows.map(r=>r.id));
          return source.productIds.filter(id=>valid.has(id)).slice(0,limit);
        }
        let selected: CollectionDocument;
        if (source.mode === "current-collection") { if (scope === "landing") return []; selected=d; }
        else { try { const row=await this.published(source.collectionId); selected=doc(row.revisions[0].snapshot); } catch (e) { if (e instanceof NotFoundException) return []; throw e; } }
        return (await this.memberIds(selected,source.sort,Math.min(limit,source.limit),0,inStock)).ids;
      })());
      return sources.get(key)!;
    };
    await Promise.all(d.layout.blocks.filter(b=>b.enabled).map(async b=>{
      const c=b.config;
      if ((b.type==="shop-the-look" || (b.type==="collection-feature" && b.config.showProducts)) && b.config.rotation) {
        const result=await this.lookIds(d,scope,b.config.source,normalizeLookRotation(b.config.rotation).allProducts,0,
          b.type==="collection-feature" && b.config.inStock);
        blockProducts[b.id]=result.ids; result.ids.forEach(id=>needed.add(id));
        lookPools[b.id]={total:result.total,loadedCount:result.ids.length,pageSize:24,hasMore:result.ids.length<result.total};
      } else if ("source" in c) {
        let ids: string[];
        if (c.source.mode === "current-collection" && scope !== "landing" && !preview) {
          const limit = Math.min("limit" in c ? c.limit : 4, c.source.limit);
          const result = await this.memberIds(d,sortOverride || c.source.sort,limit,(page-1)*limit,"inStock" in c ? c.inStock : false,filters);
          ids=result.ids; blockPages[b.id]={page,total:result.total,pageSize:limit};
        } else ids=await sourceIds(c.source,"limit" in c?c.limit:4,"inStock" in c?c.inStock:false);
        blockProducts[b.id]=ids; ids.forEach(id=>needed.add(id));
      }
      if ("productId" in c && c.productId) { needed.add(c.productId); blockProducts[b.id]=[c.productId]; }
      if ("hotspots" in c) c.hotspots.forEach(h=>needed.add(h.productId));
      if ("cta" in c && c.cta?.target.kind === "product") needed.add(c.cta.target.id);
      if ("items" in c) c.items.forEach(i=>{ if(i.target?.kind==="product") needed.add(i.target.id); });
    }));
    const products = await this.catalog.publicListingsByIds([...needed]);
    const productsById = Object.fromEntries(products.map(p=>[p.id,p]));
    // A formerly published target can later be hidden or deleted. Never expose its
    // identifier in a public document; retain it in authorized previews for repair.
    const publicBlocks=preview ? d.layout.blocks : d.layout.blocks.map(b=>{
      if(!("cta" in b.config) || !b.config.cta) return b;
      const t=b.config.cta.target;
      if(t.kind==="internal" || (t.kind==="collection" ? byCollection.has(t.id) : Boolean(productsById[t.id]))) return b;
      const copy=structuredClone(b);
      if("cta" in copy.config) delete copy.config.cta;
      return copy;
    });
    return { schemaVersion: 1, revision, scope, preview, document: { ...d, layout:{...d.layout,blocks:publicBlocks}, membership: { mode: "manual", productIds: [], rules: {} } }, collectionsById: Object.fromEntries(byCollection), productsById, blockProducts, blockPages, lookPools };
  }
}
