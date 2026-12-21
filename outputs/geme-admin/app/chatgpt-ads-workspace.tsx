"use client";
import ChatgptMeasurementHealth from "./chatgpt-measurement-health";
import ChatgptConversionsPanel from "./chatgpt-conversions-panel";
import ChatgptOverviewPanel from "./chatgpt-overview-panel";

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { adminPath } from "../lib/api";
import styles from "./chatgpt-ads-workspace.module.css";
import { FEED_PAGE_SIZE, feedPageInfo, feedProductRows } from "./chatgpt-feed-products";
import ChatgptCatalogPicker from "./chatgpt-catalog-picker";
import ChatgptCampaignManager from "./chatgpt-campaign-manager";
import ChatgptAdsProducts from "./chatgpt-ads-products";
import ChatgptAdsReports from "./chatgpt-ads-reports";
import ChatgptCampaignWizard from "./chatgpt-campaign-wizard";
import { AdsEditExtras } from "./chatgpt-ads-edit-extras";
import { editExtras } from "./chatgpt-ads-edit-utils";
import ChatgptBulkPanel from "./chatgpt-bulk-panel";
import ChatgptAdPreview from "./chatgpt-ad-preview";
import ChatgptSpendLimits from "./chatgpt-spend-limits";
import ChatgptAccountReview from "./chatgpt-account-review";
import { readAdsPages, type CampaignLevel } from "./chatgpt-campaign-utils";

type Request = (path: string, method?: string, body?: unknown) => Promise<any>;
type Props = { request: Request; canManage: boolean; canManageSensitive: boolean; canManageBilling: boolean };
type Section = "overview" | "campaigns" | "groups" | "ads" | "products" | "bulk" | "feeds" | "reports" | "conversions" | "audiences" | "account" | "activity" | "business-agent" | "billing";
type Payload = Record<string, any>;
type AccountStatus = { configured?: boolean; state?: string; dashboardUrl?: string; account?: Payload | null; error?: string | null; credentialEncryptionConfigured?: boolean; capiKeyStored?: boolean; conversionAutomation?: { configured: boolean; enabled: boolean; pending?: number; stopped?: number; sent?: number; error?: string; recent?: Array<{ orderId: string; attempts: number; nextAttemptAt: string; sentAt?: string | null; stoppedAt?: string | null; lastError?: string | null }> } };

const NAV: Array<{ id: Section; label: string; group: string; mark: string }> = [
  { id: "overview", label: "Tổng quan", group: "TÀI KHOẢN", mark: "◫" },
  { id: "campaigns", label: "Chiến dịch", group: "QUẢNG CÁO", mark: "◎" },
  { id: "groups", label: "Nhóm quảng cáo", group: "QUẢNG CÁO", mark: "▤" },
  { id: "ads", label: "Mẫu quảng cáo", group: "QUẢNG CÁO", mark: "▣" },
  { id: "bulk", label: "Cập nhật hàng loạt", group: "QUẢNG CÁO", mark: "⇧" },
  { id: "feeds", label: "Sản phẩm & danh mục", group: "QUẢNG CÁO", mark: "◇" },
  { id: "reports", label: "Báo cáo hiệu quả", group: "ĐO LƯỜNG", mark: "▥" },
  { id: "business-agent", label: "Trợ lý doanh nghiệp", group: "ĐO LƯỜNG", mark: "✧" },
  { id: "conversions", label: "Chuyển đổi", group: "ĐO LƯỜNG", mark: "↗" },
  { id: "audiences", label: "Đối tượng khách hàng", group: "ĐO LƯỜNG", mark: "♧" },
  { id: "account", label: "Tài khoản & ngân sách", group: "CÀI ĐẶT", mark: "₫" },
  { id: "billing", label: "Thanh toán", group: "CÀI ĐẶT", mark: "▤" },
  { id: "activity", label: "Nhật ký hoạt động", group: "CÀI ĐẶT", mark: "≡" },
];

const SECTION_META: Record<Section, { title: string; intro: string; path?: string }> = {
  overview: { title: "Tổng quan ChatGPT Ads", intro: "Xem tình trạng kết nối, hoạt động và các công cụ quảng cáo GEME." },
  campaigns: { title: "Chiến dịch", intro: "Tạo, theo dõi và điều chỉnh các chiến dịch. Chiến dịch mới được tạo ở trạng thái tạm dừng.", path: "campaigns" },
  groups: { title: "Nhóm quảng cáo", intro: "Tổ chức quảng cáo theo từng chiến dịch và theo dõi trạng thái phân phối.", path: "ad_groups" },
  ads: { title: "Mẫu quảng cáo", intro: "Quản lý nội dung, hình ảnh, trang đích và trạng thái xét duyệt.", path: "ads" },
  products: { title: "Sản phẩm quảng cáo", intro: "Tra cứu sản phẩm, giá và trạng thái xét duyệt trong các nguồn ChatGPT Ads." },
  bulk: { title: "Cập nhật hàng loạt", intro: "Theo dõi một đợt cập nhật nhiều chiến dịch, nhóm quảng cáo hoặc mẫu quảng cáo cùng lúc." },
  feeds: { title: "Sản phẩm & danh mục", intro: "Quản lý nguồn sản phẩm, thiết lập nguồn và kiểm tra các sản phẩm được gửi đi.", path: "feeds" },
  reports: { title: "Báo cáo hiệu quả", intro: "Xem hiệu quả theo chiến dịch, sản phẩm, nền tảng và các kết quả chuyển đổi." },
  "business-agent": { title: "Trợ lý doanh nghiệp", intro: "Theo dõi mức độ thương hiệu xuất hiện trong hội thoại ChatGPT." },
  billing: { title: "Thanh toán", intro: "Kiểm tra thiết lập thanh toán và truy cập chứng từ trong Ads Manager." },
  conversions: { title: "Chuyển đổi", intro: "Thiết lập nguồn theo dõi, sự kiện chuyển đổi và kiểm tra việc nhận dữ liệu.", path: "conversions/pixels" },
  audiences: { title: "Đối tượng khách hàng", intro: "Quản lý nhóm đối tượng được phép sử dụng cho quảng cáo. Tải dữ liệu khách hàng chỉ khi có căn cứ và quyền phù hợp.", path: "custom_audiences" },
  account: { title: "Tài khoản & ngân sách", intro: "Xem thông tin tài khoản và đặt giới hạn chi tiêu có xác nhận.", path: "ad_account" },
  activity: { title: "Nhật ký hoạt động", intro: "Tra cứu các thay đổi được ghi nhận trong tài khoản quảng cáo.", path: "audit_logs" },
};

const deliveryReason = (value?: string | null) => {
  if (!value) return "—";
  const match = /^(openai|geme)_http_(\d+)$/.exec(value);
  if (match) {
    const source = match[1] === "openai" ? "OpenAI" : "GEME";
    const hints: Record<string, string> = { "401": "kiểm tra khóa", "403": "kiểm tra quyền", "400": "kiểm tra dữ liệu và Pixel", "503": "kiểm tra cấu hình", "429": "giới hạn lượt gửi" };
    return source + " HTTP " + match[2] + (hints[match[2]] ? " · " + hints[match[2]] : "");
  }
  return value === "no_longer_eligible" ? "Đơn không còn đủ điều kiện gửi" : "Gửi chưa thành công";
};
const asObject = (value: unknown): Payload => value && typeof value === "object" && !Array.isArray(value) ? value as Payload : {};
const asRows = (value: unknown, preferred: string[] = []): Payload[] => {
  if (Array.isArray(value)) return value.map(asObject);
  const record = asObject(value);
  for (const key of [...preferred, "data", "items", "results", "campaigns", "ad_groups", "ads", "feeds", "products", "pixels", "sources", "event_settings", "events", "custom_audiences", "audiences", "operations", "logs", "audit_logs", "spend_limit_windows"]) {
    if (Array.isArray(record[key])) return record[key].map(asObject);
  }
  return Object.keys(record).length ? [record] : [];
};
const text = (value: unknown) => value == null || value === "" ? "—" : typeof value === "object" ? JSON.stringify(value) : String(value);
const humanize = (value: string) => value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[._-]/g, " ").replace(/\b\w/g, (char) => char.toLocaleUpperCase("vi"));
const servingIssueLabel = (code: string) => ({
  ad_account_suspended: "Tài khoản quảng cáo đang bị đình chỉ",
  ad_account_brand_review_missing_favicon: "Thiếu biểu tượng thương hiệu",
  ad_account_brand_review_in_progress: "Thương hiệu đang được xét duyệt",
  ad_account_brand_review_rejected: "Thương hiệu chưa được duyệt",
  ad_account_payment_method_missing_or_unauthorized: "Thiếu phương thức thanh toán hợp lệ",
  ad_account_threshold_payment_failed: "Thanh toán không thành công",
  ad_account_persona_verification_not_approved: "Xác minh tài khoản chưa được duyệt",
  ad_account_persona_verification_step_up_required: "Cần xác minh thêm tài khoản",
  campaign_not_active: "Chiến dịch chưa bật", campaign_not_started: "Chưa đến ngày bắt đầu",
  campaign_ended: "Chiến dịch đã kết thúc", campaign_has_no_ad_groups: "Chiến dịch chưa có nhóm quảng cáo",
  campaign_has_no_serving_ready_ad_groups: "Chưa có nhóm đủ điều kiện phân phối",
  ad_group_not_active: "Nhóm quảng cáo chưa bật", ad_group_has_no_ads: "Nhóm chưa có quảng cáo",
  ad_group_has_no_serving_ready_ads: "Chưa có quảng cáo đủ điều kiện phân phối",
  campaign_budget_exhausted: "Đã hết ngân sách chiến dịch", ad_account_budget_exhausted: "Đã hết ngân sách tài khoản",
  ad_not_active: "Quảng cáo chưa bật", review_not_approved: "Quảng cáo chưa được duyệt",
  landing_page_crawl_issue: "OpenAI không kiểm tra được trang đích", ad_in_review: "Quảng cáo đang xét duyệt",
  target_url_invalid: "Đường dẫn trang đích không hợp lệ", image_or_favicon_missing: "Thiếu ảnh hoặc biểu tượng",
  title_missing: "Thiếu tiêu đề", product_feed_id_missing: "Thiếu nguồn sản phẩm",
} as Record<string, string>)[code] || (code ? humanize(code) : "Vấn đề chưa xác định");
const pick = (row: Payload, keys: string[]) => keys.find((key) => row[key] != null && row[key] !== "") || "";
const recordId = (row: Payload) => String(row.id || row.campaign_id || row.ad_group_id || row.ad_id || row.feed_id || row.pixel_id || row.operation_id || row.window_id || "");
const insightFields = (level: "ad_account" | "campaign" | "ad_group" | "ad") => [
  "metadata.readable_time", `${level}.id`, `${level}.impressions`, `${level}.clicks`,
  `${level}.spend`, `${level}.ctr`, `${level}.cpc`, `${level}.cpm`, "conversions",
  ...(level === "ad_account" ? [] : [`${level}.name`]),
];
const money = (value: unknown, currency = "USD") => {
  const number = Number(value);
  if (!Number.isFinite(number)) return text(value);
  try { return new Intl.NumberFormat("vi-VN", { style: "currency", currency, maximumFractionDigits: 2 }).format(number); }
  catch { return `${number.toLocaleString("vi-VN")} ${currency}`; }
};
const unwrapAccount = (value: unknown) => {
  const record = asObject(value);
  return asObject(record.account || record.data || value);
};
const listFrom = (value: unknown, keys: string[]) => {
  if (!value) return [];
  const record = asObject(value);
  for (const key of keys) if (Array.isArray(record[key])) return record[key].map(asObject);
  return asRows(value);
};

