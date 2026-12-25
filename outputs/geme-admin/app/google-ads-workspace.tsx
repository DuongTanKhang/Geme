"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import styles from "./google-ads-workspace.module.css";
import GoogleAdsManager, { GoogleAdsOverview, GoogleAdsReports } from "./google-ads-manager";
import GoogleAdsSpecialist, { type SpecialistSection } from "./google-ads-specialist-panel";
import GoogleCampaignLocation from "./google-campaign-location";
import GoogleProductInsightsPanel from "./google-product-insights-panel";
import GoogleAdvancedPanel from "./google-ads-advanced-panel";
import GoogleOperationsPanel from "./google-ads-operations-panel";
import GooglePlanningPanel from "./google-ads-planning-panel";
import GoogleAudiencePlanning from "./google-audience-planning";
import GoogleVisualAssets from "./google-ads-visual-assets";
import GoogleCustomerMatchPanel from "./google-customer-match-panel";
import { googleConnectionLabel, googleVerificationTime, type GoogleConnection } from "./google-connection-status";
import { googleVisualCampaign, type VisualDraft } from "./google-ads-visual-campaign";
import { GOOGLE_VIETNAM_LOCATION, googleCampaignLocation, GOOGLE_VIEWS, googlePmaxRetailCampaign, googleShoppingCampaign, type GoogleSection } from "./google-ads-manager-utils";

type Request = (path: string, method?: string, body?: unknown) => Promise<any>;
type Props = { request: Request; canManage: boolean };
type Status = { configured: boolean; connected: boolean; connection?: GoogleConnection; missing: string[]; customerId: string | null; loginCustomerId: string | null; apiVersion: string; mutationsEnabled: boolean; sensitiveDataEnabled?: boolean; billingOperationsEnabled?: boolean };
type AdsAccount = { id: string; resourceName: string };
type ApiMethod = { id: string; service: string; operation: string; description: string; httpMethod: string; path: string; parameters: Record<string, { location?: string; required?: boolean; type?: string; description?: string; enum?: string[] }>; requestSchema: string; responseSchema: string; requestTemplate: string; mutating: boolean; validateOnly: boolean; restriction?: "sensitive" | "billing" | null };
type Section = SpecialistSection | "overview" | GoogleSection | "productInsights" | "advancedReports" | "shoppingDiagnostics" | "operations" | "planning" | "customerMatch" | "reports" | "api";

const NAV: Array<{ id: Section; label: string; group: string; icon: string }> = [
  { id: "overview", label: "Tổng quan", group: "TÀI KHOẢN", icon: "◫" },
  { id: "campaigns", label: "Chiến dịch", group: "QUẢN LÝ QUẢNG CÁO", icon: "◎" },
  { id: "adGroups", label: "Nhóm quảng cáo", group: "QUẢN LÝ QUẢNG CÁO", icon: "▤" },
  { id: "ads", label: "Quảng cáo", group: "QUẢN LÝ QUẢNG CÁO", icon: "▣" },
  { id: "keywords", label: "Từ khóa & nhắm mục tiêu", group: "QUẢN LÝ QUẢNG CÁO", icon: "⌕" },
  { id: "campaignNegatives", label: "Từ khóa loại trừ", group: "QUẢN LÝ QUẢNG CÁO", icon: "⊘" },
  { id: "assetGroups", label: "Nhóm thành phần", group: "QUẢN LÝ QUẢNG CÁO", icon: "▦" },
  { id: "assets", label: "Tài sản quảng cáo", group: "QUẢN LÝ QUẢNG CÁO", icon: "◇" },
  { id: "campaignAssets", label: "Tài sản theo chiến dịch", group: "QUẢN LÝ QUẢNG CÁO", icon: "◇" },
  { id: "budgets", label: "Ngân sách & giá thầu", group: "QUẢN LÝ QUẢNG CÁO", icon: "₫" },
  { id: "products", label: "Sản phẩm Shopping", group: "ĐỐI TƯỢNG & PHÂN TÍCH", icon: "▧" },
  { id: "listingGroups", label: "Nhóm sản phẩm Shopping & PMax", group: "ĐỐI TƯỢNG & PHÂN TÍCH", icon: "▦" },
  { id: "policyHealth", label: "Chính sách & phân phối", group: "ĐỐI TƯỢNG & PHÂN TÍCH", icon: "!" },
  { id: "targetSchedule", label: "Nhắm mục tiêu & lịch", group: "ĐỐI TƯỢNG & PHÂN TÍCH", icon: "◷" },
  { id: "productInsights", label: "Phân tích sản phẩm", group: "ĐỐI TƯỢNG & PHÂN TÍCH", icon: "▥" },
  { id: "shoppingDiagnostics", label: "Chẩn đoán Shopping", group: "ĐỐI TƯỢNG & PHÂN TÍCH", icon: "!" },
  { id: "searchTerms", label: "Cụm từ tìm kiếm", group: "ĐỐI TƯỢNG & PHÂN TÍCH", icon: "⌕" },
  { id: "audiences", label: "Đối tượng", group: "ĐỐI TƯỢNG & PHÂN TÍCH", icon: "♙" },
  { id: "customerMatch", label: "Danh sách khách hàng", group: "ĐỐI TƯỢNG & PHÂN TÍCH", icon: "♙" },
  { id: "locations", label: "Khu vực", group: "ĐỐI TƯỢNG & PHÂN TÍCH", icon: "◎" },
  { id: "locationTargets", label: "Thiết lập khu vực", group: "ĐỐI TƯỢNG & PHÂN TÍCH", icon: "⌖" },
  { id: "languages", label: "Ngôn ngữ", group: "ĐỐI TƯỢNG & PHÂN TÍCH", icon: "文" },
  { id: "devices", label: "Thiết bị", group: "ĐỐI TƯỢNG & PHÂN TÍCH", icon: "▣" },
  { id: "conversions", label: "Chuyển đổi", group: "ĐO LƯỜNG", icon: "↗" },
  { id: "recommendations", label: "Đề xuất tối ưu", group: "ĐO LƯỜNG", icon: "✦" },
  { id: "reports", label: "Báo cáo tùy chỉnh", group: "ĐO LƯỜNG", icon: "▥" },
  { id: "advancedReports", label: "Thời gian, kênh & trang đích", group: "ĐO LƯỜNG", icon: "▦" },
  { id: "savedReports", label: "Báo cáo lưu sẵn & cảnh báo", group: "ĐO LƯỜNG", icon: "◷" },
  { id: "planning", label: "Lập kế hoạch từ khóa", group: "ĐO LƯỜNG", icon: "⌕" },
  { id: "operations", label: "Thiết lập nâng cao", group: "QUẢN TRỊ", icon: "⚙" },
  { id: "history", label: "Lịch sử thay đổi", group: "ĐO LƯỜNG", icon: "◷" },
  { id: "api", label: "Danh mục API nâng cao", group: "DÀNH CHO QUẢN TRỊ", icon: "⌘" },
];

