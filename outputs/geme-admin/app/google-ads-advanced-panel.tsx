"use client";

import { useEffect, useRef, useState } from "react";
import { queryRows } from "./google-ads-manager";
import { googleCsvCell, googleRange, googleShoppingIssues, googleShoppingStatus, googleValue, validGoogleRange, type GoogleRow } from "./google-ads-manager-utils";
import { ADVANCED_REPORTS, REPORT_LABELS, advancedReportQuery, type AdvancedReport } from "./google-ads-advanced-reports";
import styles from "./google-ads-manager.module.css";

type Request = (path: string, method?: string, body?: unknown) => Promise<any>;
const metrics = ["metrics.impressions", "metrics.clicks", "metrics.cost_micros", "metrics.conversions", "metrics.conversions_value"];
const labels = ["Lượt hiển thị", "Lượt nhấp", "Chi phí", "Chuyển đổi", "Giá trị chuyển đổi"];
function number(value: unknown, divisor = 1) {
  return value == null || value === "" || !Number.isFinite(Number(value)) ? "—" : new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(Number(value) / divisor);
}
export default function GoogleAdvancedPanel({ request, customerId, configured, diagnostics = false }: { request: Request; customerId: string; configured: boolean; diagnostics?: boolean }) {
  const [type, setType] = useState<AdvancedReport>("daily");
  const [range, setRange] = useState(() => googleRange(30));
  const [draft, setDraft] = useState(range);
  const [rows, setRows] = useState<GoogleRow[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(0);
  const requestRef = useRef(request); requestRef.current = request;
  useEffect(() => {
    let active = true;
    setRows([]); setError(""); setPage(0); setFilter("");
    if (!configured || !customerId) { setBusy(false); return; }
    setBusy(true);
    const query = diagnostics ? "SELECT shopping_product.item_id, shopping_product.title, shopping_product.status, shopping_product.issues FROM shopping_product LIMIT 50000" : advancedReportQuery(type, range);
    void queryRows(requestRef.current, customerId, query).then(result => { if (active) setRows(result); })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : "Không tải được dữ liệu Google Ads."); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [configured, customerId, type, range, revision, diagnostics]);
  const dimensions = ADVANCED_REPORTS[type].dimensions;
  const filtered = rows.filter(row => !filter || JSON.stringify(row).toLocaleLowerCase("vi").includes(filter.toLocaleLowerCase("vi")));
  const pages = Math.max(1, Math.ceil(filtered.length / 50));
  function exportCsv() {
    const headers = diagnostics ? ["Mã", "Sản phẩm", "Trạng thái", "Vấn đề"] : [...dimensions.map(d => REPORT_LABELS[d]), ...labels];
    const values = filtered.map(row => diagnostics
      ? [row.shoppingProduct?.itemId, row.shoppingProduct?.title, googleShoppingStatus(row.shoppingProduct?.status), googleShoppingIssues(row).map(i => i.detail || i.description || i.summary).join("; ")]
      : [...dimensions.map(d => googleValue(row, d)), ...metrics.map((m, i) => { const v = googleValue(row, m); return v == null ? "" : i === 2 ? Number(v) / 1e6 : v; })]);
    const url = URL.createObjectURL(new Blob(["\ufeff" + [headers, ...values].map(r => r.map(googleCsvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = "google-ads-bao-cao.csv"; a.click(); URL.revokeObjectURL(url);
  }
  return <section className={styles.panel}>
    <header><h2>{diagnostics ? "Chẩn đoán sản phẩm Shopping" : "Báo cáo hiệu quả"}</h2><p>{diagnostics ? "Xem trạng thái và lý do Google ghi nhận cho từng sản phẩm." : "Phân tích lượt hiển thị, chi phí và chuyển đổi theo từng chiều."}</p></header>
    <div className={styles.toolbar}>
      {!diagnostics && <><label>Phân tích <select value={type} onChange={e => setType(e.target.value as AdvancedReport)}>{Object.entries(ADVANCED_REPORTS).map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}</select></label>
      <label>Từ <input type="date" value={draft.since} onChange={e => setDraft({ ...draft, since: e.target.value })}/></label>
      <label>Đến <input type="date" value={draft.until} onChange={e => setDraft({ ...draft, until: e.target.value })}/></label>
      <button type="button" onClick={() => validGoogleRange(draft) ? setRange({ ...draft }) : setError("Chọn khoảng ngày hợp lệ, tối đa 366 ngày.")}>Áp dụng</button></>}
      <button type="button" disabled={busy} onClick={() => setRevision(n => n + 1)}>Làm mới</button>
      <button type="button" disabled={!filtered.length} onClick={exportCsv}>Xuất CSV</button>
    </div>
    <div className={styles.toolbar}><input placeholder="Tìm trong báo cáo" value={filter} onChange={e => { setFilter(e.target.value); setPage(0); }}/><span>{filtered.length} dòng</span></div>
    {error && <p role="alert">{error}</p>}
    {busy ? <p>Đang tải dữ liệu…</p> : !filtered.length ? <p>{configured && customerId ? "Chưa có dữ liệu trong mục này." : "Chưa kết nối tài khoản Google Ads."}</p> :
      <div style={{ overflowX: "auto" }}><table><thead><tr>{(diagnostics ? ["Mã", "Sản phẩm", "Trạng thái", "Vấn đề"] : [...dimensions.map(d => REPORT_LABELS[d]), ...labels]).map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
      <tbody>{filtered.slice(page * 50, page * 50 + 50).map((row, index) => <tr key={index}>{(diagnostics
        ? [row.shoppingProduct?.itemId, row.shoppingProduct?.title, googleShoppingStatus(row.shoppingProduct?.status), googleShoppingIssues(row).map(i => i.detail || i.description || i.summary).join("; ") || "—"]
        : [...dimensions.map(d => googleValue(row, d) ?? "—"), ...metrics.map((m, i) => number(googleValue(row, m), i === 2 ? 1e6 : 1))]).map((v, i) => <td key={i}>{String(v ?? "—")}</td>)}</tr>)}</tbody></table></div>}
    <div className={styles.toolbar}><button disabled={page === 0} onClick={() => setPage(p => p - 1)}>Trước</button><span>Trang {page + 1}/{pages}</span><button disabled={page + 1 >= pages} onClick={() => setPage(p => p + 1)}>Sau</button></div>
  </section>;
}
