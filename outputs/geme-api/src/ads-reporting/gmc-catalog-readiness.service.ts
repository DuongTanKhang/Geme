import { Injectable } from "@nestjs/common";
import { Pos365Service, type PosCatalogProgress } from "../pos365/pos365.service.js";
import { CatalogAuditService } from "./catalog-audit.service.js";
import { MerchantApiService } from "./merchant-api.service.js";

export function gmcPosPriceSuggestions(skus: string[], rows: Array<{ sku: string; price: number | null }>) {
  const grouped = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = row.sku.trim().toUpperCase();
    grouped.set(key, [...(grouped.get(key) || []), row]);
  }
  return skus.map(sku => {
    const matches = grouped.get(sku.trim().toUpperCase()) || [];
    const price = matches.length === 1 ? matches[0].price : null;
    return { sku, price: typeof price === "number" && Number.isSafeInteger(price) && price > 0 ? price : null,
      status: matches.length > 1 ? "duplicate" : matches.length === 0 ? "not_found" : price && Number.isSafeInteger(price) && price > 0 ? "found" : "no_price" };
  });
}

@Injectable()
export class GmcCatalogReadinessService {
  constructor(private readonly audit: CatalogAuditService, private readonly merchant: MerchantApiService, private readonly pos: Pos365Service) {}
  async posPrices(onProgress?: (progress: PosCatalogProgress) => void) {
    const local = await this.audit.localGmcOffers();
    const missing = [...new Set(local.filter(x => !(Number(x.price.replace(/ VND$/, "")) > 0)).map(x => x.id))];
    if (!missing.length) return { total: 0, results: [], checkedAt: new Date().toISOString() };
    const rows = await this.pos.lookupProductSkusSnapshot(missing, onProgress);
    return { total: missing.length, results: gmcPosPriceSuggestions(missing, rows), checkedAt: new Date().toISOString() };
  }
  async issues() {
    const products = await this.merchant.auditProducts();
    const source = process.env.GMC_CATALOG_DATA_SOURCE_ID?.trim();
    if (!source) return { total: 0, items: [], configured: false };
    // Archived products have no serving status and should not be reported as
    // awaiting review or requiring attention in the active catalog.
    const owned = products.filter(x => x.archived !== true && x.source?.endsWith("/" + source));
    const items = owned.flatMap(x => {
      const destinations = Array.isArray(x.status?.destinationStatuses) ? x.status.destinationStatuses : [];
      const issues = Array.isArray(x.status?.itemLevelIssues) ? x.status.itemLevelIssues : [];
      const disapproved = destinations.filter((d: any) => d.disapprovedCountries?.length).map((d: any) => String(d.reportingContext || ""));
      const pending = destinations.filter((d: any) => d.pendingCountries?.length).map((d: any) => String(d.reportingContext || ""));
      if (destinations.length && !disapproved.length && !pending.length && !issues.length) return [];
      return [{ sku: x.id, title: x.title || x.id, noStatus: !destinations.length, disapproved, pending,
        issues: issues.map((i: any) => ({ code: String(i.code || ""), description: String(i.description || "").slice(0, 500),
          attribute: String(i.attribute || "").slice(0, 100) })) }];
    });
    items.sort((a, b) => Number(Boolean(b.disapproved.length)) - Number(Boolean(a.disapproved.length)) ||
      Number(Boolean(b.issues.length)) - Number(Boolean(a.issues.length)) || Number(a.noStatus) - Number(b.noStatus));
    return { total: items.length, items: items.slice(0, 100), configured: true, checkedAt: new Date().toISOString() };
  }
}