const PRESETS: Partial<Record<Section, { title: string; intro: string; query: string }>> = {
  campaigns: { title: "Chiến dịch", intro: "Theo dõi trạng thái và hiệu quả các chiến dịch trong 30 ngày gần nhất.", query: "SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, campaign.start_date, campaign.end_date, metrics.impressions, metrics.clicks, metrics.cost_micros FROM campaign WHERE segments.date DURING LAST_30_DAYS ORDER BY metrics.impressions DESC LIMIT 200" },
  adGroups: { title: "Nhóm quảng cáo", intro: "Xem nhóm quảng cáo thuộc từng chiến dịch và số liệu hiệu quả.", query: "SELECT campaign.name, ad_group.id, ad_group.name, ad_group.status, metrics.impressions, metrics.clicks, metrics.cost_micros FROM ad_group WHERE segments.date DURING LAST_30_DAYS ORDER BY metrics.impressions DESC LIMIT 200" },
  ads: { title: "Quảng cáo", intro: "Xem mẫu quảng cáo, loại quảng cáo và hiệu quả trong kỳ.", query: "SELECT campaign.name, ad_group.name, ad_group_ad.ad.id, ad_group_ad.ad.type, ad_group_ad.status, metrics.impressions, metrics.clicks FROM ad_group_ad WHERE segments.date DURING LAST_30_DAYS LIMIT 200" },
  keywords: { title: "Từ khóa & nhắm mục tiêu", intro: "Kiểm tra từ khóa, kiểu khớp và trạng thái trong các nhóm quảng cáo.", query: "SELECT campaign.name, ad_group.name, ad_group_criterion.criterion_id, ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type, ad_group_criterion.status, metrics.impressions, metrics.clicks FROM ad_group_criterion WHERE ad_group_criterion.type = 'KEYWORD' AND segments.date DURING LAST_30_DAYS ORDER BY metrics.impressions DESC LIMIT 200" },
  assets: { title: "Tài sản quảng cáo", intro: "Xem nội dung văn bản, hình ảnh và tài sản được dùng trong quảng cáo.", query: "SELECT asset.id, asset.name, asset.type, asset.resource_name FROM asset LIMIT 200" },
  budgets: { title: "Ngân sách & giá thầu", intro: "Kiểm tra hạn mức ngân sách và trạng thái phân bổ theo chiến dịch.", query: "SELECT campaign_budget.id, campaign_budget.name, campaign_budget.amount_micros, campaign_budget.status FROM campaign_budget LIMIT 200" },
  conversions: { title: "Chuyển đổi", intro: "Theo dõi các hành động chuyển đổi đã khai báo trong tài khoản Ads.", query: "SELECT conversion_action.id, conversion_action.name, conversion_action.type, conversion_action.status, conversion_action.category FROM conversion_action LIMIT 200" },
  recommendations: { title: "Đề xuất tối ưu", intro: "Xem các đề xuất Google Ads trả về. GEME không tự áp dụng đề xuất.", query: "SELECT recommendation.type, recommendation.resource_name FROM recommendation LIMIT 200" },
  reports: { title: "Báo cáo & GAQL", intro: "Tự chỉnh truy vấn GAQL để xem các trường báo cáo khác của Google Ads.", query: "SELECT campaign.id, campaign.name, campaign.status, metrics.impressions, metrics.clicks, metrics.cost_micros FROM campaign WHERE segments.date DURING LAST_30_DAYS ORDER BY metrics.impressions DESC LIMIT 200" },
};

const asText = (value: unknown) => typeof value === "string" ? value : value == null ? "" : String(value);
const humanize = (value: string) => value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[._]/g, " ").replace(/\b\w/g, (letter) => letter.toLocaleUpperCase("vi"));
const flatten = (value: unknown, prefix = "", depth = 0): Array<[string, unknown]> => {
  if (depth > 2 || value == null || typeof value !== "object" || Array.isArray(value)) return prefix ? [[prefix, value]] : [];
  return Object.entries(value).flatMap(([key, child]) => flatten(child, prefix ? `${prefix}.${key}` : key, depth + 1));
};
const displayValue = (key: string, value: unknown) => {
  if (value == null || value === "") return "—";
  if (/micros$/i.test(key) && /^-?\d+$/.test(String(value))) return new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(Number(value) / 1_000_000);
  if (typeof value === "object") return JSON.stringify(value);
  return asText(value);
};

