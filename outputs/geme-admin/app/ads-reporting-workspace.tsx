"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import styles from "./ads-reporting-workspace.module.css";

type Platform = "google-ads" | "gmc" | "meta-ads" | "chatgpt-ads";
type Props = { platform: Platform; request: (path: string, method?: string, body?: unknown) => Promise<any> };
type Status = { platform: Platform; name: string; configured: boolean; state: string; missing: string[]; dashboardUrl: string; timezone: string; mode: "read_only" };
type ReportRow = { id: string; name: string; group?: string; date?: string; impressions: number; clicks: number; ctr: number | null; spend: number | null; currency: string | null };
type Report = { from: string; to: string; timezone: string; currency: string | null; totals: { impressions: number; clicks: number; ctr: number | null; spend: number | null }; rows: ReportRow[]; updatedAt: string };

const platformInfo: Record<Platform, { intro: string; metricLabel: string; itemLabel: string; source: string }> = {
  "google-ads": { intro: "Hiệu quả chiến dịch quảng cáo Google theo khoảng thời gian.", metricLabel: "Chi phí quảng cáo", itemLabel: "Chiến dịch", source: "Google Ads API" },
  gmc: { intro: "Hiệu quả sản phẩm được hiển thị miễn phí hoặc qua quảng cáo trên Google.", metricLabel: "Chi phí", itemLabel: "Sản phẩm", source: "Google Merchant Center" },
  "meta-ads": { intro: "Hiệu quả chiến dịch quảng cáo Facebook và Instagram.", metricLabel: "Chi phí quảng cáo", itemLabel: "Chiến dịch", source: "Meta Ads Insights API" },
  "chatgpt-ads": { intro: "Hiệu quả quảng cáo ChatGPT theo tài khoản được cấp quyền.", metricLabel: "Chi phí quảng cáo", itemLabel: "Chiến dịch", source: "OpenAI Ads Reporting API" },
};

const localDate = (date: Date) => {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const value = (key: string) => parts.find((part) => part.type === key)?.value || "";
  return `${value("year")}-${value("month")}-${value("day")}`;
};
const dateAgo = (days: number) => { const date = new Date(); date.setDate(date.getDate() - days); return localDate(date); };
const number = (value: number | null | undefined) => value == null ? "—" : new Intl.NumberFormat("vi-VN").format(value);
const percent = (value: number | null | undefined) => value == null ? "—" : `${(value * 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%`;
const money = (value: number | null | undefined, currency: string | null | undefined) => value == null ? "—" : `${new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }).format(value)} ${currency || ""}`.trim();
const friendlyError = (reason: unknown) => {
  const value = reason && typeof reason === "object" ? reason as Record<string, unknown> : {};
  const status = Number(value.providerStatus || value.httpStatus);
  if (status === 401) return "Kết nối Google của GEME cần được làm mới. Nhờ quản trị viên kiểm tra tài khoản liên kết.";
  if (status === 403) return "Tài khoản Google hiện chưa được cấp quyền xem báo cáo này. Nhờ quản trị viên kiểm tra quyền Merchant Center.";
  if (status === 429) return "Google đang giới hạn lượt tải. Chờ một chút rồi thử lại.";
  if (status >= 500) return "Google đang tạm thời gặp sự cố. Thử tải lại sau ít phút.";
  return "Chưa tải được báo cáo Google. Thử làm mới; nếu vẫn lỗi, nhờ quản trị viên kiểm tra kết nối Merchant Center.";
};

