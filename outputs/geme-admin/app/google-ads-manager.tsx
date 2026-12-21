"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { GOOGLE_CONVERSION_CATEGORIES, GOOGLE_VIEWS, googleBidding, googleCampaignNegative, googleConversionSettings, googleConversionStatus, googleCreate, googleCreateAsset, googleCreateConversion, googleCsvCell, googleDeclaration, googleEditSearchAd, googleLinkAsset, googleMutation, googleQuery, googleRange, googleRemoveAsset, googleRemoveTarget, googleShoppingIssues, googleShoppingStatus, googleValue, validGoogleRange, type GoogleCreateSection, type GoogleRow, type GoogleSection } from "./google-ads-manager-utils";
import styles from "./google-ads-manager.module.css";

type Request = (path: string, method?: string, body?: unknown) => Promise<any>;
type Props = { section: GoogleSection; customerId: string; request: Request; configured: boolean; canManage: boolean; mutationsEnabled: boolean; createCampaign: () => void; navigate: (s: GoogleSection) => void };
type Change = { operations: GoogleRow[]; description: string; methodId?: string; impact?: string };
const metricLabels = ["Hiển thị", "Lượt nhấp", "CTR", "Chi phí", "Chuyển đổi", "Giá trị chuyển đổi"];
const metricKeys = ["impressions", "clicks", "ctr", "costMicros", "conversions", "conversionsValue"];
const hasPerformance = (section: GoogleSection) => ["campaigns", "adGroups", "ads", "keywords", "assetGroups"].includes(section) || !!GOOGLE_VIEWS[section].dated;
const canCreate = (section: GoogleSection): section is GoogleCreateSection => ["adGroups", "ads", "keywords", "budgets", "locationTargets", "languages"].includes(section);
const stateLabels: Record<string, string> = { ENABLED: "Đang bật", PAUSED: "Tạm dừng", REMOVED: "Đã xóa", APPROVED: "Đã duyệt", DISAPPROVED: "Bị từ chối", UNDER_REVIEW: "Đang xét duyệt", HIDDEN: "Đã ẩn", SEARCH: "Tìm kiếm", DISPLAY: "Hiển thị", SHOPPING: "Mua sắm", VIDEO: "Video", PERFORMANCE_MAX: "Tối đa hiệu suất", DEMAND_GEN: "Tạo nhu cầu", MULTI_CHANNEL: "Đa kênh", SMART: "Thông minh", TARGET_SPEND: "Tối đa lượt nhấp", MAXIMIZE_CONVERSIONS: "Tối đa chuyển đổi", MAXIMIZE_CONVERSION_VALUE: "Tối đa giá trị chuyển đổi", MANUAL_CPC: "CPC thủ công", EXACT: "Chính xác", PHRASE: "Cụm từ", BROAD: "Rộng", MOBILE: "Điện thoại", DESKTOP: "Máy tính", TABLET: "Máy tính bảng", SITELINK: "Liên kết trang web", CALLOUT: "Chú thích", RESPONSIVE_SEARCH_AD: "Quảng cáo tìm kiếm thích ứng", DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING: "Không chứa quảng cáo chính trị EU", CONTAINS_EU_POLITICAL_ADVERTISING: "Có quảng cáo chính trị EU", UNSPECIFIED: "Chưa khai báo" };
const formatNumber = (n: number, digits = 2) => new Intl.NumberFormat("vi-VN", { maximumFractionDigits: digits }).format(n);
function showValue(value: unknown, kind?: string) {
  if (value == null || value === "") return "—";
  if (kind === "status") return ["ELIGIBLE", "ELIGIBLE_LIMITED", "NOT_ELIGIBLE", "UNKNOWN"].includes(String(value)) ? googleShoppingStatus(value) : stateLabels[String(value)] || String(value);
  if (kind === "money") return formatNumber(Number(value) / 1_000_000);
  if (typeof value === "boolean") return value ? "Có" : "Không";
  return typeof value === "object" ? "—" : stateLabels[String(value)] || String(value);
}
function metrics(row: GoogleRow) {
  const m = row.metrics || {};
  const impressions = Number(m.impressions || 0), clicks = Number(m.clicks || 0);
  return [formatNumber(impressions, 0), formatNumber(clicks, 0), impressions ? formatNumber(clicks / impressions * 100) + "%" : "—", formatNumber(Number(m.costMicros || 0) / 1_000_000), formatNumber(Number(m.conversions || 0)), formatNumber(Number(m.conversionsValue || 0))];
}
export async function queryRows(request: Request, customerId: string, query: string) {
  const rows: GoogleRow[] = []; let pageToken = ""; const seen = new Set<string>();
  do {
    const result = await request("admin/marketing/google-ads/query", "POST", { customerId, query, pageToken });
    rows.push(...(Array.isArray(result.results) ? result.results : []));
    pageToken = typeof result.nextPageToken === "string" ? result.nextPageToken : "";
    if (pageToken && seen.has(pageToken)) throw new Error("Google trả con trỏ trang bị lặp. Hãy thu hẹp dữ liệu.");
    if (pageToken) seen.add(pageToken);
  } while (pageToken && rows.length < 50000);
  return rows;
}
function rowKey(section: GoogleSection, row: GoogleRow) {
  const view = GOOGLE_VIEWS[section];
  return String(view.key ? googleValue(row, view.key) || "" : view.fields.map(f => showValue(googleValue(row, f.field))).join("|") || "");
}
function downloadCsv(headers: string[], rows: unknown[][], name: string) {
  const csv = "\ufeff" + [headers, ...rows].map(row => row.map(googleCsvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a"); link.href = url; link.download = `google-ads-${name}.csv`; link.click(); URL.revokeObjectURL(url);
}

export function GoogleAdsOverview({ request, customerId, configured, navigate }: { request: Request; customerId: string; configured: boolean; navigate: (s: GoogleSection) => void }) {
  const [values, setValues] = useState<string[] | null>(null); const [error, setError] = useState("");
  const [range, setRange] = useState(() => googleRange(30)); const [refresh, setRefresh] = useState(0);
  const requestRef = useRef(request); requestRef.current = request;
  useEffect(() => {
    if (!configured || !customerId) return;
    let active = true; setValues(null); setError("");
    void queryRows(requestRef.current, customerId, googleQuery("campaigns", range, true)).then(rows => {
      const total = rows.reduce((sum, row) => { for (const k of ["impressions", "clicks", "costMicros", "conversions", "conversionsValue"]) sum[k] += Number(row.metrics?.[k] || 0); return sum; }, { impressions: 0, clicks: 0, costMicros: 0, conversions: 0, conversionsValue: 0 });
      if (active) setValues(metrics({ metrics: total }));
    }).catch(e => { if (active) setError(e instanceof Error ? e.message : "Không tải được báo cáo."); });
    return () => { active = false; };
  }, [customerId, configured, range, refresh]);
  return <section className={styles.overview}>
    <div className={styles.toolbar}><div><h2>Hiệu quả quảng cáo</h2><p>Số liệu từ tài khoản Google Ads đã kết nối.</p></div><div className={styles.actions}><select aria-label="Khoảng thời gian" onChange={e => setRange(googleRange(Number(e.target.value)))} defaultValue="30"><option value="7">7 ngày gần đây</option><option value="30">30 ngày gần đây</option><option value="90">90 ngày gần đây</option></select><button onClick={() => setRefresh(v => v + 1)}>Làm mới</button></div></div>
    {error && <p className={styles.error} role="alert">{error}</p>}
    <div className={styles.metrics}>{metricLabels.map((label, i) => <article key={label}><span>{label}</span><strong>{values?.[i] ?? "—"}</strong></article>)}</div>
    <div className={styles.actions}><button onClick={() => navigate("campaigns")}>Quản lý chiến dịch</button><button onClick={() => navigate("conversions")}>Xem chuyển đổi</button></div>
  </section>;
}

const reportSections: GoogleSection[] = ["campaigns", "adGroups", "ads", "keywords", "searchTerms", "assetGroups", "locations", "devices"];
export function GoogleAdsReports({ request, customerId, configured }: { request: Request; customerId: string; configured: boolean }) {
  const [source, setSource] = useState<GoogleSection>("campaigns");
  const [range, setRange] = useState(() => googleRange(30)); const [draft, setDraft] = useState(range);
  const [hidden, setHidden] = useState<string[]>([]); const [rows, setRows] = useState<GoogleRow[]>([]);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [refresh, setRefresh] = useState(0); const [page, setPage] = useState(0);
  const requestRef = useRef(request); requestRef.current = request;
  const view = GOOGLE_VIEWS[source];
  useEffect(() => {
    if (!configured || !customerId) return;
    let active = true; setBusy(true); setError(""); setRows([]); setPage(0);
    void queryRows(requestRef.current, customerId, googleQuery(source, range, true)).then(data => { if (active) setRows(data); })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : "Không tải được báo cáo."); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [source, range, customerId, configured, refresh]);
  const fields = view.fields.filter(f => !hidden.includes(f.field));
  const indexes = metricLabels.map((_, i) => i).filter(i => !hidden.includes(metricKeys[i]));
  const headers = [...fields.map(f => f.label), ...indexes.map(i => metricLabels[i])];
  const cells = (row: GoogleRow) => [...fields.map(f => showValue(googleValue(row, f.field), f.kind)), ...indexes.map(i => metrics(row)[i])];
  const toggleField = (key: string) => setHidden(old => old.includes(key) ? old.filter(k => k !== key) : [...old, key]);
  return <section className={styles.panel}>
    <div className={styles.toolbar}><div><span className={styles.eyebrow}>BÁO CÁO GOOGLE ADS</span><h2>Tạo báo cáo</h2><p>Chọn loại dữ liệu, khoảng thời gian và các chỉ số cần xem.</p></div><div className={styles.actions}><button disabled={busy} onClick={() => setRefresh(v => v + 1)}>Làm mới</button><button disabled={!rows.length || !headers.length} onClick={() => downloadCsv(headers, rows.map(cells), source)}>Xuất CSV</button></div></div>
    <div className={styles.filters}><label>Loại báo cáo <select value={source} onChange={e => { setSource(e.target.value as GoogleSection); setHidden([]); }} >{reportSections.map(s => <option key={s} value={s}>{GOOGLE_VIEWS[s].name}</option>)}</select></label>
      <form className={styles.dates} onSubmit={e => { e.preventDefault(); if (!validGoogleRange(draft)) { setError("Khoảng ngày không hợp lệ hoặc vượt 366 ngày."); return; } setRange({ ...draft }); }}><input aria-label="Từ ngày" type="date" value={draft.since} onChange={e => setDraft(d => ({ ...d, since: e.target.value }))}/><input aria-label="Đến ngày" type="date" value={draft.until} onChange={e => setDraft(d => ({ ...d, until: e.target.value }))}/><button>Áp dụng</button></form>
    </div>
    <details><summary>Chọn cột và chỉ số</summary><div className={styles.columnPicker}>{[...view.fields.map(f => ({ key: f.field, label: f.label })), ...metricLabels.map((label, i) => ({ key: metricKeys[i], label }))].map(f => <label key={f.key}><input type="checkbox" checked={!hidden.includes(f.key)} onChange={() => toggleField(f.key)}/>{f.label}</label>)}</div></details>
    {error && <p className={styles.error} role="alert">{error}</p>}
    <div className={styles.tableWrap}><table><thead><tr>{headers.map((h,i) => <th key={i}>{h}</th>)}</tr></thead><tbody>{rows.length ? rows.slice(page * 100, (page + 1) * 100).map((r,i) => <tr key={i}>{cells(r).map((v,j) => <td key={j}>{v}</td>)}</tr>) : <tr><td colSpan={Math.max(1,headers.length)} className={styles.empty}>{busy ? "Đang lấy báo cáo…" : configured ? "Chưa có dữ liệu trong kỳ." : "Chưa kết nối tài khoản."}</td></tr>}</tbody></table></div>
    <div className={styles.actions}><span>{rows.length} dòng · Trang {page + 1} / {Math.max(1, Math.ceil(rows.length / 100))}</span><button disabled={page === 0} onClick={() => setPage(p => p - 1)}>Trước</button><button disabled={(page + 1) * 100 >= rows.length} onClick={() => setPage(p => p + 1)}>Sau</button></div>
  </section>;
}

export default function GoogleAdsManager({ section, customerId, request, configured, canManage, mutationsEnabled, createCampaign, navigate }: Props) {
  const view = GOOGLE_VIEWS[section]; const performance = hasPerformance(section);
  const requestRef = useRef(request); requestRef.current = request;
  const [range, setRange] = useState(() => googleRange(30)); const [draftRange, setDraftRange] = useState(range);
  const [rows, setRows] = useState<GoogleRow[]>([]); const [stats, setStats] = useState<Map<string, GoogleRow>>(new Map());
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [warning, setWarning] = useState("");
  const [refresh, setRefresh] = useState(0); const [search, setSearch] = useState(""); const [status, setStatus] = useState("");
  const [campaignFilter, setCampaignFilter] = useState(""); const [selected, setSelected] = useState<Set<string>>(new Set());
  const [columns, setColumns] = useState<string[]>([]); const [showColumns, setShowColumns] = useState(false);
  const [sort, setSort] = useState(""); const [detail, setDetail] = useState<GoogleRow | null>(null);
  const [dialog, setDialog] = useState<"create" | "asset" | "linkAsset" | "conversion" | "conversionSettings" | "declaration" | "editAd" | "bidding" | "negative" | "change" | null>(null); const [form, setForm] = useState<Record<string, string>>({});
  const [adResource, setAdResource] = useState("");
  const [parents, setParents] = useState<Array<{ name: string; resource: string }>>([]);
  const [targets, setTargets] = useState<Array<{ name: string; resource: string }>>([]);
  const [page, setPage] = useState(0);
  const [change, setChange] = useState<Change | null>(null); const [preview, setPreview] = useState(false); const [phrase, setPhrase] = useState("");
  const [localPreview, setLocalPreview] = useState(false);
  const [actionBusy, setActionBusy] = useState(false); const [actionError, setActionError] = useState(""); const [notice, setNotice] = useState("");
  useEffect(() => { setSearch(""); setStatus(""); setCampaignFilter(""); setSelected(new Set()); setColumns([]); setSort(""); setDetail(null); setDialog(null); setNotice(""); }, [section, customerId]);
  useEffect(() => {
    if (!configured || !customerId) { setRows([]); setStats(new Map()); return; }
    let active = true; setBusy(true); setError(""); setWarning(""); setRows([]); setStats(new Map()); setSelected(new Set());
    const run = async () => {
      const base = await queryRows(requestRef.current, customerId, googleQuery(section, range));
      if (!active) return;
      setRows(base);
      if (performance && !view.dated) {
        try {
          const values = await queryRows(requestRef.current, customerId, googleQuery(section, range, true));
          if (active) setStats(new Map(values.map(row => [rowKey(section, row), row])));
        } catch (e) { if (active) setWarning(e instanceof Error ? e.message : "Chưa tải được số liệu hiệu quả."); }
      }
    };
    void run().catch(e => { if (active) setError(e instanceof Error ? e.message : "Không tải được dữ liệu Google Ads."); }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [section, customerId, configured, range, refresh, performance, view.dated]);
  const campaigns = useMemo(() => [...new Set(rows.map(r => String(googleValue(r, "campaign.name") || "")).filter(Boolean))].sort(), [rows]);
  const filtered = useMemo(() => {
    const term = search.toLocaleLowerCase("vi").trim();
    const result = rows.filter(row => {
      const text = view.fields.map(f => showValue(googleValue(row, f.field), f.kind)).join(" ").toLocaleLowerCase("vi");
      const rowStatus = view.fields.find(f => f.kind === "status" && f.label === "Trạng thái");
      return (!term || text.includes(term)) && (!status || (rowStatus && googleValue(row, rowStatus.field) === status)) && (!campaignFilter || googleValue(row, "campaign.name") === campaignFilter);
    });
    if (sort) result.sort((a,b) => showValue(googleValue(a, sort)).localeCompare(showValue(googleValue(b, sort)), "vi", { numeric: true }));
    return result;
  }, [rows, search, status, campaignFilter, sort, view]);
  const visibleFields = view.fields.filter(f => !columns.includes(f.field));
  const pageSize = 100;
  const pageRows = filtered.slice(page * pageSize, (page + 1) * pageSize);
  useEffect(() => { setPage(0); }, [section, customerId, search, status, campaignFilter, sort, range]);
  const valuesFor = (row: GoogleRow) => [...visibleFields.map(f => showValue(googleValue(row, f.field), f.kind)), ...(performance ? (!view.dated && (busy || warning) && !stats.has(rowKey(section, row)) ? metricLabels.map(() => "—") : metrics(view.dated ? row : stats.get(rowKey(section, row)) || {})) : [])];
  const toggle = (key: string) => setSelected(old => { const next = new Set(old); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  const resetDialog = () => { setDialog(null); setChange(null); setPreview(false); setLocalPreview(false); setPhrase(""); setActionError(""); };
  const prepare = (targets: GoogleRow[], value: string | number, mode?: "name") => {
    try {
      if (!view.key || !targets.length) throw new Error("Chưa chọn mục cần thay đổi.");
      const operations = targets.map(r => googleMutation(section, String(googleValue(r, view.key!) || ""), value, mode));
      setChange({ operations, description: `${targets.length} mục · ${stateLabels[String(value)] || String(value)}`, impact: value === "ENABLED" ? "Bật mục có thể khiến quảng cáo bắt đầu phân phối và phát sinh chi phí." : section === "budgets" ? "Đổi ngân sách có thể ảnh hưởng các chiến dịch dùng chung ngân sách này." : undefined }); setPreview(false); setLocalPreview(false); setPhrase(""); setActionError(""); setDialog("change"); setDetail(null);
    } catch (e) { setNotice(e instanceof Error ? e.message : "Không thể chuẩn bị thay đổi."); }
  };
  const openCreate = async () => {
    setForm({ match: "PHRASE", url: "https://geme.vn" }); setParents([]); setTargets([]); setActionError(""); setPreview(false); setPhrase(""); setChange(null); setDialog("create");
    if (section === "budgets") return;
    const parentSection = ["adGroups", "locationTargets", "languages"].includes(section) ? "campaigns" : "adGroups";
    try {
      const data = await queryRows(requestRef.current, customerId, googleQuery(parentSection, range));
      const key = GOOGLE_VIEWS[parentSection].key!; const name = parentSection === "campaigns" ? "campaign.name" : "ad_group.name";
      setParents(data.filter(r => googleValue(r, parentSection === "campaigns" ? "campaign.status" : "ad_group.status") !== "REMOVED" && (section !== "languages" || ["DISPLAY", "VIDEO", "PERFORMANCE_MAX", "MULTI_CHANNEL"].includes(String(googleValue(r, "campaign.advertising_channel_type")))) && (section !== "adGroups" || googleValue(r, "campaign.advertising_channel_type") === "SEARCH") && (parentSection !== "adGroups" || googleValue(r, "ad_group.type") === "SEARCH_STANDARD")).map(r => ({ resource: String(googleValue(r, key)), name: String(googleValue(r, name) || "") })));
    } catch (e) { setActionError(e instanceof Error ? e.message : "Không tải được danh sách cấp cha."); }
  };
  const lookupTarget = async () => {
    const term = (form.lookup || "").trim();
    if (term.length < 2 || !/^[\p{L}\p{N} ]+$/u.test(term)) { setActionError("Nhập ít nhất 2 chữ hoặc số để tìm."); return; }
    setActionError(""); setTargets([]);
    const resource = section === "locationTargets" ? "geo_target_constant" : "language_constant";
    try {
      const rows = await queryRows(requestRef.current, customerId, `SELECT ${resource}.resource_name, ${resource}.name FROM ${resource} WHERE ${resource}.name LIKE '%${term}%' LIMIT 30`);
      setTargets(rows.map(r => ({ resource: String(googleValue(r, `${resource}.resource_name`)), name: String(googleValue(r, `${resource}.name`)) })));
      if (!rows.length) setActionError("Google chưa tìm thấy kết quả phù hợp.");
    } catch (e) { setActionError(e instanceof Error ? e.message : "Không tìm được mục tiêu."); }
  };
  const stageCreate = (event: FormEvent) => {
    event.preventDefault(); setActionError("");
    try {
      if (!canCreate(section)) return;
      setChange({ operations: [googleCreate(section, form, customerId)], description: `Tạo ${view.name.toLocaleLowerCase("vi")}` }); setDialog("change"); setPreview(false);
    } catch (e) { setActionError(e instanceof Error ? e.message : "Dữ liệu chưa hợp lệ."); }
  };
  const editAd = (row: GoogleRow) => {
    const ad = row.adGroupAd?.ad || {};
    const rsa = ad.responsiveSearchAd || {};
    setAdResource(String(ad.resourceName || ""));
    setForm({ url: String(ad.finalUrls?.[0] || ""), headlines: (rsa.headlines || []).map((x: GoogleRow) => x.text).join("\n"), descriptions: (rsa.descriptions || []).map((x: GoogleRow) => x.text).join("\n") });
    setDetail(null); setActionError(""); setDialog("editAd");
  };
  const stageAdEdit = (event: FormEvent) => {
    event.preventDefault(); setActionError("");
    try { setChange({ operations: [googleEditSearchAd(adResource, form)], description: "Cập nhật nội dung quảng cáo tìm kiếm" }); setDialog("change"); setPreview(false); setPhrase(""); }
    catch (e) { setActionError(e instanceof Error ? e.message : "Nội dung chưa hợp lệ."); }
  };
  const stageBidding = (event: FormEvent) => {
    event.preventDefault(); setActionError("");
    try { setChange({ operations: [googleBidding(adResource, form.strategy || "", form.target || "")], description: "Cập nhật chiến lược giá thầu" }); setDialog("change"); setPreview(false); setPhrase(""); }
    catch (e) { setActionError(e instanceof Error ? e.message : "Chiến lược chưa hợp lệ."); }
  };
  const stageTargetRemoval = (row: GoogleRow) => {
    try { setChange({ operations: [googleRemoveTarget(String(googleValue(row, "campaign_criterion.resource_name") || ""))], description: "Gỡ tiêu chí nhắm mục tiêu khỏi chiến dịch" }); setDetail(null); setDialog("change"); setPreview(false); setLocalPreview(false); setPhrase(""); }
    catch (e) { setActionError(e instanceof Error ? e.message : "Không thể chuẩn bị thay đổi."); }
  };
  const openNegative = async (row?: GoogleRow) => {
    const parent = row ? String(googleValue(row, "campaign.resource_name") || "") : "";
    setForm({ parent, name: row ? String(googleValue(row, "search_term_view.search_term") || "") : "", match: "EXACT" });
    setParents([]); setDetail(null); setActionError(""); setDialog("negative");
    try {
      const data = await queryRows(requestRef.current, customerId, googleQuery("campaigns", range));
      setParents(data.filter(r => ["SEARCH", "SHOPPING", "PERFORMANCE_MAX"].includes(String(googleValue(r, "campaign.advertising_channel_type"))) && googleValue(r, "campaign.status") !== "REMOVED")
        .map(r => ({ resource: String(googleValue(r, "campaign.resource_name")), name: String(googleValue(r, "campaign.name")) })));
    } catch (e) { setActionError(e instanceof Error ? e.message : "Không tải được chiến dịch."); }
  };
  const stageNegative = (event: FormEvent) => {
    event.preventDefault(); setActionError("");
    try { stageOperations([googleCampaignNegative(customerId, form.parent || "", form.name || "", form.match || "")], "Thêm từ khóa loại trừ vào chiến dịch"); }
    catch (e) { setActionError(e instanceof Error ? e.message : "Từ khóa chưa hợp lệ."); }
  };
  const stageRecommendation = (row: GoogleRow, action: "apply" | "dismiss") => {
    const resourceName = String(googleValue(row, "recommendation.resource_name") || "");
    if (!/^customers\/\d{10}\/recommendations\/[A-Za-z0-9_~-]+$/.test(resourceName)) { setActionError("Mã đề xuất không hợp lệ."); return; }
    setChange({ operations: [{ resourceName }], methodId: `customers.recommendations.${action}`, description: action === "apply" ? "Áp dụng đề xuất Google với các giá trị được đề xuất" : "Bỏ qua đề xuất Google" });
    setDetail(null); setDialog("change"); setPreview(false); setLocalPreview(false); setPhrase("");
  };
  const stageOperations = (operations: GoogleRow[], description: string) => {
    setChange({ operations, description }); setDialog("change"); setPreview(false); setLocalPreview(false); setPhrase(""); setActionError("");
  };
  const openAssetLink = async (row: GoogleRow) => {
    setAdResource(String(googleValue(row, "asset.resource_name") || ""));
    setForm({ type: String(googleValue(row, "asset.type") || "") }); setParents([]); setDetail(null); setActionError(""); setDialog("linkAsset");
    try {
      const data = await queryRows(requestRef.current, customerId, googleQuery("campaigns", range));
      setParents(data.filter(r => googleValue(r, "campaign.status") !== "REMOVED").map(r => ({ resource: String(googleValue(r, "campaign.resource_name")), name: String(googleValue(r, "campaign.name") || "") })));
    } catch (e) { setActionError(e instanceof Error ? e.message : "Không tải được chiến dịch."); }
  };
  const stageSpecial = (event: FormEvent) => {
    event.preventDefault(); setActionError("");
    try {
      if (dialog === "asset") stageOperations([googleCreateAsset(form)], "Tạo thành phần quảng cáo");
      if (dialog === "linkAsset") stageOperations([googleLinkAsset(form.parent || "", adResource, form.type || "")], "Gắn thành phần vào chiến dịch");
      if (dialog === "conversion") stageOperations([googleCreateConversion(form)], "Tạo hành động chuyển đổi trên website");
      if (dialog === "conversionSettings") stageOperations([googleConversionSettings(adResource, form.primary || "")], "Đổi vai trò chuyển đổi trong tối ưu giá thầu");
      if (dialog === "declaration") stageOperations([googleDeclaration(adResource, form.declaration || "")], "Cập nhật khai báo quảng cáo chính trị EU");
    } catch (e) { setActionError(e instanceof Error ? e.message : "Dữ liệu chưa hợp lệ."); }
  };
  const changeConversion = (row: GoogleRow, status: string) => {
    try { const op = googleConversionStatus(String(googleValue(row, "conversion_action.resource_name") || ""), status); setDetail(null); stageOperations([op], status === "ENABLED" ? "Bật chuyển đổi" : "Ẩn chuyển đổi khỏi báo cáo"); }
    catch (e) { setActionError(e instanceof Error ? e.message : "Không thể thay đổi chuyển đổi."); }
  };
  const removeAssetLink = (row: GoogleRow) => {
    try { const op = googleRemoveAsset(String(googleValue(row, "campaign_asset.resource_name") || "")); setDetail(null); stageOperations([op], "Gỡ thành phần khỏi chiến dịch"); }
    catch (e) { setActionError(e instanceof Error ? e.message : "Không thể gỡ thành phần."); }
  };
  const send = async (execute: boolean) => {
    if (!change) return;
    setActionBusy(true); setActionError("");
    try {
      const methodId = change.methodId || "customers.googleAds.mutate";
      const result = await request(`admin/marketing/google-ads/api-${execute ? "execute" : "preview"}`, "POST", { methodId, pathParams: { customerId }, body: methodId === "customers.googleAds.mutate" ? { partialFailure: false, mutateOperations: change.operations } : { partialFailure: false, operations: change.operations }, ...(execute ? { confirmation: phrase } : {}) });
      if (execute && result.kind === "executed") { resetDialog(); setNotice("Google đã nhận thay đổi."); setRefresh(v => v + 1); }
      else if (result.kind === "validated_preview") { setLocalPreview(false); setPreview(true); }
      else if (result.kind === "local_preview" && change.methodId) { setLocalPreview(true); setPreview(true); }
      else setActionError(result.message || "Google chưa xác nhận kiểm tra hợp lệ.");
    } catch (e) { setActionError(e instanceof Error ? e.message : "Google không chấp nhận yêu cầu."); }
    finally { setActionBusy(false); }
  };
  const updateField = (key: string, value: string) => setForm(old => ({ ...old, [key]: value }));
  const chosenRows = rows.filter(r => selected.has(rowKey(section, r)));
  const allSelected = pageRows.length > 0 && pageRows.every(r => selected.has(rowKey(section, r)));
  const selectable = !!view.key && view.editable === "status";
  const confirmationPhrase = `XÁC NHẬN ${change?.methodId || "customers.googleAds.mutate"}`;
  const exportRows = () => downloadCsv([...visibleFields.map(f => f.label), ...(performance ? metricLabels : [])], filtered.map(valuesFor), section);
  const showStatusFilter = view.fields.some(f => f.label === "Trạng thái");
  return <section className={styles.panel}>
    {["campaigns", "adGroups", "ads", "keywords", "assetGroups", "products"].includes(section) && <nav className={styles.tabs} aria-label="Cấp quảng cáo">{(["campaigns", "adGroups", "ads", "keywords", "assetGroups", "products"] as GoogleSection[]).map(s => <button key={s} aria-current={section === s ? "page" : undefined} onClick={() => navigate(s)}>{GOOGLE_VIEWS[s].name}</button>)}</nav>}
    <div className={styles.toolbar}><div><span className={styles.eyebrow}>GOOGLE ADS · GEME</span><h2>{view.name}</h2><p>Dữ liệu được lấy trực tiếp từ tài khoản Google Ads.</p></div><div className={styles.actions}>
      {section === "campaigns" && <button className={styles.primary} onClick={createCampaign} disabled={!configured}>+ Tạo chiến dịch</button>}
      {section === "campaignNegatives" && <button className={styles.primary} onClick={() => void openNegative()} disabled={!configured}>+ Thêm từ khóa loại trừ</button>}
      {canCreate(section) && <button className={styles.primary} onClick={() => void openCreate()} disabled={!configured}>+ Thêm mới</button>}
      {section === "assets" && <button className={styles.primary} disabled={!configured} onClick={() => { setForm({ type: "SITELINK" }); setActionError(""); setDialog("asset"); }}>+ Tạo thành phần</button>}
      {section === "conversions" && <button className={styles.primary} disabled={!configured} onClick={() => { setForm({ category: "PURCHASE" }); setActionError(""); setDialog("conversion"); }}>+ Tạo chuyển đổi website</button>}
      <button onClick={() => setRefresh(v => v + 1)} disabled={busy}>Làm mới</button></div></div>
    {notice && <div className={styles.notice} role="status">{notice}<button onClick={() => setNotice("")}>×</button></div>}
    <div className={styles.filters}><input aria-label="Tìm kiếm" placeholder="Tìm tên hoặc mã…" value={search} onChange={e => setSearch(e.target.value)}/>
      {showStatusFilter && <select aria-label="Trạng thái" value={status} onChange={e => setStatus(e.target.value)}><option value="">Mọi trạng thái</option>{(section === "products" ? ["ELIGIBLE", "ELIGIBLE_LIMITED", "NOT_ELIGIBLE", "UNKNOWN"] : ["ENABLED", "PAUSED", "REMOVED", "HIDDEN"]).map(value => <option key={value} value={value}>{section === "products" ? googleShoppingStatus(value) : stateLabels[value]}</option>)}</select>}
      {campaigns.length > 0 && <select aria-label="Chiến dịch" value={campaignFilter} onChange={e => setCampaignFilter(e.target.value)}><option value="">Mọi chiến dịch</option>{campaigns.map(c => <option key={c}>{c}</option>)}</select>}
      {(performance || section === "history") && <form className={styles.dates} onSubmit={e => { e.preventDefault(); if (validGoogleRange(draftRange) && (section !== "history" || draftRange.since >= googleRange(30).since)) { setRange({ ...draftRange }); setError(""); } else setError(section === "history" ? "Google chỉ cung cấp lịch sử 30 ngày gần nhất." : "Khoảng ngày không hợp lệ hoặc vượt 366 ngày."); }}><input aria-label="Từ ngày" type="date" min={section === "history" ? googleRange(30).since : undefined} value={draftRange.since} onChange={e => setDraftRange(r => ({ ...r, since: e.target.value }))}/><input aria-label="Đến ngày" type="date" value={draftRange.until} onChange={e => setDraftRange(r => ({ ...r, until: e.target.value }))}/><button>Áp dụng</button></form>}
      <button onClick={() => setShowColumns(v => !v)}>Cột hiển thị</button><button onClick={exportRows} disabled={!filtered.length}>Xuất CSV</button>
    </div>
    {showColumns && <div className={styles.columnPicker}>{view.fields.map(f => <label key={f.field}><input type="checkbox" checked={!columns.includes(f.field)} onChange={() => setColumns(old => old.includes(f.field) ? old.filter(c => c !== f.field) : [...old, f.field])}/>{f.label}</label>)}</div>}
    {selectable && selected.size > 0 && <div className={styles.actions}><span>Đã chọn {selected.size}</span><button onClick={() => prepare(chosenRows, "ENABLED")}>Bật</button><button onClick={() => prepare(chosenRows, "PAUSED")}>Tạm dừng</button><button onClick={() => setSelected(new Set())}>Bỏ chọn</button></div>}
    {error && <p className={styles.error} role="alert">{error}</p>}{warning && <p className={styles.warning}>Chưa tải đủ số liệu hiệu quả · {warning}</p>}
    <div className={styles.tableWrap}><table><thead><tr>{selectable && <th><input aria-label="Chọn tất cả trên trang" type="checkbox" checked={allSelected} onChange={() => setSelected(old => { const next = new Set(old); for (const r of pageRows) { const k = rowKey(section, r); if (allSelected) next.delete(k); else next.add(k); } return next; })}/></th>}{visibleFields.map(f => <th key={f.field}><button onClick={() => setSort(f.field)}>{f.label} ↕</button></th>)}{performance && metricLabels.map(l => <th key={l}>{l}</th>)}<th>Chi tiết</th></tr></thead>
      <tbody>{pageRows.length ? pageRows.map((row, i) => { const key = rowKey(section, row) || String(i); return <tr key={key}>{selectable && <td><input aria-label="Chọn mục" type="checkbox" checked={selected.has(key)} onChange={() => toggle(key)}/></td>}{valuesFor(row).map((v,j) => <td key={j}>{section === "products" && visibleFields[j]?.field === "shopping_product.status" ? <div className={styles.shoppingStatus}><span data-state={String(row.shoppingProduct?.status)}>{v}</span>{googleShoppingIssues(row)[0] && <small>{googleShoppingIssues(row)[0].summary}</small>}</div> : v}</td>)}<td><button onClick={() => { setForm({}); setDetail(row); setActionError(""); }}>Xem</button></td></tr>; }) : <tr><td colSpan={30} className={styles.empty}>{busy ? "Đang lấy dữ liệu…" : configured ? "Chưa có dữ liệu phù hợp." : "Chưa kết nối tài khoản Google Ads."}</td></tr>}</tbody></table></div>
    <div className={styles.footer}>{filtered.length} / {rows.length} mục · Tối đa {section === "history" ? "5.000" : "50.000"} dòng mỗi lượt tải</div><div className={styles.actions}><button disabled={page === 0} onClick={() => setPage(p => p - 1)}>Trang trước</button><span>Trang {page + 1} / {Math.max(1, Math.ceil(filtered.length / pageSize))}</span><button disabled={(page + 1) * pageSize >= filtered.length} onClick={() => setPage(p => p + 1)}>Trang sau</button></div>
    {detail && <div className={styles.backdrop} onMouseDown={e => { if (e.target === e.currentTarget) setDetail(null); }}><section className={styles.dialog} role="dialog" aria-modal="true" aria-label="Chi tiết"><header><h2>Chi tiết {view.name.toLocaleLowerCase("vi")}</h2><button onClick={() => setDetail(null)}>×</button></header><dl>{view.fields.map(f => <div key={f.field}><dt>{f.label}</dt><dd>{showValue(googleValue(detail, f.field), f.kind)}</dd></div>)}</dl>
      {section === "conversions" && <dl><div><dt>Vai trò tối ưu</dt><dd>{detail.conversionAction?.primaryForGoal == null ? "Chưa có dữ liệu" : detail.conversionAction.primaryForGoal ? "Chính" : "Phụ"}</dd></div><div><dt>Cửa sổ sau nhấp</dt><dd>{detail.conversionAction?.clickThroughLookbackWindowDays ?? "—"} ngày</dd></div><div><dt>Cửa sổ sau xem</dt><dd>{detail.conversionAction?.viewThroughLookbackWindowDays ?? "—"} ngày</dd></div></dl>}
      {section === "products" && <div className={styles.shoppingReasons}><strong>Lý do và hướng xử lý</strong>{googleShoppingIssues(detail).length ? googleShoppingIssues(detail).map((issue, i) => <article key={i}><p>{issue.summary}</p>{issue.code.toLowerCase() === "not_eligible_in_any_campaign" && <p>Kiểm tra chiến dịch Shopping hoặc Tối đa hiệu suất đã liên kết đúng GMC và chọn sản phẩm này.</p>}{issue.documentation && <a href={issue.documentation} target="_blank" rel="noreferrer">Hướng dẫn của Google ↗</a>}{issue.description && <details><summary>Thông tin gốc từ Google</summary><p>{issue.description}</p><p>{issue.detail}</p></details>}</article>) : <p>{detail.shoppingProduct?.status === "ELIGIBLE" ? "Google chưa báo vấn đề cho sản phẩm này." : "Google chưa cung cấp lý do chi tiết. Hãy kiểm tra trong Merchant Center và chiến dịch Google Ads."}</p>}</div>}
      <div className={styles.actions}>
      {selectable && <><button onClick={() => prepare([detail], "ENABLED")}>Bật</button><button onClick={() => prepare([detail], "PAUSED")}>Tạm dừng</button></>}
      {section === "ads" && detail.adGroupAd?.ad?.type === "RESPONSIVE_SEARCH_AD" && detail.adGroupAd?.ad?.resourceName && <button onClick={() => editAd(detail)}>Sửa nội dung</button>}
      {section === "searchTerms" && !!googleValue(detail, "campaign.resource_name") && <button onClick={() => void openNegative(detail)}>Thêm từ khóa loại trừ</button>}
      {section === "campaignNegatives" && <button onClick={() => stageTargetRemoval(detail)}>Gỡ từ khóa loại trừ</button>}
      {section === "campaigns" && <button onClick={() => { setAdResource(String(googleValue(detail, "campaign.resource_name") || "")); setForm({ strategy: "targetSpend" }); setDetail(null); setActionError(""); setDialog("bidding"); }}>Đổi giá thầu</button>}
      {section === "campaigns" && <button onClick={() => { setAdResource(String(googleValue(detail, "campaign.resource_name") || "")); setForm({}); setDetail(null); setActionError(""); setDialog("declaration"); }}>Khai báo quảng cáo EU</button>}
      {["locationTargets", "languages"].includes(section) && <button onClick={() => stageTargetRemoval(detail)}>Gỡ tiêu chí</button>}
      {section === "recommendations" && <><button onClick={() => stageRecommendation(detail, "apply")}>Áp dụng đề xuất</button><button onClick={() => stageRecommendation(detail, "dismiss")}>Bỏ qua</button></>}
      {section === "assets" && ["SITELINK", "CALLOUT"].includes(String(googleValue(detail, "asset.type"))) && <button onClick={() => void openAssetLink(detail)}>Gắn vào chiến dịch</button>}
      {section === "campaignAssets" && <button onClick={() => removeAssetLink(detail)}>Gỡ khỏi chiến dịch</button>}
      {section === "conversions" && <><button onClick={() => changeConversion(detail, "ENABLED")}>Bật chuyển đổi</button><button onClick={() => changeConversion(detail, "HIDDEN")}>Ẩn chuyển đổi</button></>}
      {section === "conversions" && <button onClick={() => { setAdResource(String(googleValue(detail, "conversion_action.resource_name") || "")); setForm({ primary: detail.conversionAction?.primaryForGoal == null ? "" : String(detail.conversionAction.primaryForGoal) }); setDetail(null); setActionError(""); setDialog("conversionSettings"); }}>Thiết lập mục tiêu</button>}
      {(view.editable === "budget" || view.editable === "name") && <form className={styles.actions} onSubmit={e => { e.preventDefault(); prepare([detail], form.value || ""); }}><input aria-label={view.editable === "budget" ? "Ngân sách mới" : "Tên mới"} type={view.editable === "budget" ? "number" : "text"} min={view.editable === "budget" ? "0.01" : undefined} step="any" required value={form.value || ""} onChange={e => updateField("value", e.target.value)} placeholder={view.editable === "budget" ? "Ngân sách mới" : "Tên mới"}/><button>Chuẩn bị sửa</button></form>}
      {["campaigns", "adGroups", "assetGroups"].includes(section) && <form className={styles.actions} onSubmit={e => { e.preventDefault(); prepare([detail], form.value || "", "name"); }}><input aria-label="Tên mới" required value={form.value || ""} onChange={e => updateField("value", e.target.value)} placeholder="Tên mới"/><button>Đổi tên</button></form>}
      <button onClick={() => setDetail(null)}>Đóng</button></div>{actionError && <p className={styles.error} role="alert">{actionError}</p>}</section></div>}
    {dialog && <div className={styles.backdrop}><section className={styles.dialog} role="dialog" aria-modal="true" aria-label="Thay đổi Google Ads"><header><h2>{dialog === "create" ? `Thêm ${view.name.toLocaleLowerCase("vi")}` : dialog === "asset" ? "Tạo thành phần" : dialog === "linkAsset" ? "Gắn thành phần" : dialog === "conversion" ? "Tạo chuyển đổi website" : dialog === "declaration" ? "Khai báo quảng cáo EU" : dialog === "editAd" ? "Sửa nội dung quảng cáo" : dialog === "bidding" ? "Chiến lược giá thầu" : dialog === "negative" ? "Thêm từ khóa loại trừ" : "Kiểm tra thay đổi"}</h2><button onClick={resetDialog} disabled={actionBusy}>×</button></header>
      {["asset", "linkAsset", "conversion", "conversionSettings", "declaration"].includes(dialog) ? <form className={styles.form} onSubmit={stageSpecial}>
        {dialog === "conversionSettings" && <><label>Vai trò tối ưu<select required value={form.primary || ""} onChange={e => updateField("primary", e.target.value)}><option value="">Chọn vai trò</option><option value="true">Chính · có thể dùng để đặt giá thầu</option><option value="false">Phụ · theo dõi bổ sung</option></select></label><p className={styles.warning}>Thay đổi vai trò có thể ảnh hưởng cách chiến dịch tối ưu giá thầu.</p></>}
        {dialog === "asset" && <><label>Loại thành phần<select value={form.type || "SITELINK"} onChange={e => updateField("type", e.target.value)}><option value="SITELINK">Liên kết trang web</option><option value="CALLOUT">Chú thích</option></select></label><label>Nội dung (tối đa 25 ký tự)<input required maxLength={25} value={form.text || ""} onChange={e => updateField("text", e.target.value)}/></label>{form.type === "SITELINK" && <><label>Liên kết HTTPS<input required type="url" value={form.url || ""} onChange={e => updateField("url", e.target.value)}/></label>{["description1", "description2"].map((k, i) => <label key={k}>Mô tả {i + 1} (không bắt buộc)<input maxLength={35} value={form[k] || ""} onChange={e => updateField(k, e.target.value)}/></label>)}</>}</>}
        {dialog === "linkAsset" && <><label>Chiến dịch<select required value={form.parent || ""} onChange={e => updateField("parent", e.target.value)}><option value="">Chọn chiến dịch</option>{parents.map(p => <option key={p.resource} value={p.resource}>{p.name}</option>)}</select></label><p className={styles.warning}>Gắn vào chiến dịch đang bật có thể ảnh hưởng nội dung phân phối.</p></>}
        {dialog === "conversion" && <><label>Tên chuyển đổi<input required maxLength={100} value={form.name || ""} onChange={e => updateField("name", e.target.value)}/></label><label>Danh mục<select value={form.category || "PURCHASE"} onChange={e => updateField("category", e.target.value)}>{GOOGLE_CONVERSION_CATEGORIES.map(c => <option key={c} value={c}>{{ PURCHASE: "Mua hàng", SUBMIT_LEAD_FORM: "Gửi biểu mẫu", SIGNUP: "Đăng ký", CONTACT: "Liên hệ", ADD_TO_CART: "Thêm vào giỏ", BEGIN_CHECKOUT: "Bắt đầu thanh toán", PAGE_VIEW: "Xem trang", OTHER: "Khác" }[c]}</option>)}</select></label><p className={styles.warning}>Sau khi tạo, cần cài và kiểm tra thẻ Google trên website để ghi nhận chuyển đổi.</p></>}
        {dialog === "declaration" && <label>Quảng cáo chính trị tại EU<select required value={form.declaration || ""} onChange={e => updateField("declaration", e.target.value)}><option value="">Chọn khai báo</option><option value="DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING">Không chứa quảng cáo chính trị tại EU</option><option value="CONTAINS_EU_POLITICAL_ADVERTISING">Có chứa quảng cáo chính trị tại EU</option></select></label>}
        <button className={styles.primary}>Tiếp tục</button>
      </form> : dialog === "create" ? <form onSubmit={stageCreate} className={styles.form}>
        {section !== "budgets" && <label>{["adGroups", "locationTargets", "languages"].includes(section) ? "Chiến dịch" : "Nhóm quảng cáo"}<select required value={form.parent || ""} onChange={e => updateField("parent", e.target.value)}><option value="">Chọn mục cấp trên</option>{parents.map(p => <option key={p.resource} value={p.resource}>{p.name}</option>)}</select></label>}
        {! ["ads", "locationTargets", "languages"].includes(section) && <label>{section === "keywords" ? "Từ khóa" : "Tên"}<input required value={form.name || ""} onChange={e => updateField("name", e.target.value)}/></label>}
        {["locationTargets", "languages"].includes(section) && <><label>Tìm {section === "languages" ? "ngôn ngữ" : "khu vực"}<input value={form.lookup || ""} onChange={e => updateField("lookup", e.target.value)}/></label><button type="button" onClick={() => void lookupTarget()}>Tìm trên Google</button><label>Kết quả<select required value={form.target || ""} onChange={e => updateField("target", e.target.value)}><option value="">Chọn kết quả</option>{targets.map(t => <option key={t.resource} value={t.resource}>{t.name}</option>)}</select></label>{section === "locationTargets" && <label><input type="checkbox" checked={form.negative === "true"} onChange={e => updateField("negative", String(e.target.checked))}/> Loại trừ khu vực này</label>}</>}
        {section === "keywords" && <><label>Kiểu khớp<select value={form.match} onChange={e => updateField("match", e.target.value)}><option value="PHRASE">Cụm từ</option><option value="EXACT">Chính xác</option><option value="BROAD">Rộng</option></select></label><label><input type="checkbox" checked={form.negative === "true"} onChange={e => updateField("negative", String(e.target.checked))}/> Từ khóa phủ định</label></>}
        {section === "budgets" && <label>Ngân sách/ngày theo tiền tệ tài khoản<input type="number" min="0.01" step="any" required value={form.amount || ""} onChange={e => updateField("amount", e.target.value)}/></label>}
        {section === "ads" && <><label>Trang đích HTTPS<input type="url" required value={form.url || ""} onChange={e => updateField("url", e.target.value)}/></label><label>Tiêu đề, mỗi dòng một tiêu đề<textarea required value={form.headlines || ""} onChange={e => updateField("headlines", e.target.value)}/></label><label>Mô tả, mỗi dòng một mô tả<textarea required value={form.descriptions || ""} onChange={e => updateField("descriptions", e.target.value)}/></label></>}
        <p className={styles.warning}>{["locationTargets", "languages"].includes(section) || (section === "keywords" && form.negative === "true") ? "Tiêu chí có thể có hiệu lực ngay với chiến dịch đang bật." : section === "budgets" ? "Kiểm tra đơn vị tiền tệ của tài khoản trước khi gửi." : "Mục quảng cáo mới được tạo ở trạng thái tạm dừng khi gửi."}</p><button className={styles.primary}>Tiếp tục</button>
      </form> : dialog === "negative" ? <form className={styles.form} onSubmit={stageNegative}>
  <label>Chiến dịch<select required value={form.parent || ""} onChange={e => updateField("parent", e.target.value)}><option value="">Chọn chiến dịch</option>{parents.map(p => <option key={p.resource} value={p.resource}>{p.name}</option>)}</select></label>
  <label>Từ khóa loại trừ<input required maxLength={80} value={form.name || ""} onChange={e => updateField("name", e.target.value)}/></label>
  <label>Kiểu khớp<select value={form.match || "EXACT"} onChange={e => updateField("match", e.target.value)}><option value="EXACT">Chính xác</option><option value="PHRASE">Cụm từ</option><option value="BROAD">Rộng</option></select></label>
  <p className={styles.warning}>Từ khóa loại trừ có thể ngăn quảng cáo đang chạy xuất hiện cho các tìm kiếm phù hợp.</p>
  <button className={styles.primary}>Xem lại</button>
</form> : dialog === "bidding" ? <form className={styles.form} onSubmit={stageBidding}><label>Chiến lược<select value={form.strategy || "targetSpend"} onChange={e => { updateField("strategy", e.target.value); updateField("target", ""); }}><option value="targetSpend">Tối đa lượt nhấp</option><option value="maximizeConversions">Tối đa chuyển đổi</option><option value="maximizeConversionValue">Tối đa giá trị chuyển đổi</option></select></label><label>{form.strategy === "targetSpend" ? "Giới hạn CPC (không bắt buộc)" : form.strategy === "maximizeConversions" ? "CPA mục tiêu (không bắt buộc)" : "ROAS mục tiêu (không bắt buộc)"}<input type="number" min="0.000001" step="any" value={form.target || ""} onChange={e => updateField("target", e.target.value)}/></label><p className={styles.warning}>Thay đổi giá thầu có thể ảnh hưởng chi tiêu của chiến dịch.</p><button className={styles.primary}>Tiếp tục</button></form> : dialog === "editAd" ? <form className={styles.form} onSubmit={stageAdEdit}><label>Trang đích HTTPS<input type="url" required value={form.url || ""} onChange={e => updateField("url", e.target.value)}/></label><label>Tiêu đề, mỗi dòng một tiêu đề<textarea required value={form.headlines || ""} onChange={e => updateField("headlines", e.target.value)}/></label><label>Mô tả, mỗi dòng một mô tả<textarea required value={form.descriptions || ""} onChange={e => updateField("descriptions", e.target.value)}/></label><p className={styles.warning}>Google sẽ thay danh sách tiêu đề và mô tả. Các thiết lập ghim tiêu đề hiện tại có thể bị thay đổi.</p><button className={styles.primary}>Tiếp tục</button></form> : <div className={styles.form}><p>{change?.description}</p>{change?.impact && <p className={styles.warning}>{change.impact}</p>}<p className={styles.warning}>Kiểm tra trước khi gửi. Thay đổi thật cần được cấp quyền quản lý và bật trên máy chủ.</p>
        {!preview && <button className={styles.primary} disabled={actionBusy} onClick={() => void send(false)}>{actionBusy ? "Đang kiểm tra…" : "Kiểm tra thay đổi"}</button>}
        {preview && <><p className={localPreview ? styles.warning : styles.notice}>{localPreview ? "Google không hỗ trợ kiểm tra trước thao tác này. Khi gửi, đề xuất có thể thay đổi chiến dịch và chi tiêu." : "Google đã kiểm tra nội dung."}</p>{mutationsEnabled && canManage ? <><label>Nhập {confirmationPhrase}<input value={phrase} onChange={e => setPhrase(e.target.value)}/></label><button className={styles.primary} disabled={actionBusy || phrase !== confirmationPhrase} onClick={() => void send(true)}>Gửi thay đổi</button></> : <p className={styles.warning}>Gửi thay đổi đang khóa hoặc tài khoản chưa có quyền quản lý.</p>}</>}
      </div>}{actionError && <p className={styles.error} role="alert">{actionError}</p>}
    </section></div>}
  </section>;
}
