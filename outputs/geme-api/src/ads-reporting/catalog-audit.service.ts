import { BadGatewayException, Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { CatalogReadService } from "../commerce/catalog-read.service.js";
import { ChatgptAdsService } from "./chatgpt-ads.service.js";
import { ChatgptCatalogService } from "./chatgpt-catalog.service.js";
import { MerchantApiService } from "./merchant-api.service.js";
import { calculateCheckoutPrice, getCheckoutPromotionValue, loadActiveStorePromotions } from "../commerce/checkout-pricing.js";
import sanitizeHtml from "sanitize-html";

function publicSiteUrl(value: string, base?: string) {
  if (!value?.trim()) return "";
  try {
    const url = new URL(value, base);
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : "";
  } catch { return ""; }
}

export function catalogDescription(existing: string, name: string, category: string, gemstone: string, material: string) {
  const clean = (text: string) => sanitizeHtml(text || "", { allowedTags: [], allowedAttributes: {} }).replace(/\s+/g, " ").trim();
  const original = clean(existing);
  if (original) return original.slice(0, 5000);
  const facts = [["Sản phẩm", name], ["Danh mục", category], ["Loại đá", gemstone], ["Chất liệu", material]]
    .map(([label, value]) => [label, clean(value)]).filter(([, value]) => value);
  return facts.map(([label, value]) => `${label}: ${value}.`).join(" ").slice(0, 5000);
}

type Offer = { id: string; price?: unknown; availability?: unknown; link?: string };

// Only match URLs that are also present in the local public catalogue. Never
// infer identity from a title or an arbitrary SKU-looking substring.
function canonicalProductLink(link?: string) {
  try {
    const url = new URL(link || "");
    if (url.protocol !== "https:" || url.username || url.password || !/^\/san-pham\/[^/]+\/?$/.test(url.pathname)) return "";
    return url.origin + url.pathname.replace(/\/$/, "");
  } catch { return ""; }
}

export function matchGmcOffers<T extends Offer>(local: Offer[], remote: T[]) {
  const ids = new Map<string, number>(), links = new Map<string, string[]>();
  const remoteIds = new Map<string, number>(), remoteLinks = new Map<string, number>();
  for (const item of local) {
    ids.set(item.id, (ids.get(item.id) || 0) + 1);
    const link = canonicalProductLink(item.link);
    if (link) links.set(link, [...(links.get(link) || []), item.id]);
  }
  for (const item of remote) {
    remoteIds.set(item.id, (remoteIds.get(item.id) || 0) + 1);
    const link = canonicalProductLink(item.link);
    if (link) remoteLinks.set(link, (remoteLinks.get(link) || 0) + 1);
  }
  const used = new Set<string>();
  const possiblyExisting = new Set<string>();
  for (const item of remote) {
    if (ids.has(item.id)) possiblyExisting.add(item.id);
    for (const id of links.get(canonicalProductLink(item.link)) || []) possiblyExisting.add(id);
  }
  const matches = new Map<number, string>();
  remote.forEach((item, index) => {
    if (ids.get(item.id) === 1 && remoteIds.get(item.id) === 1) {
      matches.set(index, item.id); used.add(item.id);
    }
  });
  const exact = matches.size;
  remote.forEach((item, index) => {
    if (matches.has(index) || remoteIds.get(item.id) !== 1) return;
    const link = canonicalProductLink(item.link);
    const candidates = links.get(link);
    if (!link || remoteLinks.get(link) !== 1 || candidates?.length !== 1 || ids.get(candidates[0]) !== 1 || used.has(candidates[0])) return;
    matches.set(index, candidates[0]); used.add(candidates[0]);
  });
  return {
    offers: remote.map((item, index) => ({ ...item, id: matches.get(index) || item.id })),
    matchedById: exact, matchedByLink: matches.size - exact,
    matchedLocalIds: used, possiblyExisting,
  };
}
function priceVnd(value: unknown): number | null {
  if (typeof value === "object" && value !== null) {
    const p = value as Record<string, unknown>;
    if (p.currencyCode === "VND" && p.amountMicros != null) return Number(p.amountMicros) / 1_000_000;
    return null;
  }
  if (typeof value !== "string" || !/VND/i.test(value)) return null;
  const n = Number(value.replace(/VND/ig, "").trim());
  return Number.isFinite(n) ? n : null;
}
export function compareOffers(local: Offer[], remote: Offer[]) {
  const expected = new Map(local.filter(x => x.id).map(x => [x.id, x]));
  const actual = new Map(remote.filter(x => x.id).map(x => [x.id, x]));
  const missing = [...expected.keys()].filter(id => !actual.has(id));
  const extra = [...actual.keys()].filter(id => !expected.has(id));
  const priceDifferences: string[] = [], availabilityDifferences: string[] = [];
  const priceUnknown: string[] = [], availabilityUnknown: string[] = [];
  for (const [id, item] of expected) {
    const other = actual.get(id);
    if (!other) continue;
    const a = priceVnd(item.price), b = priceVnd(other.price);
    if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b)) priceUnknown.push(id);
    if (a != null && b != null && Math.abs(a - b) > 0.01) priceDifferences.push(id);
    if (typeof item.availability !== "string" || typeof other.availability !== "string") availabilityUnknown.push(id);
    if (typeof item.availability === "string" && typeof other.availability === "string" &&
      item.availability.toLowerCase().replaceAll(" ", "_") !== other.availability.toLowerCase().replaceAll(" ", "_")) availabilityDifferences.push(id);
  }
  return { local: expected.size, remote: actual.size, missing: missing.length, extra: extra.length,
    priceUnknown: priceUnknown.length, availabilityUnknown: availabilityUnknown.length,
    duplicateLocal: local.filter(x => x.id).length - expected.size, duplicateRemote: remote.filter(x => x.id).length - actual.size,
    priceDifferences: priceDifferences.length, availabilityDifferences: availabilityDifferences.length,
    samples: { missing: missing.slice(0, 50), extra: extra.slice(0, 50), price: priceDifferences.slice(0, 50), availability: availabilityDifferences.slice(0, 50), priceUnknown: priceUnknown.slice(0, 50), availabilityUnknown: availabilityUnknown.slice(0, 50) } };
}

