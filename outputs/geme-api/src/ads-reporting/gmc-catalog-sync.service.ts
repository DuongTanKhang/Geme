import { BadRequestException, HttpException, Injectable, ServiceUnavailableException } from "@nestjs/common";
import { createHash } from "node:crypto";
import type { AdminIdentity } from "../admin-auth/admin-auth.service.js";
import { CatalogAuditService, matchGmcOffers } from "./catalog-audit.service.js";
import { MerchantApiService } from "./merchant-api.service.js";

type RemoteOffer = Awaited<ReturnType<MerchantApiService["auditProducts"]>>[number];
type LocalOffer = Awaited<ReturnType<CatalogAuditService["localGmcOffers"]>>[number];
type PriceStock = NonNullable<ReturnType<typeof priceStockCandidate>>;
type Candidate = (PriceStock & { action: "update" }) | (PriceStock & { action: "insert"; title: string; description: string; imageLink: string; link: string });
const fingerprint = (item: Candidate) => createHash("sha256").update(JSON.stringify(item)).digest("hex");
export function priceStockCandidate(local: Pick<LocalOffer, "id" | "price" | "availability">, remote: RemoteOffer) {
  if (local.id !== remote.id || remote.archived || !remote.source || !remote.language || !remote.feedLabel ||
    !/^[a-z]{2}$/.test(remote.language) || !/^[A-Z0-9_-]{1,20}$/.test(remote.feedLabel) || !/^[A-Za-z0-9_.~-]{1,100}$/.test(local.id) || remote.salePrice) return null;
  const price = Number(local.price.replace(/ VND$/, ""));
  if (!Number.isSafeInteger(price) || price <= 0 || !["in_stock", "out_of_stock"].includes(local.availability)) return null;
  const p = remote.price as { amountMicros?: string; currencyCode?: string } | undefined;
  if (p?.currencyCode !== "VND" || !p.amountMicros || !/^\d+$/.test(p.amountMicros)) return null;
  const inStock = local.availability === "in_stock";
  const samePrice = BigInt(p.amountMicros) === BigInt(price) * 1000000n;
  if (samePrice && String(remote.availability).toLowerCase() === local.availability) return null;
  return { id: local.id, language: remote.language, feedLabel: remote.feedLabel, source: remote.source, price, inStock };
}

