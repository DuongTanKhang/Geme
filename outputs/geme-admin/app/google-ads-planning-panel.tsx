"use client";
import { useState } from "react";
import { googleCsvCell } from "./google-ads-manager-utils";
import styles from "./google-ads-manager.module.css";
type Request = (path: string, method?: string, body?: unknown) => Promise<any>;
export default function GooglePlanningPanel({ request, customerId, configured }: { request: Request; customerId: string; configured: boolean }) {
  const [words, setWords] = useState("trang sức bạc\ntrang sức đá quý");
  const [geo, setGeo] = useState("2704");
  const [mode, setMode] = useState<"ideas" | "history" | "forecast">("ideas");
  const [cpc, setCpc] = useState("10000");
  const [forecast, setForecast] = useState<Record<string, unknown> | null>(null);
  const [rows, setRows] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run() {
    const keywords = [...new Set(words.split(/\r?\n/).map(x => x.trim()).filter(Boolean))];
    if (!keywords.length || keywords.length > 20 || !/^\d{1,12}$/.test(geo)) { setError("Nhập 1–20 từ khóa và mã khu vực hợp lệ."); return; }
    if (mode === "forecast" && (!Number.isFinite(Number(cpc)) || Number(cpc) <= 0)) { setError("Nhập CPC tối đa hợp lệ."); return; }
    setBusy(true); setError(""); setRows([]); setForecast(null);
    try {
      const methodId = mode === "ideas" ? "customers.generateKeywordIdeas" : mode === "history" ? "customers.generateKeywordHistoricalMetrics" : "customers.generateKeywordForecastMetrics";
      const start = new Date(); start.setUTCDate(start.getUTCDate() + 1);
      const end = new Date(start); end.setUTCDate(end.getUTCDate() + 29);
      const body: Record<string, unknown> = mode === "forecast" ? {
        forecastPeriod: { startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10) },
        campaign: { geoTargetConstants: [`geoTargetConstants/${geo}`], biddingStrategy: { manualCpcBiddingStrategy: { maxCpcBidMicros: String(Math.round(Number(cpc) * 1e6)) } },
          adGroups: [{ keywords: keywords.map(text => ({ text, matchType: "PHRASE" })) }] }
      } : { geoTargetConstants: [`geoTargetConstants/${geo}`], keywordPlanNetwork: "GOOGLE_SEARCH", ...(mode === "ideas" ? { keywordSeed: { keywords }, pageSize: 1000 } : { keywords }) };
      const results: any[] = []; let token = ""; const seen = new Set<string>();
      do {
        const response = await request("admin/marketing/google-ads/api-preview", "POST", { methodId, pathParams: { customerId }, body: { ...body, ...(token ? { pageToken: token } : {}) } });
        if (response.kind !== "read") throw new Error(response.message || "Google chưa trả dữ liệu.");
        if (mode === "forecast") { setForecast(response.result?.campaignForecastMetrics || {}); break; }
        results.push(...(response.result?.results || []));
        token = response.result?.nextPageToken || "";
        if (seen.has(token)) break;
        if (token) seen.add(token);
      } while (token && results.length < 10000);
      setRows(results);
    } catch (e) { setError(e instanceof Error ? e.message : "Không lấy được dữ liệu lập kế hoạch."); }
    finally { setBusy(false); }
  }
  const values = (r: any) => { const m = r.keywordIdeaMetrics || r.keywordMetrics || {}; return [r.text || r.texts?.join(", ") || "", m.avgMonthlySearches ?? "—", m.competition ?? "—", m.lowTopOfPageBidMicros == null ? "—" : Number(m.lowTopOfPageBidMicros) / 1e6, m.highTopOfPageBidMicros == null ? "—" : Number(m.highTopOfPageBidMicros) / 1e6]; };
  function exportCsv() {
    const csv = "\ufeff" + [["Từ khóa", "Tìm kiếm/tháng", "Cạnh tranh", "Giá thầu thấp", "Giá thầu cao"], ...rows.map(values)].map(r => r.map(googleCsvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })); const a = document.createElement("a"); a.href = url; a.download = "google-keyword-plan.csv"; a.click(); URL.revokeObjectURL(url);
  }
  return <section className={styles.panel}><header><h2>Lập kế hoạch từ khóa</h2><p>Tìm ý tưởng và số liệu lịch sử từ Google Keyword Planner. Kết quả phụ thuộc quyền tài khoản.</p></header>
    <form onSubmit={e => { e.preventDefault(); void run(); }}><div className={styles.toolbar}>
      <label>Chế độ<select value={mode} onChange={e => setMode(e.target.value as typeof mode)}><option value="ideas">Gợi ý từ khóa</option><option value="history">Số liệu từ khóa đã nhập</option><option value="forecast">Dự báo 30 ngày</option></select></label>
      {mode === "forecast" && <label>CPC tối đa (tiền tài khoản)<input type="number" min="0.01" step="any" value={cpc} onChange={e => setCpc(e.target.value)}/></label>}
      <label>Mã khu vực Google<input required value={geo} onChange={e => setGeo(e.target.value)}/></label>
      <label>Từ khóa, mỗi dòng một từ<textarea required value={words} onChange={e => setWords(e.target.value)}/></label>
      <button disabled={busy || !configured || !customerId}>Lấy số liệu</button>
    </div></form>
    {error && <p role="alert">{error}</p>}{busy && <p>Đang lấy dữ liệu…</p>}
    {forecast && <div><h3>Dự báo 30 ngày</h3>{Object.entries(forecast).map(([k, v]) => <p key={k}>{{ impressions: "Hiển thị", clicks: "Lượt nhấp", costMicros: "Chi phí", averageCpcMicros: "CPC trung bình", conversions: "Chuyển đổi" }[k] || k}: {String(k.endsWith("Micros") ? Number(v) / 1e6 : v)}</p>)}</div>}
    <button disabled={!rows.length} onClick={exportCsv}>Xuất CSV</button>
    {!!rows.length && <div style={{ overflowX: "auto" }}><table><thead><tr>{["Từ khóa", "Tìm kiếm/tháng", "Cạnh tranh", "Giá thầu thấp", "Giá thầu cao"].map(x => <th key={x}>{x}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{values(r).map((v, j) => <td key={j}>{String(v)}</td>)}</tr>)}</tbody></table></div>}
  </section>;
}
