"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { accountDate, csvCell, insightId, insightsQuery, metricFor, normalizeSearch, readAdsPages, recentRange, validRange, type AdsRow, type Attribution, type CampaignLevel, type DateRange } from "./chatgpt-campaign-utils";
import styles from "./chatgpt-ads-workspace.module.css";

const metrics = [
  { key: "impressions", label: "Lượt hiển thị", default: true },
  { key: "clicks", label: "Lượt nhấp", default: true },
  { key: "ctr", label: "CTR", default: true },
  { key: "spend", label: "Chi phí", default: true },
  { key: "cpc", label: "Chi phí / nhấp", default: false },
  { key: "cpm", label: "CPM", default: false },
  { key: "conversions", label: "Chuyển đổi", default: true },
  { key: "cpa", label: "Chi phí / chuyển đổi", default: false },
  { key: "click_through_conversions", label: "Chuyển đổi sau nhấp", default: false },
  { key: "view_through_conversions", label: "Chuyển đổi sau xem", default: false },
  { key: "post_click_cvr", label: "Tỷ lệ chuyển đổi sau nhấp", default: false },
  { key: "impression_reach", label: "Người tiếp cận", default: false },
  { key: "impression_frequency", label: "Tần suất hiển thị", default: false },
  { key: "order_created_attributed_sales", label: "Doanh thu ghi nhận", default: false },
  { key: "order_created_roas", label: "ROAS", default: false },
] as const;
const settings = [
  { key: "budget", label: "Ngân sách", levels: ["campaigns"] },
  { key: "objective", label: "Mục tiêu", levels: ["campaigns"] },
  { key: "start_time", label: "Ngày bắt đầu", levels: ["campaigns"] },
  { key: "end_time", label: "Ngày kết thúc", levels: ["campaigns"] },
  { key: "bidding_config", label: "Giá thầu", levels: ["groups"] },
  { key: "review_status", label: "Xét duyệt", levels: ["ads"] },
] as const;
const columnLabel = (key: string) => [...metrics, ...settings].find((item) => item.key === key)?.label || key;
const levels: Array<{ id: CampaignLevel | "products"; label: string }> = [
  { id: "campaigns", label: "Chiến dịch" }, { id: "groups", label: "Nhóm quảng cáo" },
  { id: "ads", label: "Quảng cáo" }, { id: "products", label: "Sản phẩm" },
];
const statusNames: Record<string, string> = {
  active: "Đang bật", paused: "Tạm dừng", archived: "Đã lưu trữ", pending: "Chờ xử lý",
  approved: "Đã duyệt", rejected: "Bị từ chối", in_review: "Đang xét duyệt",
};
export function CampaignTabs({ level, navigate }: { level: CampaignLevel | "products"; navigate: (section: CampaignLevel | "products") => void }) {
  return <nav className={styles.managerTabs} aria-label="Cấp quảng cáo">
    {levels.map((item) => <button type="button" key={item.id} aria-current={level === item.id ? "page" : undefined} className={level === item.id ? styles.managerTabActive : ""} onClick={() => navigate(item.id)}>{item.label}</button>)}
  </nav>;
}
const idOf = (row: AdsRow) => String(row.id || row.campaign_id || row.ad_group_id || row.ad_id || "");
const titleOf = (row: AdsRow) => String(row.name || row.creative?.title || row.title || idOf(row) || "Chưa đặt tên");
const statusLabel = (status: unknown) => statusNames[String(status || "").toLowerCase()] || String(status || "—");
function displayMetric(value: number | null, key: string, currency: string) {
  if (value == null) return "—";
  if (key === "ctr" || key === "post_click_cvr") return (value * 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 }) + "%";
  if (["spend", "cpc", "cpm", "cpa", "order_created_attributed_sales"].includes(key)) {
    try { return new Intl.NumberFormat("vi-VN", { style: "currency", currency, maximumFractionDigits: 2 }).format(value); }
    catch { return value.toLocaleString("vi-VN") + " " + currency; }
  }
  return value.toLocaleString("vi-VN", { maximumFractionDigits: 2 });
}
function displaySetting(row: AdsRow, key: string, currency: string, timezone: string) {
  if (key === "budget") {
    const amount = row.budget?.daily_spend_limit_micros ?? row.budget?.lifetime_spend_limit_micros;
    if (amount == null) return "—";
    return displayMetric(Number(amount) / 1_000_000, "spend", currency) + (row.budget?.daily_spend_limit_micros != null ? " / ngày" : " / chiến dịch");
  }
  if (key === "start_time" || key === "end_time") {
    if (!row[key]) return "—";
    try { return new Intl.DateTimeFormat("vi-VN", { timeZone: timezone, dateStyle: "short" }).format(new Date(Number(row[key]) * 1000)); } catch { return "—"; }
  }
  if (key === "bidding_config") return row.bidding_config?.strategy || row.bidding_config?.target_strategy || "Tự động";
  if (key === "objective") {
    const objective = row.objective || row.bidding_type;
    return ({ clicks: "Lượt nhấp", reach: "Lượt hiển thị", impressions: "Lượt hiển thị", conversions: "Chuyển đổi" } as Record<string, string>)[objective] || objective || "—";
  }
  return statusLabel(row[key]);
}
type Props = {
  level: CampaignLevel; rows: AdsRow[]; parents: AdsRow[]; timezone: string; currency: string;
  busy: boolean; writable: boolean; selectedIds: string[];
  read: (path: string, query: AdsRow) => Promise<unknown>;
  navigate: (section: CampaignLevel | "products") => void;
  create: () => void; toggle: (row: AdsRow, checked: boolean) => void;
  clear: () => void; bulk: (action: "pause" | "activate" | "archive" | "budget", amount?: number, period?: "daily" | "lifetime") => void; actions: (row: AdsRow) => ReactNode;
};

