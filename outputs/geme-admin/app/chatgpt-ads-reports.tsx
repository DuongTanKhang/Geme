"use client";

import { useEffect, useState } from "react";
import { csvCell, levelName, readAdsPages, recentRange, validRange, type AdsRow, type CampaignLevel } from "./chatgpt-campaign-utils";
import styles from "./chatgpt-ads-workspace.module.css";

type Report = "delivery" | "conversion" | "agent" | "hotel" | "hotel-trend";
type Read = (method: string, path: string, query?: AdsRow, body?: unknown) => Promise<unknown>;
const labels: Record<string, string> = {
  campaign_id: "Mã chiến dịch", campaign_name: "Chiến dịch", ad_group_id: "Mã nhóm", ad_group_name: "Nhóm quảng cáo",
  ad_id: "Mã quảng cáo", ad_name: "Quảng cáo", readable_time: "Ngày", start_time: "Bắt đầu", end_time: "Kết thúc",
  impressions: "Lượt hiển thị", clicks: "Lượt nhấp", spend: "Chi phí", ctr: "CTR", cpc: "Chi phí / nhấp",
  cpm: "CPM", conversions: "Chuyển đổi", cpa: "Chi phí / chuyển đổi", post_click_cvr: "Tỷ lệ chuyển đổi sau nhấp",
  order_created_attributed_sales: "Doanh thu ghi nhận", order_created_roas: "ROAS",
  product_feed_id: "Nguồn sản phẩm", product_item_id: "Mã sản phẩm", product_title: "Sản phẩm", platform: "Nền tảng",
  country: "Quốc gia", country_name: "Quốc gia", device: "Thiết bị", device_type: "Thiết bị", item_id: "Mã mặt hàng", entity_id: "Mã đối tượng",
  hotel_name: "Khách sạn", hotel_city: "Thành phố", hotel_country_code: "Quốc gia", hotel_impressions: "Lượt hiển thị",
  hotel_clicks: "Lượt nhấp", hotel_spend: "Chi phí", hotel_ctr: "CTR", hotel_cpc: "Chi phí / nhấp", hotel_cpm: "CPM",
  inventory_item_id: "Mã mặt hàng", inventory_feed_id: "Mã nguồn", data_status: "Tình trạng dữ liệu",
  click_through_conversions: "Chuyển đổi sau nhấp", view_through_conversions: "Chuyển đổi sau xem",
  conversations: "Hội thoại đã ghi nhận", total_user_turns: "Lượt trao đổi", average_turns_per_conversation: "Lượt trung bình / hội thoại",
  coverage_status: "Mức độ ghi nhận", observed_hours: "Giờ đã ghi nhận", expected_hours: "Giờ dự kiến",
  report_date: "Ngày báo cáo", window_start: "Bắt đầu kỳ", window_end: "Kết thúc kỳ",
  revisited_conversations: "Hội thoại có quay lại", return_events: "Lượt quay lại ghi nhận",
  evaluable_conversations: "Hội thoại đủ dữ liệu", unknown_conversations: "Hội thoại chưa xác định",
  date: "Ngày", event_name: "Sự kiện", event_kind: "Loại sự kiện", attributed_event_count: "Số sự kiện ghi nhận",
  attributed_event_value_amount: "Giá trị ghi nhận", attributed_event_value_currency: "Tiền tệ",
};
const label = (key: string) => labels[key] || labels[key.replace(/^(ad_account|campaign|ad_group|ad|hotel|product)_/, "")] || key;
const isRecord = (value: unknown): value is AdsRow => Boolean(value && typeof value === "object" && !Array.isArray(value));
function show(value: unknown, key: string, currency: string) {
  if (value == null || value === "") return "—";
  if (typeof value === "object") return "—";
  const n = Number(value);
  if (Number.isFinite(n) && /(?:^|_)(ctr|post_click_cvr)$/.test(key)) return (n * 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 }) + "%";
  if (Number.isFinite(n) && /(?:^|_)(spend|cpc|cpm|cpa|attributed_sales)$/.test(key)) {
    try { return new Intl.NumberFormat("vi-VN", { style: "currency", currency, maximumFractionDigits: 2 }).format(n); } catch { return String(value); }
  }
  return String(value);
}
export default function ChatgptAdsReports({ read, timezone, currency, scope, initialReport = "delivery" }: { read: Read; timezone: string; currency: string; scope?: { level: CampaignLevel; id: string }; initialReport?: Report }) {
  const [report, setReport] = useState<Report>(initialReport);
  const [level, setLevel] = useState<"account" | CampaignLevel>(scope?.level || "campaigns");
  const [segment, setSegment] = useState("");
  const [granularity, setGranularity] = useState("none");
  const [windowDays, setWindowDays] = useState(7);
  const [conversionBreakdown, setConversionBreakdown] = useState("");
  const [conversionDaily, setConversionDaily] = useState(false);
  const [includeEvents, setIncludeEvents] = useState(true);
  const [conversionWindow, setConversionWindow] = useState("30");
  const [viewWindow, setViewWindow] = useState("1");
  const [timeBasis, setTimeBasis] = useState("ad_event_time");
  const [range, setRange] = useState(() => recentRange(30, timezone));
  const [draft, setDraft] = useState(range);
  const [rows, setRows] = useState<AdsRow[]>([]);
  const [eventRows, setEventRows] = useState<AdsRow[]>([]);
  const [coverage, setCoverage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let current = true;
    setLoading(true); setError(""); setRows([]); setEventRows([]); setCoverage("");
    const fetchReport = async () => {
      if (report === "agent") {
        const result = await read("GET", "ad_account/agent_insights", { window_days: windowDays });
        if (!current) return;
        if (isRecord(result)) {
          const visits = isRecord(result.return_visits) ? result.return_visits : {};
          setRows([{ ...result, revisited_conversations: visits.revisited_conversations, return_events: visits.events,
            evaluable_conversations: visits.evaluable_conversations, unknown_conversations: visits.unknown_conversations }]);
          setCoverage("Chỉ tính các hội thoại đã ghi nhận. Số liệu có thể trễ và không đại diện toàn bộ lưu lượng." +
            (result.coverage_status === "incomplete" ? " Dữ liệu giờ ghi nhận chưa đầy đủ." : "") +
            " Lượt quay lại là các tin nhắn cách nhau trên 30 phút trong cùng hội thoại.");
        }
      } else if (report === "hotel" || report === "hotel-trend") {
        const path = "ad_account/hotel_insights" + (report === "hotel-trend" ? "/timeseries" : "");
        let last: AdsRow = {};
        const query = { start_date: range.since, end_date: range.until };
        const data = report === "hotel"
          ? await readAdsPages(async page => {
              const result = await read("GET", path, page);
              if (isRecord(result)) last = result;
              return result;
            }, { ...query, limit: 500 })
          : await (async () => {
              const result = await read("GET", path, query);
              if (isRecord(result)) last = result;
              return isRecord(result) && Array.isArray(result.data) ? result.data.filter(isRecord) : [];
            })();
        if (!current) return;
        setRows(data);
        const coverage = isRecord(last.coverage) ? last.coverage : {};
        const notes = ["Báo cáo khách sạn cần quyền riêng của OpenAI. Lượt hiển thị và nhấp có thể gồm ước tính; chi phí chỉ tính phần đã chốt."];
        if (coverage.availability === "partial" || coverage.has_retention_gap || coverage.missing_settled_watermark)
          notes.push("Dữ liệu kỳ này chưa đầy đủ. Các ngày thiếu dữ liệu không được tính thành 0.");
        if (coverage.estimated_tail_unconfirmed) notes.push("Phần dữ liệu ước tính mới nhất chưa được xác nhận.");
        if (coverage.retention_start_date) notes.push("Dữ liệu được lưu từ " + String(coverage.retention_start_date) + ".");
        setCoverage(notes.join(" "));
      } else if (report === "conversion") {
        const body = {
          aggregation_level: level === "account" ? "campaign" : levelName(level),
          time_ranges: [JSON.stringify({ type: "date_range", ...range, timezone })], group_by_entity: level !== "account",
          time_granularity: conversionDaily ? "daily" : "none",
          attribution_window_days: Number(conversionWindow), view_through_attribution_window_days: Number(viewWindow),
          attribution_time_basis: timeBasis,
          ...(conversionBreakdown ? { breakdown: conversionBreakdown } : {}),
          ...(includeEvents ? { include: ["attributed_events"] } : {}),
        };
        const collect = async (extra: AdsRow) => {
          const result = await read("POST", "conversions/insights", undefined, { ...body, ...extra });
          return isRecord(result) && Array.isArray(result.data) ? result.data.filter(isRecord) : [];
        };
        let data: AdsRow[] = [];
        if (level === "account") data = await collect({});
        else {
          const path = level === "groups" ? "ad_groups" : level;
          const entities = await readAdsPages((query) => read("GET", path, query), { limit: 500 });
          const ids = entities.map((row) => String(row.id || "")).filter(Boolean);
          for (let i = 0; i < ids.length; i += 100) data.push(...await collect({ entity_ids: ids.slice(i, i + 100) }));
        }
        if (current) {
          setRows(data);
          setEventRows(data.flatMap((row) => Array.isArray(row.attributed_events)
            ? row.attributed_events.filter(isRecord).map((event: AdsRow) => ({
              ...event, entity_id: row.entity_id, date: row.date, country: row.country, device: row.device,
            })) : []));
        }
      } else {
        const name = level === "account" ? "ad_account" : levelName(level);
        const query: AdsRow = {
          aggregation_level: name, time_granularity: granularity, reporting_timezone: "account", limit: 500,
          "time_ranges[]": [JSON.stringify({ type: "date_range", ...range, timezone })],
        };
        if (segment) {
          query["segments[]"] = [segment];
          if (segment === "product") {
            query["override_segment_group_order[]"] = ["product", name];
            query["fields[]"] = ["product.feed_id", "product.item_id", "product.title", "product.impressions", "product.clicks", "product.spend"];
          } else if (segment === "platform") {
            query["fields[]"] = ["platform", name + ".id", name + ".impressions", name + ".clicks", name + ".spend", name + ".ctr", name + ".cpc", name + ".cpm"];
          } else if (segment === "country" || segment === "device") {
            query["fields[]"] = [name + ".id", segment === "country" ? "country.name" : "device.type",
              ...["impressions", "clicks", "spend", "ctr", "cpc", "cpm"].map((metric) => segment + "." + metric)];
          }
        }
        const path = scope ? (scope.level === "groups" ? "ad_groups" : scope.level) + "/" + encodeURIComponent(scope.id) + "/insights" : "ad_account/insights";
        const data = await readAdsPages((page) => read("GET", path, page), query);
        if (current) setRows(data);
      }
    };
    void fetchReport().catch((reason: unknown) => {
      if (current) setError(reason instanceof Error ? reason.message : "Không tải được báo cáo.");
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [read, report, level, segment, granularity, range, timezone, windowDays, refresh, scope?.level, scope?.id,
    conversionBreakdown, conversionDaily, includeEvents, conversionWindow, viewWindow, timeBasis]);
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))].filter((key) =>
    (labels[key] || /^(ad_account|campaign|ad_group|ad|hotel|product|country|device)_(impressions|clicks|spend|ctr|cpc|cpm|conversions|cpa)$/.test(key)) &&
    rows.some((row) => row[key] != null && typeof row[key] !== "object"));
  const exportCsv = () => {
    const csv = [keys.map((key) => csvCell(label(key))).join(","), ...rows.map((row) => keys.map((key) => csvCell(row[key])).join(","))].join("\r\n");
    const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = "chatgpt-ads-report-" + report + ".csv"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return <section className={styles.panel}>
    <header className={styles.panelHeader}><div><h2>Báo cáo hiệu quả</h2><p>So sánh kết quả theo kỳ và xuất dữ liệu để phân tích.</p></div></header>
    <div className={styles.managerToolbar}>
      {!scope && <select aria-label="Loại báo cáo" value={report} onChange={(e) => setReport(e.target.value as Report)}>
        <option value="delivery">Phân phối và chi phí</option><option value="conversion">Chuyển đổi</option>
        <option value="agent">Trợ lý doanh nghiệp</option><option value="hotel">Khách sạn · beta</option><option value="hotel-trend">Xu hướng khách sạn · beta</option>
      </select>}
      {(report === "delivery" || report === "conversion") && <select aria-label="Cấp báo cáo" value={level} onChange={(e) => setLevel(e.target.value as typeof level)}>
        {!scope && <option value="account">Tài khoản</option>}
        {(!scope || scope.level === "campaigns") && <option value="campaigns">Chiến dịch</option>}
        {(!scope || scope.level !== "ads") && <option value="groups">Nhóm quảng cáo</option>}<option value="ads">Quảng cáo</option>
      </select>}
      {report === "delivery" && <><select aria-label="Phân nhóm" value={segment} onChange={(e) => setSegment(e.target.value)}>
        <option value="">Không phân nhóm</option><option value="product">Theo sản phẩm</option><option value="platform">Theo nền tảng</option><option value="country">Theo quốc gia</option><option value="device">Theo thiết bị</option>
      </select><select aria-label="Chu kỳ" value={granularity} onChange={(e) => setGranularity(e.target.value)}>
        <option value="none">Tổng cả kỳ</option><option value="daily">Theo ngày</option><option value="monthly">Theo tháng</option>
      </select></>}
      {report === "conversion" && <>
        <select aria-label="Phân nhóm chuyển đổi" value={conversionBreakdown} onChange={(e) => setConversionBreakdown(e.target.value)}>
          <option value="">Không phân nhóm</option><option value="country">Quốc gia</option><option value="device">Thiết bị</option>
        </select>
        <select aria-label="Chu kỳ chuyển đổi" value={conversionDaily ? "daily" : "none"} onChange={(e) => setConversionDaily(e.target.value === "daily")}>
          <option value="none">Tổng cả kỳ</option><option value="daily">Theo ngày</option>
        </select>
        <select aria-label="Ghi nhận sau nhấp" value={conversionWindow} onChange={(e) => setConversionWindow(e.target.value)}>
          {[7, 14, 30].map((n) => <option key={n} value={n}>Nhấp · {n} ngày</option>)}
        </select>
        <select aria-label="Ghi nhận sau xem" value={viewWindow} onChange={(e) => setViewWindow(e.target.value)}>
          <option value="0">Không tính sau xem</option><option value="1">Xem · 1 ngày</option>
        </select>
        <select aria-label="Ngày ghi nhận" value={timeBasis} onChange={(e) => setTimeBasis(e.target.value)}>
          <option value="ad_event_time">Ngày tương tác</option><option value="conversion_time">Ngày chuyển đổi</option>
        </select>
        <label><input type="checkbox" checked={includeEvents} onChange={(e) => setIncludeEvents(e.target.checked)}/> Chi tiết sự kiện</label>
      </>}
      {report === "agent" ? <select aria-label="Số ngày" value={windowDays} onChange={(e) => setWindowDays(Number(e.target.value))}>
        {[1, 7, 14, 30].map((n) => <option key={n} value={n}>{n} ngày</option>)}
      </select> : <form className={styles.managerOptions} onSubmit={(e) => { e.preventDefault(); if (!validRange(draft, timezone)) { setError("Khoảng ngày không hợp lệ hoặc vượt 365 ngày."); return; } setRange({ ...draft }); }}>
        <label>Từ <input type="date" required value={draft.since} onChange={(e) => setDraft({ ...draft, since: e.target.value })}/></label>
        <label>Đến <input type="date" required value={draft.until} onChange={(e) => setDraft({ ...draft, until: e.target.value })}/></label>
        <button type="submit">Áp dụng</button>
      </form>}
      <button type="button" onClick={() => setRefresh((n) => n + 1)}>Làm mới</button>
      <button type="button" disabled={loading || !rows.length || !keys.length} onClick={exportCsv}>Xuất CSV</button>
    </div>
    {coverage && <div className={styles.managerOptions}>{coverage}</div>}
    {error && <div role="alert" className={styles.managerError}>{error}
      {report !== "agent" && " Kiểm tra quyền và trạng thái tài khoản nếu lỗi tiếp diễn."}
    </div>}
    {loading ? <div className={styles.managerEmpty}>Đang tải báo cáo…</div> : !error && (rows.length && keys.length
      ? <div className={styles.tableWrap}><table><thead><tr>{keys.map((key) => <th key={key}>{label(key)}</th>)}</tr></thead>
        <tbody>{rows.map((row, i) => <tr key={i}>{keys.map((key) => <td key={key}>{show(row[key], key, currency)}</td>)}</tr>)}</tbody></table></div>
      : <div className={styles.managerEmpty}>Chưa có dữ liệu cho kỳ và bộ lọc đã chọn.</div>)}
    {!loading && !error && report === "conversion" && includeEvents && <section className={styles.infoPanel}>
      <h3>Hành trình được OpenAI ghi nhận</h3>
      <p>Số sự kiện được quy cho quảng cáo trong kỳ và bộ lọc đã chọn. Có thể khác tổng lượt trên website.</p>
      <div className={styles.accountSummary}>{[["contents_viewed", "Xem sản phẩm"], ["items_added", "Thêm giỏ"], ["checkout_started", "Bắt đầu thanh toán"], ["order_created", "Đơn đã thanh toán"]].map(([key, title]) => {
        const matching = eventRows.filter((row) => row.event_name === key && row.attributed_event_count != null);
        const count = matching.reduce((sum, row) => sum + (Number(row.attributed_event_count) || 0), 0);
        return <div key={key}><span>{title}</span><strong>{matching.length ? count.toLocaleString("vi-VN") : "Chưa có dữ liệu"}</strong></div>;
      })}</div></section>}
    {!loading && !error && report === "conversion" && includeEvents && <div className={styles.tableWrap}>
      <h3>Chi tiết sự kiện ghi nhận</h3>
      {eventRows.length ? <table><thead><tr>{["entity_id", "date", "country", "device", "event_name", "event_kind", "attributed_event_count", "attributed_event_value_amount", "attributed_event_value_currency"].filter((key) => eventRows.some((row) => row[key] != null)).map((key) => <th key={key}>{label(key)}</th>)}</tr></thead>
        <tbody>{eventRows.map((row, index) => <tr key={index}>{["entity_id", "date", "country", "device", "event_name", "event_kind", "attributed_event_count", "attributed_event_value_amount", "attributed_event_value_currency"].filter((key) => eventRows.some((item) => item[key] != null)).map((key) => <td key={key}>{show(row[key], key, currency)}</td>)}</tr>)}</tbody></table>
        : <p>Chưa có sự kiện chi tiết trong kỳ đã chọn.</p>}
    </div>}
  </section>;
}
