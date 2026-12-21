"use client";

import { useCallback, useEffect, useState } from "react";
import styles from "./google-ads-manager.module.css";

type Request = (path: string, method?: string, body?: unknown) => Promise<any>;
const base = "admin/marketing/google-ads/customer-match";
const labels: Record<string, string> = { ADD_QUEUED: "Chờ gửi", ADD_SUBMITTING: "Đang gửi", ADD_PROCESSING: "Google đang xử lý",
  ACTIVE: "Google đã xử lý", ADD_PARTIAL: "Google xử lý một phần", ADD_FAILED: "Gửi thất bại", ADD_UNKNOWN: "Chưa rõ kết quả",
  REMOVE_QUEUED: "Chờ gỡ", REMOVE_SUBMITTING: "Đang gửi yêu cầu gỡ", REMOVE_PROCESSING: "Google đang gỡ",
  REMOVE_FAILED: "Gỡ thất bại", REMOVE_UNKNOWN: "Chưa rõ kết quả gỡ", REMOVED: "Đã gỡ" };

export default function GoogleCustomerMatchPanel({ request, canManage }: { request: Request; canManage: boolean }) {
  const [status, setStatus] = useState<any>(null);
  const [lists, setLists] = useState<any[]>([]);
  const [selected, setSelected] = useState("");
  const [name, setName] = useState("");
  const [days, setDays] = useState(30);
  const [createOpen, setCreateOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [terms, setTerms] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const load = useCallback(async () => {
    setError("");
    try {
      const s = await request(base + "/status"); setStatus(s);
      if (s.configured) { const data = await request(base + "/lists"); setLists(data.lists || []); }
    } catch (e) { setError(e instanceof Error ? e.message : "Không tải được Customer Match. Kiểm tra quyền quản trị."); }
  }, [request]);
  useEffect(() => { void load(); }, [load]);
  async function action(path: string, body: unknown) {
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await request(base + "/" + path, "POST", body);
      if (path === "create") { setSelected(result.id); setNotice("Đã tạo danh sách trên Google Ads."); setCreateOpen(false); }
      if (path === "sync") { setNotice(`Đã xếp hàng ${result.queued} email mới. Google sẽ xử lý trong nền.`); setSyncOpen(false); }
      if (path === "retry") setNotice(`Đã xếp hàng thử lại ${result.queued} mục.`);
      setConfirm(""); setTerms(false); await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Thao tác chưa hoàn tất."); }
    finally { setBusy(false); }
  }
  const writable = canManage && status?.configured && status?.enabled;
  return <section className={styles.panel}>
    <header><h2>Danh sách khách hàng · Customer Match</h2><p>Chỉ dùng email của khách đã đăng nhập và đồng ý quảng cáo cá nhân hóa. GEME băm email trước khi gửi Google.</p></header>
    <div className={styles.actions}><button disabled={busy} onClick={() => void load()}>Làm mới trạng thái</button>
      <button disabled={!writable || busy} onClick={() => { setCreateOpen(!createOpen); setSyncOpen(false); setConfirm(""); }}>Tạo danh sách</button></div>
    {error && <p className={styles.error} role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {status && <><p>Tài khoản Google Ads: {status.accountId || "Chưa cấu hình"} · {status.consented} tài khoản có lựa chọn đồng ý.</p>
      {!status.configured && <p>Thiếu cấu hình máy chủ: {status.missing.join(", ")}.</p>}
      {status.configured && !status.enabled && <p>Chức năng gửi mới đang tắt trong cấu hình máy chủ.</p>}
      <div className={styles.columnPicker}>{Object.entries(status.states || {}).map(([key, n]) => <span key={key}>{labels[key] || key} · {String(n)}</span>)}</div></>}
    {createOpen && <form onSubmit={e => { e.preventDefault(); void action("create", { name, days, confirm }); }}>
      <div className={styles.toolbar}><label>Tên danh sách<input required maxLength={100} value={name} onChange={e => setName(e.target.value)}/></label>
        <label>Thời hạn (ngày)<input type="number" min={1} max={540} required value={days} onChange={e => setDays(Number(e.target.value))}/></label>
        <label>Nhập TẠO DANH SÁCH<input value={confirm} onChange={e => setConfirm(e.target.value)}/></label></div>
      <button disabled={busy || confirm !== "TẠO DANH SÁCH"}>Xác nhận tạo</button>
    </form>}
    <div className={styles.toolbar}><label>Danh sách đích<select value={selected} onChange={e => { setSelected(e.target.value); setSyncOpen(false); }}>
      <option value="">Chọn danh sách</option>{lists.map(l => <option key={l.id} value={l.id} disabled={l.readOnly || l.status === "CLOSED"}>{l.name} · {l.id}</option>)}</select></label>
      <button disabled={!writable || !selected || busy} onClick={() => { setSyncOpen(!syncOpen); setCreateOpen(false); setConfirm(""); }}>Đồng bộ khách đã đồng ý</button></div>
    {syncOpen && <form onSubmit={e => { e.preventDefault(); void action("sync", { audienceId: selected, termsAccepted: terms, confirm }); }}>
      <p>Thao tác gửi email đã băm đến danh sách đã chọn. Danh sách cần đủ điều kiện của Google để sử dụng.</p>
      <label><input type="checkbox" checked={terms} onChange={e => setTerms(e.target.checked)}/> Tôi xác nhận doanh nghiệp đã chấp nhận <a href="https://support.google.com/adspolicy/answer/6299717" target="_blank" rel="noreferrer">điều khoản Customer Match</a> của Google.</label>
      <label>Nhập ĐỒNG BỘ CUSTOMER MATCH<input value={confirm} onChange={e => setConfirm(e.target.value)}/></label>
      <button disabled={busy || !terms || confirm !== "ĐỒNG BỘ CUSTOMER MATCH"}>Xác nhận đồng bộ</button>
    </form>}
    {Object.keys(status?.states || {}).some(k => /_(FAILED|UNKNOWN|PARTIAL)$/.test(k)) && <details><summary>Xử lý yêu cầu lỗi hoặc chưa rõ kết quả</summary>
      <p>Kiểm tra trạng thái trong Google trước khi thử lại. Với lượt gửi chưa rõ hoặc chỉ thành công một phần, GEME sẽ yêu cầu gỡ trước. Sau khi gỡ xong, hãy đồng bộ lại danh sách.</p>
      <input aria-label="Nhập THỬ LẠI" value={confirm} onChange={e => setConfirm(e.target.value)}/>
      <button disabled={!canManage || !status?.configured || busy || confirm !== "THỬ LẠI"} onClick={() => void action("retry", { confirm })}>Thử lại</button></details>}
    <small>Việc rút đồng ý được kiểm tra định kỳ để gửi yêu cầu gỡ. Số lượng Google khớp có thể khác số email đã gửi.</small>
  </section>;
}
