"use client";

import { useEffect, useRef, useState } from "react";
import { queryRows } from "./google-ads-manager";
import { googleCsvCell, googleRange, googleValue, validGoogleRange, type GoogleRow } from "./google-ads-manager-utils";
import { GOOGLE_PRODUCT_DIMENSIONS, googleProductInsightQuery } from "./google-product-insights";
import styles from "./google-ads-manager.module.css";

type Request = (path: string, method?: string, body?: unknown) => Promise<any>;
const format = (value: unknown, divisor = 1) => value == null || value === "" || !Number.isFinite(Number(value))
  ? "—" : new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(Number(value) / divisor);

export default function GoogleProductInsightsPanel({ request, customerId, configured }: { request: Request; customerId: string; configured: boolean }) {
  const [dimension, setDimension] = useState<string>("product_category_level1");
  const [range, setRange] = useState(() => googleRange(30));
  const [draft, setDraft] = useState(range);
  const [rows, setRows] = useState<GoogleRow[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const requestRef = useRef(request);
  requestRef.current = request;
  const label = GOOGLE_PRODUCT_DIMENSIONS.find(d => d.field === dimension)?.label || "Sản phẩm";
  useEffect(() => {
    setRows([]); setError(""); setPage(0); setSearch("");
    if (!configured || !customerId) { setBusy(false); return; }
    let active = true;
    setBusy(true);
    void queryRows(requestRef.current, customerId, googleProductInsightQuery(dimension, range))
      .then(data => { if (active) setRows(data); })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : "Không tải được báo cáo sản phẩm."); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [dimension, range, customerId, configured, refresh]);
  const cells = (row: GoogleRow) => [
    String(googleValue(row, `segments.${dimension}`) ?? "Chưa được gắn"),
    format(row.metrics?.impressions), format(row.metrics?.clicks),
    row.metrics?.impressions == null || row.metrics?.clicks == null || Number(row.metrics.impressions) <= 0
      ? "—" : format(Number(row.metrics.clicks) / Number(row.metrics.impressions) * 100) + "%",
    format(row.metrics?.costMicros, 1_000_000), format(row.metrics?.conversions), format(row.metrics?.conversionsValue),
  ];
  const headers = [label, "Lượt hiển thị", "Lượt nhấp", "CTR", "Chi phí", "Chuyển đổi", "Giá trị chuyển đổi"];
  const filtered = rows.filter(row => cells(row)[0].toLocaleLowerCase("vi").includes(search.trim().toLocaleLowerCase("vi")));
  const exportRows = () => {
    const csv = "\uFEFF" + [headers, ...filtered.map(cells)].map(row => row.map(googleCsvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = `google-shopping-${dimension}.csv`; link.click(); URL.revokeObjectURL(url);
  };
  return <section className={styles.panel}>
    <div className={styles.toolbar}><div><h2>Hiệu quả theo sản phẩm</h2><p>Thống kê Shopping và Tối đa hiệu suất theo thông tin sản phẩm tại thời điểm phát sinh.</p></div>
      <div className={styles.actions}><button disabled={busy} onClick={() => setRefresh(v => v + 1)}>Làm mới</button><button disabled={!filtered.length} onClick={exportRows}>Xuất CSV</button></div></div>
    <div className={styles.filters}><label>Phân tích theo <select value={dimension} onChange={e => setDimension(e.target.value)}>{GOOGLE_PRODUCT_DIMENSIONS.map(d => <option key={d.field} value={d.field}>{d.label}</option>)}</select></label>
      <label>Tìm trong kết quả <input value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} placeholder="Nhập tên hoặc mã"/></label>
      <form className={styles.dates} onSubmit={e => { e.preventDefault(); if (!validGoogleRange(draft)) { setError("Khoảng ngày không hợp lệ hoặc vượt 366 ngày."); return; } setRange({ ...draft }); }}><input type="date" aria-label="Từ ngày" value={draft.since} onChange={e => setDraft(d => ({ ...d, since: e.target.value }))}/><input type="date" aria-label="Đến ngày" value={draft.until} onChange={e => setDraft(d => ({ ...d, until: e.target.value }))}/><button>Áp dụng</button></form>
    </div>
    {error && <p className={styles.error} role="alert">{error}</p>}
    {rows.length >= 50000 && <p className={styles.warning}>Đã chạm giới hạn 50.000 dòng. Hãy thu hẹp khoảng ngày để xem đầy đủ.</p>}
    <div className={styles.tableWrap}><table><thead><tr>{headers.map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>
      {filtered.length ? filtered.slice(page * 100, (page + 1) * 100).map((row, i) => <tr key={i}>{cells(row).map((v, j) => <td key={j}>{v}</td>)}</tr>)
        : <tr><td colSpan={headers.length} className={styles.empty}>{busy ? "Đang tải báo cáo…" : !configured ? "Chưa kết nối Google Ads." : "Chưa có dữ liệu phù hợp trong kỳ."}</td></tr>}
    </tbody></table></div>
    <div className={styles.actions}><span>{filtered.length} dòng · Trang {page + 1} / {Math.max(1, Math.ceil(filtered.length / 100))}</span><button disabled={!page} onClick={() => setPage(p => p - 1)}>Trước</button><button disabled={(page + 1) * 100 >= filtered.length} onClick={() => setPage(p => p + 1)}>Sau</button></div>
  </section>;
}
