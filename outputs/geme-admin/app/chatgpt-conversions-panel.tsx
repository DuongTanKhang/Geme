"use client";

import { useEffect, useState } from "react";
import { readAdsPages, type AdsRow } from "./chatgpt-campaign-utils";
import { conversionChecks, eventLabel } from "./chatgpt-conversion-tools";
import styles from "./chatgpt-ads-workspace.module.css";

type Read = (method: string, path: string, query?: AdsRow, body?: unknown) => Promise<unknown>;
type Props = {
  read: Read; refreshKey: string; writable: boolean; sensitiveWritable: boolean;
  createSource: () => void; createDefinition: (sources: AdsRow[]) => void; editSource: (row: AdsRow) => void;
  sendEvent: () => void; createKey: () => void; needsKey: boolean;
};
const tabs = [["events", "Sự kiện chuyển đổi"], ["sources", "Nguồn dữ liệu"], ["stream", "Luồng sự kiện"], ["diagnostics", "Chẩn đoán"]] as const;
type Tab = typeof tabs[number][0];
const id = (r: AdsRow) => String(r.id || "");
const pixel = (r: AdsRow) => String(r.pixel_id || "");
const date = (value: unknown) => typeof value === "number" && Number.isFinite(value)
  ? new Date(value).toLocaleString("vi-VN") : "—";

