"use client";
import { useEffect, useRef, useState } from "react";
import styles from "./marketing-workspace.module.css";

type Products = { total: number; approved: number; limited: number; rejected: number; pending: number; unknown: number };
type Point = { date: string; clicks: number; impressions: number; clickAverage: number; methods?: Record<string, number> };
type Overview = { from: string; to: string; previousFrom: string; previousTo: string; series: Point[] | null; previousSeries: Point[] | null;
  totals: { clicks: number; impressions: number } | null; comparison: { clicks: number; impressions: number } | null;
  store?: { series: Array<{ date: string; clicks: number; impressions: number }>; totals: { clicks: number; impressions: number } } | null;
  products: { current: Products; previous: Products | null } | null; errors: string[]; warnings: string[]; checkedAt: string };
type Request = (path: string, method?: string, body?: unknown) => Promise<any>;
const format = (n: number) => n.toLocaleString("vi-VN", { maximumFractionDigits: 1 });
const dateLabel = (s: string) => s.split("-").reverse().slice(0, 2).join("/");
const change = (a: number, b: number | undefined) => b == null ? "Chưa có kỳ so sánh" :
  b === 0 ? a === 0 ? "Không đổi" : `Tăng ${format(a)} từ 0` :
    `${a >= b ? "+" : ""}${format((a - b) / b * 100)}% so với kỳ trước`;
const methods: Record<string, string> = { ORGANIC: "Miễn phí", ADS: "Quảng cáo", AFFILIATE: "Đối tác", UNKNOWN: "Khác" };
const colors: Record<string, string> = { ORGANIC: "#337753", ADS: "#5586bc", AFFILIATE: "#b39151", UNKNOWN: "#a0aaa4" };

