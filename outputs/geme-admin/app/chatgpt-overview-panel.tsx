"use client";

import { useEffect, useState } from "react";
import { readAdsPages, recentRange, type AdsRow } from "./chatgpt-campaign-utils";
import { overviewTotal, type OverviewMetric } from "./chatgpt-overview-metrics";
import styles from "./chatgpt-ads-workspace.module.css";

const metrics: Array<[OverviewMetric, string]> = [
  ["spend", "Chi phí"], ["impressions", "Lượt hiển thị"], ["clicks", "Lượt nhấp"], ["ctr", "CTR"],
];
type Read = (method: string, path: string, query?: AdsRow, body?: unknown) => Promise<unknown>;
export default function ChatgptOverviewPanel({ read, timezone, currency }: { read: Read; timezone: string; currency: string }) {
  const [days, setDays] = useState(7);
  const [metric, setMetric] = useState<OverviewMetric>("spend");
  const [rows, setRows] = useState<AdsRow[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let current = true;
    setLoading(true); setError(""); setRows([]);
    const range = recentRange(days, timezone);
    void readAdsPages((query) => read("GET", "ad_account/insights", query), {
      aggregation_level: "ad_account", time_granularity: "daily", reporting_timezone: "account", limit: 500,
      "time_ranges[]": [JSON.stringify({ type: "date_range", ...range, timezone })],
      "fields[]": ["metadata.readable_time", "ad_account.spend", "ad_account.impressions", "ad_account.clicks"],
    }).then((data) => { if (current) setRows(data); }).catch((reason: unknown) => {
      if (current) setError(reason instanceof Error ? reason.message : "Không tải được báo cáo.");
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [read, days, timezone, refresh]);
  const format = (n: number | null, key: OverviewMetric) => {
    if (n === null) return "Chưa có dữ liệu";
    if (key === "ctr") return (n * 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 }) + "%";
    if (key === "spend") {
      try { return new Intl.NumberFormat("vi-VN", { style: "currency", currency }).format(n); } catch { return n.toLocaleString("vi-VN"); }
    }
    return n.toLocaleString("vi-VN");
  };
  const points = rows.map((row) => ({ label: String(row.readable_time || row.start_time || "—"), value: overviewTotal([row], metric) }));
  const max = Math.max(0, ...points.map((point) => point.value ?? 0));
  return <section className={styles.panel}>
    <header className={styles.panelHeader}><div><h2>Hiệu quả tài khoản</h2><p>Số liệu theo ngày, múi giờ tài khoản. Ngày hiện tại có thể còn thay đổi.</p></div>
      <div className={styles.panelActions}><select aria-label="Khoảng báo cáo" value={days} onChange={(e) => setDays(Number(e.target.value))}>
        {[7, 14, 30].map((n) => <option key={n} value={n}>{n} ngày</option>)}</select>
        <button type="button" onClick={() => setRefresh((n) => n + 1)} disabled={loading}>Làm mới</button></div></header>
    {error && <div className={styles.managerError} role="alert">{error}</div>}
    <div className={styles.summaryGrid}>{metrics.map(([key, name]) => <button key={key} type="button" aria-pressed={metric === key}
      onClick={() => setMetric(key)} className={metric === key ? styles.managerTabActive : ""}>
      <span>{name}</span><strong>{loading ? "Đang tải…" : format(overviewTotal(rows, key), key)}</strong></button>)}</div>
    {!loading && !error && points.length > 0 ? <div className={styles.overviewChart} aria-label={"Biểu đồ " + metrics.find(([key]) => key === metric)?.[1]}>
      {points.map((point, i) => <div key={i} title={point.label + " · " + format(point.value, metric)}>
        <span style={{ height: (point.value === null || max === 0 ? 0 : point.value / max * 100) + "%" }}/></div>)}
    </div> : !loading && !error && <div className={styles.managerEmpty}>Chưa có số liệu trong kỳ này.</div>}
    <p className={styles.fieldHelp}>Chọn chỉ số để xem xu hướng theo ngày. Di chuột lên cột để xem giá trị.</p>
  </section>;
}
