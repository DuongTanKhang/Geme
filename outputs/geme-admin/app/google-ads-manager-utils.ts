export type GoogleRow = Record<string, any>;
export type GoogleSection = "campaigns" | "adGroups" | "ads" | "keywords" | "assetGroups" | "assets" | "campaignAssets" | "budgets" | "products" | "searchTerms" | "campaignNegatives" | "audiences" | "locations" | "locationTargets" | "languages" | "devices" | "conversions" | "recommendations" | "history";
type Field = { field: string; label: string; kind?: "status" | "number" | "money" | "text" };
type View = { resource: string; name: string; fields: Field[]; extra?: string[]; key?: string; operation?: string; editable?: "status" | "name" | "budget"; dated?: boolean; filter?: string };
const field = (field: string, label: string, kind: Field["kind"] = "text"): Field => ({ field, label, kind });
const campaign = field("campaign.name", "Chiến dịch");
const group = field("ad_group.name", "Nhóm quảng cáo");
export const GOOGLE_VIEWS: Record<GoogleSection, View> = {
  campaigns: { resource: "campaign", name: "Chiến dịch", key: "campaign.resource_name", operation: "campaignOperation", editable: "status", fields: [field("campaign.name", "Tên chiến dịch"), field("campaign.status", "Trạng thái", "status"), field("campaign.advertising_channel_type", "Loại chiến dịch"), field("campaign.bidding_strategy_type", "Chiến lược giá thầu"), field("campaign.contains_eu_political_advertising", "Khai báo chính trị EU")] },
  adGroups: { resource: "ad_group", name: "Nhóm quảng cáo", key: "ad_group.resource_name", operation: "adGroupOperation", editable: "status", fields: [group, campaign, field("ad_group.status", "Trạng thái", "status"), field("ad_group.type", "Loại nhóm")] },
  ads: { resource: "ad_group_ad", name: "Quảng cáo", key: "ad_group_ad.resource_name", operation: "adGroupAdOperation", editable: "status", extra: ["ad_group_ad.ad.resource_name", "ad_group_ad.ad.final_urls", "ad_group_ad.ad.responsive_search_ad.headlines", "ad_group_ad.ad.responsive_search_ad.descriptions"], fields: [field("ad_group_ad.ad.id", "Mã quảng cáo"), campaign, group, field("ad_group_ad.status", "Trạng thái", "status"), field("ad_group_ad.ad.type", "Loại quảng cáo"), field("ad_group_ad.policy_summary.approval_status", "Xét duyệt", "status")] },
  keywords: { resource: "ad_group_criterion", name: "Từ khóa", key: "ad_group_criterion.resource_name", operation: "adGroupCriterionOperation", editable: "status", filter: "ad_group_criterion.type = 'KEYWORD'", fields: [field("ad_group_criterion.keyword.text", "Từ khóa"), field("ad_group_criterion.keyword.match_type", "Kiểu khớp"), campaign, group, field("ad_group_criterion.status", "Trạng thái", "status"), field("ad_group_criterion.negative", "Loại trừ")] },
  assetGroups: { resource: "asset_group", name: "Nhóm thành phần", key: "asset_group.resource_name", operation: "assetGroupOperation", editable: "status", fields: [field("asset_group.name", "Tên nhóm"), campaign, field("asset_group.status", "Trạng thái", "status")] },
  assets: { resource: "asset", name: "Thành phần quảng cáo", key: "asset.resource_name", fields: [field("asset.id", "Mã"), field("asset.name", "Tên"), field("asset.type", "Loại"), field("asset.text_asset.text", "Nội dung"), field("asset.sitelink_asset.link_text", "Liên kết"), field("asset.callout_asset.callout_text", "Chú thích")] },
  campaignAssets: { resource: "campaign_asset", name: "Thành phần theo chiến dịch", key: "campaign_asset.resource_name", fields: [campaign, field("asset.name", "Tên thành phần"), field("asset.type", "Loại"), field("campaign_asset.field_type", "Vị trí"), field("campaign_asset.status", "Trạng thái", "status")] },
  budgets: { resource: "campaign_budget", name: "Ngân sách", key: "campaign_budget.resource_name", operation: "campaignBudgetOperation", editable: "budget", fields: [field("campaign_budget.name", "Tên ngân sách"), field("campaign_budget.amount_micros", "Ngân sách/ngày", "money"), field("campaign_budget.status", "Trạng thái", "status"), field("campaign_budget.explicitly_shared", "Dùng chung")] },
  products: { resource: "shopping_product", name: "Sản phẩm Shopping", extra: ["shopping_product.issues"], fields: [field("shopping_product.item_id", "Mã sản phẩm"), field("shopping_product.title", "Tên sản phẩm"), field("shopping_product.status", "Trạng thái", "status")] },
  searchTerms: { resource: "search_term_view", name: "Cụm từ tìm kiếm", dated: true, extra: ["campaign.resource_name"], fields: [field("search_term_view.search_term", "Cụm từ tìm kiếm"), campaign, group] },
  campaignNegatives: { resource: "campaign_criterion", name: "Từ khóa loại trừ chiến dịch", key: "campaign_criterion.resource_name", filter: "campaign_criterion.type = 'KEYWORD' AND campaign_criterion.negative = true", fields: [field("campaign_criterion.keyword.text", "Từ khóa"), field("campaign_criterion.keyword.match_type", "Kiểu khớp"), campaign] },
  audiences: { resource: "ad_group_criterion", name: "Đối tượng", filter: "ad_group_criterion.type = 'USER_LIST'", fields: [field("ad_group_criterion.user_list.user_list", "Danh sách đối tượng"), campaign, group, field("ad_group_criterion.status", "Trạng thái", "status")] },
  locations: { resource: "location_view", name: "Khu vực", dated: true, fields: [field("campaign_criterion.location.geo_target_constant", "Khu vực"), campaign, field("campaign_criterion.status", "Trạng thái", "status")] },
  locationTargets: { resource: "campaign_criterion", name: "Nhắm mục tiêu khu vực", key: "campaign_criterion.resource_name", filter: "campaign_criterion.type = 'LOCATION'", fields: [field("campaign_criterion.location.geo_target_constant", "Khu vực"), campaign, field("campaign_criterion.negative", "Loại trừ"), field("campaign_criterion.status", "Trạng thái", "status")] },
  languages: { resource: "campaign_criterion", name: "Ngôn ngữ", key: "campaign_criterion.resource_name", filter: "campaign_criterion.type = 'LANGUAGE'", fields: [field("campaign_criterion.language.language_constant", "Ngôn ngữ"), campaign, field("campaign_criterion.status", "Trạng thái", "status")] },
  devices: { resource: "campaign", name: "Thiết bị", dated: true, fields: [campaign, field("segments.device", "Thiết bị")] },
  conversions: { resource: "conversion_action", name: "Chuyển đổi", key: "conversion_action.resource_name", operation: "conversionActionOperation", editable: "name", extra: ["conversion_action.primary_for_goal", "conversion_action.click_through_lookback_window_days", "conversion_action.view_through_lookback_window_days", "conversion_action.counting_type"], fields: [field("conversion_action.name", "Tên chuyển đổi"), field("conversion_action.type", "Nguồn"), field("conversion_action.category", "Danh mục"), field("conversion_action.status", "Trạng thái", "status")] },
  recommendations: { resource: "recommendation", name: "Đề xuất tối ưu", fields: [field("recommendation.type", "Loại đề xuất"), field("recommendation.resource_name", "Mã đề xuất")] },
  history: { resource: "change_event", name: "Lịch sử thay đổi", fields: [field("change_event.change_date_time", "Thời gian"), field("change_event.change_resource_type", "Loại tài nguyên"), field("change_event.resource_change_operation", "Thao tác")] },
};