export default function GoogleAdsWorkspace({ request, canManage }: Props) {
  const [section, setSection] = useState<Section>("overview");
  const [status, setStatus] = useState<Status | null>(null);
  const [accounts, setAccounts] = useState<AdsAccount[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [statusError, setStatusError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [pageToken, setPageToken] = useState("");
  const [nextPageToken, setNextPageToken] = useState("");
  const [pageHistory, setPageHistory] = useState<string[]>([]);
  const [query, setQuery] = useState(PRESETS.campaigns!.query);
  const [lastUpdated, setLastUpdated] = useState("");
  const [catalog, setCatalog] = useState<ApiMethod[]>([]);
  const [catalogCount, setCatalogCount] = useState(0);
  const [catalogSearch, setCatalogSearch] = useState("");
  const [selectedMethodId, setSelectedMethodId] = useState("");
  const [catalogBusy, setCatalogBusy] = useState(false);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [apiResult, setApiResult] = useState<unknown>(null);
  const [apiError, setApiError] = useState("");
  const [pathParams, setPathParams] = useState<Record<string, string>>({});
  const [queryParams, setQueryParams] = useState<Record<string, string>>({});
  const [bodyText, setBodyText] = useState("{}");
  const [confirmation, setConfirmation] = useState("");
  const [executing, setExecuting] = useState(false);
  const [campaignModalOpen, setCampaignModalOpen] = useState(false);
  const [euDeclaration, setEuDeclaration] = useState("");
  const [location, setLocation] = useState({ resource: GOOGLE_VIETNAM_LOCATION, name: "Việt Nam" });
  const [campaignType, setCampaignType] = useState<"SEARCH" | "SHOPPING" | "PMAX" | "DISPLAY" | "DEMAND_GEN">("SEARCH");
  const [visualDraft, setVisualDraft] = useState<VisualDraft>({ business: "GEME", landscape: "", square: "", logo: "", longHeadline: "Khám phá trang sức đá quý GEME" });
  const [goal, setGoal] = useState<"sales" | "leads" | "traffic">("sales");
  const [shoppingDraft, setShoppingDraft] = useState({ merchant: "", feed: "", priority: "0", cpc: "", url: "https://geme.vn" });
  const [campaignDraft, setCampaignDraft] = useState({ name: "", budget: "", landingUrl: "https://geme.vn", adGroup: "Nhóm quảng cáo 1", keywords: "trang sức bạc\ntrang sức đá quý\nđá quý tự nhiên", headline1: "Trang sức đá quý GEME", headline2: "Đá tự nhiên, thiết kế tinh tế", headline3: "Khám phá bộ sưu tập GEME", description1: "Khám phá trang sức bạc và đá quý tự nhiên tại GEME.", description2: "Xem thông tin sản phẩm, giá bán và chính sách giao hàng rõ ràng." });
  const [campaignPreview, setCampaignPreview] = useState<unknown>(null);
  const [validatedCampaignBody, setValidatedCampaignBody] = useState("");
  const [campaignError, setCampaignError] = useState("");
  const [campaignPhrase, setCampaignPhrase] = useState("");
  const [campaignBusy, setCampaignBusy] = useState(false);

  const selectedMethod = useMemo(() => catalog.find((method) => method.id === selectedMethodId) || null, [catalog, selectedMethodId]);
  const selectedRestrictionEnabled = !selectedMethod?.restriction || (selectedMethod.restriction === "sensitive" ? Boolean(status?.sensitiveDataEnabled) : Boolean(status?.billingOperationsEnabled));
  const visibleNav = useMemo(() => {
    const groups = [...new Set(NAV.map((item) => item.group))];
    return groups.map((group) => ({ group, items: NAV.filter((item) => item.group === group) }));
  }, []);

  const loadStatus = useCallback(async () => {
    setStatusError("");
    try { setStatus(await request("admin/marketing/google-ads/status") as Status); }
    catch (reason) { setStatusError(reason instanceof Error ? reason.message : "Không đọc được cấu hình Google Ads."); }
  }, [request]);

  const loadAccounts = useCallback(async () => {
    try {
      const result = await request("admin/marketing/google-ads/accounts");
      const nextAccounts = Array.isArray(result.accounts) ? result.accounts as AdsAccount[] : [];
      setStatusError("");
      setAccounts(nextAccounts);
      setSelectedCustomerId((current) => current && nextAccounts.some((account) => account.id === current) ? current : status?.customerId || nextAccounts[0]?.id || "");
    } catch (reason) {
      setAccounts(status?.customerId ? [{ id: status.customerId, resourceName: `customers/${status.customerId}` }] : []);
      setStatusError(reason instanceof Error ? reason.message : "Không xác minh được danh sách tài khoản Google Ads.");
    }
  }, [request, status?.customerId]);

  const loadCatalog = useCallback(async (search = "") => {
    setCatalogBusy(true); setApiError("");
    try {
      const result = await request(`admin/marketing/google-ads/api-catalog${search ? `?search=${encodeURIComponent(search)}` : ""}`);
      setCatalog(result.methods || []); setCatalogCount(result.count || 0);
    } catch (reason) { setApiError(reason instanceof Error ? reason.message : "Không tải được danh mục Google Ads API."); }
    finally { setCatalogBusy(false); }
  }, [request]);

  useEffect(() => { void loadStatus(); }, [loadStatus]);
  useEffect(() => { if (status?.connected) void loadAccounts(); }, [status?.connected, loadAccounts]);
  useEffect(() => { if (status?.customerId && !selectedCustomerId) setSelectedCustomerId(status.customerId); }, [status?.customerId, selectedCustomerId]);
  useEffect(() => { setRows([]); setPageToken(""); setNextPageToken(""); setPageHistory([]); }, [selectedCustomerId]);
  useEffect(() => {
    if (section === "api" && catalog.length === 0) void loadCatalog();
    if (PRESETS[section]) setQuery(PRESETS[section]!.query);
    setRows([]); setError(""); setPageToken(""); setNextPageToken(""); setPageHistory([]); setApiResult(null); setApiError(""); setConfirmation("");
  }, [section, catalog.length, loadCatalog]);

  useEffect(() => {
    if (!selectedMethod) return;
    const placeholders = [...selectedMethod.path.matchAll(/\{\+?([A-Za-z][A-Za-z0-9_]*)\}/g)].map((match) => match[1]);
    setPathParams(Object.fromEntries(placeholders.map((name) => [name, name.toLowerCase() === "customerid" ? selectedCustomerId || status?.customerId || "" : ""])));
    const params = Object.entries(selectedMethod.parameters || {}).filter(([, parameter]) => parameter.location === "query");
    setQueryParams(Object.fromEntries(params.filter(([, parameter]) => parameter.required).map(([name]) => [name, ""])));
    setBodyText(selectedMethod.requestTemplate || "{}");
    setApiResult(null); setApiError(""); setConfirmation("");
  }, [selectedMethod, selectedCustomerId, status?.customerId]);

  const loadRows = async (queryValue = query, token = "") => {
    if (!status?.configured) { setError("Cần cấu hình tài khoản Google Ads trên API trước khi tải dữ liệu."); return; }
    if (!token) setPageHistory([]);
    setBusy(true); setError(""); setRows([]);
    try {
      const result = await request("admin/marketing/google-ads/query", "POST", { query: queryValue, pageToken: token, customerId: selectedCustomerId });
      setRows(Array.isArray(result.results) ? result.results : []); setPageToken(token); setNextPageToken(typeof result.nextPageToken === "string" ? result.nextPageToken : ""); setLastUpdated(new Date().toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" }));
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Google Ads chưa trả dữ liệu cho truy vấn này."); }
    finally { setBusy(false); }
  };

  const loadNextPage = () => {
    if (!nextPageToken) return;
    setPageHistory((history) => [...history, pageToken]);
    void loadRows(query, nextPageToken);
  };

  const loadPreviousPage = () => {
    const previousToken = pageHistory.at(-1);
    if (previousToken == null) return;
    setPageHistory((history) => history.slice(0, -1));
    void loadRows(query, previousToken);
  };

  const runPreview = async () => {
    if (!selectedMethod) return;
    setPreviewBusy(true); setApiError(""); setApiResult(null); setConfirmation("");
    try {
      const parsedBody = JSON.parse(bodyText || "{}");
      const result = await request("admin/marketing/google-ads/api-preview", "POST", { methodId: selectedMethod.id, pathParams: { ...pathParams, customerId: selectedCustomerId || status?.customerId || "" }, queryParams, body: parsedBody });
      setApiResult(result);
    } catch (reason) { setApiError(reason instanceof Error ? reason.message : "Không xem trước được yêu cầu API."); }
    finally { setPreviewBusy(false); }
  };

  const runMutation = async () => {
    if (!selectedMethod) return;
    setExecuting(true); setApiError("");
    try {
      const parsedBody = JSON.parse(bodyText || "{}");
      const result = await request("admin/marketing/google-ads/api-execute", "POST", { methodId: selectedMethod.id, pathParams: { ...pathParams, customerId: selectedCustomerId || status?.customerId || "" }, queryParams, body: parsedBody, confirmation });
      setApiResult(result); setConfirmation("");
    } catch (reason) { setApiError(reason instanceof Error ? reason.message : "Google Ads không nhận thay đổi."); }
    finally { setExecuting(false); }
  };

  const buildCampaignRequest = () => {
    const customerId = selectedCustomerId || status?.customerId;
    const name = campaignDraft.name.trim();
    const budget = Number(campaignDraft.budget);
    const url = campaignDraft.landingUrl.trim();
    const keywords = campaignDraft.keywords.split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
    const headlines = [campaignDraft.headline1, campaignDraft.headline2, campaignDraft.headline3].map((value) => value.trim()).filter(Boolean);
    const descriptions = [campaignDraft.description1, campaignDraft.description2].map((value) => value.trim()).filter(Boolean);
    if (!customerId || !name || name.length > 128 || !Number.isFinite(budget) || budget <= 0 || !Number.isSafeInteger(Math.round(budget * 1_000_000))) throw new Error("Nhập tên chiến dịch và ngân sách/ngày hợp lệ theo tiền tệ tài khoản.");
    if (!["DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING", "CONTAINS_EU_POLITICAL_ADVERTISING"].includes(euDeclaration)) throw new Error("Chọn khai báo quảng cáo chính trị tại EU.");
    if (campaignType === "SHOPPING") return googleShoppingCampaign(customerId, { ...shoppingDraft, name, budget: campaignDraft.budget, group: campaignDraft.adGroup, declaration: euDeclaration, location: location.resource });
    if (campaignType === "PMAX") return googlePmaxRetailCampaign(customerId, { ...shoppingDraft, name, budget: campaignDraft.budget, group: campaignDraft.adGroup, declaration: euDeclaration, location: location.resource });
    if (campaignType === "DISPLAY" || campaignType === "DEMAND_GEN") return googleVisualCampaign(customerId, campaignType, visualDraft, { name, budget, group: campaignDraft.adGroup, url, headlines, descriptions, declaration: euDeclaration, location: location.resource, goal });
    let parsedUrl: URL;
    try { parsedUrl = new URL(url); } catch { throw new Error("Đường dẫn trang đích chưa hợp lệ."); }
    if (parsedUrl.protocol !== "https:") throw new Error("Trang đích phải bắt đầu bằng https://.");
    if (keywords.length < 1 || keywords.length > 10) throw new Error("Nhập từ 1 đến 10 từ khóa, mỗi từ khóa một dòng.");
    if (headlines.length < 3 || headlines.some((value) => value.length > 30)) throw new Error("Quảng cáo tìm kiếm cần 3 tiêu đề, mỗi tiêu đề tối đa 30 ký tự.");
    if (descriptions.length < 2 || descriptions.some((value) => value.length > 90)) throw new Error("Cần 2 mô tả, mỗi mô tả tối đa 90 ký tự.");
    const budgetResource = `customers/${customerId}/campaignBudgets/-1`;
    const campaignResource = `customers/${customerId}/campaigns/-2`;
    const adGroupResource = `customers/${customerId}/adGroups/-3`;
    return {
      partialFailure: false,
      mutateOperations: [
        { campaignBudgetOperation: { create: { resourceName: budgetResource, name: `${name} - ngân sách`, amountMicros: String(Math.round(budget * 1_000_000)), deliveryMethod: "STANDARD", explicitlyShared: false } } },
        { campaignOperation: { create: { resourceName: campaignResource, name, status: "PAUSED", advertisingChannelType: "SEARCH", containsEuPoliticalAdvertising: euDeclaration, geoTargetTypeSetting: { positiveGeoTargetType: "PRESENCE" }, campaignBudget: budgetResource, networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: false, targetPartnerSearchNetwork: false }, ...(goal === "sales" ? { maximizeConversionValue: {} } : goal === "leads" ? { maximizeConversions: {} } : { targetSpend: {} }) } } },
        googleCampaignLocation(customerId, campaignResource, location.resource),
        { adGroupOperation: { create: { resourceName: adGroupResource, campaign: campaignResource, name: campaignDraft.adGroup.trim() || "Nhóm quảng cáo 1", status: "PAUSED", type: "SEARCH_STANDARD" } } },
        ...keywords.map((text) => ({ adGroupCriterionOperation: { create: { adGroup: adGroupResource, status: "PAUSED", keyword: { text, matchType: "PHRASE" } } } })),
        { adGroupAdOperation: { create: { adGroup: adGroupResource, status: "PAUSED", ad: { finalUrls: [parsedUrl.toString()], responsiveSearchAd: { headlines: headlines.map((text) => ({ text })), descriptions: descriptions.map((text) => ({ text })) } } } } },
      ],
    };
  };

  const previewCampaign = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setCampaignBusy(true); setCampaignError(""); setCampaignPreview(null); setCampaignPhrase("");
    try {
      const body = buildCampaignRequest();
      const result = await request("admin/marketing/google-ads/api-preview", "POST", { methodId: "customers.googleAds.mutate", pathParams: { customerId: selectedCustomerId || status?.customerId || "" }, body });
      setValidatedCampaignBody(result.kind === "validated_preview" ? JSON.stringify(body) : "");
      setCampaignPreview(result);
    } catch (reason) { setCampaignError(reason instanceof Error ? reason.message : "Không kiểm tra được cấu hình chiến dịch."); }
    finally { setCampaignBusy(false); }
  };

  const executeCampaign = async () => {
    setCampaignBusy(true); setCampaignError("");
    try {
      const body = buildCampaignRequest();
      if (!validatedCampaignBody || JSON.stringify(body) !== validatedCampaignBody) { setCampaignPreview(null); throw new Error("Nội dung đã thay đổi. Vui lòng kiểm tra lại với Google."); }
      const result = await request("admin/marketing/google-ads/api-execute", "POST", { methodId: "customers.googleAds.mutate", pathParams: { customerId: selectedCustomerId || status?.customerId || "" }, body, confirmation: campaignPhrase });
      setCampaignPreview(result); setCampaignPhrase("");
    } catch (reason) { setCampaignError(reason instanceof Error ? reason.message : "Không tạo được chiến dịch."); }
    finally { setCampaignBusy(false); }
  };

  const preset = PRESETS[section];
  const heading = NAV.find((item) => item.id === section)?.label || "Google Ads";
  const resultRows = rows.map((row) => flatten(row));
  const columns = [...new Set(resultRows.flatMap((row) => row.map(([key]) => key)))].slice(0, 14);
  const confirmationPhrase = selectedMethod ? `XÁC NHẬN ${selectedMethod.id}` : "";

  return <section className={styles.shell}>
    <header className={styles.topbar}>
      <div className={styles.brand}><span className={styles.brandIcon}>G</span><span><strong>Google Ads</strong><small>GEME · Kết nối quảng cáo</small></span></div>
      <div className={styles.topActions}><span className={`${styles.connection} ${status?.connected ? styles.online : ""}`}><i />{statusError ? "Lỗi kết nối API" : googleConnectionLabel(status?.connection)}</span><a href="https://ads.google.com/" target="_blank" rel="noreferrer">Mở Google Ads ↗</a><button type="button" onClick={() => void loadStatus()}>Làm mới</button></div>
    </header>

    <div className={styles.layout}>
      <aside className={styles.sidebar}>
        {visibleNav.map(({ group, items }) => <div className={styles.navGroup} key={group}><span>{group}</span>{items.map((item) => <button key={item.id} type="button" className={section === item.id ? styles.activeNav : ""} onClick={() => setSection(item.id)}><i>{item.icon}</i>{item.label}{item.id === "api" && <b>API</b>}</button>)}</div>)}
        <div className={styles.sideFoot}><span>Phiên bản API</span><strong>{status?.apiVersion || "v26"}</strong><small>{catalogCount ? `${catalogCount} phương thức trong danh mục` : "Danh mục chính thức Google Ads"}</small></div>
      </aside>

      <main className={styles.main}>
        <div className={styles.pageHeading}><div><span className={styles.eyebrow}>QUẢN LÝ QUẢNG CÁO · GEME</span><h1>{heading}</h1><p>{section in GOOGLE_VIEWS ? `Theo dõi và quản lý ${GOOGLE_VIEWS[section as GoogleSection].name.toLocaleLowerCase("vi")} trong tài khoản Google Ads.` : preset?.intro || (section === "api" ? "Tra cứu và thao tác với các phương thức Google Ads nâng cao." : "Tổng hợp trạng thái kết nối và các chỉ số hoạt động của tài khoản.")}</p></div><div className={styles.accountBadge}><label htmlFor="ads-customer-select">Tài khoản Google Ads</label><select id="ads-customer-select" value={selectedCustomerId} onChange={(event) => setSelectedCustomerId(event.target.value)} disabled={!status?.connected}><option value="">Chưa cấu hình</option>{status?.customerId && !accounts.some((account) => account.id === status.customerId) && <option value={status.customerId}>{status.customerId}</option>}{accounts.map((account) => <option key={account.id} value={account.id}>{account.id}</option>)}</select>{status?.loginCustomerId && <small>Truy cập qua MCC {status.loginCustomerId}</small>}</div></div>

        {status && <p>Google Ads · {googleConnectionLabel(status.connection)} · {googleVerificationTime(status.connection)}</p>}
        {status && !status.configured && <section className={styles.setupNotice}><div className={styles.noticeMark}>!</div><div><strong>Cần hoàn tất kết nối Google Ads</strong><p>Thông tin bí mật chỉ được lưu trong môi trường API. Không nhập khóa vào trình duyệt hoặc phần Cài đặt Admin.</p><div className={styles.missing}>{status.missing.map((name) => <code key={name}>{name}</code>)}</div></div></section>}
        {statusError && <div className={styles.error} role="alert">{statusError}</div>}

        {section === "overview" && <>
          <GoogleAdsOverview request={request} customerId={selectedCustomerId} configured={Boolean(status?.configured)} navigate={setSection}/>
          <div className={styles.summaryGrid}><article><span>Quyền API</span><strong>{status?.configured ? "Đã cấu hình" : "Chưa kết nối"}</strong><small>Quyền production do Google Cloud project quyết định</small></article><article><span>Tài khoản quảng cáo</span><strong>{selectedCustomerId || "—"}</strong><small>{status?.loginCustomerId ? `Truy cập qua MCC ${status.loginCustomerId}` : "Tài khoản Ads GEME"}</small></article><article><span>Phạm vi quản lý</span><strong>{status?.mutationsEnabled ? "Được bật" : "Đang khóa"}</strong><small>Thay đổi thật cần quyền riêng và xác nhận</small></article><article><span>Danh mục API</span><strong>{catalogCount || "Chưa tải"}</strong><small>Đếm trực tiếp theo Discovery API v26</small></article></div>
          <div className={styles.cardGrid}><section className={styles.card}><div className={styles.cardIcon}>▤</div><h2>Quản lý chiến dịch</h2><p>Xem chiến dịch, nhóm quảng cáo, mẫu quảng cáo, từ khóa, tài sản và ngân sách.</p><button type="button" onClick={() => setSection("campaigns")}>Mở chiến dịch <span>→</span></button></section><section className={styles.card}><div className={styles.cardIcon}>▥</div><h2>Đo lường & báo cáo</h2><p>Xem chuyển đổi, đề xuất và tự tạo truy vấn báo cáo GAQL.</p><button type="button" onClick={() => setSection("reports")}>Mở báo cáo <span>→</span></button></section><section className={styles.card}><div className={styles.cardIcon}>⌘</div><h2>API nâng cao</h2><p>Danh mục phương thức API đầy đủ; có xem trước, kiểm tra và xác nhận riêng cho thao tác ghi.</p><button type="button" onClick={() => setSection("api")}>Mở danh mục API <span>→</span></button></section></div>
          <section className={styles.infoPanel}><h2>Phạm vi và an toàn</h2><ul><li>Google Ads API phiên bản hiện tại: <strong>{status?.apiVersion || "v26"}</strong>; quyền production phụ thuộc trạng thái phê duyệt của Google Cloud project.</li><li>Đọc số liệu không thay đổi chiến dịch. Thao tác ghi bị khóa mặc định tại cấu hình API.</li><li>Gửi thay đổi yêu cầu quyền Admin <code>googleAds.manage</code>, bật cấu hình riêng và nhập câu xác nhận cho đúng phương thức.</li><li>Một số tính năng Google Ads chỉ dùng được khi tài khoản đủ điều kiện hoặc được Google mở quyền.</li></ul></section>
        </>}

        {section in GOOGLE_VIEWS && <GoogleAdsManager key={section} section={section as GoogleSection} customerId={selectedCustomerId} request={request} configured={Boolean(status?.configured)} canManage={canManage} mutationsEnabled={Boolean(status?.mutationsEnabled)} navigate={setSection} createCampaign={() => { setCampaignModalOpen(true); setCampaignPreview(null); setCampaignError(""); setEuDeclaration(""); setCampaignType("SEARCH"); setShoppingDraft({ merchant: "", feed: "", priority: "0", cpc: "", url: "https://geme.vn" }); }}/>}
        {(["listingGroups","policyHealth","targetSchedule","savedReports"] as string[]).includes(section) && <GoogleAdsSpecialist key={section} section={section as SpecialistSection} request={request} customerId={selectedCustomerId} configured={Boolean(status?.configured)} canManage={canManage} mutationsEnabled={Boolean(status?.mutationsEnabled)}/>}
        {section === "reports" && <GoogleAdsReports request={request} customerId={selectedCustomerId} configured={Boolean(status?.configured)}/>}
{section === "productInsights" && <GoogleProductInsightsPanel request={request} customerId={selectedCustomerId} configured={Boolean(status?.configured)}/>}
        {(section === "advancedReports" || section === "shoppingDiagnostics") && <GoogleAdvancedPanel key={section} request={request} customerId={selectedCustomerId} configured={Boolean(status?.configured)} diagnostics={section === "shoppingDiagnostics"}/>}
        {section === "operations" && <GoogleOperationsPanel request={request} customerId={selectedCustomerId} configured={Boolean(status?.configured)} canManage={canManage} mutationsEnabled={Boolean(status?.mutationsEnabled)} billingEnabled={Boolean(status?.billingOperationsEnabled)} initial="goals"/>}
        {section === "planning" && <><GooglePlanningPanel request={request} customerId={selectedCustomerId} configured={Boolean(status?.configured)}/><GoogleAudiencePlanning request={request} customerId={selectedCustomerId} configured={Boolean(status?.configured)}/></>}
        {section === "customerMatch" && <GoogleCustomerMatchPanel request={request} canManage={canManage}/>}
        {section === "reports" && preset && <details className={styles.queryDetails}><summary>Báo cáo nâng cao bằng GAQL</summary><section className={styles.dataPanel}>
          <div className={styles.panelHeader}><div><h2>{preset.title}</h2><p>{preset.intro}</p></div><div className={styles.panelActions}><button type="button" onClick={() => void loadRows()} disabled={busy || !status?.configured}>{busy ? "Đang tải…" : "Tải dữ liệu"}</button></div></div>
          {section === "reports" && <label className={styles.queryLabel}>Truy vấn GAQL<textarea value={query} onChange={(event) => setQuery(event.target.value)} spellCheck={false}/><small>Chỉ cho phép truy vấn SELECT. Mỗi trang theo giới hạn cố định của Google (tối đa 10.000 dòng); GEME hỗ trợ đi trang bằng token của Google. Giá trị *_micros được quy đổi về đơn vị tiền tệ.</small></label>}
          {section !== "reports" && <details className={styles.queryDetails}><summary>Xem truy vấn GAQL của mục này</summary><code>{preset.query}</code></details>}
          {error && <div className={styles.error} role="alert">{error}</div>}
          <div className={styles.tableWrap}><table><thead><tr>{columns.length ? columns.map((column) => <th key={column}>{humanize(column.split(".").at(-1) || column)}</th>) : <th>Dữ liệu</th>}</tr></thead><tbody>{resultRows.length ? resultRows.map((row, index) => <tr key={index}>{columns.map((column) => <td key={column}>{displayValue(column, row.find(([key]) => key === column)?.[1])}</td>)}</tr>) : <tr><td className={styles.empty} colSpan={Math.max(1, columns.length)}>{busy ? "Đang lấy dữ liệu từ Google Ads…" : "Chưa có dữ liệu. Kết nối tài khoản rồi tải dữ liệu."}</td></tr>}</tbody></table></div>
          <div className={styles.tableFooter}><span>{rows.length} dòng{lastUpdated ? ` · Cập nhật ${lastUpdated}` : ""}</span><div className={styles.pagination}><button type="button" onClick={loadPreviousPage} disabled={busy || pageHistory.length === 0}>Trang trước</button><button type="button" onClick={loadNextPage} disabled={busy || !nextPageToken}>Trang sau</button><span>Google Ads API · {status?.apiVersion || "v26"}</span></div></div>
        </section></details>}

        {section === "api" && <section className={styles.apiPanel}>
          <div className={styles.panelHeader}><div><h2>API Explorer Google Ads</h2><p>Danh sách lấy từ Discovery API chính thức, có thể tìm kiếm theo tên dịch vụ hoặc thao tác.</p></div><button type="button" onClick={() => void loadCatalog(catalogSearch)} disabled={catalogBusy}>{catalogBusy ? "Đang tải…" : "Làm mới danh mục"}</button></div>
          <div className={styles.apiLayout}>
            <div className={styles.methodBrowser}><form className={styles.searchBox} onSubmit={(event) => { event.preventDefault(); void loadCatalog(catalogSearch); }}><input value={catalogSearch} onChange={(event) => setCatalogSearch(event.target.value)} placeholder="Tìm campaign, budget, conversion…"/><button aria-label="Tìm">⌕</button></form><div className={styles.methodCount}>{catalogBusy ? "Đang đọc danh mục…" : `${catalog.length} / ${catalogCount} phương thức`}</div><div className={styles.methodList}>{catalog.map((method) => <button type="button" key={method.id} className={selectedMethodId === method.id ? styles.methodActive : ""} onClick={() => setSelectedMethodId(method.id)}><span className={styles.methodTags}><small>{method.httpMethod}</small>{method.mutating && <b>Ghi dữ liệu</b>}{method.restriction && <em>{method.restriction === "sensitive" ? "Dữ liệu khách" : "Thanh toán"}</em>}</span><strong>{method.operation}</strong><span>{method.service}</span></button>)}</div></div>
            <div className={styles.methodDetail}>
              {!selectedMethod && <div className={styles.emptyMethod}><span>⌘</span><h3>Chọn một phương thức API</h3><p>Danh mục này bao gồm cả truy vấn, tra cứu, gợi ý, tải dữ liệu và các phương thức tạo/sửa/xóa mà Google công bố. Quyền chạy thực tế còn phụ thuộc tài khoản Ads.</p></div>}
              {selectedMethod && <>
                <div className={styles.methodTitle}><div><div className={styles.methodTags}><small>{selectedMethod.httpMethod}</small>{selectedMethod.mutating ? <b>Thay đổi dữ liệu</b> : <em>Chỉ đọc / truy vấn</em>}</div><h3>{selectedMethod.operation}</h3><code>{selectedMethod.id}</code></div></div>
                <p className={styles.methodDescription}>{selectedMethod.description}</p>
                {selectedMethod.restriction && <div className={styles.restrictionNotice}><strong>{selectedMethod.restriction === "sensitive" ? "API có thể xử lý dữ liệu định danh khách hàng" : "API có thể đọc hoặc thay đổi thông tin thanh toán"}</strong><span>Nhóm này đang khóa mặc định; cần được cấp quyền riêng và bật cấu hình ở API trước khi gửi lên Google.</span></div>}
                <div className={styles.endpoint}><span>Endpoint</span><code>{selectedMethod.path}</code></div>
                {Object.keys(pathParams).length > 0 && <div className={styles.parameterGrid}>{Object.keys(pathParams).map((name) => <label key={name}>{humanize(name)}<input value={pathParams[name]} onChange={(event) => setPathParams((old) => ({ ...old, [name]: event.target.value }))} placeholder={name.toLowerCase() === "customerid" ? status?.customerId || "Customer ID được khóa theo cấu hình" : "Nhập giá trị"} disabled={name.toLowerCase() === "customerid"}/></label>)}</div>}
                {Object.entries(selectedMethod.parameters || {}).some(([, parameter]) => parameter.location === "query") && <div className={styles.parameterGrid}>{Object.entries(selectedMethod.parameters || {}).filter(([, parameter]) => parameter.location === "query").map(([name, parameter]) => <label key={name}>{humanize(name)}{parameter.required && <i>*</i>}<input value={queryParams[name] || ""} onChange={(event) => setQueryParams((old) => ({ ...old, [name]: event.target.value }))} placeholder={parameter.description || "Không bắt buộc"}/></label>)}</div>}
                {selectedMethod.httpMethod !== "GET" && <label className={styles.queryLabel}>Nội dung yêu cầu JSON<textarea value={bodyText} onChange={(event) => setBodyText(event.target.value)} spellCheck={false}/><small>{selectedMethod.requestSchema ? `Kiểu dữ liệu: ${selectedMethod.requestSchema}` : "Phương thức này không yêu cầu nội dung JSON."}</small></label>}
                <div className={styles.methodActions}><button type="button" onClick={() => void runPreview()} disabled={previewBusy}>{previewBusy ? "Đang kiểm tra…" : selectedMethod.mutating ? selectedMethod.validateOnly ? "Kiểm tra trước (validateOnly)" : "Xem trước nội dung" : "Chạy phương thức"}</button>{selectedMethod.mutating && <span>Không ghi dữ liệu ở bước xem trước.</span>}</div>
                {selectedMethod.mutating && <div className={styles.mutationGate}><strong>{!selectedRestrictionEnabled ? "Nhóm API này đang khóa riêng" : status?.mutationsEnabled ? canManage ? "Được phép gửi khi xác nhận" : "Tài khoản của bạn chưa có quyền gửi" : "Đang khóa thay đổi thật"}</strong><p>Để bật gửi, cần cấu hình API `GOOGLE_ADS_MUTATIONS_ENABLED=true` và cấp quyền Admin riêng. API dữ liệu khách hàng và thanh toán còn cần mở khóa nhóm tương ứng.</p>{status?.mutationsEnabled && canManage && selectedRestrictionEnabled && <><label>Nhập để xác nhận <code>{confirmationPhrase}</code><input value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="off"/></label><button type="button" className={styles.dangerAction} onClick={() => void runMutation()} disabled={executing || confirmation !== confirmationPhrase}>{executing ? "Đang gửi…" : "Gửi thay đổi lên Google Ads"}</button></>}</div>}
                {apiError && <div className={styles.error} role="alert">{apiError}</div>}
                {apiResult != null && <section className={styles.resultBox}><div><strong>Kết quả</strong><button type="button" onClick={() => setApiResult(null)}>Xóa khỏi màn hình</button></div><pre>{JSON.stringify(apiResult, null, 2)}</pre></section>}
              </>}
            </div>
          </div>
        </section>}
      </main>
    </div>
    {campaignModalOpen && <div className={styles.modalBackdrop} role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target && !campaignBusy) setCampaignModalOpen(false); }}><section className={styles.campaignModal} role="dialog" aria-modal="true" aria-labelledby="campaignWizardTitle"><header><div><span className={styles.eyebrow}>TẠO BẢN NHÁP · CHƯA PHÁT QUẢNG CÁO</span><h2 id="campaignWizardTitle">Tạo chiến dịch Google Ads</h2></div><button type="button" onClick={() => setCampaignModalOpen(false)} aria-label="Đóng">×</button></header><form onSubmit={(event) => void previewCampaign(event)}><fieldset className={styles.goalPicker}><legend>Mục tiêu quảng cáo</legend>{([["sales", "Doanh số", "Hướng tới giá trị chuyển đổi"], ["leads", "Khách hàng tiềm năng", "Hướng tới lượt chuyển đổi"], ["traffic", "Lưu lượng truy cập", "Hướng tới lượt nhấp"]] as const).map(([id, label, description]) => <label key={id} className={goal === id ? styles.goalSelected : ""}><input type="radio" name="campaignGoal" checked={goal === id} onChange={() => { setGoal(id); if (id !== "sales") setCampaignType("SEARCH"); setCampaignPreview(null); setValidatedCampaignBody(""); }}/><span><strong>{label}</strong><small>{description}</small></span></label>)}<p>Mục tiêu doanh số và khách tiềm năng dùng mục tiêu chuyển đổi đã cấu hình trong tài khoản Google Ads. Hãy kiểm tra mục tiêu trước khi bật.</p></fieldset><div className={styles.campaignFormGrid} onChange={() => { setCampaignPreview(null); setCampaignPhrase(""); setValidatedCampaignBody(""); }}><label>Loại chiến dịch<select value={campaignType} onChange={event => { setCampaignType(event.target.value as "SEARCH" | "SHOPPING" | "PMAX" | "DISPLAY" | "DEMAND_GEN"); setCampaignPreview(null); setCampaignError(""); }}><option value="SEARCH">Tìm kiếm</option><option value="DISPLAY">Hiển thị</option><option value="DEMAND_GEN">Tạo nhu cầu</option><option value="SHOPPING" disabled={goal !== "sales"}>Mua sắm tiêu chuẩn</option><option value="PMAX" disabled={goal !== "sales"}>Tối đa hiệu suất cho bán lẻ</option></select></label><GoogleCampaignLocation value={location} request={request} customerId={selectedCustomerId || status?.customerId || ""} onChange={value => { setLocation(value); setCampaignPreview(null); setValidatedCampaignBody(""); }} /><label className={styles.wideField}>Khai báo nội dung chính trị tại EU<select required value={euDeclaration} onChange={(event) => setEuDeclaration(event.target.value)}><option value="">Chọn theo nội dung thực tế</option><option value="DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING">Không chứa quảng cáo chính trị tại EU</option><option value="CONTAINS_EU_POLITICAL_ADVERTISING">Có chứa quảng cáo chính trị tại EU</option></select><small>Khai báo nội dung theo yêu cầu Google. Khu vực hiển thị được chọn riêng ở trên.</small></label><label>Tên chiến dịch<input required maxLength={128} value={campaignDraft.name} onChange={(event) => setCampaignDraft((old) => ({ ...old, name: event.target.value }))} placeholder="Ví dụ: GEME – Trang sức đá quý"/></label><label>Ngân sách/ngày (tiền tài khoản)<input required type="number" min="0.01" step="any" value={campaignDraft.budget} onChange={(event) => setCampaignDraft((old) => ({ ...old, budget: event.target.value }))} placeholder="500000"/></label>{(campaignType === "SEARCH" || campaignType === "DISPLAY" || campaignType === "DEMAND_GEN") ? <><label>Trang đích<input required type="url" value={campaignDraft.landingUrl} onChange={(event) => setCampaignDraft((old) => ({ ...old, landingUrl: event.target.value }))}/></label><label>Tên nhóm quảng cáo<input required value={campaignDraft.adGroup} onChange={(event) => setCampaignDraft((old) => ({ ...old, adGroup: event.target.value }))}/></label>{campaignType === "SEARCH" && <label className={styles.wideField}>Từ khóa (mỗi dòng một từ khóa)<textarea required value={campaignDraft.keywords} onChange={(event) => setCampaignDraft((old) => ({ ...old, keywords: event.target.value }))}/></label>}<label>Tiêu đề 1<input maxLength={30} value={campaignDraft.headline1} onChange={(event) => setCampaignDraft((old) => ({ ...old, headline1: event.target.value }))}/><small>Tối đa 30 ký tự</small></label><label>Tiêu đề 2<input maxLength={30} value={campaignDraft.headline2} onChange={(event) => setCampaignDraft((old) => ({ ...old, headline2: event.target.value }))}/><small>Tối đa 30 ký tự</small></label><label>Tiêu đề 3<input maxLength={30} value={campaignDraft.headline3} onChange={(event) => setCampaignDraft((old) => ({ ...old, headline3: event.target.value }))}/><small>Tối đa 30 ký tự</small></label><label>Mô tả 1<input maxLength={90} value={campaignDraft.description1} onChange={(event) => setCampaignDraft((old) => ({ ...old, description1: event.target.value }))}/><small>Tối đa 90 ký tự</small></label><label>Mô tả 2<input maxLength={90} value={campaignDraft.description2} onChange={(event) => setCampaignDraft((old) => ({ ...old, description2: event.target.value }))}/><small>Tối đa 90 ký tự</small></label>{(campaignType === "DISPLAY" || campaignType === "DEMAND_GEN") && <GoogleVisualAssets canManage={canManage} mutationsEnabled={Boolean(status?.mutationsEnabled)} request={request} customerId={selectedCustomerId} value={visualDraft} onChange={v => { setVisualDraft(v); setCampaignPreview(null); setValidatedCampaignBody(""); }} display={campaignType === "DISPLAY"}/>}</> : <><label>Mã tài khoản Merchant Center<input required inputMode="numeric" value={shoppingDraft.merchant} onChange={e => setShoppingDraft(old => ({ ...old, merchant: e.target.value }))}/></label><label>Nhãn nguồn hàng (không bắt buộc)<input value={shoppingDraft.feed} placeholder="Ví dụ: VN" onChange={e => setShoppingDraft(old => ({ ...old, feed: e.target.value.toUpperCase() }))}/></label>{campaignType === "SHOPPING" && <><label>Ưu tiên<select value={shoppingDraft.priority} onChange={e => setShoppingDraft(old => ({ ...old, priority: e.target.value }))}><option value="0">Thấp</option><option value="1">Trung bình</option><option value="2">Cao</option></select></label><label>CPC tối đa (tiền tài khoản)<input required type="number" min="0.01" step="any" value={shoppingDraft.cpc} onChange={e => setShoppingDraft(old => ({ ...old, cpc: e.target.value }))}/></label></>}{campaignType === "PMAX" && <label>Trang đích HTTPS<input required type="url" value={shoppingDraft.url} onChange={e => setShoppingDraft(old => ({ ...old, url: e.target.value }))}/></label>}<label>{campaignType === "PMAX" ? "Tên nhóm thành phần" : "Tên nhóm quảng cáo"}<input required value={campaignDraft.adGroup} onChange={e => setCampaignDraft(old => ({ ...old, adGroup: e.target.value }))}/></label><p className={styles.wideField}>Cần liên kết Merchant Center với Google Ads. Nhóm ban đầu gồm tất cả sản phẩm của nguồn đã chọn. Với Tối đa hiệu suất, Google tự tạo nội dung từ nguồn hàng.</p></>}</div><div className={styles.pausedNotice}><strong>Luôn tạo ở trạng thái tạm dừng.</strong> Chiến dịch, nhóm và quảng cáo được tạo ở trạng thái tạm dừng. Hãy thiết lập khu vực và kiểm tra ngân sách trước khi bật.</div>{campaignError && <div className={styles.error} role="alert">{campaignError}</div>}{campaignPreview != null && <section className={styles.resultBox}><div><strong>{(campaignPreview as any).kind === "validated_preview" ? "Google đã kiểm tra · chưa tạo chiến dịch" : (campaignPreview as any).kind === "executed" ? "Đã gửi thay đổi lên Google Ads" : "Kết quả xem trước"}</strong></div><details><summary>Thông tin kỹ thuật</summary><pre>{JSON.stringify(campaignPreview, null, 2)}</pre></details></section>}<footer>{campaignPreview != null && (campaignPreview as any).kind === "validated_preview" && <label className={styles.campaignConfirm}>Nhập chính xác <code>XÁC NHẬN customers.googleAds.mutate</code><input value={campaignPhrase} onChange={(event) => setCampaignPhrase(event.target.value)} autoComplete="off"/></label>}<button type="button" className={styles.cancelButton} onClick={() => setCampaignModalOpen(false)} disabled={campaignBusy}>Đóng</button>{!campaignPreview && <button type="submit" className={styles.primaryButton} disabled={campaignBusy || !status?.configured}>{campaignBusy ? "Đang kiểm tra…" : "Kiểm tra nội dung"}</button>}{campaignPreview != null && (campaignPreview as any).kind === "validated_preview" && <button type="button" className={styles.dangerAction} onClick={() => void executeCampaign()} disabled={campaignBusy || !status?.mutationsEnabled || !canManage || campaignPhrase !== "XÁC NHẬN customers.googleAds.mutate"}>{campaignBusy ? "Đang gửi…" : status?.mutationsEnabled ? "Tạo chiến dịch tạm dừng" : "Gửi đang bị khóa"}</button>}</footer></form></section></div>}
  </section>;
}