export function gmcProductIssues(local: LocalOffer): string[] {
  const issues: string[] = [];
  const price = Number(local.price.replace(/ VND$/, ""));
  if (!/^[A-Za-z0-9_.~-]{1,100}$/.test(local.id)) issues.push("SKU chứa ký tự chưa hỗ trợ hoặc dài quá 100 ký tự.");
  if (!Number.isSafeInteger(price) || price <= 0) issues.push("Cần giá bán nguyên dương bằng VND.");
  if (!["in_stock", "out_of_stock"].includes(local.availability)) issues.push("Trạng thái tồn kho chưa hợp lệ.");
  if (!local.title?.trim()) issues.push("Thiếu tên sản phẩm.");
  if (!local.description?.trim()) issues.push("Thiếu mô tả sản phẩm.");
  if (!/^https:\/\//i.test(local.imageLink)) issues.push("Thiếu ảnh sản phẩm có đường dẫn HTTPS.");
  if (!/^https:\/\//i.test(local.link)) issues.push("Thiếu đường dẫn sản phẩm HTTPS.");
  return issues;
}

export function newProductCandidate(local: LocalOffer, source: string): Candidate | null {
  const price = Number(local.price.replace(/ VND$/, ""));
  if (gmcProductIssues(local).length) return null;
  return { action: "insert", id: local.id, language: "vi", feedLabel: "VN", source, price, inStock: local.availability === "in_stock",
    title: local.title.slice(0, 150), description: local.description.slice(0, 5000), imageLink: local.imageLink, link: local.link };
}

@Injectable()
export class GmcCatalogSyncService {
  constructor(private readonly audit: CatalogAuditService, private readonly merchant: MerchantApiService) {}
  async plan() {
    const [local, remote] = await Promise.all([this.audit.localGmcOffers(), this.merchant.auditProducts()]);
    const matched = matchGmcOffers(local, remote);
    const localCounts = new Map<string, number>(), remoteCounts = new Map<string, number>();
    for (const item of local) localCounts.set(item.id, (localCounts.get(item.id) || 0) + 1);
    for (const item of remote) remoteCounts.set(item.id, (remoteCounts.get(item.id) || 0) + 1);
    const byId = new Map(remote.map(item => [item.id, item]));
    const possible = local.flatMap(item => {
      const other = byId.get(item.id);
      if (!other || localCounts.get(item.id) !== 1 || remoteCounts.get(item.id) !== 1) return [];
      const candidate = priceStockCandidate(item, other);
      return candidate ? [candidate] : [];
    });
    const sources = [...new Set(possible.map(item => item.source))];
    const apiSources = new Set<string>();
    const sourceId = process.env.GMC_CATALOG_DATA_SOURCE_ID?.trim();
    const merchantId = this.merchant.status().merchantId;
    const configuredSource = sourceId && /^\d+$/.test(sourceId) && merchantId ? `accounts/${merchantId}/dataSources/${sourceId}` : null;
    // Fail closed if Google cannot verify a source.
    for (const source of sources.filter(s => s === configuredSource)) {
      try {
        const info = await this.merchant.catalogSource(source);
        if (info.input === "API" && info.primaryProductDataSource) apiSources.add(source);
      } catch { /* Unverified sources cannot be modified. */ }
    }
    const eligible: Candidate[] = possible.filter(item => apiSources.has(item.source)).map(item => ({ ...item, action: "update" }));
    const missing = [...localCounts.keys()].filter(id => !matched.matchedLocalIds.has(id)).length;
    let insertSource: string | null = null;
    if (configuredSource) {
      const name = configuredSource;
      try {
        const info = await this.merchant.catalogSource(name);
        const primary = info.primaryProductDataSource;
        if (info.input === "API" && primary && !primary.legacyLocal &&
          (!primary.contentLanguage || primary.contentLanguage === "vi") && (!primary.feedLabel || primary.feedLabel === "VN") &&
          (!Array.isArray(primary.countries) || !primary.countries.length || primary.countries.includes("VN"))) insertSource = name;
      } catch { /* Unverified destination cannot receive products. */ }
    }
    if (insertSource) for (const item of local) {
      // Existing products with a different Google offer ID must never be
      // inserted again under the GEME SKU.
      if (matched.possiblyExisting.has(item.id) || byId.has(item.id) || localCounts.get(item.id) !== 1) continue;
      const candidate = newProductCandidate(item, insertSource);
      if (candidate) eligible.push(candidate);
    }
    const missingDetails = [...new Map(local.map(item => [item.id, item])).values()]
      .filter(item => !matched.matchedLocalIds.has(item.id))
      .map(item => {
        const reasons = gmcProductIssues(item);
        if (localCounts.get(item.id) !== 1) reasons.push("SKU bị trùng trong dữ liệu GEME.");
        if (matched.possiblyExisting.has(item.id) || byId.has(item.id)) reasons.push("Google có mã hoặc đường dẫn có khả năng trùng. Cần đối chiếu sản phẩm trước khi thêm.");
        if (!insertSource) reasons.push("Chưa xác minh được nguồn API nhận sản phẩm mới.");
        return { id: item.id, title: item.title, reasons, ready: reasons.length === 0 };
      });
    return { eligible, missingDetails, blocked: possible.length - possible.filter(item => apiSources.has(item.source)).length, missing, insertSourceConfigured: Boolean(insertSource),
      writesEnabled: this.merchant.status().mutationsEnabled, checkedAt: new Date().toISOString() };
  }
  async preview() {
    const plan = await this.plan();
    return { ...plan, eligible: plan.eligible.length, inserts: plan.eligible.filter(x => x.action === "insert").length,
      samples: plan.eligible.slice(0, 20).map(x => ({ id: x.id, action: x.action, price: x.price, inStock: x.inStock, fingerprint: fingerprint(x) })) };
  }
  async apply(body: Record<string, unknown>, actor: AdminIdentity) {
    if (!this.merchant.status().mutationsEnabled) throw new ServiceUnavailableException("Máy chủ chưa cho phép cập nhật GMC.");
    if (body.confirmed !== true || !Array.isArray(body.items) || !body.items.length || body.items.length > 20 ||
      body.items.some(item => !item || typeof item.id !== "string" || typeof item.fingerprint !== "string") ||
      new Set(body.items.map(item => item.id)).size !== body.items.length) throw new BadRequestException("Cần xác nhận và chọn tối đa 20 mã hợp lệ.");
    const plan = await this.plan();
    const candidates = new Map(plan.eligible.map(item => [item.id, item]));
    const results: Array<{ id: string; success: boolean; reason?: string }> = [];
    for (const { id, fingerprint: expected } of body.items as Array<{ id: string; fingerprint: string }>) {
      const item = candidates.get(id);
      if (!item || fingerprint(item) !== expected) { results.push({ id, success: false, reason: "Dữ liệu đã thay đổi. Hãy kiểm tra lại." }); continue; }
      try {
        if (item.action === "insert") await this.merchant.insertCatalogProduct(item, actor);
        else await this.merchant.updateCatalogPriceStock(item, actor);
        results.push({ id, success: true });
      }
      catch (error) {
        const response = error instanceof HttpException ? error.getResponse() : null;
        const message = typeof response === "string" ? response : response && typeof response === "object" && "message" in response && typeof response.message === "string" ? response.message : "";
        results.push({ id, success: false, reason: message.slice(0, 300) || "Không gửi được đến Google." });
      }
    }
    return { results };
  }
}
