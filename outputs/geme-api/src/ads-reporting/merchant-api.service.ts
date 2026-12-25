import { BadGatewayException, BadRequestException, ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Redis } from 'ioredis';
import { redisConnectionOptions } from '../queue/redis-connection.js';
import type { AdminIdentity } from '../admin-auth/admin-auth.service.js';
import { AdminPermissionService } from '../admin-auth/admin-permissions.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { productTextChanges, returnPolicyBody, shippingSettingsBody } from './merchant-settings.js';
import { filterMerchantProducts, normalizeMerchantProductFilter } from './merchant-product-filter.js';
import { GoogleConnectionVerifier } from './google-connection-health.js';

type Parameter = { type?: string; location?: string; required?: boolean; pattern?: string; repeated?: boolean; description?: string; enum?: string[] };
type Property = { type?: string; description?: string; $ref?: string; enum?: string[]; readOnly?: boolean };
type Document = { version: string; revision?: string; resources?: Record<string, Node>; schemas?: Record<string, { properties?: Record<string, Property> }> };
type Node = { resources?: Record<string, Node>; methods?: Record<string, { description?: string; path: string; httpMethod: string; parameters?: Record<string, Parameter>; request?: { $ref?: string }; response?: { $ref?: string } }> };
export type MerchantMethod = { id: string; version: string; service: string; operation: string; description: string; httpMethod: string; path: string; parameters: Record<string, Parameter>; requestSchema: string; responseSchema: string; template: Record<string, unknown>; fields: Record<string, Property>; mutating: boolean; sensitive: boolean; validateOnly: boolean };
const ROOT = 'https://merchantapi.googleapis.com/';
const object = (value: unknown): Record<string, any> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : {};
const enabled = (key: string) => process.env[key]?.trim().toLowerCase() === 'true';
// Includes published alpha APIs as well as stable APIs. Discovery directory supplies new stable modules.
const PUBLISHED_MODULES = ['accounts_v1','accounts_v1alpha','conversions_v1','datasources_v1','inventories_v1','issueresolution_v1','lfp_v1','loyaltycustomers_v1','loyaltycustomers_v1alpha','notifications_v1','ordertracking_v1','products_v1','productstudio_v1alpha','promotions_v1','quota_v1','reports_v1','reports_v1alpha','reviews_v1','reviews_v1alpha','youtube_v1alpha','youtubeshoppingcheckout_v1alpha'];

@Injectable()
export class MerchantApiService {
  private readonly overviewHistory = process.env.REDIS_URL?.trim()
    ? new Redis({ ...redisConnectionOptions(), lazyConnect: true, connectTimeout: 3000, commandTimeout: 3000 }) : null;
  private dashboardCache = new Map<string, { expires: number; value: Awaited<ReturnType<MerchantApiService['loadDashboard']>> }>();
  private dashboardLoads = new Map<string, ReturnType<MerchantApiService['loadDashboard']>>();
  private overviewCache = new Map<number, { expires: number; value: Awaited<ReturnType<MerchantApiService['loadOverview']>> }>();
  private overviewLoads = new Map<number, ReturnType<MerchantApiService['loadOverview']>>();
  private cached: { expires: number; methods: MerchantMethod[]; modules: Array<{ version: string; count: number; available: boolean; revision?: string }> } | null = null;
  private pending: Promise<NonNullable<MerchantApiService['cached']>> | null = null;
  private tokenCache: { token: string; expires: number } | null = null;
  private tokenLoad: Promise<string> | null = null;
  private readonly connectionVerifier = new GoogleConnectionVerifier();
  private productStatusCache: { expires: number; values: Map<string, string> } | null = null;
  private productStatusLoad: Promise<Map<string, string>> | null = null;
  private productListCache: { expires: number; products: Record<string, any>[] } | null = null;
  private productListLoad: Promise<Record<string, any>[]> | null = null;
  constructor(private readonly prisma: PrismaService, private readonly permissions: AdminPermissionService) {}
  onModuleDestroy() { this.overviewHistory?.disconnect(); }

  status() {
    const missing = ['GOOGLE_OAUTH_CLIENT_ID','GOOGLE_OAUTH_CLIENT_SECRET','GMC_REFRESH_TOKEN','GMC_MERCHANT_ID'].filter(key => !process.env[key]?.trim());
    if (process.env.GMC_MERCHANT_ID && !/^\d+$/.test(process.env.GMC_MERCHANT_ID.trim())) missing.push('GMC_MERCHANT_ID (chỉ gồm chữ số)');
    return { configured: !missing.length, merchantId: process.env.GMC_MERCHANT_ID?.trim() || null, missing, mutationsEnabled: enabled('GMC_MUTATIONS_ENABLED'), sensitiveOperationsEnabled: enabled('GMC_SENSITIVE_OPERATIONS_ENABLED') };
  }

  async connectionStatus() {
    const status = this.status();
    const connection = await this.connectionVerifier.verify(status.configured, async () => {
      const token = await this.accessToken();
      await this.json(`https://merchantapi.googleapis.com/accounts/v1/accounts/${this.merchantId()}`, {
        headers: { authorization: `Bearer ${token}` },
      });
    });
    return { ...status, connected: connection.state === 'connected', connection };
  }

  async dashboard(input: { days: number; comparison: string; method: string; statusDays: number }) {
    if (![7, 28].includes(input.days) || ![7, 28].includes(input.statusDays) ||
      !['period', 'year'].includes(input.comparison) || !['all', 'free', 'ads'].includes(input.method)) {
      throw new BadRequestException('Bộ lọc tổng quan GMC không hợp lệ.');
    }
    const key = [input.days, input.comparison, input.method, input.statusDays].join(':');
    const cached = this.dashboardCache.get(key);
    if (cached && cached.expires > Date.now()) return cached.value;
    const pending = this.dashboardLoads.get(key);
    if (pending) return pending;
    const load = this.loadDashboard(input);
    this.dashboardLoads.set(key, load);
    try {
      const value = await load;
      this.dashboardCache.set(key, { value, expires: Date.now() + (value.errors.length ? 60_000 : 300_000) });
      return value;
    } finally { this.dashboardLoads.delete(key); }
  }