@Injectable()
export class CatalogAuditService {
  constructor(private readonly prisma: PrismaService, private readonly catalog: CatalogReadService,
    private readonly chat: ChatgptAdsService, private readonly selected: ChatgptCatalogService, private readonly merchant: MerchantApiService) {}
  async chatgpt(feedId: string) {
    const config = await this.selected.configuration(feedId);
    if (!config.url) throw new BadGatewayException("Nguồn chưa có lựa chọn sản phẩm đã lưu.");
    const exported = await this.selected.export(config.selection);
    const local = exported.rows.map(row => ({ id: row[0], price: row[6], availability: row[7] }));
    const remote: Offer[] = [], seen = new Set<string>();
    let after = "";
    do {
      const page = await this.chat.queryCatalogPage(feedId, after);
      if (!Array.isArray(page.data)) throw new BadGatewayException("OpenAI chưa trả danh sách sản phẩm hợp lệ.");
      for (const item of page.data) remote.push({ id: String(item.item_id || ""), price: item.price, availability: item.availability });
      if (page.has_more !== true) break;
      after = typeof page.last_id === "string" ? page.last_id : "";
      if (!after || seen.has(after) || seen.size >= 100) throw new BadGatewayException("Chưa đọc hết nguồn OpenAI.");
      seen.add(after);
    } while (true);
    return { ...compareOffers(local, remote), skipped: exported.skipped, checkedAt: new Date().toISOString() };
  }
  async gmc() {
    const remote = await this.merchant.auditProducts();
    const local = await this.localGmcOffers();
    const matching = matchGmcOffers(local, remote);
    const sources = [...new Set(remote.map(item => item.source).filter((s): s is string => Boolean(s)))];
    const sourceTypes = await Promise.all(sources.map(async name => {
      try { return { name, input: String((await this.merchant.catalogSource(name)).input || "UNKNOWN") }; }
      catch { return { name, input: "UNKNOWN" }; }
    }));
    return { ...compareOffers(local, matching.offers), checkedAt: new Date().toISOString(),
      idMatch: "sku_or_unique_public_url", matchedById: matching.matchedById, matchedByLink: matching.matchedByLink, sourceTypes };
  }
  async localGmcOffers() {
    const visibility = await this.catalog.storefrontProductVisibilityWhere();
    const [products, promotions, reserveSetting] = await Promise.all([
      this.prisma.product.findMany({ where: { AND: [visibility, { status: "ACTIVE" }] },
        include: { category: true, gemstoneType: true, materialOption: true, variants: true, images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 1 } } }),
      loadActiveStorePromotions(this.prisma),
      this.prisma.siteSetting.findUnique({ where: { key: "pos.offlineStockReserves" }, select: { value: true } }),
    ]);
    const reserves = (reserveSetting?.value as any)?.reserves || {};
    const site = publicSiteUrl(process.env.GEME_SITE_URL?.trim() || "https://geme.vn");
    // GMC offer IDs may differ from GEME SKUs. Report exact matches for review.
    const local = products.flatMap(p => (p.variants.length ? p.variants : [null]).map(v => {
      const id = v?.sku || (v ? `${p.sku}~${v.id}` : p.sku);
      const price = calculateCheckoutPrice(p, v, getCheckoutPromotionValue(p, promotions)).saleUnitPrice;
      const stock = Number(v?.stock ?? p.stock) - Math.max(0, Number(reserves[v?.sku || p.sku]) || 0);
      const description = catalogDescription(p.fullDescription || p.description || "", p.name, p.category?.name || "", p.gemstoneType?.name || "", p.materialOption?.name || "");
      const imageLink = publicSiteUrl(v?.imageUrls?.[0] || p.images[0]?.url || "", site);
      const link = site && p.slug ? publicSiteUrl("/san-pham/" + encodeURIComponent(p.slug), site) : "";
      return { id, price: `${price} VND`, availability: stock > 0 ? "in_stock" : "out_of_stock",
        title: p.name, description, imageLink, link, category: p.category?.name || "" };
    })).filter(p => p.id);
    return local;
  }
}