export default function ChatgptCampaignManager(props: Props) {
  const { level, rows, parents, timezone, currency, busy, writable, selectedIds } = props;
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [parent, setParent] = useState("");
  const [columns, setColumns] = useState<string[]>(metrics.filter((item) => item.default).map((item) => item.key));
  const [showColumns, setShowColumns] = useState(false);
  const [range, setRange] = useState<DateRange>(() => recentRange(30, timezone));
  const [draftRange, setDraftRange] = useState<DateRange>(range);
  const [showDates, setShowDates] = useState(false);
  const [dateError, setDateError] = useState("");
  const [insights, setInsights] = useState<Map<string, AdsRow>>(new Map());
  const [insightState, setInsightState] = useState<"loading" | "ready" | "error">("loading");
  const [insightError, setInsightError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [attribution, setAttribution] = useState<Attribution | undefined>();
  const [attributionOpen, setAttributionOpen] = useState(false);
  const [bulkAction, setBulkAction] = useState<"pause" | "activate" | "archive" | "budget">("pause");
  const [bulkAmount, setBulkAmount] = useState("");
  const [bulkPeriod, setBulkPeriod] = useState<"daily" | "lifetime">("daily");
  useEffect(() => { setSearch(""); setStatus(""); setParent(""); setBulkAction("pause"); }, [level]);
  useEffect(() => {
    let current = true;
    setInsightState("loading"); setInsightError(""); setInsights(new Map());
    void readAdsPages((query) => props.read("ad_account/insights", query), insightsQuery(level, range, timezone, attribution))
      .then((data) => {
        if (!current) return;
        setInsights(new Map(data.map((row) => [insightId(row, level), row]).filter(([id]) => Boolean(id)) as Array<[string, AdsRow]>));
        setInsightState("ready");
      }).catch((error: unknown) => {
        if (!current) return;
        setInsightState("error"); setInsightError(error instanceof Error ? error.message : "Không tải được số liệu hiệu quả.");
      });
    return () => { current = false; };
  }, [level, range, timezone, props.read, refresh, attribution]);
  const parentKey = level === "groups" ? "campaign_id" : "ad_group_id";
  const filtered = useMemo(() => rows.filter((row) => {
    const term = normalizeSearch(search);
    return (!term || normalizeSearch(titleOf(row) + " " + idOf(row) + " " + String(row.creative?.title || "")).includes(term)) &&
      (!status || String(row.status || "").toLowerCase() === status) &&
      (!parent || String(row[parentKey] || "") === parent);
  }), [rows, search, status, parent, parentKey]);
  const available = [...metrics.map((item) => item.key as string), ...settings.filter((item) => (item.levels as readonly string[]).includes(level)).map((item) => item.key as string)];
  const visible = columns.filter((key) => available.includes(key));
  const valueFor = (row: AdsRow, key: string) => {
    if (settings.some((item) => item.key === key)) return displaySetting(row, key, currency, timezone);
    const insight = insights.get(idOf(row));
    return insight ? displayMetric(metricFor(insight, level, key), key, currency) : "—";
  };
  const moveColumn = (key: string, direction: number) => setColumns((old) => {
    const next = [...old]; const i = next.indexOf(key); const j = i + direction;
    if (i < 0 || j < 0 || j >= next.length) return old;
    [next[i], next[j]] = [next[j], next[i]]; return next;
  });
  const selectedCount = selectedIds.length;
  const exportCsv = () => {
    const lines = [
      ["Tên", "Mã", "Trạng thái", ...visible.map(columnLabel)].map(csvCell).join(","),
      ...filtered.map((row) => [titleOf(row), idOf(row), statusLabel(row.status), ...visible.map((key) => valueFor(row, key))].map(csvCell).join(",")),
    ];
    const url = URL.createObjectURL(new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = "chatgpt-ads-" + level + ".csv"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const applyDates = (next: DateRange) => {
    if (!validRange(next, timezone)) { setDateError("Chọn khoảng hợp lệ, tối đa 365 ngày và không vượt ngày hiện tại."); return; }
    setRange(next); setDraftRange(next); setShowDates(false); setDateError("");
  };
  return <section className={styles.panel}>
    <CampaignTabs level={level} navigate={props.navigate}/>
    <div className={styles.managerToolbar}>
      <button type="button" className={styles.managerPrimary} onClick={props.create} disabled={!writable}>+ Tạo {levels.find((item) => item.id === level)?.label.toLocaleLowerCase("vi")}</button>
      <input aria-label="Tìm theo tên hoặc mã" placeholder="Tìm theo tên hoặc mã…" value={search} onChange={(e) => setSearch(e.target.value)}/>
      <select aria-label="Lọc trạng thái" value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="">Mọi trạng thái</option>
        {[...new Set(["active", "paused", "archived", ...rows.map((row) => String(row.status || "").toLowerCase()).filter(Boolean)])].map((value) => <option key={value} value={value}>{statusLabel(value)}</option>)}
      </select>
      {level !== "campaigns" && <select aria-label="Lọc theo cấp cha" value={parent} onChange={(e) => setParent(e.target.value)}>
        <option value="">{level === "groups" ? "Mọi chiến dịch" : "Mọi nhóm quảng cáo"}</option>
        {parents.map((row) => <option key={idOf(row)} value={idOf(row)}>{titleOf(row)}</option>)}
      </select>}
      <button type="button" aria-expanded={showDates} onClick={() => { setDraftRange(range); setShowDates(!showDates); }}>{range.since} – {range.until}</button>
      <button type="button" aria-expanded={showColumns} onClick={() => setShowColumns(!showColumns)}>Cột hiển thị</button>
      <button type="button" aria-expanded={attributionOpen} onClick={() => setAttributionOpen(!attributionOpen)}>Cửa sổ ghi nhận</button>
      <button type="button" onClick={exportCsv} disabled={!filtered.length || insightState !== "ready"}>Xuất CSV</button>
    </div>
    {showDates && <form className={styles.managerOptions} onSubmit={(e) => { e.preventDefault(); applyDates(draftRange); }}>
      {[7, 30, 90].map((days) => <button type="button" key={days} onClick={() => applyDates(recentRange(days, timezone))}>{days} ngày gần đây</button>)}
      <label>Từ ngày <input type="date" required value={draftRange.since} max={accountDate(new Date(), timezone)} onChange={(e) => setDraftRange({ ...draftRange, since: e.target.value })}/></label>
      <label>Đến ngày <input type="date" required value={draftRange.until} max={accountDate(new Date(), timezone)} onChange={(e) => setDraftRange({ ...draftRange, until: e.target.value })}/></label>
      <button type="submit">Áp dụng</button>{dateError && <span role="alert">{dateError}</span>}
    </form>}
    {showColumns && <div className={styles.managerOptions}>
      {available.map((key) => <label key={key}><input type="checkbox" checked={columns.includes(key)} onChange={(e) => setColumns((old) => e.target.checked ? [...old, key] : old.filter((k) => k !== key))}/> {columnLabel(key)}</label>)}
      <div className={styles.columnOrder}><strong>Thứ tự cột</strong>{visible.map((key, index) => <span key={key}>{columnLabel(key)} <button type="button" aria-label={"Đưa " + columnLabel(key) + " lên"} disabled={index === 0} onClick={() => moveColumn(key, -1)}>↑</button><button type="button" aria-label={"Đưa " + columnLabel(key) + " xuống"} disabled={index === visible.length - 1} onClick={() => moveColumn(key, 1)}>↓</button></span>)}</div>
      <button type="button" onClick={() => setColumns(metrics.filter((item) => item.default).map((item) => item.key))}>Mặc định</button>
    </div>}
    {attributionOpen && <div className={styles.managerOptions}>
      <label>Nhấp <select value={attribution?.click ?? ""} onChange={(e) => setAttribution(e.target.value ? { click: Number(e.target.value), view: attribution?.view ?? 1, basis: attribution?.basis ?? "ad_event_time" } : undefined)}>
        <option value="">Theo tài khoản</option>{[7, 14, 30].map((n) => <option key={n} value={n}>{n} ngày</option>)}
      </select></label>
      {attribution && <><label>Chỉ xem <select value={attribution.view} onChange={(e) => setAttribution({ ...attribution, view: Number(e.target.value) })}><option value={0}>Không tính</option><option value={1}>1 ngày</option></select></label>
      <label>Ngày báo cáo <select value={attribution.basis} onChange={(e) => setAttribution({ ...attribution, basis: e.target.value as Attribution["basis"] })}><option value="ad_event_time">Ngày tương tác quảng cáo</option><option value="conversion_time">Ngày chuyển đổi</option></select></label></>}
      <small>Chỉ thay đổi cách tính báo cáo đang xem.</small>
    </div>}
    <div className={styles.managerMeta}>
      <span>{filtered.length.toLocaleString("vi-VN")} / {rows.length.toLocaleString("vi-VN")} mục · Múi giờ {timezone}</span>
      <span>{insightState === "loading" ? "Đang tải số liệu…" : insightState === "error" ? "Số liệu chưa tải được" : "Số liệu theo kỳ đã chọn"}</span>
      <button type="button" onClick={() => setRefresh((v) => v + 1)}>Làm mới số liệu</button>
      {selectedCount > 0 && <>
        <select aria-label="Thao tác hàng loạt" value={bulkAction} onChange={(e) => setBulkAction(e.target.value as typeof bulkAction)}>
          <option value="pause">Tạm dừng</option><option value="activate">Bật</option><option value="archive">Lưu trữ</option>
          {level === "campaigns" && <option value="budget">Đổi ngân sách</option>}
        </select>
        {bulkAction === "budget" && <><input aria-label="Ngân sách mới" type="number" min="1" value={bulkAmount} onChange={(e) => setBulkAmount(e.target.value)} placeholder={currency}/>
          <select aria-label="Kỳ ngân sách" value={bulkPeriod} onChange={(e) => setBulkPeriod(e.target.value as typeof bulkPeriod)}><option value="daily">Mỗi ngày</option><option value="lifetime">Cả chiến dịch</option></select></>}
        <button type="button" onClick={() => props.bulk(bulkAction, Number(bulkAmount), bulkPeriod)} disabled={!writable || busy || (bulkAction === "budget" && (!Number.isFinite(Number(bulkAmount)) || Number(bulkAmount) < 1))}>Áp dụng cho {selectedCount} mục</button>
        <button type="button" onClick={props.clear}>Bỏ chọn</button>
      </>}
    </div>
    {insightState === "error" && <div className={styles.managerError} role="alert">Không tải được hiệu quả. {insightError}</div>}
    {!rows.length && !busy ? <div className={styles.managerEmpty}>
      <strong>Chưa có {levels.find((item) => item.id === level)?.label.toLocaleLowerCase("vi")}</strong>
      <p>{level === "campaigns" ? "Bắt đầu bằng cách chọn mục tiêu, ngân sách và đối tượng cho chiến dịch." : "Tạo mục mới hoặc chọn chiến dịch, nhóm quảng cáo phù hợp."}</p>
      <button type="button" className={styles.managerPrimary} onClick={props.create} disabled={!writable}>Tạo mới</button>
    </div> : <div className={styles.tableWrap}><table><thead><tr><th>Chọn</th><th>Tên</th><th>Trạng thái</th>{visible.map((key) => <th key={key}>{columnLabel(key)}</th>)}<th>Thao tác</th></tr></thead>
      <tbody>{filtered.map((row) => <tr key={idOf(row)}>
        <td><input type="checkbox" aria-label={"Chọn " + titleOf(row)} disabled={String(row.status).toLowerCase() === "archived" || busy} checked={selectedIds.includes(idOf(row))} onChange={(e) => props.toggle(row, e.target.checked)}/></td>
        <td><strong>{titleOf(row)}</strong><small>{idOf(row)}</small></td><td>{statusLabel(row.status)}</td>
        {visible.map((key) => <td key={key}>{valueFor(row, key)}</td>)}
        <td><div className={styles.rowActions}>{props.actions(row)}</div></td>
      </tr>)}{!filtered.length && <tr><td colSpan={visible.length + 4} className={styles.emptyCell}>Không có mục phù hợp với bộ lọc.</td></tr>}</tbody></table></div>}
  </section>;
}