  private async loadDashboard(input: { days: number; comparison: string; method: string; statusDays: number }) {
    const account = this.merchantId(), token = await this.accessToken();
    const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
    const shift = (date: string, days: number) => new Date(Date.parse(date) + days * 86400_000).toISOString().slice(0, 10);
    const yearBack = (date: string) => {
      const d = new Date(date + 'T00:00:00Z'), month = d.getUTCMonth();
      d.setUTCFullYear(d.getUTCFullYear() - 1);
      if (d.getUTCMonth() !== month) d.setUTCDate(0);
      return d.toISOString().slice(0, 10);
    };
    const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    const to = shift(today, -1), from = shift(to, 1 - input.days);
    const previousFrom = input.comparison === 'year' ? yearBack(from) : shift(from, -input.days);
    const previousTo = input.comparison === 'year' ? yearBack(to) : shift(from, -1);
    const errors: string[] = [], warnings: string[] = [];
    const count = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : 0; };
    const fetchPages = async (query: string, field: string) => {
      const rows: any[] = [], seen = new Set<string>();
      let cursor = '';
      do {
        const page = await this.json('https://merchantapi.googleapis.com/reports/v1/accounts/' + account + '/reports:search', {
          method: 'POST', headers, body: JSON.stringify({ query, pageSize: 1000, ...(cursor ? { pageToken: cursor } : {}) }),
        });
        if (page.results != null && !Array.isArray(page.results)) throw new BadGatewayException('Báo cáo GMC không hợp lệ.');
        rows.push(...(page.results || []).map((r: any) => r[field]).filter(Boolean));
        cursor = typeof page.nextPageToken === 'string' ? page.nextPageToken : '';
        if (cursor && (seen.has(cursor) || seen.size >= 100)) throw new BadGatewayException('Chưa tải đủ báo cáo GMC.');
        if (cursor) seen.add(cursor);
      } while (cursor);
      return rows;
    };
    const failed = (label: string, e: unknown) => {
      const response = e instanceof BadGatewayException ? e.getResponse() : null;
      const message = response && typeof response === 'object' && 'providerMessage' in response
        ? String(response.providerMessage).slice(0, 400) : e instanceof Error ? e.message : 'Không tải được dữ liệu.';
      errors.push(label + ': ' + message);
      return null;
    };
    const performance = async (start: string, end: string) => {
      const filter = input.method === 'all' ? '' : " AND marketing_method = '" + (input.method === 'free' ? 'ORGANIC' : 'ADS') + "'";
      const rows = await fetchPages("SELECT date, marketing_method, clicks, impressions FROM product_performance_view WHERE date BETWEEN '" + start + "' AND '" + end + "'" + filter, 'productPerformanceView');
      const daily = new Map<string, { date: string; clicks: number; impressions: number; methods?: Record<string, number> }>();
      for (const r of rows) {
        const d = r.date;
        if (!d?.year || !d?.month || !d?.day) continue;
        const date = String(d.year).padStart(4, '0') + '-' + String(d.month).padStart(2, '0') + '-' + String(d.day).padStart(2, '0');
        const old = daily.get(date) || { date, clicks: 0, impressions: 0 };
        old.clicks += count(r.clicks); old.impressions += count(r.impressions);
        const methods = old.methods || (old.methods = {});
        const method = String(r.marketingMethod || 'UNKNOWN');
        methods[method] = (methods[method] || 0) + count(r.clicks);
        daily.set(date, old);
      }
      return daily;
    };
    const status = async () => {
      const context = input.method === 'free' ? 'FREE_LISTINGS' : input.method === 'ads' ? 'SHOPPING_ADS' : '';
      const filter = context ? " WHERE reporting_context = '" + context + "'" : '';
      const rows = await fetchPages('SELECT id, aggregated_reporting_context_status FROM product_view' + filter, 'productView');
      const unique = new Map<string, string>();
      for (const row of rows) if (typeof row.id === 'string') unique.set(row.id, String(row.aggregatedReportingContextStatus || ''));
      const result = { total: unique.size, approved: 0, limited: 0, rejected: 0, pending: 0, unknown: 0 };
      for (const s of unique.values()) {
        if (s === 'ELIGIBLE') result.approved++;
        else if (s === 'ELIGIBLE_LIMITED') result.limited++;
        else if (s === 'NOT_ELIGIBLE_OR_DISAPPROVED') result.rejected++;
        else if (s === 'PENDING') result.pending++;
        else result.unknown++;
      }
      let previous: typeof result | null = null;
      if (this.overviewHistory) {
        const prefix = 'geme:gmc:overview:' + account + ':' + input.method + ':';
        try {
          await this.overviewHistory.set(prefix + today, JSON.stringify(result), 'EX', 400 * 86400);
          const raw = await this.overviewHistory.get(prefix + shift(today, -input.statusDays));
          if (raw) previous = JSON.parse(raw);
        } catch { /* Current status remains available if history storage is down. */ }
      }
      return { current: result, previous };
    };
    // Google exposes non-product page clicks separately. Keep them distinct from
    // product clicks and never apply product marketing-method filters to them.
    const storePerformance = async () => {
      const rows = await fetchPages("SELECT date, clicks, impressions FROM non_product_performance_view WHERE date BETWEEN '" + from + "' AND '" + to + "'", 'nonProductPerformanceView');
      if (!rows.length) return null;
      const daily = new Map<string, { date: string; clicks: number; impressions: number }>();
      for (const row of rows) {
        const d = row.date;
        if (!d?.year || !d?.month || !d?.day) continue;
        const date = String(d.year).padStart(4, '0') + '-' + String(d.month).padStart(2, '0') + '-' + String(d.day).padStart(2, '0');
        const old = daily.get(date) || { date, clicks: 0, impressions: 0 };
        old.clicks += count(row.clicks); old.impressions += count(row.impressions); daily.set(date, old);
      }
      if (!daily.size) return null;
      const series = Array.from({ length: input.days }, (_, i) => {
        const date = shift(from, i);
        return daily.get(date) || { date, clicks: 0, impressions: 0 };
      });
      return { series, totals: series.reduce((sum, row) => ({ clicks: sum.clicks + row.clicks, impressions: sum.impressions + row.impressions }), { clicks: 0, impressions: 0 }) };
    };
    const [currentRaw, comparisonRaw, products, store] = await Promise.all([
      performance(shift(from, -6), to).catch(e => failed('Hiệu suất', e)),
      performance(shift(previousFrom, -6), previousTo).catch(e => failed('Kỳ so sánh', e)),
      status().catch(e => failed('Trạng thái sản phẩm', e)),
      input.method === 'all' ? storePerformance().catch(e => failed('Hiệu suất trang cửa hàng', e)) : Promise.resolve(null),
    ]);
    const current = currentRaw?.size ? currentRaw : null;
    const comparison = comparisonRaw?.size ? comparisonRaw : null;
    // Some accounts return aggregate metrics without daily segments. Query the
    // exact selected period before declaring the product report unavailable.
    const aggregate = async (start: string, end: string) => {
      const filter = input.method === 'all' ? '' : " AND marketing_method = '" + (input.method === 'free' ? 'ORGANIC' : 'ADS') + "'";
      const rows = await fetchPages("SELECT clicks, impressions FROM product_performance_view WHERE date BETWEEN '" + start + "' AND '" + end + "'" + filter, 'productPerformanceView');
      if (!rows.length) return null;
      return rows.reduce((sum, row) => ({ clicks: sum.clicks + count(row.clicks), impressions: sum.impressions + count(row.impressions) }), { clicks: 0, impressions: 0 });
    };
    const [currentAggregate, previousAggregate] = await Promise.all([
      !current && currentRaw ? aggregate(from, to).catch(e => failed('Tổng lượt nhấp sản phẩm', e)) : Promise.resolve(null),
      !comparison && comparisonRaw ? aggregate(previousFrom, previousTo).catch(e => failed('Tổng kỳ so sánh', e)) : Promise.resolve(null),
    ]);
    if (currentRaw && !current && !currentAggregate) warnings.push('Google chưa trả số liệu lượt nhấp sản phẩm cho kỳ hiện tại. Chưa thể kết luận là 0 lượt nhấp.');
    if (comparisonRaw && !comparison && !previousAggregate) warnings.push('Google chưa trả số liệu lượt nhấp sản phẩm cho kỳ so sánh.');
    const makeSeries = (map: Map<string, { date: string; clicks: number; impressions: number; methods?: Record<string, number> }>, start: string, end: string) =>
      Array.from({ length: Math.round((Date.parse(end) - Date.parse(start)) / 86400_000) + 1 }, (_, i) => {
      const date = shift(start, i), row = map.get(date) || { date, clicks: 0, impressions: 0 };
      let sum = 0;
      for (let j = 0; j < 7; j++) sum += map.get(shift(date, -j))?.clicks || 0;
      return { ...row, clickAverage: sum / 7 };
    });
    const series = current ? makeSeries(current, from, to) : null;
    const previousSeries = comparison ? makeSeries(comparison, previousFrom, previousTo) : null;
    const totals = (map: Map<string, { clicks: number; impressions: number }>, a: string, b: string) =>
      [...map.entries()].filter(([date]) => date >= a && date <= b).reduce((sum, [, row]) =>
        ({ clicks: sum.clicks + row.clicks, impressions: sum.impressions + row.impressions }), { clicks: 0, impressions: 0 });
    return { from, to, previousFrom, previousTo, series, previousSeries, totals: current ? totals(current, from, to) : currentAggregate,
      comparison: comparison ? totals(comparison, previousFrom, previousTo) : previousAggregate, products, store, errors, warnings, checkedAt: new Date().toISOString() };
  }

  async overview(days: number) {
    if (![7, 30, 90].includes(days)) throw new BadRequestException('Khoảng thời gian phải là 7, 30 hoặc 90 ngày.');
    const cached = this.overviewCache.get(days);
    if (cached && cached.expires > Date.now()) return cached.value;
    const pending = this.overviewLoads.get(days);
    if (pending) return pending;
    const load = this.loadOverview(days);
    this.overviewLoads.set(days, load);
    try {
      const value = await load;
      this.overviewCache.set(days, { expires: Date.now() + (value.errors.length ? 60_000 : 300_000), value });
      return value;
    } finally { this.overviewLoads.delete(days); }
  }

  private async loadOverview(days: number) {
    const account = this.merchantId();
    const token = await this.accessToken();
    const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
    const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    const from = new Date(Date.parse(today) - (days - 1) * 86400_000).toISOString().slice(0, 10);
    const errors: string[] = [];
    const pages = async (fetchPage: (cursor: string) => Promise<any>, field: string) => {
      const rows: any[] = [], seen = new Set<string>();
      let cursor = '';
      do {
        const page = await fetchPage(cursor);
        if (page[field] != null && !Array.isArray(page[field])) throw new BadGatewayException('Dữ liệu GMC không hợp lệ.');
        rows.push(...(page[field] || []));
        cursor = typeof page.nextPageToken === 'string' ? page.nextPageToken : '';
        if (cursor && (seen.has(cursor) || seen.size >= 100)) throw new BadGatewayException('Chưa tải đủ báo cáo GMC.');
        if (cursor) seen.add(cursor);
      } while (cursor);
      return rows;
    };
    const safeError = (label: string, e: unknown) => {
      const response = e instanceof BadGatewayException ? e.getResponse() : null;
      const detail = response && typeof response === 'object' && 'providerMessage' in response
        ? String(response.providerMessage).slice(0, 400) : e instanceof Error ? e.message : '';
      errors.push(label + ': ' + (detail || 'Không tải được dữ liệu từ Google.'));
    };
    const [statuses, performance] = await Promise.all([
      pages(cursor => {
        const query = new URLSearchParams({ pageSize: '250', ...(cursor ? { pageToken: cursor } : {}) });
        return this.json('https://merchantapi.googleapis.com/issueresolution/v1/accounts/' + account + '/aggregateProductStatuses?' + query, { headers });
      }, 'aggregateProductStatuses').catch(e => { safeError('Trạng thái sản phẩm', e); return null; }),
      pages(cursor => this.json('https://merchantapi.googleapis.com/reports/v1/accounts/' + account + '/reports:search', {
        method: 'POST', headers, body: JSON.stringify({ query: "SELECT date, clicks, impressions FROM product_performance_view WHERE date BETWEEN '" + from + "' AND '" + today + "'", pageSize: 1000, ...(cursor ? { pageToken: cursor } : {}) }),
      }), 'results').catch(e => { safeError('Hiệu suất', e); return null; }),
    ]);
    const count = (value: unknown) => { const n = Number(value); return Number.isFinite(n) && n >= 0 ? n : 0; };
    const groups = statuses?.map(row => ({
      context: String(row.reportingContext || ''), country: String(row.country || ''),
      active: count(row.stats?.activeCount), pending: count(row.stats?.pendingCount),
      disapproved: count(row.stats?.disapprovedCount), expiring: count(row.stats?.expiringCount),
      issues: (Array.isArray(row.itemLevelIssues) ? row.itemLevelIssues : []).map((i: any) => ({
        code: String(i.code || ''), description: String(i.description || ''), count: count(i.productCount),
      })),
    })) ?? null;
    const daily = new Map<string, { date: string; clicks: number; impressions: number }>();
    if (performance) for (const row of performance) {
      const p = row.productPerformanceView || {}, d = p.date;
      if (!d?.year || !d?.month || !d?.day) continue;
      const date = String(d.year).padStart(4, '0') + '-' + String(d.month).padStart(2, '0') + '-' + String(d.day).padStart(2, '0');
      const old = daily.get(date) || { date, clicks: 0, impressions: 0 };
      old.clicks += count(p.clicks); old.impressions += count(p.impressions); daily.set(date, old);
    }
    // Google omits dates with no activity. Fill them only after a successful
    // report, so a failed request never appears as zero activity.
    const series = performance ? Array.from({ length: days }, (_, i) => {
      const date = new Date(Date.parse(from) + i * 86400_000).toISOString().slice(0, 10);
      return daily.get(date) || { date, clicks: 0, impressions: 0 };
    }) : null;
    return { from, to: today, groups, series, errors, checkedAt: new Date().toISOString() };
  }

  async auditProducts() {
    const token = await this.accessToken();
    const products: Array<{ id: string; price?: unknown; availability?: unknown; source?: string; language?: string; feedLabel?: string; salePrice?: unknown; archived?: boolean; link?: string; title?: string; excludedDestinations?: string[]; status?: Record<string, any> }> = [];
    const cursors = new Set<string>();
    let pageToken = "";
    do {
      const query = new URLSearchParams({ pageSize: "1000", ...(pageToken ? { pageToken } : {}) });
      const page = await this.json(`https://merchantapi.googleapis.com/products/v1/accounts/${this.merchantId()}/products?${query}`, {
        headers: { authorization: `Bearer ${token}` },
      });
      if (!Array.isArray(page.products) && page.products !== undefined) throw new BadGatewayException("Dữ liệu sản phẩm GMC không hợp lệ.");
      for (const product of page.products || []) {
        if (typeof product.offerId === "string") products.push({ id: product.offerId, price: product.productAttributes?.price, availability: product.productAttributes?.availability,
          source: product.dataSource, language: product.contentLanguage, feedLabel: product.feedLabel, salePrice: product.productAttributes?.salePrice, archived: product.archived, link: product.productAttributes?.link,
          title: product.productAttributes?.title, excludedDestinations: product.productAttributes?.excludedDestinations, status: product.productStatus });
      }
      pageToken = typeof page.nextPageToken === "string" ? page.nextPageToken : "";
      if (pageToken && (cursors.has(pageToken) || cursors.size >= 100)) throw new BadGatewayException("Chưa đọc hết sản phẩm GMC.");
      if (pageToken) cursors.add(pageToken);
    } while (pageToken);
    return products;
  }

  async catalogSource(name: string) {
    if (!new RegExp('^accounts/' + this.merchantId() + '/dataSources/\\d+$').test(name)) throw new BadRequestException('Nguồn GMC không hợp lệ.');
    const token = await this.accessToken();
    return this.json('https://merchantapi.googleapis.com/datasources/v1/' + name, { headers: { authorization: 'Bearer ' + token } });
  }

  async setOwnedExcludedDestinations(id: string, source: string, destinations: string[]) {
    const account = this.merchantId();
    const sourceId = process.env.GMC_CATALOG_DATA_SOURCE_ID?.trim();
    if (!enabled('GMC_CATEGORY_VISIBILITY_SYNC_ENABLED') || !/^\d+$/.test(sourceId || '') ||
      source !== `accounts/${account}/dataSources/${sourceId}` || !/^[A-Za-z0-9_.~-]{1,100}$/.test(id) ||
      destinations.some(d => !['SHOPPING_ADS', 'FREE_LISTINGS', 'DISPLAY_ADS', 'LOCAL_INVENTORY_ADS', 'FREE_LOCAL_LISTINGS', 'YOUTUBE_SHOPPING', 'YOUTUBE_SHOPPING_CHECKOUT', 'YOUTUBE_AFFILIATE', 'FREE_VEHICLE_LISTINGS', 'VEHICLE_ADS', 'CLOUD_RETAIL', 'LOCAL_CLOUD_RETAIL'].includes(d))) {
      throw new ForbiddenException('Nguồn hoặc quyền đồng bộ hiển thị GMC không hợp lệ.');
    }
    const info = await this.catalogSource(source);
    if (info.input !== 'API' || !info.primaryProductDataSource) throw new ForbiddenException('Nguồn GMC chưa được xác minh.');
    const token = await this.accessToken();
    const segment = Buffer.from(['vi', 'VN', id].join('~')).toString('base64url');
    return this.json(`https://merchantapi.googleapis.com/products/v1/accounts/${account}/productInputs/${segment}?` +
      new URLSearchParams({ dataSource: source, updateMask: 'productAttributes.excludedDestinations' }), {
      method: 'PATCH', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ productAttributes: { excludedDestinations: destinations } }),
    });
  }

  // Narrowly scoped service operation for the opt-in catalog worker. The general
  // Merchant API write permission remains independent and disabled by default.
  async writeOwnedCatalogOffer(item: { action: "insert" | "update"; id: string; language: string; feedLabel: string; source: string; price: number; inStock: boolean; title?: string; description?: string; imageLink?: string; link?: string }) {
    const sourceId = process.env.GMC_CATALOG_DATA_SOURCE_ID?.trim();
    const account = this.merchantId();
    if (!enabled("GMC_CATALOG_AUTOSYNC_ENABLED") || !/^\d+$/.test(sourceId || "") ||
      item.source !== `accounts/${account}/dataSources/${sourceId}` || item.language !== "vi" || item.feedLabel !== "VN" ||
      !/^[A-Za-z0-9_.~-]{1,100}$/.test(item.id) || !Number.isSafeInteger(item.price) || item.price <= 0) {
      throw new ForbiddenException("Nguồn hoặc sản phẩm không hợp lệ cho tự đồng bộ GMC.");
    }
    const attributes = { price: { amountMicros: (BigInt(item.price) * 1000000n).toString(), currencyCode: "VND" },
      availability: item.inStock ? "IN_STOCK" : "OUT_OF_STOCK" };
    const token = await this.accessToken();
    const root = `https://merchantapi.googleapis.com/products/v1/accounts/${account}`;
    const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
    if (item.action === "insert") {
      if (!item.title || !item.description || !/^https:\/\//.test(item.imageLink || "") || !/^https:\/\//.test(item.link || "")) {
        throw new BadRequestException("Thiếu thông tin sản phẩm GMC.");
      }
      return this.json(root + "/productInputs:insert?" + new URLSearchParams({ dataSource: item.source }), {
        method: "POST", headers, body: JSON.stringify({ offerId: item.id, contentLanguage: "vi", feedLabel: "VN",
          productAttributes: { ...attributes, title: item.title, description: item.description, imageLink: item.imageLink,
            link: item.link, brand: "GEME", condition: "NEW" } }),
      });
    }
    const segment = Buffer.from(["vi", "VN", item.id].join("~")).toString("base64url");
    return this.json(root + "/productInputs/" + segment + "?" + new URLSearchParams({
      dataSource: item.source, updateMask: "productAttributes.price,productAttributes.availability",
    }), { method: "PATCH", headers, body: JSON.stringify({ productAttributes: attributes }) });
  }

  async updateCatalogPriceStock(input: { id: string; language: string; feedLabel: string; source: string; price: number; inStock: boolean }, actor: AdminIdentity) {
    const segment = Buffer.from([input.language, input.feedLabel, input.id].join('~')).toString('base64url');
    const methodId = 'products_v1.accounts.productInputs.patch';
    return this.execute({ methodId, pathParams: { name: 'accounts/' + this.merchantId() + '/productInputs/' + segment },
      queryParams: { dataSource: input.source, updateMask: 'productAttributes.price,productAttributes.availability' },
      body: { productAttributes: { price: { amountMicros: (BigInt(input.price) * 1000000n).toString(), currencyCode: 'VND' },
        availability: input.inStock ? 'IN_STOCK' : 'OUT_OF_STOCK' } }, confirmation: 'XÁC NHẬN ' + methodId }, actor);
  }

  async insertCatalogProduct(input: { id: string; language: string; feedLabel: string; source: string; price: number; inStock: boolean; title: string; description: string; imageLink: string; link: string }, actor: AdminIdentity) {
    const methodId = 'products_v1.accounts.productInputs.insert';
    return this.execute({ methodId, pathParams: { parent: 'accounts/' + this.merchantId() }, queryParams: { dataSource: input.source },
      body: { offerId: input.id, contentLanguage: input.language, feedLabel: input.feedLabel, productAttributes: {
        title: input.title, description: input.description, imageLink: input.imageLink, link: input.link, brand: 'GEME',
        condition: 'NEW', availability: input.inStock ? 'IN_STOCK' : 'OUT_OF_STOCK',
        price: { amountMicros: (BigInt(input.price) * 1000000n).toString(), currencyCode: 'VND' },
      } }, confirmation: 'XÁC NHẬN ' + methodId }, actor);
  }

  async catalog() {
    const result = await this.discovery();
    return { methods: result.methods, modules: result.modules, count: result.methods.length, complete: result.modules.every(module => module.available) };
  }

  async settingsChange(value: unknown, actor: AdminIdentity, submit = false) {
    const data = object(value);
    const account = 'accounts/' + this.merchantId();
    const methods = (await this.discovery()).methods;
    let methodId: string;
    let pathParams: Record<string, string>;
    let body: Record<string, unknown>;
    let queryParams: Record<string, string> = {};
    if (data.operation === 'shipping.update') {
      const read = methods.find(m => m.id === 'accounts_v1.accounts.shippingSettings.getShippingSettings' && !m.mutating);
      if (!read) throw new ServiceUnavailableException('Google chưa cung cấp API vận chuyển.');
      const current = await this.call(read, { pathParams: { name: account + '/shippingSettings' }, queryParams: {}, body: {} }, false);
      body = shippingSettingsBody(current, data.settings);
      methodId = 'accounts_v1.accounts.shippingSettings.insert';
      pathParams = { parent: account };
    } else if (data.operation === 'product.update') {
      const name = data.productName;
      const prefix = account + '/products/';
      if (typeof name !== 'string' || !name.startsWith(prefix) || !/^[A-Za-z0-9_~-]{1,1400}$/.test(name.slice(prefix.length))) throw new BadRequestException('Mã sản phẩm không hợp lệ.');
      const read = methods.find(m => m.id === 'products_v1.accounts.products.get' && !m.mutating);
      const sourceRead = methods.find(m => m.id === 'datasources_v1.accounts.dataSources.get' && !m.mutating);
      if (!read || !sourceRead) throw new ServiceUnavailableException('Google chưa cung cấp API sản phẩm.');
      const product = await this.call(read, { pathParams: { name }, queryParams: {}, body: {} }, false);
      const source = product.dataSource;
      if (typeof source !== 'string' || !source.startsWith(account + '/dataSources/') || !/^accounts\/\d+\/dataSources\/\d+$/.test(source)) throw new BadRequestException('Sản phẩm chưa có nguồn dữ liệu phù hợp.');
      const sourceInfo = await this.call(sourceRead, { pathParams: { name: source }, queryParams: {}, body: {} }, false);
      if (sourceInfo.input !== 'API') throw new BadRequestException('Sản phẩm được quản lý bằng nguồn không phải API. Hãy sửa tại nguồn dữ liệu hoặc website.');
      const changes = productTextChanges(product, data.changes, data.original);
      const segment = name.slice(prefix.length);
      const encoded = segment.includes('~') ? Buffer.from(segment, 'utf8').toString('base64url') : segment;
      methodId = 'products_v1.accounts.productInputs.patch';
      pathParams = { name: account + '/productInputs/' + encoded };
      body = { productAttributes: changes };
      queryParams = { dataSource: source, updateMask: Object.keys(changes).map(key => 'productAttributes.' + key).join(',') };
    } else if (data.operation === 'returns.create') {
      body = returnPolicyBody(data.settings);
      methodId = 'accounts_v1.accounts.onlineReturnPolicies.create';
      pathParams = { parent: account };
    } else if (data.operation === 'returns.delete') {
      if (typeof data.policyId !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(data.policyId)) throw new BadRequestException('Mã chính sách không hợp lệ.');
      methodId = 'accounts_v1.accounts.onlineReturnPolicies.delete';
      pathParams = { name: account + '/onlineReturnPolicies/' + data.policyId };
      body = {};
    } else throw new BadRequestException('Thao tác GMC không hợp lệ.');
    const input = { methodId, pathParams, body, queryParams, confirmation: submit && data.confirmed === true ? 'XÁC NHẬN ' + methodId : '' };
    return submit ? this.execute(input, actor) : this.preview(input, actor);
  }

  private async discovery() {
    if (this.cached && this.cached.expires > Date.now()) return this.cached;
    if (this.pending) return this.pending;
    this.pending = this.loadDiscovery();
    try { return await this.pending; } finally { this.pending = null; }
  }

  private async loadDiscovery() {
    const versions = new Set(PUBLISHED_MODULES);
    // The directory omits some alpha modules. Read the version links published by
    // the REST reference as well, so new documented alpha APIs are not omitted.
    try {
      const reference = await fetch('https://developers.google.com/merchant/api/reference/rest', { signal:AbortSignal.timeout(15000), redirect:'error' });
      if (reference.ok) for (const match of (await reference.text()).matchAll(/merchantapi\.googleapis\.com\/\$discovery\/rest\?version=([a-z]+_v\d+(?:alpha|beta)?)/g)) versions.add(match[1]);
    } catch { /* Use the public directory and published fallback manifest. */ }
    try {
      const directory = await this.json('https://discovery.googleapis.com/discovery/v1/apis?name=merchantapi', {});
      for (const item of directory.items || []) if (/^[a-z]+_v\d+(?:alpha|beta)?$/.test(item.version || '')) versions.add(item.version);
    } catch { /* Published modules remain available if Google's directory is temporarily unavailable. */ }
    const methods: MerchantMethod[] = [];
    const modules: Array<{ version: string; count: number; available: boolean; revision?: string }> = [];
    // Limit concurrency to avoid saturating the local connection when loading all schemas.
    const queue = [...versions];
    const worker = async () => {
      while (queue.length) {
        const version = queue.shift()!;
        try {
          const doc = await this.json(`${ROOT}$discovery/rest?version=${encodeURIComponent(version)}`, {}) as Document;
          const found: MerchantMethod[] = [];
          const visit = (node: Node, service: string) => {
            for (const [operation, raw] of Object.entries(node.methods || {})) {
              const fields = doc.schemas?.[raw.request?.$ref || '']?.properties || {};
              const template: Record<string, unknown> = {};
              for (const [key, field] of Object.entries(fields)) if (!field.readOnly && !/output only/i.test(field.description || '')) template[key] = field.type === 'array' ? [] : field.type === 'boolean' ? false : field.type === 'integer' || field.type === 'number' ? 0 : field.$ref || field.type === 'object' ? {} : '';
              const id = `${version}.${service}.${operation}`;
              const sensitive = /\.users\.|developerRegistration\.(?:register|unregister)|termsOfService|relationships|\.services\.(?:propose|approve|reject)|loyaltycustomers|ordertracking|reviews|conversions|notifications.*(?:create|patch|update)|gbpAccounts.*(?:link|create)|\.accounts\.(?:create|delete|claim)/i.test(id);
              found.push({ id, version, service, operation, description: raw.description || '', httpMethod: raw.httpMethod, path: raw.path, parameters: raw.parameters || {}, requestSchema: raw.request?.$ref || '', responseSchema: raw.response?.$ref || '', template, fields, mutating: raw.httpMethod !== 'GET' && !/^(search|list|get|render|generate|suggest|fetch|report)/i.test(operation), sensitive, validateOnly: Boolean(fields.validateOnly || raw.parameters?.validateOnly) });
            }
            for (const [key, child] of Object.entries(node.resources || {})) visit(child, service ? `${service}.${key}` : key);
          };
          visit(doc, '');
          methods.push(...found);
          modules.push({ version, count: found.length, available: true, revision: doc.revision });
        } catch { modules.push({ version, count: 0, available: false }); }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    methods.sort((a,b) => a.id.localeCompare(b.id)); modules.sort((a,b) => a.version.localeCompare(b.version));
    this.cached = { expires: Date.now() + (modules.some(m => !m.available) ? 15*60_000 : 6*3600_000), methods, modules };
    return this.cached;
  }

  async preview(value: unknown, actor: AdminIdentity) {
    const { method, input } = await this.prepare(value);
    if (method.sensitive) return { kind: 'local_preview', message: 'API này liên quan dữ liệu khách hàng, quyền tài khoản hoặc thỏa thuận. Hãy kiểm tra nội dung và xác nhận riêng trước khi gửi.', request: this.safePreview(method, input) };
    if (method.mutating && !method.validateOnly) return { kind: 'local_preview', message: 'Merchant API này không hỗ trợ kiểm tra từ xa mà không ghi dữ liệu. Chưa gửi yêu cầu tới Google.', request: this.safePreview(method, input) };
    if (method.id === 'products_v1.accounts.products.list') {
      let filter: ReturnType<typeof normalizeMerchantProductFilter>;
      try { filter = normalizeMerchantProductFilter(object(value).catalogFilter, input.queryParams || {}); }
      catch { throw new BadRequestException('Trang sản phẩm không hợp lệ.'); }
      const [products, statuses] = await Promise.all([
        this.allProductList(method, input), this.productReportingStatuses().catch(() => null),
      ]);
      // Reports provides the same aggregated eligibility used in Merchant Center.
      // A failed report must not turn an approved product into a pending one.
      const enriched = products.map((p: any) => {
        const id = typeof p.name === 'string' ? p.name.split('/products/')[1] : '';
        const decoded = typeof p.base64EncodedName === 'string' ? p.base64EncodedName.split('/products/')[1] : '';
        const reportId = decoded ? Buffer.from(decoded, 'base64url').toString('utf8') : '';
        return { ...p, gemeReportingStatus: statuses?.get(id) || statuses?.get(reportId) || null };
      });
      return { kind: 'read', result: filterMerchantProducts(enriched, filter) };
    }
    const result = await this.call(method, input, method.mutating);
    return { kind: method.mutating ? 'validated_preview' : 'read', result };
  }

  private async allProductList(method: MerchantMethod, input: Record<string, any>): Promise<Record<string, any>[]> {
    if (this.productListCache && this.productListCache.expires > Date.now()) return this.productListCache.products;
    if (this.productListLoad) return this.productListLoad;
    const load = (async () => {
      const products: Record<string, any>[] = [], seen = new Set<string>();
      let cursor = '';
      do {
        const page = await this.call(method, { ...input, queryParams: { pageSize: '1000', ...(cursor ? { pageToken: cursor } : {}) } }, false);
        if (page.products != null && !Array.isArray(page.products)) throw new BadGatewayException('Danh sách sản phẩm GMC không hợp lệ.');
        products.push(...(page.products || []));
        cursor = typeof page.nextPageToken === 'string' ? page.nextPageToken : '';
        if (cursor && (seen.has(cursor) || seen.size >= 1000)) throw new BadGatewayException('Chưa tải đủ sản phẩm GMC.');
        if (cursor) seen.add(cursor);
      } while (cursor);
      this.productListCache = { expires: Date.now() + 60_000, products };
      return products;
    })();
    this.productListLoad = load;
    try { return await load; } finally { this.productListLoad = null; }
  }

  private async productReportingStatuses(): Promise<Map<string, string>> {
    if (this.productStatusCache && this.productStatusCache.expires > Date.now()) return this.productStatusCache.values;
    if (this.productStatusLoad) return this.productStatusLoad;
    const load = (async () => {
      const token = await this.accessToken();
      const values = new Map<string, string>(), seen = new Set<string>();
      let cursor = '';
      do {
        const page = await this.json(`https://merchantapi.googleapis.com/reports/v1/accounts/${this.merchantId()}/reports:search`, {
          method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: JSON.stringify({ query: 'SELECT id, aggregated_reporting_context_status FROM product_view', pageSize: 1000, ...(cursor ? { pageToken: cursor } : {}) }),
        });
        if (page.results != null && !Array.isArray(page.results)) throw new BadGatewayException('Báo cáo trạng thái GMC không hợp lệ.');
        for (const row of page.results || []) {
          const p = row.productView;
          if (typeof p?.id === 'string' && typeof p.aggregatedReportingContextStatus === 'string') values.set(p.id, p.aggregatedReportingContextStatus);
        }
        cursor = typeof page.nextPageToken === 'string' ? page.nextPageToken : '';
        if (cursor && (seen.has(cursor) || seen.size >= 100)) throw new BadGatewayException('Chưa tải đủ trạng thái GMC.');
        if (cursor) seen.add(cursor);
      } while (cursor);
      this.productStatusCache = { expires: Date.now() + 60_000, values };
      return values;
    })();
    this.productStatusLoad = load;
    try { return await load; } finally { this.productStatusLoad = null; }
  }

  async execute(value: unknown, actor: AdminIdentity) {
    const { method, input } = await this.prepare(value);
    if (!method.mutating) throw new BadRequestException('Dùng chức năng xem dữ liệu cho API chỉ đọc.');
    await this.permissions.assertPermissions(actor, ['gmc.manage']);
    if (!enabled('GMC_MUTATIONS_ENABLED')) throw new ServiceUnavailableException('Thay đổi dữ liệu GMC đang được khóa ở cấu hình máy chủ.');
    if (method.sensitive) {
      if (!enabled('GMC_SENSITIVE_OPERATIONS_ENABLED')) throw new ForbiddenException('Nhóm API dữ liệu khách hàng, quyền tài khoản và thỏa thuận đang khóa riêng.');
      await this.permissions.assertPermissions(actor, ['gmc.sensitive.manage']);
    }
    if (input.confirmation !== `XÁC NHẬN ${method.id}`) throw new BadRequestException('Nhập câu xác nhận đúng phương thức trước khi gửi.');
    const digest = createHash('sha256').update(JSON.stringify({ path: input.pathParams, query: input.queryParams, body: input.body })).digest('hex');
    await this.prisma.auditLog.create({ data: { adminId: actor.id, correlationId: actor.correlationId, action: 'GMC_API_SUBMITTED', entityType: 'MERCHANT_API', entityId: method.id.slice(0,120), after: { digest, method: method.id, merchantId: this.merchantId() } } });
    const result = await this.call(method,input,false);
    await this.prisma.auditLog.create({ data: { adminId: actor.id, correlationId: actor.correlationId, action: 'GMC_API_SUCCEEDED', entityType: 'MERCHANT_API', entityId: method.id.slice(0,120), after: { digest } } }).catch(() => undefined);
    return { kind:'executed', result };
  }

  private safePreview(method: MerchantMethod, input: Record<string, any>) { return { methodId:method.id, httpMethod:method.httpMethod, pathParams:input.pathParams, queryParams:input.queryParams, body:input.body }; }

  private async prepare(value: unknown) {
    const data=object(value);
    const method=(await this.discovery()).methods.find(m => m.id === data.methodId);
    if (!method) throw new BadRequestException('API không có trong danh mục Merchant API hiện tại.');
    const body=object(data.body), pathParams=object(data.pathParams), queryParams=object(data.queryParams);
    for (const key of ['body','pathParams','queryParams']) if(data[key]!=null&&(typeof data[key]!=='object'||Array.isArray(data[key])))throw new BadRequestException(`${key} phải là đối tượng JSON.`);
    if (Buffer.byteLength(JSON.stringify({body,pathParams,queryParams})) > 1_000_000) throw new BadRequestException('Yêu cầu vượt quá 1 MB.');
    this.assertAccountReferences({body,pathParams,queryParams});
    return { method, input:{ body, pathParams, queryParams, confirmation: typeof data.confirmation === 'string' ? data.confirmation : '' } };
  }

  private merchantId() {
    const id=process.env.GMC_MERCHANT_ID?.trim() || '';
    if (!/^\d+$/.test(id)) throw new ServiceUnavailableException('Chưa cấu hình GMC_MERCHANT_ID hợp lệ.');
    return id;
  }

  private assertAccountReferences(value: unknown, depth=0) {
    if (depth>30) throw new BadRequestException('Nội dung JSON lồng quá nhiều cấp.');
    if (typeof value === 'string') {
      for (const match of value.matchAll(/(?:^|[^a-zA-Z])accounts\/([^\s/"?]+)/g)) if (match[1] !== this.merchantId()) throw new ForbiddenException('Chỉ được thao tác Merchant Center của GEME.');
    } else if (Array.isArray(value)) for (const item of value) this.assertAccountReferences(item,depth+1);
    else if (value && typeof value==='object') for (const [key,item] of Object.entries(value)) {
      if (/^(accountId|merchantId|merchantCenterId)$/.test(key) && item!=null && String(item)!==this.merchantId()) throw new ForbiddenException('Mã tài khoản trong nội dung không thuộc GMC của GEME.');
      this.assertAccountReferences(item,depth+1);
    }
  }

  private async call(method: MerchantMethod,input:Record<string,any>,validateOnly:boolean) {
    let path=method.path.replace(/\{(\+)?([^}]+)\}/g, (_match, reserved:string,key:string) => {
      const parameter=method.parameters[key];
      const raw=input.pathParams[key];
      if (typeof raw!=='string'||!raw||raw.length>1600||/[?#\\]/.test(raw)||raw.split('/').some((segment:string)=>segment==='.'||segment==='..')) throw new BadRequestException(`Tham số ${key} chưa hợp lệ.`);
      if (parameter?.pattern && !new RegExp(parameter.pattern).test(raw)) throw new BadRequestException(`Sai định dạng ${key}.`);
      if (reserved && /^accounts\//.test(raw) && raw.split('/')[1]!==this.merchantId()) throw new ForbiddenException('Sai Merchant ID.');
      return reserved ? raw.split('/').map(encodeURIComponent).join('/') : encodeURIComponent(raw);
    });
    if (!/^[a-z]+\/v\d+(?:alpha|beta)?\//.test(path)) throw new BadRequestException('Đường dẫn API không hợp lệ.');
    const query = new URLSearchParams();
    for (const [key,value] of Object.entries(input.queryParams)) {
      if (value === '' || value == null) continue;
      const parameter=method.parameters[key];
      if (!parameter || parameter.location!=='query') throw new BadRequestException(`API không hỗ trợ ${key}.`);
      const values=parameter.repeated&&Array.isArray(value)?value:[value];
      for (const item of values) {
        if (!['string','number','boolean'].includes(typeof item)) throw new BadRequestException(`Sai giá trị ${key}.`);
        query.append(key,String(item));
      }
    }
    for (const [key,param] of Object.entries(method.parameters)) if(param.required&&param.location==='query'&&!query.has(key)) throw new BadRequestException(`Thiếu ${key}.`);
    const body={...input.body};
    if (validateOnly) { if(method.parameters.validateOnly) query.set('validateOnly','true'); else body.validateOnly=true; }
    const token=await this.accessToken();
    return this.json(`${ROOT}${path}${query.size?'?'+query:''}`,{method:method.httpMethod,headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},...(method.httpMethod==='GET'||method.httpMethod==='DELETE'?{}:{body:JSON.stringify(body)})});
  }

  private async accessToken() {
    if(this.tokenCache&&this.tokenCache.expires>Date.now()+30_000)return this.tokenCache.token;
    if (this.tokenLoad) return this.tokenLoad;
    const pending = this.refreshAccessToken();
    this.tokenLoad = pending;
    try { return await pending; }
    finally { if (this.tokenLoad === pending) this.tokenLoad = null; }
  }

  private async refreshAccessToken() {
    const status=this.status(); if(!status.configured)throw new ServiceUnavailableException({message:'Chưa đủ thông tin kết nối GMC.',missing:status.missing});
    let response: Response;
    try {
      response = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(25000),
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: process.env.GOOGLE_OAUTH_CLIENT_ID!, client_secret: process.env.GOOGLE_OAUTH_CLIENT_SECRET!,
          refresh_token: process.env.GMC_REFRESH_TOKEN!, grant_type: 'refresh_token' }).toString() });
    } catch { throw new BadGatewayException('Không kết nối được dịch vụ đăng nhập Google.'); }
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (result.error === 'invalid_grant') throw new ServiceUnavailableException({
        code: 'GMC_REAUTH_REQUIRED', message: 'Kết nối Google Merchant Center đã hết hạn hoặc bị thu hồi. Quản trị viên cần kết nối lại tài khoản Google.' });
      throw new BadGatewayException('Google chưa xác thực được kết nối Merchant Center. Kiểm tra cấu hình OAuth.');
    }
    if(typeof result.access_token!=='string')throw new BadGatewayException('Google không trả mã truy cập GMC.');
    this.tokenCache={token:result.access_token,expires:Date.now()+Math.max(30,Number(result.expires_in||3600)-60)*1000}; return result.access_token;
  }

  private async json(url:string,init:RequestInit):Promise<any>{
    let response:Response;
    try{response=await fetch(url,{...init,signal:AbortSignal.timeout(25000),cache:'no-store',redirect:'error'});}catch{throw new BadGatewayException('Không kết nối được Merchant API.');}
    const data=await response.json().catch(()=>({}));
    if(!response.ok){
      const providerMessage=typeof data?.error?.message==='string'?data.error.message.slice(0,900):`Merchant API lỗi ${response.status}`;
      throw new BadGatewayException({code:'GMC_API_ERROR',providerStatus:response.status,message:providerMessage,providerMessage});
    }
    return data;
  }
}