export default function ChatgptConversionsPanel(props: Props) {
  const [tab, setTab] = useState<Tab>("events");
  const [sources, setSources] = useState<AdsRow[]>([]);
  const [definitions, setDefinitions] = useState<AdsRow[]>([]);
  const [selected, setSelected] = useState("");
  const [mode, setMode] = useState("exclude");
  const [session, setSession] = useState("");
  const [sessionFilter, setSessionFilter] = useState("");
  const [samples, setSamples] = useState<AdsRow[] | null>(null);
  const [error, setError] = useState("");
  const [streamError, setStreamError] = useState("");
  const [loading, setLoading] = useState(false);
  const [streamLoading, setStreamLoading] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [search, setSearch] = useState("");
  useEffect(() => {
    let current = true;
    setLoading(true); setError("");
    void Promise.all([
      readAdsPages((q) => props.read("GET", "conversions/pixels", q), { limit: 500 }),
      readAdsPages((q) => props.read("GET", "conversions/event_settings", q), { limit: 500 }),
    ]).then(([s, d]) => {
      if (!current) return;
      setSources(s); setDefinitions(d);
      setSelected((old) => s.some((r) => pixel(r) === old) ? old : pixel(s[0] || {}));
    }).catch((reason: unknown) => {
      if (current) setError(reason instanceof Error ? reason.message : "Không tải được cấu hình chuyển đổi.");
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [props.read, props.refreshKey, refresh]);
  useEffect(() => {
    let current = true;
    setSamples(null); setStreamError(""); setStreamLoading(false);
    if (!selected || (tab !== "stream" && tab !== "diagnostics")) return;
    const effectiveMode = tab === "diagnostics" ? "exclude" : mode;
    if (effectiveMode === "only" && sessionFilter && !/^[A-Za-z0-9_-]{1,128}$/.test(sessionFilter)) {
      setStreamError("Mã phiên thử chỉ gồm chữ, số, gạch ngang hoặc gạch dưới."); return;
    }
    setStreamLoading(true);
    void props.read("GET", "conversions/events", { pid: selected, limit: 50, test_events: effectiveMode,
      ...(effectiveMode === "only" && sessionFilter ? { test_session_id: sessionFilter } : {}) })
      .then((result) => {
        if (!current) return;
        const data = (result as AdsRow)?.data;
        setSamples(Array.isArray(data) ? data : []);
      }).catch((reason: unknown) => {
        if (current) setStreamError(reason instanceof Error ? reason.message : "Không tải được luồng sự kiện.");
      }).finally(() => { if (current) setStreamLoading(false); });
    return () => { current = false; };
  }, [props.read, selected, mode, sessionFilter, tab, refresh, props.refreshKey]);
  const sourceName = (sourceId: unknown) => String(sources.find((s) => id(s) === String(sourceId))?.name || sourceId || "—");
  const match = (value: unknown) => String(value || "").toLocaleLowerCase("vi").includes(search.toLocaleLowerCase("vi"));
  return <section className={styles.panel}>
    <nav className={styles.managerTabs} aria-label="Chuyển đổi">{tabs.map(([key, name]) =>
      <button type="button" key={key} aria-current={tab === key ? "page" : undefined}
        className={tab === key ? styles.managerTabActive : ""} onClick={() => { setTab(key); setSearch(""); }}>{name}</button>)}</nav>
    <div className={styles.managerToolbar}>
      <button type="button" onClick={() => setRefresh((n) => n + 1)} disabled={loading || streamLoading}>Làm mới</button>
      {tab === "events" && <><button type="button" className={styles.managerPrimary} onClick={() => props.createDefinition(sources)} disabled={!props.writable || !sources.length}>+ Tạo chuyển đổi</button>
        <input aria-label="Tìm chuyển đổi" placeholder="Tìm tên sự kiện…" value={search} onChange={(e) => setSearch(e.target.value)}/></>}
        {tab === "sources" && <><button type="button" className={styles.managerPrimary} onClick={props.createSource} disabled={!props.sensitiveWritable}>+ Thêm nguồn</button>
        {props.needsKey && <button type="button" onClick={props.createKey} disabled={!props.sensitiveWritable}>Tạo khóa máy chủ</button>}</>}
      {tab === "sources" && <button type="button" onClick={props.sendEvent} disabled={!props.sensitiveWritable}>Kiểm tra / gửi sự kiện</button>}
      {(tab === "stream" || tab === "diagnostics") && <label>Nguồn theo dõi <select value={selected} onChange={(e) => setSelected(e.target.value)}>
        <option value="">Chọn nguồn</option>{sources.filter((s) => pixel(s)).map((s) => <option key={id(s)} value={pixel(s)}>{String(s.name || pixel(s))}</option>)}</select></label>}
      {tab === "stream" && <><label>Loại sự kiện <select value={mode} onChange={(e) => setMode(e.target.value)}>
        <option value="exclude">Thực tế</option><option value="only">Chỉ thử nghiệm</option><option value="include">Cả hai</option></select></label>
        {mode === "only" && <form onSubmit={(e) => { e.preventDefault(); setSessionFilter(session.trim()); setRefresh((n) => n + 1); }}>
          <label>Mã phiên thử <input value={session} maxLength={128} pattern="[A-Za-z0-9_-]*" onChange={(e) => setSession(e.target.value)} placeholder="Không bắt buộc"/></label>
          <button type="submit">Áp dụng</button></form>}</>}
    </div>
    {error && <div role="alert" className={styles.managerError}>{error}</div>}
    {loading && <div className={styles.managerEmpty}>Đang tải cấu hình…</div>}
    {!loading && !error && tab === "events" && <div className={styles.tableWrap}><table>
      <thead><tr><th>Tên chuyển đổi</th><th>Loại</th><th>Nguồn</th><th>Ghi nhận</th><th>Chiến dịch</th><th>Trạng thái</th></tr></thead>
      <tbody>{definitions.filter((d) => match(d.name) || match(d.event_type)).map((d) => <tr key={id(d)}>
        <td><strong>{String(d.name || "—")}</strong></td><td>{eventLabel(d.custom_event_name || d.event_type)}</td>
        <td>{Array.isArray(d.source_ids) ? d.source_ids.map(sourceName).join(", ") : "—"}</td>
        <td>{d.attribution_window_days == null ? "—" : String(d.attribution_window_days) + " ngày"}</td>
        <td>{Array.isArray(d.campaigns) && d.campaigns.length ? d.campaigns.map((c: AdsRow) => c.name || c.id).join(", ") : "Chưa liên kết"}</td>
        <td>{d.archived ? "Đã lưu trữ" : "Đang sử dụng"}</td></tr>)}
      {!definitions.filter((d) => match(d.name) || match(d.event_type)).length && <tr><td colSpan={6}>Chưa có chuyển đổi phù hợp.</td></tr>}</tbody>
    </table></div>}
    {!loading && !error && tab === "sources" && <div className={styles.tableWrap}><table>
      <thead><tr><th>Nguồn</th><th>Loại</th><th>Mã Pixel</th><th>Đối sánh nâng cao</th><th>Thao tác</th></tr></thead>
      <tbody>{sources.map((s) => <tr key={id(s)}><td>{String(s.name || "—")}</td><td>{s.client_type === "web" ? "Website" : String(s.client_type || "—")}</td>
        <td>{pixel(s) || "—"}</td><td>{typeof s.automatic_advanced_matching_enabled === "boolean" ? s.automatic_advanced_matching_enabled ? "Bật" : "Tắt" : "Không áp dụng"}</td>
        <td><div className={styles.rowActions}><button type="button" onClick={() => { setSelected(pixel(s)); setTab("stream"); }} disabled={!pixel(s)}>Xem luồng</button>
          {s.client_type === "web" && <button type="button" onClick={() => props.editSource(s)} disabled={!props.sensitiveWritable || !pixel(s)}>Cài đặt</button>}</div></td></tr>)}
        {!sources.length && <tr><td colSpan={5}>Chưa có nguồn theo dõi.</td></tr>}</tbody>
    </table></div>}
    {(tab === "stream" || tab === "diagnostics") && <>
      {streamError && <div role="alert" className={styles.managerError}>{streamError} Luồng sự kiện có thể chưa được OpenAI cấp quyền cho tài khoản.</div>}
      {tab === "diagnostics" && !loading && !error && <div className={styles.accountSummary}>
        {conversionChecks(sources, definitions, samples).map((check, i) => <div key={i}><span>{check.attention ? "Cần kiểm tra" : "Thông tin"}</span><strong>{check.title}</strong><p>{check.detail}</p></div>)}
      </div>}
      {tab === "stream" && <><p className={styles.fieldHelp}>Tối đa 50 sự kiện mẫu trong 15 phút gần nhất. Danh sách này không dùng để tính tổng chuyển đổi.</p>
        {streamLoading ? <div className={styles.managerEmpty}>Đang kiểm tra…</div> : samples?.length ? <div className={styles.tableWrap}><table>
          <thead><tr><th>Sự kiện</th><th>Nguồn gửi</th><th>Kênh</th><th>Thời điểm nhận</th></tr></thead>
          <tbody>{samples.map((s, i) => <tr key={i}><td>{eventLabel(s.custom_event_name || s.event_type)}</td><td>{String(s.action_source || "—")}</td>
            <td>{String(s.api_channel || "—")}</td><td>{date(s.received_at_ms)}</td></tr>)}</tbody></table></div>
          : !streamError && <div className={styles.managerEmpty}>{selected ? "Chưa thấy sự kiện mẫu trong khoảng kiểm tra." : "Chọn nguồn để xem luồng."}</div>}</>}
    </>}
  </section>;
}