export default function AdsReportingWorkspace({ platform, request }: Props) {
  const info = platformInfo[platform];
  const [status, setStatus] = useState<Status | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [from, setFrom] = useState(() => dateAgo(29));
  const [to, setTo] = useState(() => localDate(new Date()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [statusError, setStatusError] = useState("");
  const activePlatform = useRef(platform);

  const load = useCallback(async (rangeFrom = from, rangeTo = to) => {
    setBusy(true);
    setError("");
    try {
      const data = await request(`admin/marketing/ads/${platform}/report?from=${encodeURIComponent(rangeFrom)}&to=${encodeURIComponent(rangeTo)}`) as Report;
      if (activePlatform.current === platform) setReport(data);
    } catch (reason) {
      if (activePlatform.current === platform) setError(friendlyError(reason));
    } finally {
      if (activePlatform.current === platform) setBusy(false);
    }
  }, [from, platform, request, to]);

  useEffect(() => {
    let active = true;
    activePlatform.current = platform;
    setStatus(null); setReport(null); setStatusError(""); setError("");
    void request(`admin/marketing/ads/${platform}/status`).then((value: Status) => {
      if (!active) return;
      setStatus(value);
      if (value.configured) void load();
    }).catch((reason: unknown) => {
      if (!active) return;
      setStatusError(friendlyError(reason));
    });
    return () => { active = false; };
  }, [load, platform, request]);

  const lastUpdated = useMemo(() => report?.updatedAt ? new Date(report.updatedAt).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" }) : "", [report?.updatedAt]);

  return <section className={styles.workspace}>
    <header className={styles.header}>
      <div className={styles.heading}>
        <span className={styles.eyebrow}>KẾT NỐI TIẾP THỊ · CHỈ XEM BÁO CÁO</span>
        <h2>{status?.name || ({ "google-ads": "Google Ads", gmc: "Google Merchant Center", "meta-ads": "Meta Ads", "chatgpt-ads": "ChatGPT Ads" } as Record<Platform, string>)[platform]}</h2>
        <p>{info.intro}</p>
      </div>
      <div className={styles.headerActions}>
        <span className={`${styles.connection} ${status?.configured ? styles.connected : styles.disconnected}`}><i />{statusError ? "Không kiểm tra được" : status?.configured ? "Đã cấu hình" : status ? "Chưa kết nối" : "Đang kiểm tra"}</span>
        <a className={styles.externalButton} href={status?.dashboardUrl || "#"} target="_blank" rel="noreferrer">Mở trang nền tảng ↗</a>
      </div>
    </header>

    <div className={styles.readOnlyNotice}><strong>Chế độ chỉ đọc.</strong> Trang này chỉ lấy số liệu báo cáo. Không tạo, sửa, bật/tắt hoặc gửi duyệt quảng cáo.</div>

    {!statusError && !status && <div className={styles.loading} role="status">Đang kiểm tra cấu hình kết nối…</div>}
    {statusError && <div className={styles.error} role="alert">{statusError}</div>}

    {status && !status.configured && <section className={styles.setupPanel}>
      <div className={styles.setupIntro}><div><span className={styles.setupIcon}>↗</span></div><div><h3>{platform === "gmc" ? "Google Merchant Center chưa kết nối" : "Chưa kết nối nền tảng"}</h3><p>{platform === "gmc" ? "Nhờ quản trị viên hoàn tất kết nối cửa hàng GEME với Google. Nhân viên không cần nhập mã hoặc mật khẩu tại đây." : "Quản trị viên cần hoàn tất kết nối nền tảng trên máy chủ."}</p></div></div>
      {platform !== "gmc" && <div className={styles.variableList}><strong>Thông tin kết nối còn thiếu</strong><span>Quản trị viên sẽ kiểm tra cấu hình máy chủ.</span></div>}
      <p className={styles.setupFootnote}>Sau khi kết nối xong, bấm “Làm mới báo cáo”. Tài khoản chỉ cần quyền xem số liệu.</p>
    </section>}

    {status?.configured && <>
      <div className={styles.toolbar}>
        <div className={styles.range}><label>Từ ngày<input type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} /></label><label>Đến ngày<input type="date" value={to} min={from} max={localDate(new Date())} onChange={(event) => setTo(event.target.value)} /></label></div>
        <button type="button" onClick={() => void load()} disabled={busy || !from || !to}>{busy ? "Đang tải…" : "Làm mới báo cáo"}</button>
      </div>
      {error && <div className={styles.error} role="alert">{error}</div>}
      {report && <>
        <div className={styles.metrics}>
          <article className={styles.metric}><span>Lượt hiển thị</span><strong>{number(report.totals.impressions)}</strong><small>Trong khoảng đã chọn</small></article>
          <article className={styles.metric}><span>Lượt nhấp</span><strong>{number(report.totals.clicks)}</strong><small>Trên các chiến dịch/sản phẩm trả về</small></article>
          <article className={styles.metric}><span>CTR</span><strong>{percent(report.totals.ctr)}</strong><small>Lượt nhấp ÷ lượt hiển thị</small></article>
          <article className={styles.metric}><span>{info.metricLabel}</span><strong>{money(report.totals.spend, report.currency)}</strong><small>{report.totals.spend == null ? "Nền tảng không cung cấp chi phí ở báo cáo này" : `Đơn vị tiền tệ: ${report.currency || "theo tài khoản"}`}</small></article>
        </div>
        <section className={styles.panel}>
          <div className={styles.panelHeading}><div><h3>{info.itemLabel} trong khoảng thời gian</h3><p>{report.from} — {report.to} · {report.timezone}</p></div><small>{report.rows.length} dòng</small></div>
          <div className={styles.tableWrap}><table><thead><tr><th>{info.itemLabel}</th><th>Phân loại</th><th>Hiển thị</th><th>Nhấp</th><th>CTR</th><th>Chi phí</th></tr></thead><tbody>{report.rows.length ? report.rows.map((row, index) => <tr key={`${row.id}-${row.date || index}`}><td><strong>{row.name || "—"}</strong><small>{row.id || ""}{row.date ? ` · ${row.date}` : ""}</small></td><td>{row.group || "—"}</td><td>{number(row.impressions)}</td><td>{number(row.clicks)}</td><td>{percent(row.ctr)}</td><td>{money(row.spend, row.currency || report.currency)}</td></tr>) : <tr><td className={styles.empty} colSpan={6}>Không có dữ liệu trong khoảng thời gian này.</td></tr>}</tbody></table></div>
        </section>
        <p className={styles.footnote}>Nguồn dữ liệu: {info.source}. Thời điểm cập nhật: {lastUpdated}. CTR tổng được tính theo tổng lượt nhấp chia tổng lượt hiển thị.</p>
      </>}
    </>}
  </section>;
}
