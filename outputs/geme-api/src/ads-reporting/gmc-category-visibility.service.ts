import { HttpException, Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { PrismaService } from "../prisma/prisma.service.js";
import { CatalogReadService } from "../commerce/catalog-read.service.js";
import { redisConnectionOptions } from "../queue/redis-connection.js";
import { MerchantApiService } from "./merchant-api.service.js";
import { matchGmcOffers } from "./catalog-audit.service.js";

type Category = { id: string; parentId: string | null; name: string; slug?: string; kind: string; usage: string; level: number };
type Product = { sku: string; kind: string; status?: string; slug?: string; categoryId: string | null; gemstoneTypeId: string | null; variants: { id: string; sku: string | null; quality: string | null }[] };
export const shoppingDestinations = ["SHOPPING_ADS", "FREE_LISTINGS", "LOCAL_INVENTORY_ADS", "FREE_LOCAL_LISTINGS"];

export function categoryScope(categories: Category[], slugs: string[]) {
  const ids = new Set(categories.filter(c => c.level === 1 && c.slug && slugs.includes(c.slug)).map(c => c.id));
  let changed = true;
  while (changed) {
    changed = false;
    for (const c of categories) if (c.parentId && ids.has(c.parentId) && !ids.has(c.id)) { ids.add(c.id); changed = true; }
  }
  return ids;
}

export function categoryHidesProduct(product: Product, categories: Category[], visibleIds: Set<string>) {
  if ((product.categoryId && !visibleIds.has(product.categoryId)) ||
      (product.gemstoneTypeId && !visibleIds.has(product.gemstoneTypeId))) return true;
  return product.kind === "GEMSTONE" && categories.some(c =>
    c.kind === "GEMSTONE" && c.usage === "PRODUCT_CATEGORY" && c.level === 3 &&
    Boolean(c.parentId) && c.parentId === product.gemstoneTypeId && !visibleIds.has(c.id) &&
    !categories.some(other => other.kind === "GEMSTONE" && other.usage === "PRODUCT_CATEGORY" &&
      other.level === 3 && other.parentId === c.parentId && other.name === c.name && visibleIds.has(other.id)) &&
    product.variants.some(v => v.quality === c.name));
}

export function destinationChange(current: string[], hidden: boolean, previouslyAdded: string[]) {
  const unique = [...new Set(current)];
  if (hidden) {
    const added = [...new Set([...previouslyAdded, ...shoppingDestinations.filter(d => !unique.includes(d))])];
    return { destinations: [...new Set([...unique, ...shoppingDestinations])], added };
  }
  return { destinations: unique.filter(d => !previouslyAdded.includes(d)), added: [] };
}

@Injectable()
export class GmcCategoryVisibilityService implements OnModuleInit, OnModuleDestroy {
  private readonly redis = process.env.REDIS_URL?.trim()
    ? new Redis({ ...redisConnectionOptions(), lazyConnect: true, connectTimeout: 5000, commandTimeout: 5000 }) : null;
  private timer?: NodeJS.Timeout;
  private initial?: NodeJS.Timeout;
  private followup?: NodeJS.Timeout;
  private running = false;
  constructor(private readonly prisma: PrismaService, private readonly catalog: CatalogReadService, private readonly merchant: MerchantApiService) {}
  private enabled() { return process.env.GMC_CATEGORY_VISIBILITY_SYNC_ENABLED?.trim().toLowerCase() === "true"; }
  async status() {
    const [last, recent] = await Promise.all([
      this.prisma.auditLog.findFirst({ where: { entityType: "GMC_CATEGORY_VISIBILITY",
        action: { in: ["RUN_FINISHED", "RUN_FAILED"] } }, orderBy: { createdAt: "desc" },
        select: { action: true, createdAt: true, after: true } }),
      this.prisma.auditLog.findMany({ where: { entityType: "GMC_CATEGORY_VISIBILITY", entityId: { not: null } },
        orderBy: { createdAt: "desc" }, take: 100, select: { entityId: true, action: true, createdAt: true, after: true } }),
    ]);
    const seen = new Set<string>();
    const failures = recent.filter(row => {
      if (!row.entityId || seen.has(row.entityId)) return false;
      seen.add(row.entityId);
      return row.action === "FAILED" || row.action === "EXCLUDE_PENDING";
    }).map(row => ({ id: row.entityId, at: row.createdAt, message: (row.after as { message?: string })?.message || "Đang chờ Google xác nhận." }));
    return { enabled: this.enabled(), configured: Boolean(this.redis && /^\d+$/.test(process.env.GMC_CATALOG_DATA_SOURCE_ID?.trim() || "") && this.scopeSlugs().length), scope: this.scopeSlugs(), last, failures };
  }
  private scopeSlugs() { return [...new Set((process.env.GMC_CATEGORY_VISIBILITY_ROOT_SLUGS || "").split(",").map(s => s.trim()).filter(Boolean))]; }
  onModuleInit() {
    if (!this.enabled() || !this.redis) return;
    this.initial = setTimeout(() => void this.run(), 30_000);
    this.timer = setInterval(() => void this.run(), 5 * 60_000);
    this.initial.unref(); this.timer.unref();
  }
  onModuleDestroy() {
    if (this.initial) clearTimeout(this.initial);
    if (this.timer) clearInterval(this.timer);
    if (this.followup) clearTimeout(this.followup);
    this.redis?.disconnect();
  }
  private async log(id: string, source: string, action: string, added: string[], message?: string) {
    await this.prisma.auditLog.create({ data: { entityType: "GMC_CATEGORY_VISIBILITY", entityId: id,
      action, after: { source, added, ...(message ? { message } : {}) } } });
  }
  async run() {
    if (!this.enabled() || !this.redis || this.running) return;
    this.running = true;
    const key = "geme:gmc:category-visibility", token = randomUUID();
    const release = "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) end return 0";
    const renew = "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('pexpire',KEYS[1],ARGV[2]) end return 0";
    let locked = false, lost = false, heartbeat: NodeJS.Timeout | undefined;
    try {
      locked = (await this.redis.set(key, token, "PX", 120_000, "NX")) === "OK";
      if (!locked) return;
      heartbeat = setInterval(() => {
        void this.redis!.eval(renew, 1, key, token, 120_000).then(n => { if (Number(n) !== 1) lost = true; }).catch(() => { lost = true; });
      }, 30_000);
      heartbeat.unref();
      const sourceId = process.env.GMC_CATALOG_DATA_SOURCE_ID?.trim(), account = this.merchant.status().merchantId;
      if (!account || !/^\d+$/.test(sourceId || "")) throw Error("Chưa cấu hình nguồn API GEME.");
      const source = `accounts/${account}/dataSources/${sourceId}`;
      const info = await this.merchant.catalogSource(source);
      if (info.input !== "API" || !info.primaryProductDataSource) throw Error("Nguồn GMC chưa được xác minh.");
      const visibility = await this.catalog.storefrontProductVisibilityWhere();
      const [categories, visibleProducts, products, remote, logs] = await Promise.all([
        this.catalog.categories(), this.prisma.product.findMany({ where: { status: "ACTIVE", AND: [visibility] }, select: { id: true } }),
        this.prisma.product.findMany({ select: {
          id: true, sku: true, slug: true, status: true, kind: true, categoryId: true, gemstoneTypeId: true, variants: { select: { id: true, sku: true, quality: true } },
        } }),
        this.merchant.auditProducts(),
        this.prisma.auditLog.findMany({ where: { entityType: "GMC_CATEGORY_VISIBILITY" }, orderBy: { createdAt: "desc" },
          select: { entityId: true, action: true, after: true, createdAt: true } }),
      ]);
      const visibleIds = new Set(visibleProducts.map(p => p.id));
      const slugs = this.scopeSlugs(), all = slugs.includes("*");
      const scope = categoryScope(categories, slugs);
      if (!all && !scope.size) throw Error("Chưa cấu hình danh mục gốc cần đồng bộ.");
      const local = new Map<string, boolean[]>(), scoped = new Set<string>(), localOffers: Array<{ id: string; link: string }> = [];
      const site = process.env.GEME_SITE_URL?.trim() || "https://geme.vn";
      for (const product of products) {
        const inScope = all || Boolean((product.categoryId && scope.has(product.categoryId)) || (product.gemstoneTypeId && scope.has(product.gemstoneTypeId)));
        const hidden = !visibleIds.has(product.id);
        for (const id of product.variants.length ? product.variants.map(v => v.sku || `${product.sku}~${v.id}`) : [product.sku]) {
          local.set(id, [...(local.get(id) || []), hidden]);
          if (inScope) scoped.add(id);
          let link = "";
          try { const url = new URL("/san-pham/" + encodeURIComponent(product.slug), site); if (url.protocol === "https:" && !url.username && !url.password) link = url.toString(); } catch {}
          localOffers.push({ id, link });
        }
      }
      const matched = matchGmcOffers(localOffers, remote);
      const remoteById = new Map<string, typeof remote>();
      matched.offers.forEach((item, index) => {
        if (matched.matchedLocalIds.has(item.id) && (remote[index].id === item.id || item.link))
          remoteById.set(item.id, [...(remoteById.get(item.id) || []), remote[index]]);
      });
      const states = new Map<string, typeof logs[number]>();
      for (const row of logs) if (row.entityId && !states.has(row.entityId)) states.set(row.entityId, row);
      let changed = 0, failed = 0;
      for (const [id, flags] of local) {
        if (lost || changed + failed >= 50) break;
        if (!scoped.has(id)) continue;
        const matches = remoteById.get(id);
        if (flags.length !== 1 || matches?.length !== 1) continue;
        const item = matches[0];
        if (item.source !== source || item.language !== "vi" || item.feedLabel !== "VN" || item.archived ||
            !/^[A-Za-z0-9_.~-]{1,100}$/.test(item.id)) continue;
        const offerId = item.id;
        const state = states.get(offerId);
        if (state && (state.after as { source?: string })?.source !== source) continue;
        const added = state && state.action !== "RESTORED" ? ((state.after as { added?: string[] })?.added || []) : [];
        const hidden = flags[0];
        if (!hidden && !added.length) continue;
        const current = Array.isArray(item.excludedDestinations) ? item.excludedDestinations : [];
        const change = destinationChange(current, hidden, added);
        if (hidden && state?.action === "EXCLUDED" && Date.now() - state.createdAt.getTime() < 10 * 60_000) continue;
        if (hidden && change.destinations.length === current.length && !added.length) continue;
        if (hidden && change.destinations.length === current.length && added.length) continue;
        try {
          // Persist ownership before calling Google so a restart can safely resume.
          if (hidden) await this.log(offerId, source, "EXCLUDE_PENDING", change.added);
          await this.merchant.setOwnedExcludedDestinations(offerId, source, change.destinations);
          await this.log(offerId, source, hidden ? "EXCLUDED" : "RESTORED", hidden ? change.added : added);
          changed++;
        } catch (error) {
          const response = error instanceof HttpException ? error.getResponse() : null;
          const detail = typeof response === "string" ? response : response && typeof response === "object" && "message" in response && typeof response.message === "string" ? response.message : "";
          await this.log(offerId, source, "FAILED", hidden ? change.added : added,
            detail ? `Google chưa xác nhận cập nhật. ${detail.slice(0, 300)}` : "Google chưa xác nhận cập nhật. Sẽ thử lại.");
          failed++;
        }
      }
      await this.prisma.auditLog.create({ data: { entityType: "GMC_CATEGORY_VISIBILITY",
        action: "RUN_FINISHED", after: { changed, failed } } });
      if (changed >= 50 && !lost) {
        if (this.followup) clearTimeout(this.followup);
        this.followup = setTimeout(() => void this.run(), 10_000);
        this.followup.unref();
      }
    } catch (error) {
      if (locked) await this.prisma.auditLog.create({ data: { entityType: "GMC_CATEGORY_VISIBILITY",
        action: "RUN_FAILED", after: { message: error instanceof Error ? error.message.slice(0, 200) : "Không thể kiểm tra GMC." } } }).catch(() => {});
    } finally {
      if (heartbeat) clearInterval(heartbeat);
      if (locked) await this.redis.eval(release, 1, key, token).catch(() => {});
      this.running = false;
    }
  }
}