export const googlePath = (field: string) => field.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
export function googleValue(row: GoogleRow, field: string): any {
  return field.split(".").reduce((value: any, part) => value?.[googlePath(part)], row);
}
export function googleShoppingStatus(status: unknown) {
  const labels: Record<string, string> = { ELIGIBLE: "Có thể chạy quảng cáo", ELIGIBLE_LIMITED: "Phân phối hạn chế", NOT_ELIGIBLE: "Chưa thể chạy quảng cáo", UNKNOWN: "Chưa xác định", UNSPECIFIED: "Chưa xác định" };
  return labels[String(status)] || "Chưa xác định";
}
export function googleShoppingIssues(row: GoogleRow) {
  const issues: GoogleRow[] = Array.isArray(row.shoppingProduct?.issues) ? row.shoppingProduct.issues : [];
  const explanations: Record<string, string> = {
    not_eligible_in_any_campaign: "Chưa có chiến dịch nào sử dụng sản phẩm này để quảng cáo.",
  };
  return issues.filter((issue: any) => issue && typeof issue === "object").map((issue: any) => {
    let documentation = "";
    try { const url = new URL(String(issue.documentation || "")); if (url.protocol === "https:" && url.hostname === "support.google.com") documentation = url.href; } catch { /* no valid help link */ }
    const code = String(issue.errorCode || "");
    return { code, summary: explanations[code.toLowerCase()] || "Google báo sản phẩm cần được kiểm tra.", description: String(issue.description || ""), detail: String(issue.detail || ""), documentation, severity: String(issue.adsSeverity || "") };
  });
}
export function googleRange(days = 30, now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const part = (name: string) => parts.find(p => p.type === name)?.value || "";
  const until = `${part("year")}-${part("month")}-${part("day")}`;
  const start = new Date(until + "T12:00:00Z"); start.setUTCDate(start.getUTCDate() - days + 1);
  return { since: start.toISOString().slice(0, 10), until };
}
export function validGoogleRange(range: { since: string; until: string }) {
  const valid = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
  return valid(range.since) && valid(range.until) && range.since <= range.until && range.until <= googleRange().until && (Date.parse(range.until) - Date.parse(range.since)) / 86400000 < 366;
}
export function googleQuery(section: GoogleSection, range: { since: string; until: string }, performance = false) {
  const view = GOOGLE_VIEWS[section];
  const dated = view.dated || performance;
  const fields = [...new Set([...(view.key ? [view.key] : []), ...view.fields.map(f => f.field), ...(view.extra || []), ...(dated ? ["metrics.impressions", "metrics.clicks", "metrics.cost_micros", "metrics.conversions", "metrics.conversions_value"] : [])])];
  if (section === "history") return `SELECT ${view.fields.map(f => f.field).join(", ")} FROM change_event WHERE change_event.change_date_time >= '${range.since} 00:00:00' AND change_event.change_date_time <= '${range.until} 23:59:59' ORDER BY change_event.change_date_time DESC LIMIT 5000`;
  const filters = [view.filter, dated ? `segments.date BETWEEN '${range.since}' AND '${range.until}'` : ""].filter(Boolean);
  const resource = section === "keywords" && performance ? "keyword_view" : view.resource;
  return `SELECT ${fields.join(", ")} FROM ${resource}${filters.length ? ` WHERE ${filters.join(" AND ")}` : ""} LIMIT 50000${section === "campaigns" ? " PARAMETERS include_drafts = true" : ""}`;
}
export function googleMutation(section: GoogleSection, resourceName: string, value: string | number, mode?: "name") {
  const view = GOOGLE_VIEWS[section];
  if (!view.operation || !view.editable || !/^customers\/\d{10}\/[A-Za-z]+\/[-\d~]+$/.test(resourceName)) throw new Error("Mục hoặc mã tài nguyên không hợp lệ.");
  let update: GoogleRow; let mask: string;
  if (mode === "name" && !["campaigns", "adGroups", "assetGroups", "budgets", "conversions"].includes(section)) throw new Error("Mục này không hỗ trợ đổi tên.");
  if (view.editable === "status" && mode !== "name") {
    if (value !== "ENABLED" && value !== "PAUSED") throw new Error("Trạng thái không hợp lệ.");
    update = { resourceName, status: value }; mask = "status";
  } else if (view.editable === "budget" && mode !== "name") {
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isSafeInteger(Math.round(amount * 1_000_000))) throw new Error("Ngân sách phải là số dương hợp lệ.");
    update = { resourceName, amountMicros: String(Math.round(amount * 1_000_000)) }; mask = "amountMicros";
  } else {
    const name = String(value).trim();
    if (!name || name.length > 128) throw new Error("Tên phải từ 1 đến 128 ký tự.");
    update = { resourceName, name }; mask = "name";
  }
  return { [view.operation]: { update, updateMask: mask } };
}

