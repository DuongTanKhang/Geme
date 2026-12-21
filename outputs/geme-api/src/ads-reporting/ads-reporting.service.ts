import { BadGatewayException, BadRequestException, Injectable, NotFoundException, ServiceUnavailableException } from "@nestjs/common";

export type AdsPlatform = "google-ads" | "gmc" | "meta-ads" | "chatgpt-ads";
type ReportRow = { id: string; name: string; group?: string; date?: string; impressions: number; clicks: number; ctr: number | null; spend: number | null; currency: string | null };
type ProviderResponse = { rows: ReportRow[]; currency?: string | null; spendAvailable?: boolean };

const PLATFORM_NAMES: Record<AdsPlatform, string> = {
  "google-ads": "Google Ads",
  gmc: "Google Merchant Center",
  "meta-ads": "Meta Ads",
  "chatgpt-ads": "ChatGPT Ads",
};
const DASHBOARD_URLS: Record<AdsPlatform, string> = {
  "google-ads": "https://ads.google.com/",
  gmc: "https://merchants.google.com/",
  "meta-ads": "https://adsmanager.facebook.com/",
  "chatgpt-ads": "https://ads.openai.com/",
};
const GOOGLE_BASE = "https://googleads.googleapis.com";
const GMC_BASE = "https://merchantapi.googleapis.com";
const META_BASE = "https://graph.facebook.com";
const OPENAI_BASE = "https://api.ads.openai.com";
const MAX_DAYS = 366;

const numberValue = (value: unknown) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};
const textValue = (value: unknown) => typeof value === "string" ? value : "";
const isoDate = (value: Date) => value.toISOString().slice(0, 10);
const ratio = (clicks: number, impressions: number) => impressions > 0 ? clicks / impressions : null;
const dateInTimezone = (date: Date, timezone: string) => {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const value = (key: string) => parts.find((part) => part.type === key)?.value || "";
  return `${value("year")}-${value("month")}-${value("day")}`;
};
const safeEqualEnv = (name: string) => Boolean(process.env[name]?.trim());

@Injectable()
export class AdsReportingService {
  status(platformValue: string) {
    const platform = this.platform(platformValue);
    const missing = this.missing(platform);
    return {
      platform,
      name: PLATFORM_NAMES[platform],
      configured: missing.length === 0,
      state: missing.length === 0 ? "ready" : "needs_configuration",
      missing,
      dashboardUrl: DASHBOARD_URLS[platform],
      timezone: process.env.ADS_REPORT_TIMEZONE?.trim() || "Asia/Ho_Chi_Minh",
      mode: "read_only",
    };
  }

  async report(platformValue: AdsPlatform, fromValue?: string, toValue?: string) {
    const platform = this.platform(platformValue);
    const { from, to } = this.dateRange(fromValue, toValue);
    const status = this.status(platform);
    if (!status.configured) throw new ServiceUnavailableException({ code: "ADS_REPORTING_NOT_CONFIGURED", message: `${PLATFORM_NAMES[platform]} chưa được cấu hình trên API.`, missing: status.missing });

    let result: ProviderResponse;
    try {
      switch (platform) {
        case "google-ads": result = await this.googleAds(from, to); break;
        case "gmc": result = await this.merchantCenter(from, to); break;
        case "meta-ads": result = await this.metaAds(from, to); break;
        case "chatgpt-ads": result = await this.openAiAds(from, to); break;
      }
    } catch (error) {
      if (error instanceof BadRequestException || error instanceof ServiceUnavailableException || error instanceof BadGatewayException) throw error;
      throw new BadGatewayException({ code: "ADS_PROVIDER_UNAVAILABLE", message: `Không lấy được báo cáo từ ${PLATFORM_NAMES[platform]}. Kiểm tra quyền API và thử lại.` });
    }

    const summed = result.rows.reduce((sum, row) => ({
      impressions: sum.impressions + row.impressions,
      clicks: sum.clicks + row.clicks,
      spend: row.spend == null || sum.spend == null ? null : sum.spend + row.spend,
    }), { impressions: 0, clicks: 0, spend: 0 as number | null });
    const totals = { ...summed, spend: result.spendAvailable === false ? null : summed.spend };
    return {
      platform,
      name: PLATFORM_NAMES[platform],
      from,
      to,
      timezone: process.env.ADS_REPORT_TIMEZONE?.trim() || "Asia/Ho_Chi_Minh",
      currency: result.currency || result.rows.find((row) => row.currency)?.currency || null,
      totals: { ...totals, ctr: ratio(totals.clicks, totals.impressions) },
      rows: result.rows,
      updatedAt: new Date().toISOString(),
      mode: "read_only",
    };
  }