export default function MarketingGmcOverview({ request }: { request: Request }) {
  const requestRef = useRef(request); requestRef.current = request;
  const [days, setDays] = useState(28);
  const [comparison, setComparison] = useState("period");
  const [method, setMethod] = useState("all");
  const [statusDays, setStatusDays] = useState(7);
  const [chart, setChart] = useState<"trend" | "breakdown">("trend");
  const [revision, refresh] = useState(0);
  const [data, setData] = useState<Overview | null>(null);
  const [campaigns, setCampaigns] = useState<{ clicks: number; spend: number | null; currency: string | null } | null>(null);
  const [campaignError, setCampaignError] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setLoading(true); setError("");
    const params = new URLSearchParams({ days: String(days), comparison, method, statusDays: String(statusDays) });
    void requestRef.current("admin/marketing/gmc/overview-dashboard?" + params).then((result: Overview) => {
      if (!active) return;
      setData(result);
    }).catch(e => { if (active) { setData(null); setError(e instanceof Error ? e.message : "Không tải được GMC."); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [days, comparison, method, statusDays, revision]);
  useEffect(() => {
    if (!data?.from || !data.to) return;
    let active = true;
    setCampaigns(null); setCampaignError("");
    const dates = new URLSearchParams({ from: data.from, to: data.to });
    void requestRef.current("admin/marketing/ads/google-ads/report?" + dates).then(report => {
      if (active) setCampaigns({ clicks: report.totals.clicks, spend: report.totals.spend, currency: report.currency });
    }).catch(() => { if (active) setCampaignError("Chưa lấy được báo cáo tài khoản Google Ads."); });
    return () => { active = false; };
  }, [data?.from, data?.to, revision]);
  const series = data?.series;
  const previous = data?.previousSeries;
  const products = data?.products;
  const max = Math.max(1, ...(series || []).map(p => p.clickAverage), ...(previous || []).map(p => p.clickAverage));
  const line = (points: Point[]) => points.map((p, i) => `${8 + i * 584 / Math.max(1, points.length - 1)},${150 - p.clickAverage / max * 136}`).join(" ");
  const labels = series ? [...new Set(series.flatMap(p => Object.keys(p.methods || {})))] : [];
  const select = (label: string, value: string | number, onChange: (value: string) => void, options: Array<[string | number, string]>) =>
    <select aria-label={label} value={value} onChange={e => onChange(e.target.value)}>{options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}</select>;
  return <section className={styles.panel} aria-busy={loading}>
    <div className={styles.panelHeading}><div><span className={styles.eyebrow}>GOOGLE MERCHANT CENTER</span>
      <h3>Tổng quan GMC</h3><p>Hiệu suất, chiến dịch và tình trạng sản phẩm trên Google.</p></div>
      <button className={styles.actionButton} type="button" disabled={loading} onClick={() => refresh(n => n + 1)}>Làm mới</button></div>
    <div className={styles.gmcBody}>
      {loading && <p role="status">Đang tải tổng quan GMC…</p>}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {!loading && data && <>
        {data.errors.map(e => <p key={e} className={styles.error} role="alert">{e}</p>)}
        {data.warnings?.map(w => <p key={w} role="status">{w}</p>)}
        <div className={styles.gmcSubhead}><strong>Hiệu suất trên Google</strong><div className={styles.controls}>
          {select("Kỳ hiệu suất", days, v => setDays(Number(v)), [[7,"7 ngày"],[28,"28 ngày"]])}
          {select("So sánh hiệu suất", comparison, setComparison, [["period","Kỳ trước"],["year","Năm trước"]])}
        </div></div>
        {data.totals && <div className={styles.gmcStats}>
          <div><span>Tổng lượt nhấp</span><strong>{format(data.totals.clicks)}</strong><small>{change(data.totals.clicks, data.comparison?.clicks)}</small></div>
          <div><span>Lượt hiển thị</span><strong>{format(data.totals.impressions)}</strong><small>{change(data.totals.impressions, data.comparison?.impressions)}</small></div>
        </div>}
        <div className={styles.gmcChart}>
          <div className={styles.gmcSubhead}><small>{dateLabel(data.from)} – {dateLabel(data.to)} · So với {dateLabel(data.previousFrom)} – {dateLabel(data.previousTo)}</small>
            {select("Kiểu biểu đồ lượt nhấp", chart, v => setChart(v as typeof chart), [["trend","Xu hướng nhấp"],["breakdown","Phân tích lượt nhấp"]])}</div>
          {!series ? <div className={styles.gmcEmptyChart} role="status">
            {data.totals ? "Google đã trả tổng lượt nhấp sản phẩm, nhưng chưa trả chi tiết theo ngày." :
              <>Google chưa trả báo cáo lượt nhấp sản phẩm cho kỳ này. Kiểm tra kỳ báo cáo và quyền Performance and insights trong <a href="https://merchants.google.com/mc/overview" target="_blank" rel="noreferrer">Merchant Center ↗</a>.</>}
          </div> : chart === "trend" ? <>
            <svg viewBox="0 0 600 160" role="img" aria-label="Trung bình lượt nhấp 7 ngày, so sánh hai kỳ" className={styles.gmcLine}>
              {[20,65,110,150].map(y => <line key={y} x1="8" y1={y} x2="592" y2={y} stroke="#e3ebe5"/>)}
              {previous && <polyline points={line(previous)} fill="none" stroke="#9ba9a1" strokeWidth="2" strokeDasharray="5 4"/>}
              <polyline points={line(series)} fill="none" stroke="#337753" strokeWidth="3" strokeLinejoin="round"/>
            </svg>
            <small>Trung bình lượt nhấp 7 ngày · Xanh: kỳ hiện tại · Nét đứt: kỳ so sánh</small>
          </> : <div className={styles.gmcBreakdown} role="img" aria-label="Lượt nhấp theo phương thức từng ngày">
            {series.map(p => <div key={p.date} title={`${p.date}: ${format(p.clicks)} lượt nhấp`} style={{ height: `${p.clicks / Math.max(1, ...series.map(x => x.clicks)) * 100}%` }}>
              {labels.map(k => <i key={k} style={{ height: `${(p.methods?.[k] || 0) / Math.max(1, p.clicks) * 100}%`, background: colors[k] || colors.UNKNOWN }}/>)}</div>)}
          </div>}
          {chart === "breakdown" && series && <p>{labels.length ? labels.map(k => `${methods[k] || k}: ${format(series.reduce((n,p) => n + (p.methods?.[k] || 0),0))}`).join(" · ") : "Chưa có lượt nhấp trong kỳ."}</p>}
        </div>
        {data.store && <div className={styles.gmcChart}>
          <div className={styles.gmcSubhead}><strong>Lượt nhấp vào trang cửa hàng</strong><small>Báo cáo bổ sung của Google</small></div>
          <div className={styles.gmcStats}>
            <div><span>Lượt nhấp</span><strong>{format(data.store.totals.clicks)}</strong></div>
            <div><span>Lượt hiển thị</span><strong>{format(data.store.totals.impressions)}</strong></div>
          </div>
          <svg viewBox="0 0 600 160" role="img" aria-label="Lượt nhấp vào trang cửa hàng theo ngày" className={styles.gmcLine}>
            {[20,65,110,150].map(y => <line key={y} x1="8" y1={y} x2="592" y2={y} stroke="#e3ebe5"/>)}
            <polyline points={data.store.series.map((p,i,arr) => `${8 + i * 584 / Math.max(1,arr.length - 1)},${150 - p.clicks / Math.max(1,...arr.map(x => x.clicks)) * 136}`).join(" ")} fill="none" stroke="#337753" strokeWidth="3" strokeLinejoin="round"/>
          </svg>
          <small>Nhấp vào hình ảnh và liên kết dẫn tới trang ngoài trang sản phẩm. Chỉ số này có phạm vi riêng theo báo cáo Google.</small>
        </div>}
        <div className={styles.gmcSubhead}><strong>Chiến dịch quảng cáo</strong>
          <a href="https://ads.google.com/" target="_blank" rel="noreferrer">Mở Google Ads ↗</a></div>
        {campaigns ? <div className={styles.gmcStats}>
          <div><span>Lượt nhấp Google Ads</span><strong>{format(campaigns.clicks)}</strong></div>
          <div><span>Chi phí Google Ads</span><strong>{campaigns.spend == null ? "Chưa có" : `${format(campaigns.spend)} ${campaigns.currency || ""}`}</strong></div>
        </div> : <small>{campaignError || "Đang tải báo cáo Google Ads…"}</small>}
        <small>Số liệu của tài khoản Google Ads đã cấu hình trong GEME.</small>
        <div className={styles.gmcSubhead}><strong>Doanh nghiệp trên Google</strong><div className={styles.controls}>
          {select("So sánh trạng thái", statusDays, v => setStatusDays(Number(v)), [[7,"7 ngày trước"],[28,"28 ngày trước"]])}
          {select("Phương thức tiếp thị", method, setMethod, [["all","Tất cả phương thức"],["free","Hiển thị miễn phí"],["ads","Quảng cáo Shopping"]])}
        </div></div>
        {products && <>
          <p>Tổng sản phẩm <b>{format(products.current.total)}</b> · {change(products.current.total, products.previous?.total)}</p>
          <div className={styles.gmcStats}>
            {([["Được duyệt","approved"],["Bị giới hạn","limited"],["Không được duyệt","rejected"],["Đang xét duyệt","pending"]] as const).map(([label,key]) =>
              <div key={key}><span>{label}</span><strong>{format(products.current[key])}</strong><small>{change(products.current[key], products.previous?.[key])}</small></div>)}
          </div>
          {!products.previous && <small>Chưa có bản ghi trạng thái của ngày so sánh. GEME lưu trạng thái khi mở tổng quan.</small>}
          {products.current.unknown > 0 && <small>{format(products.current.unknown)} sản phẩm chưa xác định trạng thái.</small>}
        </>}
        <div className={styles.gmcSubhead}><strong>Chất lượng cửa hàng</strong>
          <a href="https://merchants.google.com/mc/quality" target="_blank" rel="noreferrer">Xem trong GMC ↗</a></div>
        <small>Chỉ số chất lượng cửa hàng phụ thuộc thông tin Google cung cấp cho tài khoản.</small>
        <strong>Việc nên kiểm tra tiếp</strong>
        <div className={styles.gmcTips}>
          {products && products.current.rejected > 0 && <p>Kiểm tra {format(products.current.rejected)} sản phẩm chưa được duyệt trong mục Lỗi & cần xử lý của GMC.</p>}
          {products && products.current.limited > 0 && <p>Kiểm tra các sản phẩm bị giới hạn theo kênh hoặc quốc gia.</p>}
          {products && products.current.pending > 0 && <p>Theo dõi {format(products.current.pending)} sản phẩm đang xét duyệt.</p>}
          <a href="https://merchants.google.com/mc/overview?a=5924765387" target="_blank" rel="noreferrer">Xem đề xuất của Google trong Merchant Center ↗</a>
        </div>
        <small>Cập nhật {new Date(data.checkedAt).toLocaleString("vi-VN")}</small>
      </>}
    </div>
  </section>;
}
