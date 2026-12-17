import { BadRequestException, Injectable, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import sanitizeHtml from "sanitize-html";
import { PrismaService } from "../prisma/prisma.service.js";
import type { Prisma } from "../generated/prisma/client.js";
import { CatalogReadService } from "../commerce/catalog-read.service.js";
import { calculateCheckoutPrice, getCheckoutPromotionValue, loadActiveStorePromotions, type CheckoutPromotion } from "../commerce/checkout-pricing.js";
import { catalogFeedId, catalogKey, catalogSignature, catalogSyncProvider, csvCell, emptyCatalogSelection, isFilteredCatalog, openCatalogData, parseCatalogSelection, validCatalogSignature, type CatalogSelection } from "./chatgpt-catalog.js";

const provider = "openai_ads_catalog";
const headers = ["item_id", "title", "description", "url", "brand", "image_url", "price", "availability", "seller_name", "seller_url", "return_policy", "target_countries", "store_country", "is_eligible_search", "is_eligible_checkout", "is_ads_eligible"];
// Check the actual file contract before it leaves GEME. A successful SFTP write
// alone cannot establish that every offer has been indexed by OpenAI.
export function validateCatalogRow(row: string[]) {
  const required = [0, 1, 2, 3, 4, 5, 6, 7, 8, 11, 12, 15];
  if (row.length !== headers.length || required.some((i) => !row[i]?.trim() || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(row[i]))) {
    throw new BadRequestException("Dòng sản phẩm thiếu hoặc sai trường bắt buộc. Hãy kiểm tra mã, tên, mô tả, ảnh và giá.");
  }
  if (row[0] !== row[0].trim()) throw new BadRequestException("Mã sản phẩm có khoảng trắng ở đầu hoặc cuối.");
  for (const i of [3, 5, 9, 10]) {
    if (!row[i] && i >= 9) continue;
    let url: URL;
    try { url = new URL(row[i]); } catch { throw new BadRequestException(`Đường dẫn ${headers[i]} không hợp lệ cho ${row[0]}.`); }
    if (url.protocol !== "https:" || url.username || url.password) throw new BadRequestException(`Đường dẫn ${headers[i]} phải dùng HTTPS công khai cho ${row[0]}.`);
  }
  if (!/^[1-9]\d* VND$/.test(row[6]) || !["in_stock", "out_of_stock"].includes(row[7]) ||
      row[11] !== "VN" || row[12] !== "VN" || !["true", "false"].includes(row[13]) ||
      !["true", "false"].includes(row[14]) || !["true", "false"].includes(row[15])) {
    throw new BadRequestException(`Giá, tồn kho, thị trường hoặc trạng thái quảng cáo không hợp lệ cho ${row[0]}.`);
  }
}
export function catalogRowsCsv(rows: string[][]) {
  return [headers.join(","), ...rows.map((row) => row.map(csvCell).join(","))].join("\r\n") + "\r\n";
}
const select = {
  id: true, sku: true, name: true, slug: true, kind: true, categoryId: true, gemstoneTypeId: true,
  sphereStoneTypeId: true, isPremiumGemstone: true, description: true, fullDescription: true, price: true, originalPrice: true, stock: true,
  category: { select: { name: true, pricingMode: true } }, gemstoneType: { select: { name: true } },
  images: { orderBy: [{ isPrimary: "desc" as const }, { sortOrder: "asc" as const }], take: 1, select: { url: true } },
  variants: { orderBy: { sortOrder: "asc" as const }, select: { id: true, sku: true, quality: true, beadSize: true, carat: true, gemstoneQuality: true, price: true, originalPrice: true, stock: true, imageUrls: true } },
} satisfies Prisma.ProductSelect;
const clean = (value: unknown) => sanitizeHtml(String(value || ""), { allowedTags: [], allowedAttributes: {} }).replace(/\s+/g, " ").trim();
type SavedCatalog = { selection: CatalogSelection; nonce: string };

@Injectable()
export class ChatgptCatalogService {
  constructor(private readonly prisma: PrismaService, private readonly catalog: CatalogReadService) {}

  private site() {
    const url = new URL(process.env.GEME_SITE_URL?.trim() || "https://geme.vn");
    if (url.protocol !== "https:" || url.username || url.password) throw new Error("GEME_SITE_URL phải là địa chỉ HTTPS công khai.");
    return url.origin;
  }
  private feedUrl(id: string, nonce: string) {
    const base = (process.env.CHATGPT_ADS_PUBLIC_API_BASE_URL?.trim() || (process.env.NODE_ENV === "production" ? `${this.site()}/api/v1` : "http://localhost:4000/api/v1")).replace(/\/+$/, "");
    const parsed = new URL(base);
    if (parsed.username || parsed.password || parsed.search || parsed.hash || (parsed.protocol !== "https:" && !(process.env.NODE_ENV !== "production" && parsed.hostname === "localhost"))) throw new ServiceUnavailableException("Địa chỉ nguồn ChatGPT Ads phải là HTTPS công khai.");
    return `${base}/chatgpt-ads/catalog/${catalogFeedId(id)}/${catalogSignature(id, nonce)}/catalog.csv`;
  }
  private encrypt(value: SavedCatalog) {
    const iv = randomBytes(12); const cipher = createCipheriv("aes-256-gcm", catalogKey(), iv);
    const data = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
    return [iv, cipher.getAuthTag(), data].map((part) => part.toString("base64url")).join(".");
  }
  private decrypt(value: string): SavedCatalog {
    const [iv, tag, data] = value.split(".");
    const cipher = createDecipheriv("aes-256-gcm", catalogKey(), Buffer.from(iv, "base64url"));
    cipher.setAuthTag(Buffer.from(tag, "base64url"));
    const decoded = JSON.parse(Buffer.concat([cipher.update(Buffer.from(data, "base64url")), cipher.final()]).toString("utf8"));
    return { selection: parseCatalogSelection(decoded.selection), nonce: String(decoded.nonce) };
  }
  private async saved(id: string) {
    const row = await this.prisma.adminIntegrationSecret.findUnique({ where: { provider_credentialKey: { provider, credentialKey: catalogFeedId(id) } } });
    return row ? this.decrypt(row.encryptedValue) : null;
  }
  async configuration(id: string) {
    const saved = await this.saved(id);
    return { selection: saved?.selection || emptyCatalogSelection(), url: saved ? this.feedUrl(id, saved.nonce) : null };
  }
  async save(id: string, input: unknown) {
    const selection = parseCatalogSelection(input);
    const syncRow = await this.prisma.adminIntegrationSecret.findUnique({ where: { provider_credentialKey: { provider: catalogSyncProvider, credentialKey: catalogFeedId(id) } } });
    const sync = syncRow ? openCatalogData<{ enabled: boolean; mode?: string; knownRows?: unknown[] }>(syncRow.encryptedValue) : null;
    const canClear = sync?.enabled === true && sync.mode === "availability" && Boolean(sync.knownRows?.length);
    if (!isFilteredCatalog(selection)) {
      if (!canClear || selection.mode !== "selected") throw new BadRequestException("Hãy chọn loại, danh mục hoặc sản phẩm cụ thể trước khi lưu.");
    }
    const preview = await this.export(selection);
    if (!preview.offers && !canClear) throw new BadRequestException("Chưa có sản phẩm đủ ảnh, mô tả và giá để gửi. Hãy kiểm tra lựa chọn.");
    const nonce = (await this.saved(id))?.nonce || randomBytes(32).toString("base64url");
    const url = this.feedUrl(id, nonce);
    const encryptedValue = this.encrypt({ selection, nonce });
    await this.prisma.adminIntegrationSecret.upsert({ where: { provider_credentialKey: { provider, credentialKey: catalogFeedId(id) } }, create: { provider, credentialKey: id, encryptedValue }, update: { encryptedValue } });
    return { selection, url };
  }
  async rotate(id: string) {
    const saved = await this.saved(id);
    if (!saved) throw new NotFoundException();
    const nonce = randomBytes(32).toString("base64url");
    await this.prisma.adminIntegrationSecret.update({ where: { provider_credentialKey: { provider, credentialKey: catalogFeedId(id) } }, data: { encryptedValue: this.encrypt({ selection: saved.selection, nonce }) } });
    return { url: this.feedUrl(id, nonce) };
  }
  async categories() {
    return this.prisma.category.findMany({ where: { status: "ACTIVE" }, select: { id: true, name: true, kind: true, parentId: true, level: true }, orderBy: [{ kind: "asc" }, { level: "asc" }, { sortOrder: "asc" }, { name: "asc" }] });
  }
  private async descendants(ids: string[]) {
    const all = await this.prisma.category.findMany({ select: { id: true, parentId: true } });
    const selected = new Set(ids); let changed = true;
    while (changed) { changed = false; for (const c of all) if (c.parentId && selected.has(c.parentId) && !selected.has(c.id)) { selected.add(c.id); changed = true; } }
    return [...selected];
  }
  private async where(selection: CatalogSelection) {
    const visibility = await this.catalog.storefrontProductVisibilityWhere();
    const cats = selection.categoryIds.length ? await this.descendants(selection.categoryIds) : [];
    const include = [
      ...(selection.kinds.length ? [{ kind: { in: selection.kinds } }] : []),
      ...(cats.length ? [{ categoryId: { in: cats } }, { gemstoneTypeId: { in: cats } }] : []),
      ...(selection.productIds.length ? [{ id: { in: selection.productIds } }] : []),
    ];
    return { AND: [visibility, { status: "ACTIVE" }, ...(selection.mode === "selected" ? [{ OR: include.length ? include : [{ id: { in: [] } }] }] : []), ...(selection.excludedProductIds.length ? [{ id: { notIn: selection.excludedProductIds } }] : [])] };
  }
  private async context() {
    const [promotions, setting] = await Promise.all([loadActiveStorePromotions(this.prisma), this.prisma.siteSetting.findUnique({ where: { key: "pos.offlineStockReserves" }, select: { value: true } })]);
    const reserves = (setting?.value as any)?.reserves || {};
    return { promotions, reserve: (sku: string) => Math.max(0, Math.floor(Number(reserves[sku]) || 0)) };
  }
  private imageUrl(value: unknown, site: string) {
    if (typeof value !== "string" || !value.trim()) return "";
    try { const url = new URL(value.trim(), site); return url.protocol === "https:" && !url.username && !url.password ? url.toString() : ""; }
    catch { return ""; }
  }
  private skipReason(product: any, promotions: CheckoutPromotion[]) {
    if (product.isPremiumGemstone || product.sphereStoneTypeId) return "unsupported";
    if (!clean(product.description || product.fullDescription)) return "description";
    if (![product.images[0]?.url, ...product.variants.flatMap((v: any) => v.imageUrls || [])].some((url) => this.imageUrl(url, this.site()))) return "image";
    if (!(product.variants.length ? product.variants : [null]).some((v: any) => calculateCheckoutPrice(product, v, getCheckoutPromotionValue(product, promotions)).saleUnitPrice > 0)) return "price";
    return "incomplete";
  }
  private rows(product: any, promotions: CheckoutPromotion[], reserve: (sku: string) => number) {
    if (product.isPremiumGemstone || product.sphereStoneTypeId) return [];
    const site = this.site(); const description = clean(product.description || product.fullDescription);
    const promotion = getCheckoutPromotionValue(product, promotions);
    const variants = product.variants.length ? product.variants : [null];
    return variants.flatMap((variant: any) => {
      const sku = variant ? variant.sku || `${product.sku}~${variant.id}` : product.sku;
      const imageUrl = this.imageUrl(variant?.imageUrls?.[0], site) || this.imageUrl(product.images[0]?.url, site);
      const price = calculateCheckoutPrice(product, variant, promotion).saleUnitPrice;
      if (!description || !imageUrl || !Number.isSafeInteger(price) || price <= 0) return [];
      const stock = Math.max(0, Number(variant?.stock ?? product.stock) - reserve(variant?.sku || product.sku));
      const label = variant ? [variant.quality, variant.beadSize, variant.carat ? `${variant.carat} ct` : "", variant.gemstoneQuality].filter(Boolean).join(" · ") : "";
      return [[sku, label ? `${product.name} – ${label}` : product.name, description, `${site}/san-pham/${encodeURIComponent(product.slug)}`, "GEME", imageUrl, `${price} VND`, stock > 0 ? "in_stock" : "out_of_stock", "GEME", site, `${site}/chinh-sach/doi-tra`, "VN", "VN", "false", "false", "true"]];
    });
  }
  async search(input: unknown) {
    const body = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
    const q = typeof body.q === "string" ? body.q.trim().slice(0, 100) : "";
    const ids = Array.isArray(body.ids) ? body.ids.filter((id): id is string => typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)).slice(0, 5000) : null;
    const kind = typeof body.kind === "string" && ["JEWELRY", "OTHER", "GEMSTONE"].includes(body.kind) ? body.kind : "";
    const categoryId = typeof body.categoryId === "string" && /^[0-9a-f-]{36}$/i.test(body.categoryId) ? body.categoryId : "";
    const page = Math.max(1, Math.min(10000, Math.floor(Number(body.page) || 1))); const limit = 30;
    const visibility = await this.catalog.storefrontProductVisibilityWhere();
    const cats = categoryId ? await this.descendants([categoryId]) : [];
    const where: any = { AND: [visibility, { status: "ACTIVE" }, ...(ids ? [{ id: { in: ids } }] : []), ...(kind ? [{ kind }] : []), ...(cats.length ? [{ OR: [{ categoryId: { in: cats } }, { gemstoneTypeId: { in: cats } }] }] : []), ...(q ? [{ OR: [{ name: { contains: q, mode: "insensitive" } }, { sku: { contains: q, mode: "insensitive" } }] }] : [])] };
    const [products, total, ctx] = await Promise.all([this.prisma.product.findMany({ where, select, orderBy: [{ name: "asc" }, { id: "asc" }], skip: (page - 1) * limit, take: limit }), this.prisma.product.count({ where }), this.context()]);
    return { total, page, products: products.map((p) => {
      const offers = this.rows(p, ctx.promotions, ctx.reserve);
      const prices = offers.map((row) => Number(String(row[6]).split(" ")[0]));
      return { id: p.id, sku: p.sku, name: p.name, kind: p.kind, category: p.category?.name || p.gemstoneType?.name || "", offers: offers.length, price: prices.length ? Math.min(...prices) : null };
    }) };
  }
  async export(selection: CatalogSelection) {
    const where = await this.where(selection); const ctx = await this.context();
    const lines = [headers.join(",")]; const exportRows: string[][] = []; const seen = new Set<string>(); const skippedReasons: Record<string, number> = {}; let cursor: string | undefined; let products = 0; let skipped = 0;
    for (;;) {
      const batch = await this.prisma.product.findMany({ where: { AND: [where, ...(cursor ? [{ id: { gt: cursor } }] : [])] } as any, select, orderBy: { id: "asc" }, take: 200 });
      if (!batch.length) break;
      for (const product of batch) {
        products++; const rows = this.rows(product, ctx.promotions, ctx.reserve);
        if (!rows.length) { skipped++; const reason = this.skipReason(product, ctx.promotions); skippedReasons[reason] = (skippedReasons[reason] || 0) + 1; }
        for (const row of rows) {
          const values = row.map(String);
          validateCatalogRow(values);
          if (seen.has(values[0])) throw new BadRequestException(`Trùng mã sản phẩm ${values[0]}. Hãy sửa mã trước khi đồng bộ.`);
          seen.add(values[0]); exportRows.push(values); lines.push(values.map(csvCell).join(","));
        }
      }
      cursor = batch[batch.length - 1].id;
    }
    return { csv: lines.join("\r\n") + "\r\n", rows: exportRows, products, offers: seen.size, skipped, skippedReasons };
  }
  async preview(input: unknown) {
    const { products, offers, skipped, skippedReasons } = await this.export(parseCatalogSelection(input));
    return { products, offers, skipped, skippedReasons };
  }
  async publicCsv(id: string, signature: string) {
    if (!/^[A-Za-z0-9._~-]{1,80}$/.test(id) || !/^[A-Za-z0-9_-]{43}$/.test(signature)) throw new NotFoundException();
    const saved = await this.saved(id);
    if (!saved || !validCatalogSignature(id, signature, saved.nonce)) throw new NotFoundException();
    const exported = await this.export(saved.selection);
    if (!exported.offers) throw new ServiceUnavailableException("Nguồn hiện không có sản phẩm đủ dữ liệu để gửi.");
    return exported.csv;
  }
}