  private platform(value: string): AdsPlatform {
    if (value in PLATFORM_NAMES) return value as AdsPlatform;
    throw new NotFoundException("Không tìm thấy nền tảng quảng cáo.");
  }

  private missing(platform: AdsPlatform) {
    const vars: Record<AdsPlatform, string[]> = {
      "google-ads": ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "GOOGLE_ADS_REFRESH_TOKEN", "GOOGLE_ADS_CUSTOMER_ID"],
      gmc: ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "GMC_REFRESH_TOKEN", "GMC_MERCHANT_ID"],
      "meta-ads": ["META_ADS_ACCESS_TOKEN", "META_AD_ACCOUNT_ID"],
      "chatgpt-ads": ["OPENAI_ADS_API_KEY"],
    };
    const missing = vars[platform].filter((name) => !safeEqualEnv(name));
    const validDigitId = (name: string) => /^\d{10}$/.test((process.env[name] || "").replace(/-/g, ""));
    if (platform === "google-ads") {
      if (safeEqualEnv("GOOGLE_ADS_CUSTOMER_ID") && !validDigitId("GOOGLE_ADS_CUSTOMER_ID")) missing.push("GOOGLE_ADS_CUSTOMER_ID (10 chữ số)");
      if (safeEqualEnv("GOOGLE_ADS_LOGIN_CUSTOMER_ID") && !validDigitId("GOOGLE_ADS_LOGIN_CUSTOMER_ID")) missing.push("GOOGLE_ADS_LOGIN_CUSTOMER_ID (10 chữ số)");
    }
    if (platform === "gmc" && safeEqualEnv("GMC_MERCHANT_ID") && !/^\d+$/.test(process.env.GMC_MERCHANT_ID!.trim())) missing.push("GMC_MERCHANT_ID (chỉ gồm chữ số)");
    if (platform === "meta-ads" && safeEqualEnv("META_AD_ACCOUNT_ID") && !/^(?:act_)?\d+$/.test(process.env.META_AD_ACCOUNT_ID!.trim())) missing.push("META_AD_ACCOUNT_ID (ID tài khoản quảng cáo)");
    return missing;
  }

  private dateRange(fromValue?: string, toValue?: string) {
    const today = new Date();
    const timezone = process.env.ADS_REPORT_TIMEZONE?.trim() || "Asia/Ho_Chi_Minh";
    const to = toValue || dateInTimezone(today, timezone);
    const from = fromValue || dateInTimezone(new Date(today.getTime() - 29 * 86_400_000), timezone);
    const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && isoDate(new Date(`${value}T00:00:00Z`)) === value;
    if (!validDate(from) || !validDate(to) || from > to) throw new BadRequestException("Khoảng ngày báo cáo không hợp lệ.");
    const days = Math.floor((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
    if (days > MAX_DAYS || to > dateInTimezone(today, timezone)) throw new BadRequestException("Chọn tối đa 366 ngày, không bao gồm ngày tương lai.");
    return { from, to };
  }

  private async json(url: string, init: RequestInit, provider: string): Promise<any> {
    let response: Response;
    try {
      response = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000), cache: "no-store" });
    } catch {
      throw new BadGatewayException(`${provider} không phản hồi.`);
    }
    if (!response.ok) {
      const status = response.status;
      if (status === 401 || status === 403) throw new BadGatewayException({ code: "ADS_PROVIDER_AUTH", message: `${provider} từ chối quyền truy cập. Kiểm tra token và quyền báo cáo.` });
      throw new BadGatewayException(`${provider} trả về lỗi ${status}.`);
    }
    return response.json();
  }

  private async googleAccessToken(refreshToken: string) {
    const body = new URLSearchParams({
      client_id: process.env.GOOGLE_OAUTH_CLIENT_ID!.trim(),
      client_secret: process.env.GOOGLE_OAUTH_CLIENT_SECRET!.trim(),
      refresh_token: refreshToken.trim(),
      grant_type: "refresh_token",
    });
    const result = await this.json("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body }, "Google OAuth");
    if (!result.access_token || typeof result.access_token !== "string") throw new BadGatewayException("Google OAuth không trả access token hợp lệ.");
    return result.access_token as string;
  }

  private async googleAds(from: string, to: string): Promise<ProviderResponse> {
    const accessToken = await this.googleAccessToken(process.env.GOOGLE_ADS_REFRESH_TOKEN!);
    const customerId = process.env.GOOGLE_ADS_CUSTOMER_ID!.replace(/\D/g, "");
    const version = (process.env.GOOGLE_ADS_API_VERSION || "v26").replace(/^v?/, "v");
    const query = `SELECT campaign.id, campaign.name, campaign.status, segments.date, metrics.impressions, metrics.clicks, metrics.cost_micros, customer.currency_code FROM campaign WHERE segments.date BETWEEN '${from}' AND '${to}' ORDER BY segments.date DESC`;
    const headers: Record<string, string> = { authorization: `Bearer ${accessToken}`, "content-type": "application/json" };
    const loginCustomerId = process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID?.replace(/\D/g, "");
    if (loginCustomerId) headers["login-customer-id"] = loginCustomerId;
    const payload = await this.json(`${GOOGLE_BASE}/${version}/customers/${customerId}/googleAds:searchStream`, { method: "POST", headers, body: JSON.stringify({ query }) }, "Google Ads");
    const records = (Array.isArray(payload) ? payload : [payload]).flatMap((batch: any) => Array.isArray(batch?.results) ? batch.results : []);
    const grouped = new Map<string, ReportRow>();
    for (const item of records) {
      const id = textValue(item.campaign?.id);
      const date = textValue(item.segments?.date);
      const key = `${id}:${date}`;
      const impressions = numberValue(item.metrics?.impressions);
      const clicks = numberValue(item.metrics?.clicks);
      const row = grouped.get(key) || { id, name: textValue(item.campaign?.name) || `Campaign ${id}`, group: textValue(item.campaign?.status), date, impressions: 0, clicks: 0, ctr: null, spend: 0, currency: textValue(item.customer?.currencyCode) || null };
      row.impressions += impressions;
      row.clicks += clicks;
      row.spend = (row.spend || 0) + numberValue(item.metrics?.costMicros) / 1_000_000;
      row.ctr = ratio(row.clicks, row.impressions);
      grouped.set(key, row);
    }
    const rows = [...grouped.values()];
    let currency = rows.find((row) => row.currency)?.currency || null;
    if (!currency && !rows.length) {
      const account = await this.json(`${GOOGLE_BASE}/${version}/customers/${customerId}/googleAds:searchStream`, {
        method: "POST", headers, body: JSON.stringify({ query: "SELECT customer.currency_code FROM customer LIMIT 1" }),
      }, "Google Ads");
      const batches = Array.isArray(account) ? account : [account];
      currency = batches.flatMap((b: any) => Array.isArray(b?.results) ? b.results : [])
        .map((r: any) => textValue(r.customer?.currencyCode)).find(Boolean) || null;
    }
    return { rows, currency };
  }

  private async merchantCenter(from: string, to: string): Promise<ProviderResponse> {
    const accessToken = await this.googleAccessToken(process.env.GMC_REFRESH_TOKEN!);
    const merchantId = process.env.GMC_MERCHANT_ID!.replace(/\D/g, "");
    const query = `SELECT date, offer_id, title, marketing_method, clicks, impressions FROM product_performance_view WHERE date BETWEEN '${from}' AND '${to}' ORDER BY date DESC`;
    const rows: ReportRow[] = [];
    let pageToken = "";
    for (let page = 0; page < 100; page += 1) {
      const response = await this.json(`${GMC_BASE}/reports/v1/accounts/${merchantId}/reports:search`, { method: "POST", headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" }, body: JSON.stringify({ query, pageSize: 1000, ...(pageToken ? { pageToken } : {}) }) }, "Google Merchant Center");
      for (const item of Array.isArray(response.results) ? response.results : []) {
      const view = item.productPerformanceView || item.product_performance_view || {};
      const impressions = numberValue(view.impressions);
      const clicks = numberValue(view.clicks);
      const id = textValue(view.offerId || view.offer_id);
        const rawDate = view.date;
        const date = rawDate && typeof rawDate === "object" ? `${rawDate.year}-${String(rawDate.month).padStart(2, "0")}-${String(rawDate.day).padStart(2, "0")}` : textValue(rawDate) || undefined;
        rows.push({ id, name: textValue(view.title) || id || "Sản phẩm", group: textValue(view.marketingMethod || view.marketing_method) || "—", date, impressions, clicks, ctr: ratio(clicks, impressions), spend: null, currency: null });
      }
      pageToken = textValue(response.nextPageToken || response.next_page_token);
      if (!pageToken) break;
    }
    if (pageToken) throw new BadGatewayException("Báo cáo GMC chưa tải hết các trang.");
    return { rows, spendAvailable: false };
  }

  private async metaAds(from: string, to: string): Promise<ProviderResponse> {
    const account = process.env.META_AD_ACCOUNT_ID!.trim().replace(/^act_/, "");
    const version = (process.env.META_ADS_GRAPH_API_VERSION || "v27.0").replace(/^v?/, "v");
    const endpoint = `${META_BASE}/${version}/act_${encodeURIComponent(account)}/insights`;
    const params = new URLSearchParams({ level: "campaign", time_range: JSON.stringify({ since: from, until: to }), fields: "campaign_id,campaign_name,impressions,clicks,spend", limit: "500" });
    const currencyResult = await this.json(`${endpoint.replace(/\/insights$/, "")}?fields=currency`, { headers: { authorization: `Bearer ${process.env.META_ADS_ACCESS_TOKEN!.trim()}` } }, "Meta Ads");
    let after = "";
    const rows: ReportRow[] = [];
    for (let page = 0; page < 20; page += 1) {
      if (after) params.set("after", after);
      const response = await this.json(`${endpoint}?${params.toString()}`, { headers: { authorization: `Bearer ${process.env.META_ADS_ACCESS_TOKEN!.trim()}` } }, "Meta Ads");
      for (const item of Array.isArray(response.data) ? response.data : []) {
        const impressions = numberValue(item.impressions);
        const clicks = numberValue(item.clicks);
        rows.push({ id: textValue(item.campaign_id), name: textValue(item.campaign_name) || `Campaign ${textValue(item.campaign_id)}`, impressions, clicks, ctr: ratio(clicks, impressions), spend: item.spend == null ? null : numberValue(item.spend), currency: null });
      }
      after = response.paging?.next ? textValue(response.paging?.cursors?.after) : "";
      if (!after) break;
    }
    if (after) throw new BadGatewayException("Báo cáo Meta chưa tải hết các trang.");
    return { rows, currency: textValue(currencyResult.currency) || null };
  }

  private async openAiAds(from: string, to: string): Promise<ProviderResponse> {
    const params = new URLSearchParams();
    params.set("aggregation_level", "campaign");
    params.set("time_granularity", "none");
    params.set("time_ranges[]", JSON.stringify({ type: "date_range", since: from, until: to, timezone: process.env.ADS_REPORT_TIMEZONE?.trim() || "Asia/Ho_Chi_Minh" }));
    for (const field of ["campaign.id", "campaign.name", "campaign.impressions", "campaign.clicks", "campaign.spend"]) params.append("fields[]", field);
    params.set("limit", "1000");
    const rows: ReportRow[] = [];
    let after = "";
    let currency = "";
    const cursors = new Set<string>();
    for (let page = 0; page < 20; page += 1) {
      if (after) params.set("after", after);
      const response = await this.json(`${OPENAI_BASE}/v1/ad_account/insights?${params.toString()}`, { headers: { authorization: `Bearer ${process.env.OPENAI_ADS_API_KEY!.trim()}` } }, "ChatGPT Ads");
      if (!Array.isArray(response.data)) throw new BadGatewayException("ChatGPT Ads chưa trả báo cáo hợp lệ.");
      currency ||= textValue(response.account_currency);
      for (const item of Array.isArray(response.data) ? response.data : []) {
        if (item.impressions == null || item.clicks == null) throw new BadGatewayException("ChatGPT Ads chưa trả đủ lượt hiển thị và lượt nhấp.");
        const impressions = numberValue(item.impressions);
        const clicks = numberValue(item.clicks);
        const id = textValue(item.campaign_id || item.id);
        rows.push({ id, name: textValue(item.campaign_name) || `Campaign ${id}`, impressions, clicks, ctr: ratio(clicks, impressions), spend: item.spend == null ? null : numberValue(item.spend), currency: textValue(response.account_currency) || null });
      }
      after = response.has_more ? textValue(response.last_id) : "";
      if (response.has_more && (!after || cursors.has(after))) throw new BadGatewayException("ChatGPT Ads chưa trả đủ các trang báo cáo.");
      if (after) cursors.add(after);
      if (!after) break;
    }
    if (after) throw new BadGatewayException("Báo cáo ChatGPT Ads chưa tải hết các trang.");
    // An empty insights response can omit account_currency even when the account
    // has a valid currency. Verify it before treating an empty day as zero spend.
    if (!currency) {
      const account = await this.json(`${OPENAI_BASE}/v1/ad_account`, { headers: { authorization: `Bearer ${process.env.OPENAI_ADS_API_KEY!.trim()}` } }, "ChatGPT Ads");
      currency = textValue(account.currency_code);
    }
    return { rows, currency: currency || null };
  }
}