export function googleEditSearchAd(resourceName: string, input: Record<string, string>) {
  if (!/^customers\/\d{10}\/ads\/\d+$/.test(resourceName)) throw new Error("Mã quảng cáo không hợp lệ.");
  const validated = searchAdCreative(input);
  return { adOperation: { update: { resourceName, ...validated }, updateMask: "finalUrls,responsiveSearchAd.headlines,responsiveSearchAd.descriptions" } };
}
export function googleCsvCell(value: unknown) {
  const text = value == null ? "" : String(value);
  return '"' + (/^\s*[=+\-@\t\r]/.test(text) ? "'" : "") + text.replace(/"/g, '""') + '"';
}

export type GoogleCreateSection = "adGroups" | "ads" | "keywords" | "budgets" | "locationTargets" | "languages";
function searchAdCreative(input: Record<string, string>) {
  let url: URL;
  try { url = new URL(input.url); } catch { throw new Error("Trang đích chưa hợp lệ."); }
  if (url.protocol !== "https:") throw new Error("Trang đích phải dùng HTTPS.");
  const lines = (s = "") => [...new Set(s.split(/\r?\n/).map(x => x.trim()).filter(Boolean))];
  const headlines = lines(input.headlines), descriptions = lines(input.descriptions);
  if (headlines.length < 3 || headlines.length > 15 || headlines.some(x => x.length > 30) || descriptions.length < 2 || descriptions.length > 4 || descriptions.some(x => x.length > 90)) throw new Error("Cần 3–15 tiêu đề khác nhau (tối đa 30 ký tự) và 2–4 mô tả (tối đa 90 ký tự).");
  return { finalUrls: [url.toString()], responsiveSearchAd: { headlines: headlines.map(text => ({ text })), descriptions: descriptions.map(text => ({ text })) } };
}
export function googleCreate(section: GoogleCreateSection, input: Record<string, string>, customerId: string) {
  if (!/^\d{10}$/.test(customerId)) throw new Error("Tài khoản Google Ads chưa hợp lệ.");
  const parent = input.parent || "";
  const validParent = (kind: string) => new RegExp(`^customers/${customerId}/${kind}/[0-9]+$`).test(parent);
  if (section === "locationTargets" || section === "languages") {
    const prefix = section === "locationTargets" ? "geoTargetConstants" : "languageConstants";
    if (!validParent("campaigns") || !new RegExp(`^${prefix}/[0-9]+$`).test(input.target || "")) throw new Error("Chọn chiến dịch và mục tiêu hợp lệ.");
    const criterion = section === "locationTargets" ? { location: { geoTargetConstant: input.target }, negative: input.negative === "true" } : { language: { languageConstant: input.target } };
    return { campaignCriterionOperation: { create: { campaign: parent, ...criterion } } };
  }
  if (section === "adGroups") {
    if (!validParent("campaigns") || !input.name?.trim()) throw new Error("Chọn chiến dịch và nhập tên nhóm.");
    return { adGroupOperation: { create: { campaign: parent, name: input.name.trim().slice(0, 128), status: "PAUSED", type: "SEARCH_STANDARD" } } };
  }
  if (section === "keywords") {
    if (!validParent("adGroups")) throw new Error("Chọn nhóm quảng cáo.");
    const text = input.name?.trim();
    if (!text || text.length > 80 || !["EXACT", "PHRASE", "BROAD"].includes(input.match)) throw new Error("Nhập từ khóa và kiểu khớp hợp lệ.");
    return { adGroupCriterionOperation: { create: { adGroup: parent, ...(input.negative === "true" ? { negative: true } : { status: "PAUSED" }), keyword: { text, matchType: input.match } } } };
  }
  if (section === "budgets") {
    const amount = Number(input.amount);
    if (!input.name?.trim() || !Number.isFinite(amount) || amount <= 0 || !Number.isSafeInteger(Math.round(amount * 1_000_000))) throw new Error("Nhập tên và ngân sách hợp lệ.");
    return { campaignBudgetOperation: { create: { name: input.name.trim().slice(0, 128), amountMicros: String(Math.round(amount * 1_000_000)), deliveryMethod: "STANDARD", explicitlyShared: true } } };
  }
  if (!validParent("adGroups")) throw new Error("Chọn nhóm quảng cáo.");
  return { adGroupAdOperation: { create: { adGroup: parent, status: "PAUSED", ad: searchAdCreative(input) } } };
}

export function googleBidding(resourceName: string, strategy: string, target = "") {
  if (!/^customers\/\d{10}\/campaigns\/\d+$/.test(resourceName)) throw new Error("Mã chiến dịch không hợp lệ.");
  if (!["targetSpend", "maximizeConversions", "maximizeConversionValue"].includes(strategy)) throw new Error("Chiến lược không hợp lệ.");
  const number = Number(target);
  if (target && (!Number.isFinite(number) || number <= 0)) throw new Error("Mục tiêu giá thầu phải là số dương.");
  const micros = String(Math.round(number * 1_000_000));
  if (target && !Number.isSafeInteger(Number(micros))) throw new Error("Mục tiêu vượt giới hạn.");
  const settings = strategy === "targetSpend" ? (target ? { cpcBidCeilingMicros: micros } : {}) : strategy === "maximizeConversions" ? (target ? { targetCpaMicros: micros } : {}) : (target ? { targetRoas: number } : {});
  return { campaignOperation: { update: { resourceName, [strategy]: settings }, updateMask: strategy } };
}

export function googleDeclaration(resourceName: string, declaration: string) {
  if (!/^customers\/\d{10}\/campaigns\/\d+$/.test(resourceName) || !["DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING", "CONTAINS_EU_POLITICAL_ADVERTISING"].includes(declaration)) throw new Error("Khai báo chiến dịch không hợp lệ.");
  return { campaignOperation: { update: { resourceName, containsEuPoliticalAdvertising: declaration }, updateMask: "containsEuPoliticalAdvertising" } };
}

export const GOOGLE_VIETNAM_LOCATION = "geoTargetConstants/2704";
export function googleCampaignLocation(customerId: string, campaign: string, target: string) {
  if (!/^\d{10}$/.test(customerId) || !new RegExp(`^customers/${customerId}/campaigns/-?\\d+$`).test(campaign) || !/^geoTargetConstants\/\d+$/.test(target))
    throw new Error("Chọn khu vực quảng cáo hợp lệ.");
  return { campaignCriterionOperation: { create: { campaign, location: { geoTargetConstant: target } } } };
}

export function googleShoppingCampaign(customerId: string, input: { name: string; budget: string; group: string; merchant: string; feed: string; priority: string; cpc: string; declaration: string; location?: string }) {
  const micros = (value: string) => { const n = Number(value); const m = Math.round(n * 1_000_000); if (!Number.isFinite(n) || n <= 0 || !Number.isSafeInteger(m)) throw new Error("Ngân sách hoặc CPC chưa hợp lệ."); return String(m); };
  if (!/^\d{10}$/.test(customerId) || !/^\d{1,20}$/.test(input.merchant) || !input.name.trim() || input.name.trim().length > 128 || !input.group.trim() || input.group.trim().length > 128 || !["0", "1", "2"].includes(input.priority) || (input.feed && !/^[A-Z0-9_-]{1,20}$/.test(input.feed)) || !["DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING", "CONTAINS_EU_POLITICAL_ADVERTISING"].includes(input.declaration)) throw new Error("Thông tin chiến dịch Shopping chưa hợp lệ.");
  const budget = `customers/${customerId}/campaignBudgets/-1`, campaign = `customers/${customerId}/campaigns/-2`, group = `customers/${customerId}/adGroups/-3`;
  return { partialFailure: false, mutateOperations: [
    { campaignBudgetOperation: { create: { resourceName: budget, name: `${input.name.trim().slice(0, 115)} - ngân sách`, amountMicros: micros(input.budget), deliveryMethod: "STANDARD", explicitlyShared: false } } },
    { campaignOperation: { create: { resourceName: campaign, name: input.name.trim(), status: "PAUSED", advertisingChannelType: "SHOPPING", containsEuPoliticalAdvertising: input.declaration, geoTargetTypeSetting: { positiveGeoTargetType: "PRESENCE" }, campaignBudget: budget, manualCpc: {}, shoppingSetting: { merchantId: input.merchant, campaignPriority: Number(input.priority), ...(input.feed ? { feedLabel: input.feed } : {}) } } } },
    googleCampaignLocation(customerId, campaign, input.location || GOOGLE_VIETNAM_LOCATION),
    { adGroupOperation: { create: { resourceName: group, campaign, name: input.group.trim(), status: "PAUSED", type: "SHOPPING_PRODUCT_ADS", cpcBidMicros: micros(input.cpc) } } },
    { adGroupCriterionOperation: { create: { adGroup: group, status: "ENABLED", listingGroup: { type: "UNIT" }, cpcBidMicros: micros(input.cpc) } } },
    { adGroupAdOperation: { create: { adGroup: group, status: "PAUSED", ad: { shoppingProductAd: {} } } } },
  ] };
}

export function googlePmaxRetailCampaign(customerId: string, input: { name: string; budget: string; group: string; merchant: string; feed: string; url: string; declaration: string; location?: string }) {
  const amount = Math.round(Number(input.budget) * 1_000_000);
  let url: URL;
  try { url = new URL(input.url); } catch { throw new Error("Trang đích chưa hợp lệ."); }
  if (!/^\d{10}$/.test(customerId) || !/^\d{1,20}$/.test(input.merchant) || !input.name.trim() || input.name.trim().length > 128 || !input.group.trim() || input.group.trim().length > 128 || !Number.isSafeInteger(amount) || amount <= 0 || (input.feed && !/^[A-Z0-9_-]{1,20}$/.test(input.feed)) || url.protocol !== "https:" || !["DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING", "CONTAINS_EU_POLITICAL_ADVERTISING"].includes(input.declaration)) throw new Error("Thông tin chiến dịch Tối đa hiệu suất chưa hợp lệ.");
  const budget = `customers/${customerId}/campaignBudgets/-1`, campaign = `customers/${customerId}/campaigns/-2`, group = `customers/${customerId}/assetGroups/-3`;
  return { partialFailure: false, mutateOperations: [
    { campaignBudgetOperation: { create: { resourceName: budget, name: `${input.name.trim().slice(0, 115)} - ngân sách`, amountMicros: String(amount), deliveryMethod: "STANDARD", explicitlyShared: false } } },
    { campaignOperation: { create: { resourceName: campaign, name: input.name.trim(), status: "PAUSED", advertisingChannelType: "PERFORMANCE_MAX", containsEuPoliticalAdvertising: input.declaration, geoTargetTypeSetting: { positiveGeoTargetType: "PRESENCE" }, campaignBudget: budget, maximizeConversionValue: {}, brandGuidelinesEnabled: false, shoppingSetting: { merchantId: input.merchant, ...(input.feed ? { feedLabel: input.feed } : {}) } } } },
    googleCampaignLocation(customerId, campaign, input.location || GOOGLE_VIETNAM_LOCATION),
    { assetGroupOperation: { create: { resourceName: group, campaign, name: input.group.trim(), finalUrls: [url.toString()], status: "PAUSED" } } },
    { assetGroupListingGroupFilterOperation: { create: { assetGroup: group, type: "UNIT_INCLUDED", listingSource: "SHOPPING" } } },
  ] };
}

export function googleRemoveTarget(resourceName: string) {
  if (!/^customers\/\d{10}\/campaignCriteria\/\d+~\d+$/.test(resourceName)) throw new Error("Mã tiêu chí không hợp lệ.");
  return { campaignCriterionOperation: { remove: resourceName } };
}

export function googleCampaignNegative(customerId: string, campaign: string, value: string, match: string) {
  const text = value.trim();
  if (!/^\d{10}$/.test(customerId) || !new RegExp(`^customers/${customerId}/campaigns/\\d+$`).test(campaign) ||
    !["EXACT", "PHRASE", "BROAD"].includes(match) || !text || text.length > 80 ||
    new TextEncoder().encode(text).length > 255 || text.split(/\s+/).length > 10 || /[\r\n]/.test(text))
    throw new Error("Chọn chiến dịch, từ khóa và kiểu khớp hợp lệ.");
  return { campaignCriterionOperation: { create: { campaign, negative: true, keyword: { text, matchType: match } } } };
}

export function googleCreateAsset(input: Record<string, string>) {
  const type = input.type, text = (input.text || "").trim();
  if (!["SITELINK", "CALLOUT"].includes(type) || !text || text.length > 25) throw new Error("Nhập nội dung tối đa 25 ký tự.");
  if (type === "CALLOUT") return { assetOperation: { create: { calloutAsset: { calloutText: text } } } };
  let url: URL;
  try { url = new URL(input.url); } catch { throw new Error("Liên kết chưa hợp lệ."); }
  if (url.protocol !== "https:") throw new Error("Liên kết phải dùng HTTPS.");
  const description1 = (input.description1 || "").trim(), description2 = (input.description2 || "").trim();
  if (Boolean(description1) !== Boolean(description2) || description1.length > 35 || description2.length > 35) throw new Error("Nhập cả hai mô tả hoặc bỏ trống, mỗi mô tả tối đa 35 ký tự.");
  return { assetOperation: { create: { finalUrls: [url.toString()], sitelinkAsset: { linkText: text, ...(description1 ? { description1, description2 } : {}) } } } };
}

export function googleLinkAsset(campaign: string, asset: string, type: string) {
  const campaignId = /^customers\/(\d{10})\/campaigns\/\d+$/.exec(campaign)?.[1];
  if (!campaignId || !new RegExp(`^customers/${campaignId}/assets/[0-9]+$`).test(asset) || !["SITELINK", "CALLOUT"].includes(type)) throw new Error("Chiến dịch hoặc thành phần không hợp lệ.");
  return { campaignAssetOperation: { create: { campaign, asset, fieldType: type } } };
}

export function googleRemoveAsset(resourceName: string) {
  if (!/^customers\/\d{10}\/campaignAssets\/\d+~\d+~[A-Za-z0-9_]+$/.test(resourceName)) throw new Error("Mã liên kết thành phần không hợp lệ.");
  return { campaignAssetOperation: { remove: resourceName } };
}

export const GOOGLE_CONVERSION_CATEGORIES = ["PURCHASE", "SUBMIT_LEAD_FORM", "SIGNUP", "CONTACT", "ADD_TO_CART", "BEGIN_CHECKOUT", "PAGE_VIEW", "OTHER"] as const;
export function googleCreateConversion(input: Record<string, string>) {
  const name = (input.name || "").trim();
  if (!name || name.length > 100 || !(GOOGLE_CONVERSION_CATEGORIES as readonly string[]).includes(input.category)) throw new Error("Nhập tên và danh mục chuyển đổi hợp lệ.");
  return { conversionActionOperation: { create: { name, type: "WEBPAGE", category: input.category, status: "ENABLED" } } };
}
export function googleConversionStatus(resourceName: string, status: string) {
  if (!/^customers\/\d{10}\/conversionActions\/\d+$/.test(resourceName) || !["ENABLED", "HIDDEN"].includes(status)) throw new Error("Chuyển đổi hoặc trạng thái không hợp lệ.");
  return { conversionActionOperation: { update: { resourceName, status }, updateMask: "status" } };
}

export function googleConversionSettings(resourceName: string, primary: string) {
  if (!/^customers\/\d{10}\/conversionActions\/\d+$/.test(resourceName) || !["true", "false"].includes(primary))
    throw new Error("Thiết lập chuyển đổi không hợp lệ.");
  return { conversionActionOperation: { update: { resourceName, primaryForGoal: primary === "true" }, updateMask: "primaryForGoal" } };
}