export default function ChatgptAdsWorkspace({ request, canManage, canManageSensitive, canManageBilling }: Props) {
  const [catalogFeed, setCatalogFeed] = useState<Payload | null>(null);
  const [campaignWizard, setCampaignWizard] = useState(false);
  const [section, setSection] = useState<Section>("overview");
  const [status, setStatus] = useState<AccountStatus | null>(null);
  const [account, setAccount] = useState<Payload | null>(null);
  const [rows, setRows] = useState<Payload[]>([]);
  const [secondaryRows, setSecondaryRows] = useState<Payload[]>([]);
  const [relatedRows, setRelatedRows] = useState<Payload[]>([]);
  const [feedPage, setFeedPage] = useState<{ feed: Payload; cursors: Array<string | null>; index: number; nextCursor: string | null; total?: number } | null>(null);
  const [relatedKind, setRelatedKind] = useState<"feed-products" | "feed-uploads" | "audience-operations" | "geo-locations" | "">("");
  const [geoResults, setGeoResults] = useState<Payload[]>([]);
  const [feedChoices, setFeedChoices] = useState<Payload[]>([]);
  const [conversionChoices, setConversionChoices] = useState<Payload[]>([]);
  const [bulkSelection, setBulkSelection] = useState<Array<{ key: string; section: Section; row: Payload }>>([]);
  const [bulkJobIdInput, setBulkJobIdInput] = useState("");
  const [bulkJob, setBulkJob] = useState<Payload | null>(null);
  const [bulkOperations, setBulkOperations] = useState<Payload[]>([]);
  const [parentRows, setParentRows] = useState<Payload[]>([]);
  const [selected, setSelected] = useState<Payload | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusBusy, setStatusBusy] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [updatedAt, setUpdatedAt] = useState("");
  const [conversionRefresh, setConversionRefresh] = useState(0);
  const [modal, setModal] = useState<"campaign" | "campaign-edit" | "group" | "group-edit" | "ad" | "ad-edit" | "feed" | "feed-edit" | "feed-product-edit" | "feed-sftp" | "pixel" | "pixel-edit" | "conversion" | "audience" | "audience-merge" | "budget" | "brand" | "spend-window" | "spend-window-edit" | "audience-members" | "capi-key" | "capi-send" | null>(null);
  const [draft, setDraft] = useState<Payload>({});
  const [adPreview, setAdPreview] = useState<{ id: string; name: string } | null>(null);
  const [deliveryDetail, setDeliveryDetail] = useState<Payload | null>(null);
  const [entityReport, setEntityReport] = useState<{ id: string; name: string; level: CampaignLevel } | null>(null);
  const [fileId, setFileId] = useState("");
  const [uploading, setUploading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [oneTimeSftp, setOneTimeSftp] = useState<Payload | null>(null);
  const pendingRequests = useRef(new Map<string, string>());
  const sectionLoadVersion = useRef(0);
  const requestKey = (path: string, body: unknown) => {
    const fingerprint = JSON.stringify([path, body]);
    let key = pendingRequests.current.get(fingerprint);
    if (!key) { key = crypto.randomUUID(); pendingRequests.current.set(fingerprint, key); }
    return { fingerprint, key };
  };

  const call = useCallback(async (mode: "read" | "manage", method: string, path: string, body?: unknown, query?: Payload, idempotencyKey?: string) => {
    const result = await request(`admin/marketing/chatgpt-ads/${mode}`, "POST", { method, path, ...(query ? { query } : {}), ...(body === undefined ? {} : { body }), ...(idempotencyKey ? { idempotencyKey } : {}) });
    return result;
  }, [request]);
  const readManagerInsights = useCallback((path: string, query: Payload) => call("read", "GET", path, undefined, query), [call]);
  const readReports = useCallback((method: string, path: string, query?: Payload, body?: unknown) => call("read", method, path, body, query), [call]);
  const manageWizard = useCallback((path: string, body: Payload, key: string) => call("manage", "POST", path, body, undefined, key), [call]);
  const readManagerList = useCallback((path: string) => readAdsPages(
    (query) => call("read", "GET", path, undefined, query), { limit: 500 },
  ), [call]);

  const loadStatus = useCallback(async (showLoader = true) => {
    if (showLoader) setStatusBusy(true);
    setError("");
    try {
      const next = await request("admin/marketing/chatgpt-ads/status") as AccountStatus;
      setStatus(next);
      if (next.account) setAccount(asObject(next.account));
      return next;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không kiểm tra được kết nối ChatGPT Ads.");
      return null;
    } finally { setStatusBusy(false); }
  }, [request]);

  const loadSection = useCallback(async (target: Section, options: { quiet?: boolean } = {}) => {
    const version = ++sectionLoadVersion.current;
    const current = () => version === sectionLoadVersion.current;
    if (target === "conversions") {
      setConversionRefresh((n) => n + 1);
      setUpdatedAt(new Date().toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" }));
      setBusy(false);
      return;
    }
    if (target === "overview") {
      if (!options.quiet) setBusy(true);
      setError(""); setNotice("");
      try {
        const accountResult = await call("read", "GET", "ad_account");
        if (!current()) return;
        const value = unwrapAccount(accountResult); setAccount(value); setSecondaryRows(asRows(value));
        setUpdatedAt(new Date().toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" }));
      } catch (reason) { if (current()) setError(messageOf(reason, "Không tải được thông tin tài khoản quảng cáo.")); }
      finally { if (current()) setBusy(false); }
      return;
    }
    if (!SECTION_META[target].path) { setBusy(false); setError(""); setNotice(""); setSelected(null); return; }
     if (!options.quiet) { setBusy(true); setError(""); setNotice(""); setRows([]); setSecondaryRows([]); setRelatedRows([]); setRelatedKind(""); setFeedPage(null); setSelected(null); }
    try {
      const path = SECTION_META[target].path!;
      const [main, secondary] = await Promise.all([
        ["campaigns", "groups", "ads"].includes(target)
          ? readManagerList(path).then((data) => ({ data }))
          : call("read", "GET", path, undefined, { limit: 100 }),
        target === "feeds" ? call("read", "GET", "feeds/uploads", undefined, { limit: 50 }).catch(() => null)
          : target === "account" ? call("read", "GET", "ad_account/spend_limit_windows", undefined, { limit: 50 }).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (!current()) return;
      if (target === "account") setAccount(unwrapAccount(main));
      setRows(target === "account" ? [] : asRows(main, [path.split("/").at(-1)!]));
      setSecondaryRows(secondary ? asRows(secondary, target === "feeds" ? ["uploads"] : target === "account" ? ["spend_limit_windows"] : ["events"]) : []);
      if (target === "groups" || target === "ads") {
        const parents = await readManagerList(target === "groups" ? "campaigns" : "ad_groups");
        if (!current()) return;
        setParentRows(parents);
      }
      else if (target === "campaigns") {
        const [feedResult, eventResult] = await Promise.all([
          call("read", "GET", "feeds", undefined, { limit: 100 }).catch(() => null),
          call("read", "GET", "conversions/event_settings", undefined, { limit: 100 }).catch(() => null),
        ]);
        if (!current()) return;
        setFeedChoices(feedResult ? asRows(feedResult, ["feeds"]) : []);
        setConversionChoices(eventResult ? asRows(eventResult, ["event_settings"]) : []);
      }
      setUpdatedAt(new Date().toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" }));
    } catch (reason) { if (current()) setError(messageOf(reason, "Không tải được dữ liệu từ ChatGPT Ads.")); }
    finally { if (current()) setBusy(false); }
  }, [call, readManagerList, account?.timezone]);

  const loadBulkJob = async (value = bulkJobIdInput) => {
    const id = value.trim();
    if (!/^[A-Za-z0-9._~-]{1,200}$/.test(id)) { setError("Nhập mã đợt cập nhật do ChatGPT Ads trả về."); return; }
    setBusy(true); setError(""); setNotice(""); setBulkOperations([]);
    try {
      const [job, operations] = await Promise.all([
        call("read", "GET", `bulk_mutation_jobs/${id}`),
        call("read", "GET", `bulk_mutation_jobs/${id}/operations`, undefined, { limit: 100 }),
      ]);
      setBulkJob(asObject(job));
      setBulkOperations(asRows(operations, ["data", "operations"]));
      setBulkJobIdInput(id);
      setUpdatedAt(new Date().toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" }));
      setNotice("Đã tải trạng thái và kết quả từng mục.");
    } catch (reason) { setBulkJob(null); setError(messageOf(reason, "Không tải được đợt cập nhật.")); }
    finally { setBusy(false); }
  };

  const updateSelectedInBulk = async (action: "pause" | "activate" | "archive" | "budget", amount = 0, period: "daily" | "lifetime" = "daily") => {
    const selection = bulkSelection.filter((item) => item.section === section);
    if (!selection.length || selection.length > 1000) return;
    if (action === "budget" && (section !== "campaigns" || !Number.isFinite(amount) || amount < 1 || !Number.isSafeInteger(Math.round(amount * 1_000_000)))) return;
    const label = { pause: "Tạm dừng", activate: "Bật phân phối", archive: "Lưu trữ (không thể hoàn tác)", budget: "Đổi ngân sách" }[action];
    if (!window.confirm(label + " " + selection.length + " mục đã chọn? Bật hoặc tăng ngân sách có thể phát sinh chi phí.")) return;
    const operations = selection.map((item, index) => ({
      operation_id: (action + "-" + (index + 1) + "-" + recordId(item.row)).slice(0, 255),
      type: `${item.section === "groups" ? "ad_group" : item.section === "campaigns" ? "campaign" : "ad"}.update`,
      target_resource_id: recordId(item.row),
      input: action === "budget" ? { max_budget_micros: Math.round(amount * 1_000_000), budget_type: period } : { status: action === "pause" ? "paused" : action === "activate" ? "active" : "archived" },
    }));
    setBusy(true); setError(""); setNotice("");
    try {
      const body = { partial_failure: true, validate_only: false, operations };
      const pending = requestKey("bulk_mutation_jobs", body);
      const result = asObject(await call("manage", "POST", "bulk_mutation_jobs", body, undefined, pending.key));
      pendingRequests.current.delete(pending.fingerprint);
      const id = String(result.id || "");
      if (!id) throw new Error("OpenAI chưa trả mã đợt cập nhật. Kiểm tra Nhật ký hoạt động trước khi gửi lại.");
      setBulkSelection([]); setBulkJobIdInput(id); setSection("bulk");
      await loadBulkJob(id);
    } catch (reason) { setError(messageOf(reason, "Không gửi được đợt cập nhật.")); }
    finally { setBusy(false); }
  };
  const pauseSelectedInBulk = () => updateSelectedInBulk("pause");

  useEffect(() => { void loadStatus(); }, [loadStatus]);
  useEffect(() => {
    if (!status?.configured) return;
    setParentRows([]);
    void loadSection(section);
    return () => { sectionLoadVersion.current++; };
  }, [section, status?.configured, loadSection]);

  const currency = String(account?.currency_code || account?.currency || "USD").toUpperCase();
  const tabGroups = useMemo(() => [...new Set(NAV.map((item) => item.group))].map((group) => ({ group, items: NAV.filter((item) => item.group === group) })), []);
  const writable = canManage && Boolean(status?.configured);
  const sensitiveWritable = canManageSensitive && Boolean(status?.configured);
  const billingWritable = canManageBilling && Boolean(status?.configured);

  const openModal = (next: NonNullable<typeof modal>, initial: Payload = {}) => { setDraft(initial); setModal(next); setError(""); setNotice(""); setFileId(""); if (next === "campaign") setGeoResults([]); };
  const submitAction = async (method: string, path: string, body?: unknown, success = "Đã cập nhật.") => {
    setBusy(true); setError(""); setNotice("");
    try {
      const createPaths = new Set(["campaigns", "ad_groups", "ads", "feeds", "conversions/pixels", "conversions/event_settings", "custom_audiences", "custom_audiences/merge", "ad_account/spend_limit_windows"]);
      const pending = method.toUpperCase() === "POST" && createPaths.has(path) ? requestKey(path, body) : undefined;
      const result = await call("manage", method, path, body, undefined, pending?.key);
      if (/^feeds\/[^/]+\/products$/.test(path) && result?.accepted !== true) throw new Error("OpenAI chưa xác nhận tiếp nhận cập nhật sản phẩm.");
      if (pending) pendingRequests.current.delete(pending.fingerprint);
      setNotice(/^conversions\/pixels\/[^/]+$/.test(path) && result?.pixel_config_publication === "pending"
        ? "Đã lưu cài đặt nhưng cấu hình Pixel chưa được xuất bản. Hãy mở lại cài đặt và lưu cùng lựa chọn để thử lại."
        : success);
      setModal(null); setSelected(null);
      await loadSection(section, { quiet: true });
    } catch (reason) { setError(messageOf(reason, "ChatGPT Ads chưa nhận thay đổi.")); }
    finally { setBusy(false); }
  };
  const confirmAction = async (method: string, path: string, body?: unknown, success?: string) => {
    const label = path.endsWith("/activate") ? "bật phân phối" : path.endsWith("/pause") ? "tạm dừng" : path.endsWith("/archive") ? "lưu trữ" : "cập nhật";
    if (!window.confirm(`Bạn chắc chắn muốn ${label} mục này trong ChatGPT Ads?`)) return;
    await submitAction(method, path, body, success || `Đã ${label} mục này.`);
  };
  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const get = (key: string) => String(form.get(key) || "").trim();
    try {
      if (modal === "campaign") {
        const name = get("name"); const budget = Number(get("budget"));
        if (name.length < 3 || !Number.isFinite(budget) || budget <= 0) throw new Error("Nhập tên chiến dịch và ngân sách mỗi ngày lớn hơn 0.");
        const objective = get("objective") || "clicks";
        const budgetPeriod = get("budget_period") === "lifetime" ? "lifetime_spend_limit_micros" : "daily_spend_limit_micros";
        const startDate = get("start_date"); const endDate = get("end_date");
        const geoLocations = Array.isArray(draft.targetLocations) ? draft.targetLocations : [];
        const platforms = form.getAll("platforms").map(String);
        if (startDate && endDate && endDate <= startDate) throw new Error("Ngày kết thúc phải sau ngày bắt đầu.");
        if (!platforms.length) throw new Error("Chọn ít nhất một nền tảng hiển thị.");
        if (get("mode") === "product_feed" && geoLocations.length) throw new Error("Chiến dịch nguồn sản phẩm chỉ hỗ trợ nhắm theo quốc gia. Hãy bỏ chọn khu vực cụ thể.");
        if (objective === "conversions" && !get("conversion_event_setting_id")) throw new Error("Chiến dịch tối ưu chuyển đổi cần mã sự kiện chuyển đổi đã được bật trong tài khoản.");
        const campaignBody: Payload = {
          name, status: "paused",
          bidding_type: objective === "reach" ? "impressions" : objective,
          budget: { [budgetPeriod]: Math.round(budget * 1_000_000) },
          ...(get("description") ? { description: get("description") } : {}),
          ...(startDate ? { start_time: Math.floor(new Date(`${startDate}T00:00:00`).getTime() / 1000) } : {}),
          ...(endDate ? { end_time: Math.floor(new Date(`${endDate}T23:59:59`).getTime() / 1000) } : {}),
          targeting: {
            locations: geoLocations.length ? { include: geoLocations.map((place: Payload) => ({ id: String(place.id) })) } : { countries: ["VN"] },
            platforms: { included: platforms },
          },
          ...(get("tracking_template") ? { landing_page_configuration: { query_string_template: get("tracking_template") } } : {}),
          ...(get("mode") === "product_feed" ? { mode: "product_feed", product_feed_id: get("product_feed_id") } : {}),
          ...(get("conversion_event_setting_id") ? { conversion_event_setting_ids: [get("conversion_event_setting_id")] } : {}),
        };
        if (get("mode") === "product_feed" && !get("product_feed_id")) throw new Error("Chọn nguồn sản phẩm cho chiến dịch sản phẩm.");
        await submitAction("POST", "campaigns", campaignBody, "Đã tạo chiến dịch ở trạng thái tạm dừng. Bạn có thể kiểm tra rồi bật khi sẵn sàng.");
      } else if (modal === "campaign-edit") {
        const id = String(draft.id || draft.campaign_id || ""); const name = get("name"); const status = get("status"); const budget = get("budget");
        if (!id || (name && name.length < 3)) throw new Error("Tên chiến dịch cần ít nhất 3 ký tự.");
        const budgetPeriod = get("budget_period") === "lifetime" ? "lifetime_spend_limit_micros" : "daily_spend_limit_micros";
        const budgetValue = budget ? Number(budget) : 0;
        if (budget && (!Number.isFinite(budgetValue) || budgetValue < 0.01)) throw new Error("Ngân sách cần ít nhất 0,01 theo tiền tệ của tài khoản.");
        const changedStatus = status && status !== String(draft.status || "").toLowerCase() ? status : "";
        if ((changedStatus === "active" || changedStatus === "archived") && !window.confirm("Xác nhận thay đổi trạng thái chiến dịch? Bật có thể phát sinh chi phí.")) return;
        const extras = editExtras(form, draft, String(account?.timezone || "UTC"));
        await submitAction("POST", `campaigns/${encodeURIComponent(id)}`, { ...(name ? { name } : {}), ...(changedStatus ? { status: changedStatus } : {}), ...(budget ? { budget: { [budgetPeriod]: Math.round(budgetValue * 1_000_000) } } : {}), ...extras }, "Đã cập nhật chiến dịch.");
      } else if (modal === "group") {
        const campaignId = get("campaign_id"); const name = get("name");
        if (!campaignId || name.length < 3) throw new Error("Chọn chiến dịch và nhập tên nhóm quảng cáo.");
        const parentCampaign = parentRows.find((row) => recordId(row) === campaignId);
        const billingEvent = String(parentCampaign?.billing_event_type || (["reach", "impressions"].includes(String(parentCampaign?.bidding_type || parentCampaign?.objective || "").toLowerCase()) ? "impression" : "click"));
        const bidStrategy = get("bid_strategy"); const bidAmount = Number(get("bid_amount"));
        const bidding_config: Payload = { billing_event_type: billingEvent };
        if (bidStrategy && bidStrategy !== "automatic") {
          if (!Number.isFinite(bidAmount) || bidAmount <= 0) throw new Error("Nhập giá thầu lớn hơn 0 hoặc chọn giá thầu tự động.");
          if (bidStrategy === "fixed_bid") { bidding_config.strategy = "fixed_bid"; bidding_config.max_bid_micros = Math.round(bidAmount * 1_000_000); }
          else { bidding_config.strategy = bidStrategy; bidding_config.target_micros = Math.round(bidAmount * 1_000_000); }
        }
        const productSet = buildProductSet(String(parentCampaign?.product_feed_id || ""), draft.productFilters);
        await submitAction("POST", "ad_groups", { campaign_id: campaignId, name, status: "paused", bidding_config, ...(productSet ? { product_set: productSet } : {}), ...(get("context_hints") ? { context_hints: get("context_hints").split(/\r?\n/).map((line) => line.trim()).filter(Boolean) } : {}) }, "Đã tạo nhóm quảng cáo tạm dừng.");
      } else if (modal === "group-edit") {
        const id = String(draft.id || draft.ad_group_id || ""); const name = get("name"); const status = get("status");
        if (!id || (name && name.length < 3)) throw new Error("Tên nhóm quảng cáo cần ít nhất 3 ký tự.");
        const productSet = buildProductSet(String(draft.product_set?.product_feed_id || ""), draft.productFilters);
        const changedStatus = status && status !== String(draft.status || "").toLowerCase() ? status : "";
        if ((changedStatus === "active" || changedStatus === "archived") && !window.confirm("Xác nhận thay đổi trạng thái nhóm quảng cáo?")) return;
        const extras = editExtras(form, draft, String(account?.timezone || "UTC"));
        await submitAction("POST", `ad_groups/${encodeURIComponent(id)}`, { ...(name ? { name } : {}), ...(changedStatus ? { status: changedStatus } : {}), ...(productSet ? { product_set: productSet } : {}), ...(form.has("context_hints") ? { context_hints: get("context_hints").split(/\r?\n/).map((line) => line.trim()).filter(Boolean) } : {}), ...extras }, "Đã cập nhật nhóm quảng cáo.");
      } else if (modal === "ad") {
        const groupId = get("ad_group_id"); const name = get("name"); const title = get("title"); const body = get("body"); const targetUrl = get("target_url"); const creativeType = get("creative_type") || "chat_card";
        if (!groupId || name.length < 3 || title.length < 3 || title.length > 50 || body.length > 100) throw new Error("Cần chọn nhóm quảng cáo, tên nội bộ và tiêu đề (3–50 ký tự), nội dung tối đa 100 ký tự.");
        if (creativeType === "chat_card" && (!isHttps(targetUrl) || !fileId)) throw new Error("Mẫu hình ảnh cần trang đích HTTPS và ảnh đã tải lên.");
        const creative = { type: creativeType, title, body, ...(creativeType === "chat_card" ? { target_url: targetUrl, file_id: fileId } : { price: "{{product.price}}" }) };
        await submitAction("POST", "ads", { ad_group_id: groupId, name, status: "paused", creative }, "Đã tạo mẫu quảng cáo tạm dừng để kiểm tra.");
      } else if (modal === "ad-edit") {
        const id = String(draft.id || draft.ad_id || ""); const name = get("name"); const title = get("title"); const body = get("body"); const url = get("target_url"); const status = get("status");
        if (!id || (title && title.length > 50) || body.length > 100 || (url && !isHttps(url))) throw new Error("Kiểm tra lại tiêu đề, nội dung và đường dẫn HTTPS.");
        const current = asObject(draft.creative);
        const creativeChanged = Boolean(fileId) || title !== String(current.title || "") || body !== String(current.body || "") || url !== String(current.target_url || "");
        const creative = creativeChanged ? {
          type: current.type || "chat_card", title, body,
          ...(current.type === "product_ad_template" ? (current.price ? { price: current.price } : {}) : {
            ...(url ? { target_url: url } : {}),
            ...(fileId ? { file_id: fileId } : Array.isArray(current.images) && current.images.length > 1
              ? { file_ids: current.images.map((image: Payload) => image.file_id).filter(Boolean) }
              : current.file_id ? { file_id: current.file_id }
                : current.images?.[0]?.file_id ? { file_id: current.images[0].file_id } : {}),
          }),
        } : undefined;
        const changedStatus = status && status !== String(draft.status || "").toLowerCase() ? status : "";
        if ((changedStatus === "active" || changedStatus === "archived") && !window.confirm("Xác nhận thay đổi trạng thái quảng cáo?")) return;
        const extras = editExtras(form, draft, String(account?.timezone || "UTC"));
        await submitAction("POST", `ads/${encodeURIComponent(id)}`, { ...(name ? { name } : {}), ...(changedStatus ? { status: changedStatus } : {}), ...(creative ? { creative } : {}), ...extras }, "Đã cập nhật mẫu quảng cáo.");
      } else if (modal === "feed") {
        const name = get("name"); if (name.length < 2) throw new Error("Nhập tên nguồn sản phẩm.");
        await submitAction("POST", "feeds", { name, countries: [get("country") || "VN"] }, "Đã tạo nguồn sản phẩm.");
      } else if (modal === "feed-edit") {
        const id = String(draft.feed_id || draft.id || ""); const name = get("name");
        if (!id || name.length < 1) throw new Error("Tên nguồn không được để trống.");
        await submitAction("PATCH", `feeds/${encodeURIComponent(id)}/settings`, { name, is_full_refresh: get("is_full_refresh") === "true", is_search_eligible_respected: get("is_search_eligible_respected") === "true" }, "Đã cập nhật cài đặt nguồn sản phẩm.");
      } else if (modal === "feed-product-edit") {
        const feedId = String(selected?.feed_id || ""); const productId = get("product_id"); const variantId = get("variant_id");
        if (!feedId || !productId || !variantId) throw new Error("Thiếu mã nguồn, sản phẩm hoặc biến thể để cập nhật.");
        const priceAmount = get("price_amount"); const availableChoice = get("available");
        const variant: Payload = { id: variantId };
        if (get("title")) variant.title = get("title");
        if (availableChoice) variant.availability = { available: availableChoice === "true", status: availableChoice === "true" ? "in_stock" : "out_of_stock" };
        if (priceAmount) { const amount = Number(priceAmount); if (!Number.isSafeInteger(amount) || amount < 0) throw new Error("Giá phải là số nguyên không âm theo đơn vị tiền tài khoản."); variant.price = { amount, currency: (get("currency") || currency).toUpperCase() }; }
        if (Object.keys(variant).length === 1) throw new Error("Hãy nhập ít nhất một trường cần cập nhật.");
        await submitAction("PATCH", `feeds/${encodeURIComponent(feedId)}/products`, { products: [{ id: productId, variants: [variant] }] }, "Đã gửi cập nhật biến thể sản phẩm cho ChatGPT Ads.");
      } else if (modal === "feed-sftp") {
        const id = String(selected ? recordId(selected) : ""); const authenticationMethod = get("authentication_method");
        if (!id) throw new Error("Chưa chọn nguồn sản phẩm.");
        if (authenticationMethod === "ssh_key" && !get("ssh_public_key").startsWith("ssh-")) throw new Error("Nhập khóa công khai SSH. Không nhập khóa riêng tư.");
        setBusy(true);
        const result = await request(`admin/marketing/chatgpt-ads/feeds/${encodeURIComponent(id)}/sftp-access`, "POST", { authentication_method: authenticationMethod, ...(authenticationMethod === "ssh_key" ? { ssh_public_key: get("ssh_public_key") } : {}) });
        setOneTimeSftp(asObject(result)); setModal(null); setNotice("Đã tạo thông tin kết nối SFTP. Mật khẩu chỉ hiển thị lần này.");
        await loadSection(section, { quiet: true });
        setBusy(false);
      } else if (modal === "pixel") {
        if (!sensitiveWritable) throw new Error("Bạn chưa có quyền tạo nguồn theo dõi.");
        const name = get("name"); if (name.length < 3) throw new Error("Nhập tên nguồn theo dõi từ 3 ký tự.");
        if (!window.confirm("Tạo nguồn website? OpenAI mặc định bật đối sánh nâng cao tự động cho nguồn mới. Hãy kiểm tra căn cứ sử dụng dữ liệu khách trước khi tiếp tục.")) return;
        await submitAction("POST", "conversions/pixels", { client_type: "web", name }, "Đã tạo nguồn theo dõi. Sao chép Pixel ID từ kết quả của ChatGPT Ads.");
      } else if (modal === "pixel-edit") {
        if (!sensitiveWritable) throw new Error("Bạn chưa có quyền thay đổi cài đặt đối sánh.");
        const id = String(draft.pixel_id || "");
        if (!id) throw new Error("Chưa xác định được mã Pixel.");
        const enabled = get("advanced_matching") === "true";
        if (!window.confirm("Xác nhận thay đổi đối sánh nâng cao cho nguồn website này?")) return;
        await submitAction("POST", `conversions/pixels/${encodeURIComponent(id)}`, { automatic_advanced_matching_enabled: enabled }, "Đã gửi cài đặt đối sánh nâng cao. Kiểm tra trạng thái nguồn sau khi tải lại.");
      } else if (modal === "conversion") {
        const sourceIds = form.getAll("source_ids").map(String).filter(Boolean); const eventType = get("event_type"); const name = get("name"); const customEventName = get("custom_event_name");
        if (!name || !eventType || !sourceIds.length || (eventType === "custom" && !customEventName)) throw new Error("Nhập tên, loại sự kiện, mã nguồn và tên sự kiện riêng nếu chọn loại riêng.");
        await submitAction("POST", "conversions/event_settings", { name, event_type: eventType, source_ids: sourceIds, attribution_window_days: Number(get("attribution_window_days") || 30), ...(eventType === "custom" ? { custom_event_name: customEventName } : {}) }, "Đã tạo định nghĩa chuyển đổi.");
      } else if (modal === "audience") {
        if (!sensitiveWritable) throw new Error("Tài khoản của bạn chưa được cấp quyền quản lý dữ liệu đối tượng.");
        const name = get("name"); if (name.length < 3) throw new Error("Nhập tên nhóm đối tượng từ 3 ký tự.");
        await submitAction("POST", "custom_audiences", { name, description: get("description"), ...(fileId ? { file_id: fileId, filename: String(draft.filename || "audience.csv"), mimetype: String(draft.mimetype || "text/csv"), file_size: Number(draft.fileSize || 1), identifier_type: get("identifier_type") || "email", identifier_resolution: "auto" } : {}) }, "Đã gửi yêu cầu tạo nhóm đối tượng. OpenAI xử lý ở chế độ nền.");
      } else if (modal === "audience-merge") {
        if (!sensitiveWritable) throw new Error("Tài khoản của bạn chưa được cấp quyền quản lý nhóm đối tượng.");
        const ids = form.getAll("custom_audience_ids").map((value) => String(value).trim()).filter(Boolean); const name = get("name");
        if (ids.length < 2 || ids.length > 64 || name.length < 3) throw new Error("Chọn ít nhất 2 nhóm, tối đa 64 nhóm, và nhập tên nhóm mới.");
        if (!window.confirm(`Tạo nhóm “${name}” bằng cách gộp ${ids.length} nhóm đã chọn? Nhóm nguồn không bị xóa.`)) return;
        await submitAction("POST", "custom_audiences/merge", { name, custom_audience_ids: ids }, "Đã gửi yêu cầu gộp nhóm. Theo dõi tiến trình trong mục Hoạt động.");
      } else if (modal === "budget") {
        if (!billingWritable) throw new Error("Tài khoản của bạn chưa được cấp quyền ngân sách.");
        const amount = Number(get("daily_spend_limit")); if (!Number.isFinite(amount) || amount < 0) throw new Error("Nhập giới hạn chi tiêu hợp lệ.");
        if (!window.confirm(`Đặt hạn mức chi tiêu mỗi ngày là ${money(amount, currency)} cho tài khoản ChatGPT Ads?`)) return;
        await submitAction("POST", "ad_account/daily_spend_limit", { daily_spend_limit_micros: Math.round(amount * 1_000_000) }, "Đã gửi yêu cầu cập nhật hạn mức chi tiêu.");
      } else if (modal === "spend-window" || modal === "spend-window-edit") {
        if (!billingWritable) throw new Error("Tài khoản của bạn chưa được cấp quyền ngân sách.");
        const amount = Number(get("amount")); const startDate = get("start_date"); const endDate = get("end_date");
        if (!Number.isFinite(amount) || amount < 0 || !/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || endDate <= startDate) throw new Error("Kiểm tra số tiền và khoảng ngày. Ngày kết thúc không được tính vào kỳ ngân sách.");
        const windowId = String(draft.window_id || draft.id || "");
        const body = { amount_micros: Math.round(amount * 1_000_000),
          ...(!windowId || (draft.can_edit_start_date && startDate !== draft.start_date) ? { start_date: startDate } : {}), end_date: endDate,
          ...(get("name") ? { name: get("name") } : {}), ...(get("io_id") ? { io_id: get("io_id") } : {}) };
        if (!windowId && !window.confirm(`Tạo giới hạn ${money(amount, currency)} cho kỳ ${startDate} đến trước ${endDate}?`)) return;
        if (windowId && !window.confirm(`Cập nhật giới hạn ngân sách cho kỳ ${startDate} đến trước ${endDate}?`)) return;
        await submitAction("POST", windowId ? `ad_account/spend_limit_windows/${encodeURIComponent(windowId)}` : "ad_account/spend_limit_windows", body, windowId ? "Đã cập nhật kỳ ngân sách." : "Đã tạo kỳ ngân sách.");
      } else if (modal === "brand") {
        if (!writable) throw new Error("Tài khoản của bạn chưa được cấp quyền cập nhật thông tin.");
        if (!get("brand_name") && !get("legal_name") && !get("url") && !fileId) throw new Error("Nhập ít nhất một thông tin hoặc tải ảnh biểu tượng.");
        await submitAction("POST", "ad_account/brand", { ...(get("brand_name") ? { brand_name: get("brand_name") } : {}), ...(get("legal_name") ? { legal_name: get("legal_name") } : {}), ...(get("url") ? { url: get("url") } : {}), ...(fileId ? { favicon_file_id: fileId } : {}) }, "Đã gửi cập nhật thông tin thương hiệu.");
      } else if (modal === "audience-members") {
        if (!sensitiveWritable || !selected) throw new Error("Chưa có quyền hoặc chưa chọn nhóm đối tượng.");
        if (!fileId) throw new Error("Tải tệp danh sách trước khi gửi.");
        const action = get("action");
        if (!window.confirm(`Gửi tệp ${String(draft.filename || "danh sách")} để ${action === "remove" ? "gỡ bỏ thành viên khỏi" : "cập nhật thành viên cho"} nhóm “${text(selected.name)}”? Dữ liệu này sẽ được chuyển cho OpenAI Ads.`)) return;
        await submitAction("POST", `custom_audiences/${encodeURIComponent(recordId(selected))}/${action}`, { file_id: fileId, identifier_type: get("identifier_type") || "email", identifier_resolution: "auto", ...(selected.membership_revision != null ? { expected_revision: Number(selected.membership_revision) } : {}) }, "Đã gửi yêu cầu cập nhật nhóm đối tượng. OpenAI xử lý ở chế độ nền.");
      } else if (modal === "capi-key") {
        if (!sensitiveWritable) throw new Error("Tài khoản của bạn chưa được cấp quyền cài đặt Conversions API.");
        await request("admin/marketing/chatgpt-ads/conversion-key", "POST", { name: get("name") || "GEME server conversion key" });
        setStatus((old) => old ? { ...old, capiKeyStored: true } : old);
        setNotice("Đã tạo khóa Conversions API và lưu mã hóa ở máy chủ. Khóa bí mật không được hiển thị trên trang này."); setModal(null);
      } else if (modal === "capi-send") {
        const pixelId = get("pixel_id"); const eventId = get("event_id"); const eventName = get("event_name"); const eventCurrency = get("currency") || currency;
        const actionSource = get("action_source") || "web"; const sourceUrl = get("source_url"); const customEventName = get("custom_event_name"); const valueText = get("value");
        const value = valueText ? Number(valueText) : undefined;
        if (!pixelId || !eventId || eventId.length > 200 || !eventName || (value !== undefined && (!Number.isSafeInteger(value) || value < 0)) || (value !== undefined && !/^[A-Z]{3}$/.test(eventCurrency))) throw new Error("Kiểm tra Pixel ID, mã sự kiện và giá trị tiền tệ.");
        const isAppEvent = ["app_installed", "app_opened"].includes(eventName);
        if (actionSource === "web" && !isHttps(sourceUrl)) throw new Error("Sự kiện trên website cần đường dẫn HTTPS hợp lệ.");
        if (isAppEvent && actionSource !== "mobile_app") throw new Error("Sự kiện cài/mở ứng dụng cần chọn nguồn ứng dụng di động.");
        if (eventName === "custom" && !/^[A-Za-z0-9](?:[A-Za-z0-9_-]{0,62}[A-Za-z0-9])?$/.test(customEventName)) throw new Error("Tên sự kiện riêng cần 1–64 chữ cái, số, gạch dưới hoặc gạch nối; không bắt đầu/kết thúc bằng ký tự đặc biệt.");
        const eventDataType = ["checkout_started", "contents_viewed", "items_added", "order_created", "page_viewed"].includes(eventName) ? "contents" : ["subscription_created", "trial_started"].includes(eventName) ? "plan_enrollment" : eventName === "custom" ? "custom" : "customer_action";
        const data: Payload = { type: eventDataType, ...(value === undefined ? {} : { amount: value, currency: eventCurrency }) };
        const events = [{ id: eventId, type: eventName, timestamp_ms: Date.now(), action_source: actionSource, ...(actionSource === "web" ? { source_url: sourceUrl } : {}), ...(eventName === "custom" ? { custom_event_name: customEventName } : {}), data }];
        const validateOnly = get("mode") !== "send";
        if (!validateOnly && !window.confirm("Gửi các sự kiện chuyển đổi này đến ChatGPT Ads? Chỉ gửi dữ liệu cần thiết và có căn cứ sử dụng.")) return;
        setBusy(true); const result = await request("admin/marketing/chatgpt-ads/send-conversions", "POST", { pixelId, events, validateOnly, confirmSend: !validateOnly });
        setNotice(validateOnly ? "Sự kiện đã được kiểm tra, chưa gửi để ghi nhận chuyển đổi." : "Đã gửi các sự kiện chuyển đổi."); setSelected(asObject(result)); setModal(null); setBusy(false);
      }
    } catch (reason) { setError(messageOf(reason, "Không hoàn tất được thao tác.")); setBusy(false); }
  };

  const uploadFile = async (event: ChangeEvent<HTMLInputElement>, audience = false) => {
    const file = event.target.files?.[0]; if (!file) return;
    if (audience && !window.confirm(`Gửi tệp “${file.name}” đến OpenAI Ads để đối chiếu nhóm khách hàng? Hãy bảo đảm GEME có quyền sử dụng dữ liệu này.`)) {
      event.target.value = "";
      return;
    }
    setUploading(true); setError(""); setNotice("");
    try {
      const form = new FormData(); form.set("file", file);
      const response = await fetch(adminPath(`/api/admin/marketing/chatgpt-ads/${audience ? "audience-upload" : "creative-upload"}`), { method: "POST", body: form, cache: "no-store" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof result.message === "string" ? result.message : `Không tải được tệp (lỗi ${response.status}).`);
      const uploadedId = String(result.id || result.file_id || "");
      if (!uploadedId) throw new Error("OpenAI đã nhận tệp nhưng không trả mã tệp. Hãy kiểm tra trong Ads Manager.");
      setFileId(uploadedId); setDraft((old) => ({ ...old, filename: file.name, mimetype: file.type || (audience ? "text/csv" : "image/jpeg"), fileSize: file.size }));
      setNotice(`Đã tải ${audience ? "tệp danh sách" : "ảnh"} lên. Có thể tiếp tục biểu mẫu.`);
    } catch (reason) { setError(messageOf(reason, "Không tải được tệp lên ChatGPT Ads.")); }
    finally { setUploading(false); event.target.value = ""; }
  };

  const uploadAccountIcon = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; if (!file) return;
    setUploading(true); setError(""); setNotice("");
    try {
      const form = new FormData(); form.set("file", file);
      const response = await fetch(adminPath("/api/admin/marketing/chatgpt-ads/favicon-upload"), { method: "POST", body: form, cache: "no-store" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof result.message === "string" ? result.message : `Không tải được ảnh thương hiệu (lỗi ${response.status}).`);
      const uploadedId = String(result.file_id || result.id || "");
      if (!uploadedId) throw new Error("OpenAI chưa trả mã ảnh biểu tượng. Hãy kiểm tra Ads Manager.");
      setFileId(uploadedId); setNotice("Đã tải ảnh biểu tượng lên. Ảnh sẽ được gửi kèm khi lưu thương hiệu.");
    } catch (reason) { setError(messageOf(reason, "Không tải được ảnh biểu tượng.")); }
    finally { setUploading(false); event.target.value = ""; }
  };

  const runRead = async (method: string, path: string, query?: Payload, body?: unknown, label?: string) => {
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await call("read", method, path, body, query);
      const resultRows = asRows(result, ["data", "items", "results", "operations", "events", "insights", "uploads", "products"]);
      if (resultRows.length) setRows(resultRows);
      else setSelected(asObject(result));
      setNotice(label || "Đã tải dữ liệu mới nhất."); setUpdatedAt(new Date().toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" }));
    } catch (reason) { setError(messageOf(reason, "Không tải được dữ liệu từ ChatGPT Ads.")); }
    finally { setBusy(false); }
  };

  const runRelatedRead = async (method: string, path: string, query: Payload | undefined, body: unknown, kind: typeof relatedKind, label: string) => {
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await call("read", method, path, body, query);
      let next = asRows(result, ["data", "items", "results", "operations", "products"]);
      if (kind === "feed-products") {
        next = feedProductRows(next);
      }
      if (kind !== "feed-products") setFeedPage(null);
      setRelatedRows(next); setRelatedKind(kind); setNotice(label); setUpdatedAt(new Date().toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" }));
    } catch (reason) { setError(messageOf(reason, "Không tải được thông tin chi tiết từ ChatGPT Ads.")); }
    finally { setBusy(false); }
  };

  const searchLocations = async (query: string) => {
    const q = query.trim();
    if (q.length < 2) { setGeoResults([]); return; }
    try {
      const result = await call("read", "GET", "geo_lookup/search", undefined, { q, limit: 30 });
      setGeoResults(listFrom(result, ["results"]));
    } catch (reason) { setError(messageOf(reason, "Không tra được khu vực quảng cáo.")); }
  };

  const openSettings = async (row: Payload) => {
    setSelected(row); setError(""); setNotice(""); setBusy(true);
    try {
      const id = encodeURIComponent(recordId(row));
      const path = section === "feeds" ? `feeds/${id}/settings` : section === "audiences" ? `custom_audiences/${id}` : section === "conversions" ? `conversions/pixels/${id}` : section === "campaigns" ? `campaigns/${id}` : section === "groups" ? `ad_groups/${id}` : `ads/${id}`;
      const detail = await call("read", "GET", path);
      setSelected(asObject(detail)); setNotice("Đã mở thông tin chi tiết.");
    } catch (reason) { setError(messageOf(reason, "Không tải được chi tiết mục đã chọn.")); }
    finally { setBusy(false); }
  };

  const loadInsights = async (row?: Payload) => {
    const path = row ? `${section === "campaigns" ? "campaigns" : section === "groups" ? "ad_groups" : "ads"}/${encodeURIComponent(recordId(row))}/insights` : "ad_account/insights";
    const query = {
      time_granularity: "daily",
      "time_ranges[]": [JSON.stringify({ type: "date_range", since: dateDaysAgo(30), until: dateYesterday(), timezone: String(account?.timezone || "Asia/Ho_Chi_Minh") })],
      aggregation_level: row ? section === "campaigns" ? "campaign" : section === "groups" ? "ad_group" : "ad" : "ad_account",
      "fields[]": insightFields(row ? section === "campaigns" ? "campaign" : section === "groups" ? "ad_group" : "ad" : "ad_account"),
      limit: 100,
    };
    if (section === "overview") await runRead("GET", path, query, undefined, "Đã tải báo cáo 30 ngày gần nhất.");
    else await runRelatedRead("GET", path, query, undefined, "", "Đã tải báo cáo 30 ngày gần nhất.");
  };

  const loadFeedProducts = async (feed: Payload, cursors: Array<string | null> = [null], index = 0) => {
    const id = recordId(feed); if (!id) return setError("Nguồn này chưa có mã feed để tra sản phẩm.");
    const version = sectionLoadVersion.current;
    setBusy(true); setError(""); setNotice("");
    try {
      const cursor = cursors[index] || null;
      const result = await call("read", "POST", `feeds/${encodeURIComponent(id)}/products/query`, {
        limit: FEED_PAGE_SIZE, ...(cursor ? { after: cursor } : {}),
      });
      const info = feedPageInfo(result, cursor, cursors.slice(0, index + 1));
      if (version !== sectionLoadVersion.current) return;
      setSelected(feed);
      setRelatedRows(feedProductRows(asRows(result, ["data", "products"])));
      setRelatedKind("feed-products");
      setFeedPage({ feed, cursors, index, ...info });
      setUpdatedAt(new Date().toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" }));
    } catch (reason) {
      if (version === sectionLoadVersion.current) setError(messageOf(reason, "Không tải được trang sản phẩm tiếp theo."));
    } finally { if (version === sectionLoadVersion.current) setBusy(false); }
  };
  const openFeedSftp = async (feed: Payload) => {
    const id = recordId(feed); if (!id) return setError("Nguồn này chưa có mã feed.");
    setBusy(true); setError(""); setNotice(""); setSelected(feed);
    try { const result = await call("read", "GET", `feeds/${encodeURIComponent(id)}/sftp_access`); setSelected({ ...asObject(result), feed_id: id }); setNotice("Đã tải trạng thái kết nối SFTP. Mật khẩu không được tải lại."); }
    catch (reason) { setError(messageOf(reason, "Không tải được trạng thái SFTP.")); }
    finally { setBusy(false); }
  };
  const loadAudienceOperations = async (audience: Payload) => {
    const id = recordId(audience); if (!id) return;
    setSelected(audience);
    await runRelatedRead("GET", `custom_audiences/${encodeURIComponent(id)}/operations`, { limit: 50 }, undefined, "audience-operations", "Đã tải tiến trình xử lý nhóm đối tượng.");
  };

  const renderTable = (items: Payload[], target = section) => {
    const cols = columnKeys(items, target);
    const selectable = ["campaigns", "groups", "ads"].includes(target);
    return <div className={styles.tableWrap}><table><thead><tr>{selectable && <th>Chọn</th>}<th>Tên / nội dung</th>{cols.map((key) => <th key={key}>{labelFor(key)}</th>)}<th>Thao tác</th></tr></thead><tbody>{items.map((row, index) => <tr key={`${recordId(row)}-${index}`} className={selected && recordId(selected) === recordId(row) ? styles.selectedRow : ""}>
      {selectable && <td><input type="checkbox" aria-label={`Chọn ${text(row.name || recordId(row))}`} checked={bulkSelection.some((item) => item.key === `${target}:${recordId(row)}`)} onChange={(event) => {
        const key = `${target}:${recordId(row)}`;
        setBulkSelection((old) => event.target.checked ? old.length < 1000 ? [...old, { key, section: target, row }] : old : old.filter((item) => item.key !== key));
      }}/></td>}
      <td><button className={styles.nameButton} type="button" onClick={() => void openSettings(row)}><strong>{text(firstValue(row, target))}</strong><small>{recordId(row)}</small></button></td>
      {cols.map((key) => <td key={key}><span className={statePillClass(key, row[key])}>{formatCell(key, row[key], currency)}</span></td>)}
      <td><div className={styles.rowActions}>{rowActionButtons(row, target)}</div></td>
    </tr>)}{items.length === 0 && <tr><td colSpan={cols.length + (selectable ? 3 : 2)} className={styles.emptyCell}>{busy ? "Đang lấy thông tin từ ChatGPT Ads…" : "Chưa có dữ liệu cho mục này."}</td></tr>}</tbody></table></div>;
  };

  const renderRelatedResults = () => {
    if (!relatedRows.length && !relatedKind) return null;
    const audience = relatedKind === "audience-operations";
    const products = relatedKind === "feed-products";
    const keys = products ? ["product_title", "variant", "variant_id", "offer_id", "availability", "price", "target_url"]
      : audience ? ["operation", "status", "created_at", "failure_reason"]
      : undefined;
    const visibleKeys = keys?.filter((key) => relatedRows.some((row) => row[key] != null)) || columnKeys(relatedRows, section);
    return <section className={styles.panel}>
      <header className={styles.panelHeader}><div><h2>{products ? "Sản phẩm trong nguồn" : audience ? "Tiến trình cập nhật đối tượng" : "Kết quả tra cứu"}</h2><p>{products && feedPage ? `Trang ${feedPage.index + 1} · ${relatedRows.length} mục trên trang${feedPage.total != null ? ` · Tổng ${feedPage.total.toLocaleString("vi-VN")} mục` : ""} · ${updatedAt}` : relatedRows.length ? `${relatedRows.length} mục · ${updatedAt}` : "Không có dữ liệu phù hợp."}</p></div><button type="button" onClick={() => { setRelatedKind(""); setRelatedRows([]); setFeedPage(null); }}>Ẩn kết quả</button></header>
      {products && feedPage && <div className={styles.panelActions} aria-label="Chuyển trang sản phẩm">
        <button type="button" disabled={busy || feedPage.index === 0} onClick={() => void loadFeedProducts(feedPage.feed, feedPage.cursors, feedPage.index - 1)}>Trang trước</button>
        <span>Trang {feedPage.index + 1}</span>
        <button type="button" disabled={busy || !feedPage.nextCursor} onClick={() => {
          if (feedPage.nextCursor) void loadFeedProducts(feedPage.feed, [...feedPage.cursors.slice(0, feedPage.index + 1), feedPage.nextCursor], feedPage.index + 1);
        }}>Trang sau</button>
      </div>}
      <div className={styles.tableWrap}><table><thead><tr><th>Nội dung</th>{visibleKeys.map((key) => <th key={key}>{labelFor(key)}</th>)}{(products || audience) && <th>Thao tác</th>}</tr></thead><tbody>
        {relatedRows.map((row, index) => <tr key={`${recordId(row)}-${index}`}>
          <td><strong>{text(products ? row.product_title || row.title : audience ? row.operation : row.name || row.id || row.readable_time || row.date || `Mục ${index + 1}`)}</strong><small>{text(products ? row.product_id : audience ? row.operation_id : row.id)}</small></td>
          {visibleKeys.map((key) => <td key={key}>{formatCell(key, row[key], currency)}</td>)}
          {products && <td><div className={styles.rowActions}><button type="button" onClick={() => { setDraft({ product_id: String(row.product_id || ""), variant_id: String(row.variant_id || ""), currency }); setModal("feed-product-edit"); setError(""); setNotice(""); setFileId(""); }} disabled={!writable || !row.product_id}>Sửa biến thể</button></div></td>}
          {audience && <td><div className={styles.rowActions}><button type="button" onClick={() => void runRelatedRead("GET", `custom_audiences/${encodeURIComponent(recordId(selected || {}))}/operations/${encodeURIComponent(recordId(row))}`, undefined, undefined, "audience-operations", "Đã tải chi tiết tiến trình.")}>Chi tiết</button>{/^(pending|running|in_progress|queued)$/i.test(String(row.status || "")) && <button type="button" onClick={() => void confirmAction("POST", `custom_audiences/${encodeURIComponent(recordId(selected || {}))}/operations/${encodeURIComponent(recordId(row))}/cancel`, undefined, "Đã gửi yêu cầu hủy thao tác.")} disabled={!sensitiveWritable}>Hủy</button>}{/^(paused|failed_retryable)$/i.test(String(row.status || "")) && <button type="button" onClick={() => void confirmAction("POST", `custom_audiences/${encodeURIComponent(recordId(selected || {}))}/operations/${encodeURIComponent(recordId(row))}/resume`, undefined, "Đã gửi yêu cầu tiếp tục thao tác.")} disabled={!sensitiveWritable}>Tiếp tục</button>}</div></td>}
        </tr>)}
        {!relatedRows.length && <tr><td colSpan={visibleKeys.length + 2} className={styles.emptyCell}>{busy ? "Đang tải…" : "Không tìm thấy dữ liệu."}</td></tr>}
      </tbody></table></div>
      {products && feedPage && <div className={styles.panelActions} aria-label="Chuyển trang cuối danh sách">
        <button type="button" disabled={busy || feedPage.index === 0} onClick={() => void loadFeedProducts(feedPage.feed, feedPage.cursors, feedPage.index - 1)}>Trang trước</button>
        <span>Trang {feedPage.index + 1}</span>
        <button type="button" disabled={busy || !feedPage.nextCursor} onClick={() => {
          if (feedPage.nextCursor) void loadFeedProducts(feedPage.feed, [...feedPage.cursors.slice(0, feedPage.index + 1), feedPage.nextCursor], feedPage.index + 1);
        }}>Trang sau</button>
      </div>}
    </section>;
  };

  const loadEntity = async (row: Payload, target: "campaigns" | "groups" | "ads", edit: boolean) => {
    const id = recordId(row);
    if (!id) return;
    const path = target === "groups" ? "ad_groups" : target;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = asObject(await call("read", "GET", path + "/" + encodeURIComponent(id), undefined, { "include[]": ["serving_issues"] }));
      if (!result.id) throw new Error("OpenAI chưa trả thông tin mục đã chọn.");
      if (edit) {
        setSelected(result);
        openModal(target === "campaigns" ? "campaign-edit" : target === "groups" ? "group-edit" : "ad-edit", result);
      } else setDeliveryDetail(result);
    } catch (reason) { setError(messageOf(reason, "Không tải được tình trạng quảng cáo.")); }
    finally { setBusy(false); }
  };
  const rowActionButtons = (row: Payload, target: Section): ReactNode => {
    const id = recordId(row); if (!id) return null;
    if (target === "campaigns" || target === "groups" || target === "ads") return <>
      <button type="button" onClick={() => setEntityReport({ id, name: String(row.name || id), level: target })}>Báo cáo</button>
      {target === "ads" && <button type="button" onClick={() => setAdPreview({ id, name: String(row.name || row.creative?.title || id) })}>Xem trước</button>}
      <button type="button" onClick={() => void loadEntity(row, target, false)} disabled={busy}>Tình trạng</button>
      <button type="button" onClick={() => void loadEntity(row, target, true)} disabled={!writable || busy}>Chỉnh sửa</button>
      {String(row.status).toLowerCase() !== "archived" && <>
        <button type="button" onClick={() => void confirmAction("POST", `${target === "campaigns" ? "campaigns" : target === "groups" ? "ad_groups" : "ads"}/${encodeURIComponent(id)}/${String(row.status).toLowerCase() === "active" ? "pause" : "activate"}`)} disabled={!writable}>{String(row.status).toLowerCase() === "active" ? "Tạm dừng" : "Bật"}</button>
        <button type="button" className={styles.quietDanger} onClick={() => void confirmAction("POST", `${target === "campaigns" ? "campaigns" : target === "groups" ? "ad_groups" : "ads"}/${encodeURIComponent(id)}/archive`)} disabled={!writable}>Lưu trữ</button>
      </>}
    </>;
    if (target === "feeds") return <>
      <button type="button" onClick={() => void loadFeedProducts(row)} disabled={busy}>Sản phẩm</button>
      <button type="button" onClick={() => setCatalogFeed(row)} disabled={!writable}>Chọn hàng từ GEME</button>
      <button type="button" onClick={() => { setSelected(row); setDraft({}); setModal("feed-product-edit"); setError(""); setNotice(""); }} disabled={!writable}>Cập nhật biến thể</button>
      <button type="button" onClick={() => { setSelected(row); openModal("feed-edit", row); }}>Cài đặt</button>
        <button type="button" onClick={() => void openFeedSftp(row)} disabled={busy || !sensitiveWritable}>SFTP</button>
      <button type="button" onClick={() => { setSelected(row); openModal("feed-sftp", { authentication_method: "password" }); }} disabled={!sensitiveWritable}>Tạo lại thông tin SFTP</button>
      <button type="button" onClick={() => void confirmAction("POST", `feeds/${encodeURIComponent(id)}/archive`)} disabled={!writable}>Lưu trữ</button>
    </>;
    if (target === "conversions") return <><button type="button" onClick={() => void openSettings(row)} disabled={busy}>Chi tiết</button>{row.pixel_id && <button type="button" onClick={() => { setSelected(row); openModal("pixel-edit", row); }} disabled={!writable}>Sửa nguồn</button>}</>;
    if (target === "audiences") return <>
      <button type="button" onClick={() => { setSelected(row); void loadAudienceOperations(row); }} disabled={busy}>Hoạt động</button>
      <button type="button" onClick={() => { setSelected(row); openModal("audience-members", { action: "add", identifier_type: "email" }); }} disabled={!sensitiveWritable}>Cập nhật thành viên</button>
      <button type="button" className={styles.quietDanger} onClick={() => void confirmAction("POST", `custom_audiences/${encodeURIComponent(id)}/archive`)} disabled={!sensitiveWritable}>Lưu trữ</button>
    </>;
    if (target === "account") return <>
      {row.can_edit && <button type="button" onClick={() => { setSelected(row); openModal("spend-window-edit", row); }} disabled={!billingWritable}>Sửa kỳ</button>}
      {row.can_delete && <button type="button" className={styles.quietDanger} onClick={() => void confirmAction("POST", `ad_account/spend_limit_windows/${encodeURIComponent(String(row.window_id || id))}/delete`, undefined, "Đã xóa kỳ giới hạn ngân sách.")} disabled={!billingWritable}>Xóa kỳ</button>}
    </>;
    return <button type="button" onClick={() => void openSettings(row)}>Chi tiết</button>;
  };

  const actionButton = (label: string, next: NonNullable<typeof modal>, disabled = !writable, initial: Payload = {}) => <button type="button" className={styles.primaryButton} onClick={() => openModal(next, initial)} disabled={disabled}>{label}</button>;
  const detailKeys = selected ? Object.entries(selected).filter(([key]) => !/secret|token|password|credential|api_key/i.test(key)) : [];
  const groups = [...new Set(NAV.map((item) => item.group))];
  const headerTitle = SECTION_META[section].title;

  return <section className={styles.shell}>
    <header className={styles.topbar}>
      <div className={styles.brand}><span className={styles.brandMark}>G</span><span><strong>ChatGPT Ads</strong><small>GEME · Trung tâm quảng cáo</small></span></div>
      <div className={styles.headerActions}><span className={`${styles.connection} ${status?.state === "connected" ? styles.online : ""}`}><i/>{statusBusy ? "Đang kiểm tra…" : status?.state === "connected" ? "Đã kết nối" : status?.state === "connection_error" ? "Cần kiểm tra kết nối" : "Chưa kết nối"}</span><a href="https://ads.openai.com/" target="_blank" rel="noreferrer">Mở Ads Manager ↗</a><button type="button" onClick={() => void loadStatus()}>Làm mới</button></div>
    </header>
    <div className={styles.layout}>
      <aside className={styles.sidebar}>{tabGroups.map((group) => <div className={styles.navGroup} key={group.group}><span>{group.group}</span>{group.items.map((item) => <button key={item.id} type="button" className={section === item.id ? styles.activeNav : ""} onClick={() => { setSection(item.id); setSelected(null); setOneTimeSftp(null); }}><i>{item.mark}</i>{item.label}</button>)}</div>)}<div className={styles.sideFoot}><span>Quyền tài khoản</span><strong>{canManage ? "Quản lý" : "Chỉ xem"}</strong><small>Thao tác nâng cao cần quyền riêng</small></div></aside>
      <main className={styles.main}>
        <div className={styles.pageHeading}><div><span className={styles.eyebrow}>QUẢNG CÁO · GEME</span><h1>{headerTitle}</h1><p>{SECTION_META[section].intro}</p></div><div className={styles.pageTools}>{!["overview", "bulk", "products", "reports", "business-agent", "billing"].includes(section) && <button type="button" onClick={() => void loadSection(section)} disabled={busy}>{busy ? "Đang tải…" : "Làm mới dữ liệu"}</button>}</div></div>
        {!status?.configured && !statusBusy && <div className={styles.setupNotice}><div>!</div><span><strong>Máy chủ chưa có khóa kết nối ChatGPT Ads</strong><p>Khóa được lưu trong cấu hình máy chủ, không nhập hoặc hiển thị ở trang Admin. Khi đã cấu hình xong, bấm Làm mới để kiểm tra.</p><small>Liên hệ quản trị hệ thống để hoàn tất biến OPENAI_ADS_API_KEY.</small></span></div>}
        {status?.state === "connection_error" && <div className={styles.errorBox} role="alert"><strong>Không kết nối được tài khoản ChatGPT Ads</strong><p>{status.error || "Kiểm tra khóa, quyền API và trạng thái tài khoản."}</p><button type="button" onClick={() => void loadStatus()}>Thử kết nối lại</button></div>}
        {error && <div className={styles.errorBox} role="alert"><strong>Chưa hoàn tất được thao tác</strong><p>{error}</p><small>Thông tin lỗi từ OpenAI được giữ để quản trị viên có thể xác định nguyên nhân.</small></div>}
        {notice && <div className={styles.successBox} role="status">{notice}</div>}
        {oneTimeSftp && <div className={styles.oneTimeSecret} role="status"><strong>Thông tin SFTP · chỉ hiển thị lần này</strong><span>Địa chỉ kết nối</span><code>{text(oneTimeSftp.connectionUri)}</code>{oneTimeSftp.oneTimePassword && <><span>Mật khẩu một lần</span><code>{text(oneTimeSftp.oneTimePassword)}</code></>}<small>Lưu thông tin vào nơi an toàn trước khi rời trang. GEME không lưu mật khẩu này.</small><button type="button" onClick={() => setOneTimeSftp(null)}>Đã lưu, ẩn thông tin</button></div>}

        {section === "overview" && <>
          {status?.state === "connection_error" && <div role="alert" className={styles.setupNotice}><span><strong>Không xác minh được kết nối ChatGPT Ads</strong><p>{status.error || "Kiểm tra khóa API và quyền tài khoản trên máy chủ."}</p></span></div>}
          <div className={styles.summaryGrid}><article><span>Kết nối tài khoản</span><strong>{status?.state === "connected" ? "Đã sẵn sàng" : status?.state === "connection_error" ? "Kết nối lỗi" : status?.configured ? "Đang kiểm tra" : "Chưa thiết lập"}</strong><small>{account?.name || account?.brand_name || "ChatGPT Ads GEME"}</small></article><article><span>Tình trạng chiến dịch</span><strong>{account?.status ? humanize(String(account.status)) : rows.length ? "Có dữ liệu" : "—"}</strong><small>{account?.review?.status ? `Xét duyệt: ${humanize(String(account.review.status))}` : "Trạng thái do OpenAI Ads cung cấp"}</small></article><article><span>Tiền tệ tài khoản</span><strong>{currency}</strong><small>Ngân sách sẽ dùng đơn vị tiền tệ cài trong Ads Manager</small></article><article><span>Khóa đo lường chuyển đổi</span><strong>{status?.capiKeyStored ? "Đã lưu an toàn" : "Chưa tạo"}</strong><small>{status?.credentialEncryptionConfigured ? "Mã hóa và chỉ dùng ở máy chủ" : "Cần khóa mã hóa máy chủ để lưu"}</small></article></div>
          <div className={styles.actionGrid}>{NAV.filter((item) => item.id !== "overview").map((item) => <button type="button" key={item.id} onClick={() => setSection(item.id)} className={styles.actionCard}><span>{item.mark}</span><strong>{item.label}</strong><small>{SECTION_META[item.id].intro}</small><i>Mở mục →</i></button>)}</div>
          {status?.configured && <ChatgptOverviewPanel read={readReports} timezone={String(account?.timezone || "UTC")} currency={currency}/>}
          <section className={styles.infoPanel}><h2>Những gì GEME có thể quản lý</h2><p>Chiến dịch, nhóm quảng cáo, mẫu quảng cáo và hình ảnh; nguồn sản phẩm; pixel và sự kiện chuyển đổi; nhóm đối tượng khách hàng; giới hạn chi tiêu; báo cáo và nhật ký hoạt động. Một số tính năng chỉ dùng được khi OpenAI bật quyền cho tài khoản.</p><a href="https://developers.openai.com/ads/reference/overview" target="_blank" rel="noreferrer">Xem danh mục API chính thức ↗</a></section>
        </>}

        {section === "bulk" && <ChatgptBulkPanel read={readReports} manage={manageWizard} writable={writable}/>}
        {section === "bulk" && <section className={styles.panel}>
          <header className={styles.panelHeader}><div><h2>Tra cứu đợt cập nhật</h2><p>Nhập mã đợt để xem kết quả từng thao tác.</p></div></header>
          <form className={styles.filters} onSubmit={(event) => { event.preventDefault(); void loadBulkJob(); }}>
            <label className={styles.formField}><span>Mã đợt cập nhật</span><input value={bulkJobIdInput} onChange={(event) => setBulkJobIdInput(event.target.value)} placeholder="Nhập mã đợt" required/></label>
            <button type="submit" disabled={busy || !status?.configured}>{busy ? "Đang tải…" : "Tra cứu / làm mới"}</button>
          </form>
          <div className={styles.privacyNotice}><strong>Quyền cập nhật hàng loạt</strong><p>Tính năng này đang được OpenAI mở theo từng tài khoản. Nếu chưa được cấp quyền, bạn vẫn có thể cập nhật từng mục trong các trang quảng cáo.</p></div>
          {bulkJob ? <>
            <div className={styles.accountSummary}><div><span>Mã đợt</span><strong>{text(bulkJob.id)}</strong></div><div><span>Trạng thái</span><strong>{humanize(String(bulkJob.status || "Chưa xác định"))}</strong></div><div><span>Số thao tác</span><strong>{text(bulkJob.operation_count)}</strong></div></div>
            <div className={styles.tableWrap}><table><thead><tr><th>Thao tác</th><th>Loại</th><th>Kết quả</th><th>Chi tiết</th></tr></thead><tbody>{bulkOperations.map((item, index) => <tr key={String(item.operation_id || index)}><td>{text(item.operation_id)}</td><td>{humanize(String(item.type || ""))}</td><td>{humanize(String(item.status || ""))}</td><td>{text(item.error || item.resource_id || item.error_code)}</td></tr>)}{!bulkOperations.length && <tr><td colSpan={4} className={styles.emptyCell}>Chưa có kết quả thao tác. Bạn có thể làm mới sau.</td></tr>}</tbody></table></div>
          </> : <div className={styles.emptyState}><strong>Chưa chọn đợt cập nhật</strong><p>Chọn các mục trong Chiến dịch, Nhóm quảng cáo hoặc Mẫu quảng cáo để tạm dừng cùng lúc.</p></div>}
        </section>}

        {["campaigns", "groups", "ads"].includes(section) && <ChatgptCampaignManager
          level={section as CampaignLevel} rows={rows} parents={parentRows}
          timezone={String(account?.timezone || "UTC")} currency={currency} busy={busy} writable={writable}
          selectedIds={bulkSelection.filter((item) => item.section === section).map((item) => recordId(item.row))}
          read={readManagerInsights}
          navigate={(next) => { setSection(next); setSelected(null); setOneTimeSftp(null); }}
          create={() => section === "campaigns" ? setCampaignWizard(true) : openModal(section === "groups" ? "group" : "ad")}
          toggle={(row, checked) => {
            const key = section + ":" + recordId(row);
            setBulkSelection((old) => checked
              ? old.some((item) => item.key === key) || old.length >= 1000 ? old : [...old, { key, section, row }]
              : old.filter((item) => item.key !== key));
          }}
          clear={() => setBulkSelection([])} bulk={(action, amount, period) => void updateSelectedInBulk(action, amount, period)}
          actions={(row) => rowActionButtons(row, section)}
        />}
        {section === "products" && status?.configured && <ChatgptAdsProducts read={readReports} navigate={(next) => { setSection(next); setSelected(null); }}/>}
        {section === "reports" && status?.configured && <ChatgptAdsReports read={readReports} timezone={String(account?.timezone || "UTC")} currency={currency}/>}
        {section === "business-agent" && <>
          <section className={styles.infoPanel}><h2>Thiết lập trợ lý doanh nghiệp</h2>
            <p>Để nhận diện thương hiệu và cấu hình trợ lý trong ChatGPT, mở mục Trợ lý doanh nghiệp trong Ads Manager và hoàn tất xác minh quyền đại diện.</p>
            <a href="https://ads.openai.com/" target="_blank" rel="noreferrer">Mở Ads Manager ↗</a>
            <small>GEME hiển thị báo cáo hội thoại qua API được cấp quyền. Việc tạo và xác minh trợ lý hiện thực hiện trên Ads Manager.</small>
          </section>
          {status?.configured && <ChatgptAdsReports read={readReports} timezone={String(account?.timezone || "UTC")} currency={currency} initialReport="agent"/>}
        </>}
        {section === "billing" && <section className={styles.infoPanel}><h2>Thanh toán và chứng từ</h2>
          <p>Kiểm tra phương thức thanh toán, giao dịch và chứng từ trong mục Billing của Ads Manager. GEME chưa có API công khai để thay đổi thẻ hoặc tải chứng từ.</p>
          <div className={styles.panelActions}><a href="https://ads.openai.com/" target="_blank" rel="noreferrer">Mở Ads Manager ↗</a>
            <button type="button" onClick={() => setSection("account")}>Quản lý giới hạn chi tiêu</button></div>
          <small>Để xem hoặc sửa thông tin thanh toán, tài khoản OpenAI đang đăng nhập cần có quyền tương ứng trên nền tảng.</small>
        </section>}
        {section === "conversions" && status?.configured && <ChatgptConversionsPanel read={readReports} refreshKey={String(conversionRefresh)}
          writable={writable} sensitiveWritable={sensitiveWritable}
          createSource={() => openModal("pixel")} createDefinition={(sources) => openModal("conversion", { availableSources: sources })}
          editSource={(row) => openModal("pixel-edit", row)} sendEvent={() => openModal("capi-send")}
          createKey={() => openModal("capi-key", { name: "GEME server conversion key" })}
          needsKey={Boolean(status?.credentialEncryptionConfigured && !status.capiKeyStored)}/>}
        {section === "conversions" && <ChatgptMeasurementHealth request={request}/>}
        {section === "conversions" && <section className={styles.infoPanel}><h2>Đồng bộ đơn đã thanh toán</h2>
          <p>{status?.conversionAutomation?.configured ? "Đã bật cấu hình tự động. Chỉ gửi đơn website đã thanh toán, có sự đồng ý của khách." : "Chưa bật tự động gửi. Cần cấu hình Pixel, ngày bắt đầu, URL HTTPS, khóa Conversions API và lựa chọn đồng ý trên website."}</p>
          {status?.conversionAutomation?.error && <p role="alert">{status.conversionAutomation.error}</p>}
          {status?.conversionAutomation?.sent != null && <p>Đã gửi {status.conversionAutomation.sent} · Chờ gửi {status.conversionAutomation.pending} · Đã dừng {status.conversionAutomation.stopped}</p>}
          {status?.conversionAutomation?.recent && status.conversionAutomation.recent.length > 0 && <details><summary>20 lần gửi gần đây</summary>
            <div className={styles.tableWrap}><table><thead><tr><th>Mã đơn nội bộ</th><th>Trạng thái</th><th>Số lần thử</th><th>Chi tiết</th></tr></thead><tbody>
            {status.conversionAutomation.recent.map((entry) => <tr key={entry.orderId}><td>{entry.orderId}</td><td>{entry.sentAt ? "Đã gửi" : entry.stoppedAt ? "Đã dừng" : "Chờ gửi"}</td><td>{entry.attempts}</td><td>{entry.lastError ? deliveryReason(entry.lastError) : entry.sentAt ? new Date(entry.sentAt).toLocaleString("vi-VN") : "—"}</td></tr>)}
            </tbody></table></div></details>}
          <small>GEME dùng cùng mã sự kiện khi thử lại. Đơn đã hủy hoặc hoàn tiền sẽ được bỏ qua trước khi gửi.</small>
        </section>}
        {section !== "overview" && section !== "bulk" && section !== "reports" && section !== "products" && !["campaigns", "groups", "ads", "conversions", "business-agent", "billing"].includes(section) && <section className={styles.panel}>
          <header className={styles.panelHeader}><div><h2>{headerTitle}</h2><p>{updatedAt ? `Cập nhật ${updatedAt}` : "Dữ liệu được đọc trực tiếp từ tài khoản quảng cáo."}</p></div><div className={styles.panelActions}>
            {section === "campaigns" && actionButton("Tạo chiến dịch tạm dừng", "campaign")}
            {section === "groups" && actionButton("Tạo nhóm quảng cáo", "group")}
            {section === "ads" && actionButton("Tạo mẫu quảng cáo", "ad")}
            {["campaigns", "groups", "ads"].includes(section) && <><button type="button" onClick={() => void pauseSelectedInBulk()} disabled={!writable || busy || !bulkSelection.length}>Tạm dừng đã chọn ({bulkSelection.length})</button>{bulkSelection.length > 0 && <button type="button" onClick={() => setBulkSelection([])}>Bỏ chọn</button>}</>}
            {section === "feeds" && actionButton("Thêm nguồn sản phẩm", "feed")}
            {section === "conversions" && <>{actionButton("Thêm nguồn theo dõi", "pixel")}{actionButton("Tạo chuyển đổi", "conversion")}{actionButton("Kiểm tra / gửi sự kiện", "capi-send", !sensitiveWritable)}{status?.credentialEncryptionConfigured && !status.capiKeyStored && <button type="button" onClick={() => openModal("capi-key", { name: "GEME server conversion key" })} disabled={!sensitiveWritable}>Tạo khóa máy chủ</button>}</>}
            {section === "audiences" && <>{actionButton("Tạo nhóm đối tượng", "audience", !sensitiveWritable)}{actionButton("Tải / cập nhật danh sách", "audience-members", !sensitiveWritable, { action: "add", identifier_type: "email" })}<button type="button" onClick={() => openModal("audience-merge")} disabled={!sensitiveWritable || rows.length < 2}>Gộp nhóm</button></>}
            {section === "account" && actionButton("Cập nhật thương hiệu", "brand")}
            {section === "activity" && <button type="button" onClick={() => void runRead("GET", "audit_logs", { limit: 100 })} disabled={busy}>Tải nhật ký</button>}
          </div></header>
          {section === "campaigns" && <div className={styles.filters}><button type="button" onClick={() => void loadInsights()} disabled={busy}>Báo cáo hiệu quả 30 ngày</button><span>Chiến dịch mới luôn bắt đầu ở trạng thái tạm dừng.</span></div>}
          {section === "conversions" && <div className={styles.filters}><button type="button" onClick={() => void runRelatedRead("GET", "conversions/event_settings", { limit: 100 }, undefined, "", "Đã tải cấu hình chuyển đổi.")}>Định nghĩa chuyển đổi</button><button type="button" onClick={() => void runRelatedRead("GET", "conversions/events", { limit: 100 }, undefined, "", "Đã tải sự kiện gần đây.")}>Sự kiện gần đây</button><button type="button" onClick={() => void runRelatedRead("POST", "conversions/insights", undefined, { aggregation_level: "campaign", time_ranges: [JSON.stringify({ type: "date_range", since: dateDaysAgo(30), until: dateYesterday() })], group_by_entity: false }, "", "Đã tải báo cáo chuyển đổi.")}>Báo cáo chuyển đổi</button></div>}
          {section === "feeds" && <div className={styles.filters}><button type="button" onClick={() => void runRelatedRead("GET", "feeds/uploads", { limit: 50 }, undefined, "feed-uploads", "Đã tải lịch sử gửi sản phẩm.")}>Lịch sử cập nhật</button></div>}
          {section === "audiences" && <div className={styles.privacyNotice}><strong>Quyền riêng tư khách hàng</strong><p>GEME không tự động tải dữ liệu khách mua hàng lên OpenAI. Chỉ tải danh sách khi đã xác nhận mục đích, có căn cứ xử lý và người thao tác được cấp quyền. Dữ liệu tệp không được lưu lại trong GEME.</p></div>}
          {section === "account" && <div className={styles.accountSummary}>{account ? Object.entries(account).filter(([key]) => !/secret|token|password|key|spend_limits/i.test(key)).slice(0, 12).map(([key, value]) => <div key={key}><span>{labelFor(key)}</span><strong>{text(value)}</strong></div>) : <span>Chưa có thông tin tài khoản. Bấm làm mới để tải.</span>}</div>}
          {section === "account" && <ChatgptAccountReview account={account}/>}
          {section === "account" && <ChatgptSpendLimits call={call} writable={billingWritable} currency={currency}/> }
          {section === "account" && <div className={styles.filters}><strong>Giới hạn ngân sách theo kỳ</strong><span>Ngày kết thúc không được tính trong kỳ. Tính năng này chỉ khả dụng với một số kiểu thanh toán.</span></div>}
          {section === "account" && <div className={styles.managerOptions}>
            <button type="button" onClick={() => openModal("spend-window")} disabled={!billingWritable}>+ Tạo kỳ ngân sách</button>
            <button type="button" onClick={() => void confirmAction("POST", "ad_account/" + (String(account?.status).toLowerCase() === "active" ? "pause" : "activate"))} disabled={!billingWritable || !account?.status}>
              {String(account?.status).toLowerCase() === "active" ? "Tạm dừng tài khoản" : "Bật tài khoản"}
            </button>
          </div>}
          {renderTable(section === "account" ? secondaryRows : rows, section)}
          {renderRelatedResults()}
          {selected && <details className={styles.detailPanel} open><summary>Chi tiết mục đã chọn</summary><div className={styles.detailGrid}>{detailKeys.map(([key, value]) => <div key={key}><span>{labelFor(key)}</span><strong>{formatCell(key, value, currency)}</strong></div>)}</div>{section === "ads" && <div className={styles.panelActions}><button type="button" onClick={() => void runRead("POST", `ads/${encodeURIComponent(recordId(selected))}/preview`, undefined, {})}>Xem trước mẫu quảng cáo</button><button type="button" onClick={() => void runRead("GET", `ads/${encodeURIComponent(recordId(selected))}/landing_page_crawl`)}>Kiểm tra trang đích</button></div>}{section === "feeds" && (selected.feed_id || selected.id) && <div className={styles.panelActions}><button type="button" onClick={() => void confirmAction("POST", `feeds/${encodeURIComponent(String(selected.feed_id || selected.id))}/sftp_access/${selected.enabled ? "pause" : "activate"}`, undefined, selected.enabled ? "Đã tạm dừng SFTP." : "Đã bật SFTP.")} disabled={!sensitiveWritable}>{selected.enabled ? "Tạm dừng SFTP" : "Bật SFTP"}</button></div>}{section === "audiences" && <div className={styles.panelActions}><button type="button" onClick={() => { setDraft({ ...selected, action: "add" }); setModal("audience-members"); }}>Thêm thành viên</button><button type="button" onClick={() => { setDraft({ ...selected, action: "remove" }); setModal("audience-members"); }}>Gỡ thành viên</button><button type="button" onClick={() => void loadAudienceOperations(selected)}>Xem lịch sử cập nhật</button></div>}</details>}
        </section>}
      </main>
    </div>

    {entityReport && <div className={styles.modalBackdrop}><section className={styles.modal + " " + styles.wizardModal} role="dialog" aria-modal="true" aria-label="Báo cáo quảng cáo">
      <header><div><span className={styles.eyebrow}>CHATGPT ADS</span><h2>Báo cáo · {entityReport.name}</h2></div><button type="button" onClick={() => setEntityReport(null)} aria-label="Đóng">×</button></header>
      <div className={styles.wizardBody}><ChatgptAdsReports key={entityReport.id} read={readReports} timezone={String(account?.timezone || "UTC")} currency={currency} scope={entityReport}/></div>
    </section></div>}
    {adPreview && <ChatgptAdPreview id={adPreview.id} name={adPreview.name} read={readReports} close={() => setAdPreview(null)}/>}
    {deliveryDetail && <div className={styles.modalBackdrop}><section className={styles.modal} role="dialog" aria-modal="true" aria-label="Tình trạng phân phối">
      <header><div><span className={styles.eyebrow}>CHATGPT ADS</span><h2>Tình trạng · {text(deliveryDetail.name)}</h2></div>
        <button type="button" onClick={() => setDeliveryDetail(null)} aria-label="Đóng">×</button></header>
      <div className={styles.wizardBody}>
        <p>Trạng thái: <strong>{humanize(text(deliveryDetail.status))}</strong></p>
        {deliveryDetail.review_status && <p>Xét duyệt: <strong>{humanize(String(deliveryDetail.review_status))}</strong></p>}
        {deliveryDetail.review?.reason && <p>Lý do xét duyệt: {humanize(String(deliveryDetail.review.reason))}</p>}
        {Array.isArray(deliveryDetail.serving_issues) && deliveryDetail.serving_issues.length
          ? <><strong>Vấn đề ảnh hưởng phân phối</strong><ul>{deliveryDetail.serving_issues.map((issue: Payload, i: number) =>
            <li key={String(issue.code || i)}>{servingIssueLabel(String(issue.code || ""))}</li>)}</ul></>
          : <p>OpenAI chưa trả vấn đề phân phối cho mục này. Hãy kiểm tra trạng thái xét duyệt và chiến dịch cha.</p>}
      </div>
    </section></div>}
    {campaignWizard && writable && <ChatgptCampaignWizard
      accountId={String(account?.id || "default")} timezone={String(account?.timezone || "UTC")} currency={currency}
      read={readReports} manage={manageWizard} onClose={() => setCampaignWizard(false)}
      onComplete={() => { setCampaignWizard(false); setNotice("Đã tạo chiến dịch, nhóm và quảng cáo ở trạng thái tạm dừng."); void loadSection("campaigns", { quiet: true }); }}
    />}
    {catalogFeed && <ChatgptCatalogPicker feedId={recordId(catalogFeed)} feedName={String(catalogFeed.name || recordId(catalogFeed))} request={request} canSync={sensitiveWritable} onClose={() => setCatalogFeed(null)}/>}
    {modal && <div className={styles.modalBackdrop} onMouseDown={(event) => { if (event.target === event.currentTarget && !busy && !uploading) setModal(null); }}><section className={styles.modal} role="dialog" aria-modal="true"><header><div><span className={styles.eyebrow}>GEME · CHATGPT ADS</span><h2>{modalTitle(modal)}</h2></div><button type="button" onClick={() => setModal(null)} aria-label="Đóng">×</button></header><form onSubmit={handleSubmit}>
      {(modal === "campaign" || modal === "campaign-edit" || modal === "group" || modal === "group-edit" || modal === "ad" || modal === "ad-edit" || modal === "feed" || modal === "feed-edit" || modal === "feed-product-edit" || modal === "feed-sftp" || modal === "pixel" || modal === "pixel-edit" || modal === "conversion" || modal === "audience" || modal === "audience-merge" || modal === "budget" || modal === "brand" || modal === "spend-window" || modal === "spend-window-edit" || modal === "audience-members" || modal === "capi-key" || modal === "capi-send") && <FormFields modal={modal} rows={parentRows.length ? parentRows : rows} selected={selected} currency={currency} timezone={String(account?.timezone || "UTC")} fileId={fileId} uploading={uploading} uploadFile={uploadFile} uploadAccountIcon={uploadAccountIcon} draft={draft} setDraft={setDraft} geoResults={geoResults} searchLocations={searchLocations} feedChoices={feedChoices} conversionChoices={conversionChoices}/>}
      {error && <div className={styles.errorBox} role="alert">{error}</div>}{notice && <div className={styles.successBox}>{notice}</div>}
      {modal === "campaign" && <div className={styles.caution}><strong>Tạo ở trạng thái tạm dừng</strong><span>Chưa phân phối quảng cáo và chưa phát sinh chi phí. Bạn có thể kiểm tra chiến dịch sau khi tạo.</span></div>}
      {modal === "audience" && <div className={styles.caution}><strong>Danh sách đối tượng là dữ liệu cá nhân</strong><span>Chỉ tiếp tục khi GEME đã xác nhận quyền sử dụng dữ liệu cho mục đích quảng cáo.</span></div>}
      {modal === "audience-merge" && <div className={styles.caution}><strong>Nhóm mới được tạo độc lập</strong><span>Các nhóm đã chọn vẫn được giữ nguyên; OpenAI sẽ xử lý gộp ở chế độ nền.</span></div>}
      {modal === "audience-members" && <div className={styles.caution}><strong>Gửi tệp cho OpenAI Ads</strong><span>Tệp chỉ được gửi lên OpenAI để xử lý danh sách. Hãy bảo đảm khách đã được thông báo và GEME có căn cứ phù hợp.</span></div>}
      {modal === "capi-send" && <div className={styles.caution}><strong>Mặc định chỉ kiểm tra, chưa ghi nhận chuyển đổi</strong><span>Chọn “Gửi thật” chỉ khi sự kiện đã được kiểm tra và dữ liệu có căn cứ sử dụng.</span></div>}
      <footer><button type="button" className={styles.secondaryButton} onClick={() => setModal(null)} disabled={busy || uploading}>Đóng</button><button type="submit" className={styles.primaryButton} disabled={busy || uploading}>{busy ? "Đang xử lý…" : uploading ? "Đang tải tệp…" : modal === "capi-send" ? "Tiếp tục" : "Lưu thay đổi"}</button></footer>
    </form></section></div>}
  </section>;
}

function FormFields({ modal, rows, selected, currency, timezone, fileId, uploading, uploadFile, uploadAccountIcon, draft, setDraft, geoResults, searchLocations, feedChoices, conversionChoices }: { modal: ChatgptAdsWorkspaceModal; rows: Payload[]; selected: Payload | null; currency: string; timezone: string; fileId: string; uploading: boolean; uploadFile: (event: ChangeEvent<HTMLInputElement>, audience?: boolean) => void; uploadAccountIcon: (event: ChangeEvent<HTMLInputElement>) => void; draft: Payload; setDraft: (value: any) => void; geoResults: Payload[]; searchLocations: (query: string) => void; feedChoices: Payload[]; conversionChoices: Payload[] }) {
  const selectedId = selected ? recordId(selected) : "";
  const selectableCampaigns = rows.filter((row) => recordId(row) && (!row.status || !["archived", "deleted"].includes(String(row.status).toLowerCase())));
  const groupFeedId = modal === "group-edit" ? String(draft.product_set?.product_feed_id || "")
    : modal === "group" ? String(selectableCampaigns.find((row) => recordId(row) === draft.campaign_id)?.product_feed_id || "") : "";
  const productFilters: Payload[] = Array.isArray(draft.productFilters) ? draft.productFilters : Array.isArray(draft.product_set?.filters) ? draft.product_set.filters : [];
  const changeFilters = (next: Payload[]) => setDraft((old: Payload) => ({ ...old, productFilters: next }));
  const defaultFor = (name: string) => {
    if (modal === "ad" && draft.creative_type === "product_ad_template" && name === "title") return "{{product.title}}";
    if (modal === "ad-edit" && (name === "title" || name === "target_url")) return draft.creative?.[name] || "";
    if (name === "budget" && draft.budget && typeof draft.budget === "object") return Number(draft.budget.daily_spend_limit_micros || draft.budget.lifetime_spend_limit_micros || 0) / 1_000_000;
    return draft[name] ?? "";
  };
  const labelForModal = (label: string, name: string, type = "text", required = false, placeholder = "") => <label className={styles.formField} key={`${name}-${modal === "ad" && name === "title" ? draft.creative_type || "" : ""}`}><span>{label}{required && " *"}</span><input name={name} type={type} step={type === "number" ? "any" : undefined} required={required} placeholder={placeholder} defaultValue={defaultFor(name)}/></label>;
  return <div className={styles.formGrid}>
    {(modal === "campaign-edit" || modal === "group-edit" || modal === "ad-edit") &&
      <AdsEditExtras kind={modal === "campaign-edit" ? "campaign" : modal === "group-edit" ? "group" : "ad"} row={draft} timezone={timezone} currency={currency} fileId={fileId} uploading={uploading} upload={(event) => void uploadFile(event)}/>}
    {groupFeedId && <div className={`${styles.wideField} ${styles.fieldHelp}`}>
      <strong>Lọc sản phẩm cho nhóm</strong>
      <p>Để trống nếu muốn sử dụng tất cả sản phẩm trong nguồn.</p>
      {productFilters.map((filter, index) => <div className={styles.filters} key={index}>
        <select aria-label="Thuộc tính sản phẩm" value={String(filter.field || "brand")} onChange={(event) => changeFilters(productFilters.map((item, i) => i === index ? { ...item, field: event.target.value } : item))}>
          {[["brand", "Thương hiệu"], ["product_category", "Danh mục"], ["price", "Giá"], ["title", "Tên"], ["item_id", "Mã sản phẩm"], ["condition", "Tình trạng"]].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <select aria-label="Điều kiện" value={String(filter.operator || "in")} onChange={(event) => changeFilters(productFilters.map((item, i) => i === index ? { ...item, operator: event.target.value } : item))}>
          <option value="in">Thuộc danh sách</option><option value="lte">Nhỏ hơn hoặc bằng</option><option value="gte">Lớn hơn hoặc bằng</option>
        </select>
        <input aria-label="Giá trị lọc" value={Array.isArray(filter.values) ? filter.values.join(",") : ""} placeholder="Giá trị, cách nhau bằng dấu phẩy" onChange={(event) => changeFilters(productFilters.map((item, i) => i === index ? { ...item, values: event.target.value.split(",") } : item))} />
        <button type="button" onClick={() => changeFilters(productFilters.filter((_, i) => i !== index))}>Bỏ</button>
      </div>)}
      <button type="button" onClick={() => changeFilters([...productFilters, { field: "brand", operator: "in", values: [""] }])}>Thêm điều kiện</button>
    </div>}
    {modal === "group-edit" && <label className={`${styles.formField} ${styles.wideField}`}>
      <span>Gợi ý ngữ cảnh cho nhóm</span>
      <textarea name="context_hints" rows={4} defaultValue={Array.isArray(draft.context_hints) ? draft.context_hints.join("\n") : ""} placeholder="Mỗi gợi ý một dòng" />
      <small>Danh sách này thay thế các gợi ý hiện tại khi lưu.</small>
    </label>}
    {modal === "campaign" && <div className={`${styles.wideField} ${styles.fieldHelp}`}>
      <strong>Nền tảng hiển thị</strong>
      {[["web", "ChatGPT trên web"], ["ios_app", "Ứng dụng iOS"], ["android_app", "Ứng dụng Android"]].map(([value, label]) =>
        <label key={value} style={{ display: "inline-flex", alignItems: "center", gap: 6, marginRight: 14 }}>
          <input type="checkbox" name="platforms" value={value} defaultChecked /> {label}
        </label>)}
      <label className={styles.formField}><span>Tham số theo dõi đường dẫn (không bắt buộc)</span>
        <input name="tracking_template" maxLength={2048} placeholder="utm_source=openai&utm_medium=paid&utm_campaign={campaign_id}" />
      </label>
    </div>}
    {modal === "campaign" && <>{labelForModal("Tên chiến dịch", "name", "text", true, "Ví dụ: Bộ sưu tập đá tự nhiên GEME")}{labelForModal("Mô tả nội bộ (không hiển thị trong quảng cáo)", "description", "text", false)}<label className={styles.formField}><span>Ngân sách</span><select name="budget_period" defaultValue="daily"><option value="daily">Mỗi ngày</option><option value="lifetime">Toàn chiến dịch</option></select></label>{labelForModal(`Mức ngân sách (${currency})`, "budget", "number", true, "Nhập số tiền") }<label className={styles.formField}><span>Mục tiêu</span><select name="objective" defaultValue="clicks" onChange={(event) => setDraft((old: Payload) => ({ ...old, objective: event.target.value }))}><option value="clicks">Tăng lượt nhấp</option><option value="reach">Tăng độ nhận biết</option><option value="conversions">Tăng chuyển đổi</option></select></label><label className={styles.formField}><span>Kiểu chiến dịch</span><select name="mode" defaultValue="standard" onChange={(event) => setDraft((old: Payload) => ({ ...old, mode: event.target.value }))}><option value="standard">Quảng cáo thông thường</option><option value="product_feed">Quảng cáo từ nguồn sản phẩm</option></select></label>{draft.mode === "product_feed" && <label className={styles.formField}><span>Nguồn sản phẩm</span><select name="product_feed_id" defaultValue=""><option value="">Chọn nguồn</option>{feedChoices.map((row) => <option key={recordId(row)} value={recordId(row)}>{text(row.name || recordId(row))}</option>)}</select></label>}{labelForModal("Bắt đầu chạy từ ngày (không bắt buộc)", "start_date", "date")}{labelForModal("Ngày kết thúc (không bắt buộc)", "end_date", "date")}<label className={`${styles.formField} ${styles.wideField}`}><span>Tìm khu vực nhắm mục tiêu</span><input name="location_query" type="search" placeholder="Nhập thành phố hoặc tỉnh, ví dụ: Hồ Chí Minh" onChange={(event) => void searchLocations(event.target.value)}/><small>Nếu không chọn khu vực cụ thể, chiến dịch nhắm toàn Việt Nam.</small></label>{geoResults.length > 0 && <div className={`${styles.wideField} ${styles.filters}`}><strong>Kết quả khu vực</strong>{geoResults.map((place) => { const current = Array.isArray(draft.targetLocations) ? draft.targetLocations : []; const checked = current.some((item: Payload) => item.id === place.id); return <label key={String(place.id)} className={styles.formField}><span><input type="checkbox" checked={checked} onChange={(event) => setDraft((old: Payload) => ({ ...old, targetLocations: event.target.checked ? [...(old.targetLocations || []), { id: place.id, country_code: place.country_code, name: place.name, region_code: place.region_code, type: place.type }] : (old.targetLocations || []).filter((item: Payload) => item.id !== place.id) }))}/>{text(place.canonical_name || place.name)} · {text(place.country_code)}</span></label>; })}<small>{(draft.targetLocations || []).length} khu vực đã chọn</small></div>}{draft.objective === "conversions" && <label className={styles.formField}><span>Sự kiện chuyển đổi</span><select name="conversion_event_setting_id" defaultValue=""><option value="">Chọn sự kiện</option>{conversionChoices.filter((row) => row.archived !== true && row.event_type !== "custom").map((row) => <option key={recordId(row)} value={recordId(row)}>{text(row.name || row.event_type || recordId(row))}</option>)}</select></label>}<div className={styles.fieldHelp}>Chiến dịch được tạo ở trạng thái tạm dừng, chưa phân phối và chưa phát sinh chi phí. Ngân sách dùng tiền tệ của tài khoản.</div></>}
    {modal === "campaign-edit" && <>{labelForModal("Tên chiến dịch", "name", "text", false)}<label className={styles.formField}><span>Loại ngân sách</span><select name="budget_period" defaultValue={draft.budget?.lifetime_spend_limit_micros ? "lifetime" : "daily"}><option value="daily">Mỗi ngày</option><option value="lifetime">Toàn chiến dịch</option></select></label>{labelForModal(`Mức ngân sách (${currency})`, "budget", "number", false)}<label className={styles.formField}><span>Trạng thái</span><select name="status" defaultValue={String(draft.status || "paused").toLowerCase()}><option value="active">Đang chạy</option><option value="paused">Tạm dừng</option><option value="archived">Đã lưu trữ</option></select></label><div className={styles.fieldHelp}>Chọn đúng loại ngân sách hiện tại hoặc loại bạn muốn áp dụng.</div></>}
    {modal === "group" && <><label className={styles.formField}><span>Chiến dịch</span><select name="campaign_id" required defaultValue="" onChange={(event) => setDraft((old: Payload) => ({ ...old, campaign_id: event.target.value, productFilters: [] }))}><option value="">Chọn chiến dịch</option>{selectableCampaigns.map((row) => <option key={recordId(row)} value={recordId(row)}>{text(row.name)} · {humanize(String(row.status || "unknown"))}</option>)}</select></label>{labelForModal("Tên nhóm quảng cáo", "name", "text", true, "Ví dụ: Trang sức bạc đính đá") }<label className={styles.formField}><span>Giá thầu</span><select name="bid_strategy" defaultValue="automatic" onChange={(event) => setDraft((old: Payload) => ({ ...old, bid_strategy: event.target.value }))}><option value="automatic">Tự động theo chiến dịch</option><option value="fixed_bid">Mức giá cố định</option><option value="target_cpc">Chi phí mục tiêu mỗi lượt nhấp</option><option value="target_cpa">Chi phí mục tiêu mỗi chuyển đổi</option></select></label>{draft.bid_strategy && draft.bid_strategy !== "automatic" && labelForModal("Mức giá mục tiêu", "bid_amount", "number", true, "Theo tiền tệ tài khoản") }<label className={`${styles.formField} ${styles.wideField}`}><span>Từ gợi ý để ChatGPT hiểu khi nào nên hiển thị</span><textarea name="context_hints" placeholder="Mỗi gợi ý một dòng" rows={3}/></label><div className={styles.fieldHelp}>Nhóm mới được tạo ở trạng thái tạm dừng. Kiểu tính giá được khớp với mục tiêu của chiến dịch.</div></>}
    {modal === "group-edit" && <>{labelForModal("Tên nhóm quảng cáo", "name", "text", true)}<label className={styles.formField}><span>Trạng thái</span><select name="status" defaultValue={String(draft.status || "paused").toLowerCase()}><option value="active">Đang chạy</option><option value="paused">Tạm dừng</option><option value="archived">Đã lưu trữ</option></select></label></>}
    {modal === "ad" && <><label className={styles.formField}><span>Nhóm quảng cáo</span><select name="ad_group_id" required defaultValue=""><option value="">Chọn nhóm quảng cáo</option>{selectableCampaigns.map((row) => <option key={recordId(row)} value={recordId(row)}>{text(row.name)} · {recordId(row)}</option>)}</select></label>{labelForModal("Tên nội bộ", "name", "text", true, "Tên để GEME dễ quản lý")}<label className={styles.formField}><span>Loại mẫu</span><select name="creative_type" defaultValue="chat_card" onChange={(event) => setDraft((old: Payload) => ({ ...old, creative_type: event.target.value }))}><option value="chat_card">Quảng cáo hình ảnh và nội dung</option><option value="product_ad_template">Mẫu lấy hình và trang đích từ nguồn sản phẩm</option></select></label>{labelForModal("Tiêu đề quảng cáo (tối đa 50 ký tự)", "title", "text", true, "Trang sức đá quý tự nhiên GEME")}{labelForModal("Trang đích (HTTPS · dùng cho mẫu hình ảnh)", "target_url", "url", false, "https://geme.vn") }<label className={`${styles.formField} ${styles.wideField}`}><span>Nội dung (tối đa 100 ký tự)</span><textarea key={String(draft.creative_type || "chat_card")} name="body" defaultValue={draft.creative_type === "product_ad_template" ? "{{product.body}}" : ""} required maxLength={100} rows={3} placeholder="Khám phá trang sức bạc và đá quý tự nhiên tại GEME."/></label><label className={`${styles.formField} ${styles.wideField}`}><span>Ảnh quảng cáo · JPG, PNG hoặc WebP (không cần cho mẫu sản phẩm)</span><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => uploadFile(event, false)} disabled={uploading}/><small>{fileId ? `Ảnh đã tải lên (mã ${fileId})` : "Mẫu sản phẩm lấy ảnh trực tiếp từ nguồn được gắn cho nhóm quảng cáo."}</small></label></>}
    {modal === "ad-edit" && <>{labelForModal("Tên nội bộ", "name", "text", false)}{labelForModal("Tiêu đề", "title", "text", false)}{labelForModal("Trang đích (HTTPS)", "target_url", "url", false)}<label className={`${styles.formField} ${styles.wideField}`}><span>Nội dung</span><textarea name="body" maxLength={100} rows={3} defaultValue={draft.creative?.body || ""}/></label><label className={styles.formField}><span>Trạng thái</span><select name="status" defaultValue={String(draft.status || "paused").toLowerCase()}><option value="active">Đang chạy</option><option value="paused">Tạm dừng</option><option value="archived">Đã lưu trữ</option></select></label><div className={styles.fieldHelp}>Ảnh hiện tại được giữ nguyên nếu không tải ảnh mới.</div></>}
    {modal === "feed" && <>{labelForModal("Tên nguồn sản phẩm", "name", "text", true, "Nguồn sản phẩm GEME") }<label className={styles.formField}><span>Quốc gia bán hàng</span><select name="country" defaultValue="VN"><option value="VN">Việt Nam</option><option value="US">Hoa Kỳ</option><option value="SG">Singapore</option><option value="TH">Thái Lan</option></select></label><div className={styles.fieldHelp}>Sau khi tạo, mở nguồn để xem cấu hình gửi sản phẩm và lịch sử cập nhật.</div></>}
    {modal === "feed-edit" && <>{labelForModal("Tên nguồn sản phẩm", "name", "text", true)}<label className={styles.formField}><span>Nhập tệp đầy đủ thay thế danh mục hiện tại?</span><select name="is_full_refresh" defaultValue={String(Boolean(draft.is_full_refresh))}><option value="false">Không, giữ sản phẩm hiện tại</option><option value="true">Có, thay thế toàn bộ sản phẩm</option></select></label><label className={styles.formField}><span>Tôn trọng trạng thái đủ điều kiện tìm kiếm</span><select name="is_search_eligible_respected" defaultValue={String(draft.is_search_eligible_respected !== false)}><option value="true">Có</option><option value="false">Không</option></select></label><div className={styles.fieldHelp}>Khi bật thay thế toàn bộ, các sản phẩm không có trong lần tải đầy đủ tiếp theo có thể bị xóa khỏi nguồn.</div></>}
    {modal === "feed-product-edit" && <>
      <label className={styles.fieldStatic}><span>Nguồn sản phẩm</span><strong>{text(selected?.name || selected?.feed_id || selected?.id)}</strong></label>
      {labelForModal("Mã sản phẩm hiện có", "product_id", "text", true)}
      {labelForModal("Mã biến thể hiện có", "variant_id", "text", true)}
      <div className={styles.fieldHelp}>Nếu OpenAI chưa cung cấp mã biến thể, nhập đúng mã đã dùng khi gửi nguồn. Tên biến thể và mã dòng không nhất thiết là mã biến thể.</div>
      {labelForModal("Tên biến thể mới", "title", "text", false)}
      <label className={styles.formField}><span>Tình trạng hàng</span><select name="available" defaultValue=""><option value="">Giữ nguyên</option><option value="true">Còn hàng</option><option value="false">Hết hàng</option></select></label>
      {labelForModal("Giá mới (đơn vị nhỏ nhất của tiền tệ)", "price_amount", "number", false)}
      {labelForModal("Mã tiền tệ (ví dụ VND, USD)", "currency", "text", false)}
      <div className={styles.fieldHelp}>Chỉ điền các mục cần đổi. Để sửa ảnh, đường dẫn hoặc mô tả, hãy cập nhật nguồn danh mục và gửi lại nguồn đầy đủ. OpenAI có thể cần thời gian xử lý thay đổi.</div>
    </>}

    {modal === "pixel" && <>{labelForModal("Tên nguồn theo dõi", "name", "text", true, "Website GEME") }<div className={styles.fieldHelp}>OpenAI sẽ tạo mã Pixel ID. Sau đó cần cài Pixel lên website hoặc gửi sự kiện qua Conversions API.</div></>}
    {modal === "pixel-edit" && <><div className={styles.fieldStatic}><span>Nguồn website</span><strong>{String(draft.name || draft.pixel_id || "—")}</strong></div>
      <label className={styles.formField}><span>Đối sánh nâng cao tự động</span><select name="advanced_matching" defaultValue={String(draft.automatic_advanced_matching_enabled === true)}>
        <option value="false">Tắt</option><option value="true">Bật</option></select></label>
      <div className={styles.fieldHelp}>Tính năng phụ thuộc quyền tài khoản và lựa chọn quyền riêng tư của khách. OpenAI áp dụng cho nguồn Pixel này.</div></>}
    {modal === "conversion" && <>{labelForModal("Tên chuyển đổi", "name", "text", true, "Đơn hàng GEME") }<label className={styles.formField}><span>Loại sự kiện</span><select name="event_type" defaultValue="order_created"><option value="order_created">Đơn hàng hoàn tất</option><option value="checkout_started">Bắt đầu thanh toán</option><option value="contents_viewed">Xem sản phẩm/nội dung</option><option value="page_viewed">Xem trang</option><option value="items_added">Thêm sản phẩm</option><option value="lead_created">Khách hàng tiềm năng</option><option value="registration_completed">Hoàn tất đăng ký</option><option value="appointment_scheduled">Đặt lịch tư vấn</option><option value="subscription_created">Đăng ký trả phí</option><option value="trial_started">Bắt đầu dùng thử</option><option value="custom">Sự kiện riêng</option></select></label>{labelForModal("Tên sự kiện riêng (chỉ khi chọn sự kiện riêng)", "custom_event_name", "text", false, "Ví dụ: gem_product_inquiry")}<label className={styles.formField}><span>Nguồn theo dõi</span><select name="source_ids" multiple required size={Math.min(5, Math.max(2, (draft.availableSources || []).length))}>{(draft.availableSources || []).map((source: Payload) => <option key={String(source.id)} value={String(source.id)}>{String(source.name || source.id)}</option>)}</select><small>Chọn một hoặc nhiều nguồn. Giữ Ctrl để chọn nhiều nguồn.</small></label>{labelForModal("Cửa sổ ghi nhận (ngày)", "attribution_window_days", "number", true, "30")}<div className={styles.fieldHelp}>Với sự kiện riêng, nhập tên sự kiện theo yêu cầu OpenAI trước khi gửi dữ liệu.</div></>}
    {modal === "audience" && <>{labelForModal("Tên nhóm đối tượng", "name", "text", true, "Khách hàng GEME") }{labelForModal("Mô tả", "description", "text", false, "Mục đích sử dụng nhóm") }<label className={styles.formField}><span>Loại dữ liệu trong tệp</span><select name="identifier_type" defaultValue="email"><option value="email">Email</option><option value="phone">Số điện thoại</option><option value="email_sha256">Email đã mã hóa SHA-256</option><option value="phone_number_sha256">Số điện thoại đã mã hóa SHA-256</option></select></label><label className={`${styles.formField} ${styles.wideField}`}><span>Tệp khách hàng (CSV/TXT, tối đa 20 MB)</span><input type="file" accept=".csv,.txt,text/csv,text/plain" onChange={(event) => uploadFile(event, true)} disabled={uploading}/><small>{fileId ? `Đã tải tệp ${String(draft.filename || "")} (mã ${fileId})` : "Chỉ tải tệp khi đã có quyền sử dụng dữ liệu."}</small></label></>}
    {modal === "audience-merge" && <>{labelForModal("Tên nhóm mới sau khi gộp", "name", "text", true, "Khách hàng GEME") }<label className={`${styles.formField} ${styles.wideField}`}><span>Chọn từ 2 đến 64 nhóm</span><select name="custom_audience_ids" multiple required size={Math.min(8, Math.max(3, rows.length))}>{rows.map((row) => <option key={recordId(row)} value={recordId(row)}>{text(row.name || recordId(row))} · {recordId(row)}</option>)}</select><small>Giữ Ctrl để chọn nhiều nhóm. Nhóm gốc sẽ không bị xóa.</small></label></>}
    {modal === "budget" && <><div className={styles.fieldHelp}>Giới hạn này được gửi đến tài khoản quảng cáo. Hãy chọn số tiền phù hợp với ngân sách GEME.</div>{labelForModal(`Giới hạn chi tiêu mỗi ngày (${currency})`, "daily_spend_limit", "number", true, "Nhập số tiền")}</>}
    {modal === "brand" && <>{labelForModal("Tên thương hiệu hiển thị trên quảng cáo", "brand_name", "text", false, "GEME")}{labelForModal("Tên pháp nhân", "legal_name", "text", false, "")}{labelForModal("Website", "url", "url", false, "https://geme.vn")}<label className={`${styles.formField} ${styles.wideField}`}><span>Ảnh biểu tượng thương hiệu · tối thiểu 256 × 256</span><input type="file" accept="image/png,image/jpeg,image/webp" onChange={uploadAccountIcon} disabled={uploading}/><small>{fileId ? `Ảnh đã tải lên · mã ${fileId}` : "Tải ảnh lên nếu cần gửi biểu tượng GEME để xét duyệt."}</small></label><div className={styles.fieldHelp}>Nếu đổi tên pháp nhân hoặc thương hiệu công khai, OpenAI có thể tạm dừng phân phối để xét duyệt lại.</div></>}
    {(modal === "spend-window" || modal === "spend-window-edit") && <>{labelForModal("Tên kỳ ngân sách", "name", "text", false, "Ví dụ: Ngân sách tháng 1")}{labelForModal(`Giới hạn cho kỳ (${currency})`, "amount", "number", true, "Nhập số tiền")}{labelForModal("Ngày bắt đầu (được tính)", "start_date", "date", true)}{labelForModal("Ngày kết thúc (không tính)", "end_date", "date", true)}{labelForModal("Mã đơn đặt quảng cáo (nếu có)", "io_id", "text", false)}<div className={styles.fieldHelp}>OpenAI chỉ hỗ trợ kỳ ngân sách này với một số tài khoản thanh toán sau. Hai kỳ không được chồng ngày.</div></>}
    {modal === "feed-sftp" && <><label className={styles.formField}><span>Phương thức xác thực</span><select name="authentication_method" defaultValue="password"><option value="password">Mật khẩu do OpenAI tạo</option><option value="ssh_key">Khóa công khai SSH</option></select></label><label className={`${styles.formField} ${styles.wideField}`}><span>Khóa công khai SSH (chỉ cần chọn nếu dùng xác thực SSH)</span><textarea name="ssh_public_key" rows={3} placeholder="ssh-ed25519 AAAA…"/><small>Chỉ nhập khóa công khai. Không dán khóa riêng tư.</small></label><div className={styles.fieldHelp}>Tạo lại phương thức xác thực sẽ thay thế thông tin kết nối cũ. Mật khẩu mới chỉ hiển thị một lần.</div></>}
    {modal === "audience-members" && <><label className={styles.fieldStatic}><span>Nhóm đối tượng</span><strong>{text(selected?.name)}</strong></label><label className={styles.formField}><span>Thao tác</span><select name="action" defaultValue={draft.action || "add"}><option value="add">Thêm vào nhóm</option><option value="remove">Gỡ khỏi nhóm</option><option value="replace">Thay toàn bộ danh sách</option></select></label><label className={styles.formField}><span>Loại dữ liệu</span><select name="identifier_type" defaultValue="email"><option value="email">Email</option><option value="phone">Số điện thoại</option><option value="email_sha256">Email đã mã hóa SHA-256</option><option value="phone_number_sha256">Số điện thoại đã mã hóa SHA-256</option></select></label><label className={`${styles.formField} ${styles.wideField}`}><span>Chọn tệp danh sách (CSV/TXT)</span><input type="file" accept=".csv,.txt,text/csv,text/plain" onChange={(event) => uploadFile(event, true)} disabled={uploading}/><small>{fileId ? `Đã tải ${String(draft.filename || "")} · mã ${fileId}` : "Tệp sẽ được chuyển trực tiếp cho OpenAI Ads để xử lý."}</small></label></>}
    {modal === "capi-key" && <>{labelForModal("Tên khóa", "name", "text", true, "GEME server conversion key")}<div className={styles.fieldHelp}>Khóa chỉ được lưu dạng mã hóa trên máy chủ, không hiển thị trong trình duyệt. Chỉ tạo một lần cho mỗi tài khoản.</div></>}
    {modal === "capi-send" && <>{labelForModal("Pixel ID", "pixel_id", "text", true, "Mã Pixel từ ChatGPT Ads")}{labelForModal("Mã đơn / mã sự kiện", "event_id", "text", true, "Ví dụ: GEME-ORDER-1001")}<label className={styles.formField}><span>Loại sự kiện</span><select name="event_name" defaultValue="order_created"><option value="order_created">Đơn hàng hoàn tất</option><option value="checkout_started">Bắt đầu thanh toán</option><option value="contents_viewed">Xem sản phẩm/nội dung</option><option value="page_viewed">Xem trang</option><option value="items_added">Thêm sản phẩm</option><option value="lead_created">Khách hàng tiềm năng</option><option value="registration_completed">Hoàn tất đăng ký</option><option value="appointment_scheduled">Đặt lịch tư vấn</option><option value="subscription_created">Đăng ký trả phí</option><option value="trial_started">Bắt đầu dùng thử</option><option value="app_installed">Cài ứng dụng</option><option value="app_opened">Mở ứng dụng</option><option value="custom">Sự kiện riêng</option></select></label><label className={styles.formField}><span>Nguồn sự kiện</span><select name="action_source" defaultValue="web"><option value="web">Website</option><option value="mobile_app">Ứng dụng di động</option><option value="offline">Ngoại tuyến</option><option value="physical_store">Cửa hàng</option><option value="phone_call">Điện thoại</option><option value="email">Email</option><option value="other">Khác</option></select></label>{labelForModal("Tên sự kiện riêng (chỉ dùng với Sự kiện riêng)", "custom_event_name", "text", false, "Ví dụ: geme_product_inquiry")}{labelForModal("Giá trị chuyển đổi (không bắt buộc; số nguyên theo đơn vị tiền nhỏ nhất)", "value", "number", false, "Để trống nếu không áp dụng")}<label className={styles.formField}><span>Tiền tệ</span><input name="currency" defaultValue={currency} maxLength={3}/></label>{labelForModal("Trang nguồn của sự kiện (bắt buộc nếu là sự kiện website)", "source_url", "url", false, "https://geme.vn") }<label className={styles.formField}><span>Chế độ gửi</span><select name="mode" defaultValue="validate"><option value="validate">Kiểm tra hợp lệ (chưa ghi nhận chuyển đổi)</option><option value="send">Gửi thật</option></select></label><div className={styles.fieldHelp}>Dùng cùng một mã sự kiện khi cần chống ghi nhận trùng giữa Pixel và máy chủ. Không nhập email hoặc số điện thoại vào biểu mẫu này.</div></>}
  </div>;
}

type ChatgptAdsWorkspaceModal = "campaign" | "campaign-edit" | "group" | "group-edit" | "ad" | "ad-edit" | "feed" | "feed-edit" | "feed-product-edit" | "feed-sftp" | "pixel" | "pixel-edit" | "conversion" | "audience" | "audience-merge" | "budget" | "brand" | "spend-window" | "spend-window-edit" | "audience-members" | "capi-key" | "capi-send";
function modalTitle(modal: ChatgptAdsWorkspaceModal) { return ({ campaign: "Tạo chiến dịch", "campaign-edit": "Chỉnh sửa chiến dịch", group: "Tạo nhóm quảng cáo", "group-edit": "Chỉnh sửa nhóm quảng cáo", ad: "Tạo mẫu quảng cáo", "ad-edit": "Chỉnh sửa mẫu quảng cáo", feed: "Thêm nguồn sản phẩm", "feed-edit": "Cài đặt nguồn sản phẩm", "feed-product-edit": "Cập nhật biến thể sản phẩm", "feed-sftp": "Thiết lập kết nối SFTP", pixel: "Thêm nguồn theo dõi website", "pixel-edit": "Chỉnh sửa nguồn theo dõi", conversion: "Tạo định nghĩa chuyển đổi", audience: "Tạo nhóm đối tượng", "audience-merge": "Gộp nhóm đối tượng", budget: "Đặt giới hạn chi tiêu", brand: "Cập nhật thông tin thương hiệu", "spend-window": "Thêm kỳ ngân sách", "spend-window-edit": "Chỉnh sửa kỳ ngân sách", "audience-members": "Cập nhật danh sách khách hàng", "capi-key": "Tạo khóa máy chủ", "capi-send": "Kiểm tra sự kiện chuyển đổi" } as const)[modal]; }
function messageOf(reason: unknown, fallback: string) { return reason instanceof Error && reason.message ? reason.message : fallback; }
function firstValue(row: Payload, target: Section) { const keys = target === "campaigns" ? ["name"] : target === "groups" ? ["name"] : target === "ads" ? ["name", "creative.title", "title"] : target === "feeds" ? ["name"] : target === "conversions" ? ["name", "pixel_id", "id"] : target === "audiences" ? ["name"] : target === "activity" ? ["action", "event", "actor", "resource_name"] : ["name", "brand_name", "id"]; return getNested(row, keys.find((key) => getNested(row, key) != null) || "id"); }
function getNested(row: Payload, key: string): any { return key.split(".").reduce((value, part) => value && typeof value === "object" ? value[part] : undefined, row); }
function columnKeys(rows: Payload[], target: Section) { const preference: Record<Section, string[]> = { "business-agent": [], billing: [], bulk: [], reports: [], products: [], overview: ["start_time", "end_time", "impressions", "clicks", "spend", "conversions"], campaigns: ["status", "objective", "bidding_type", "budget", "start_time", "end_time"], groups: ["campaign_id", "status", "bidding_config", "description"], ads: ["status", "review_status", "creative", "updated_at"], feeds: ["countries", "updated_at", "status"], conversions: ["client_type", "pixel_id", "event_type", "attribution_window_days", "archived"], audiences: ["status", "matched_user_count_range", "uploaded_identifier_count_range", "membership_revision"], account: ["status", "currency_code", "timezone", "daily_spend_limit"], activity: ["created_at", "actor", "action", "resource_name"], };
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))].filter((key) => !/id|name|secret|token|password|credential|api_key|creative|targeting|bidding_config/i.test(key));
  const picked = preference[target].filter((key) => keys.includes(key));
  return (picked.length ? picked : keys).slice(0, 4);
}
function labelFor(key: string) { const labels: Record<string, string> = { status: "Trạng thái", objective: "Mục tiêu", bidding_type: "Cách tính", campaign_id: "Chiến dịch", ad_group_id: "Nhóm quảng cáo", review_status: "Duyệt mẫu", updated_at: "Cập nhật", start_time: "Bắt đầu", end_time: "Kết thúc", created_at: "Thời gian", currency_code: "Tiền tệ", timezone: "Múi giờ", daily_spend_limit: "Hạn mức/ngày", pixel_id: "Pixel ID", event_type: "Loại sự kiện", attribution_window_days: "Cửa sổ ghi nhận", countries: "Quốc gia", archived: "Lưu trữ", matched_user_count_range: "Quy mô khớp", uploaded_identifier_count_range: "Số dữ liệu tải lên", membership_revision: "Phiên bản danh sách", spend: "Chi phí", impressions: "Lượt hiển thị", clicks: "Lượt nhấp", conversions: "Chuyển đổi", actor: "Người thực hiện", action: "Hoạt động", resource_name: "Đối tượng" };
  return labels[key] || humanize(key);
}
function formatCell(key: string, value: unknown, currency: string) { if (value == null || value === "") return "—"; if (typeof value === "object") return Array.isArray(value) ? value.map((item) => typeof item === "string" ? item : JSON.stringify(item)).join(", ") : Object.entries(value as Payload).map(([k, v]) => `${labelFor(k)}: ${text(v)}`).join(" · "); if (/status|objective|type|event/i.test(key)) return humanize(String(value)); if (/spend|budget|amount|price|cost/i.test(key) && Number.isFinite(Number(value))) return money(Number(value), currency); if (/time$/i.test(key) && /^\d{10,13}$/.test(String(value))) return new Date(Number(value) * (String(value).length === 10 ? 1000 : 1)).toLocaleString("vi-VN"); return text(value); }
function statePillClass(key: string, value: unknown) { if (!/status|review/i.test(key)) return ""; const status = String(value || "").toLowerCase(); return /active|approved|ready|connected/.test(status) ? styles.pillGood : /paused|pending|review|processing/.test(status) ? styles.pillWait : /reject|error|fail|archive/.test(status) ? styles.pillBad : ""; }
function buildProductSet(feedId: string, value: unknown) {
  if (!Array.isArray(value)) return undefined;
  if (!feedId) {
    if (value.length) throw new Error("Chưa xác định được nguồn sản phẩm của chiến dịch.");
    return undefined;
  }
  const filters = value.map((entry) => {
    const item = asObject(entry);
    const values = Array.isArray(item.values) ? item.values.map(String).map((part: string) => part.trim()).filter(Boolean) : [];
    if (!item.field || !item.operator || !values.length) throw new Error("Nhập đầy đủ giá trị cho từng điều kiện lọc sản phẩm.");
    return { field: String(item.field), operator: String(item.operator), values };
  });
  return { product_feed_id: feedId, filters };
}
function dateDaysAgo(days: number) { const date = new Date(); date.setDate(date.getDate() - days); return date.toISOString().slice(0, 10); }
function dateYesterday() { const date = new Date(); date.setDate(date.getDate() - 1); return date.toISOString().slice(0, 10); }
function isHttps(value: string) { try { return new URL(value).protocol === "https:"; } catch { return false; } }
