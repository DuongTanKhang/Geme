"use client";

import { useEffect, useState } from "react";
import styles from "./chatgpt-ads-workspace.module.css";
import CatalogAuditPanel from "./catalog-audit-panel";

type Request = (path: string, method?: string, body?: unknown) => Promise<any>;
type Upload = { state: "found" | "not_found" | "unavailable"; status?: string; accepted?: number | null; rejected?: number | null; eligible?: number | null; uploadedAt?: string | null; completedAt?: string | null; diagnostics?: { code: string; field: string | null; rows: number | null }[] };
type FeedProgress = { state: "found" | "unavailable"; items?: number | null; products?: number | null; ready?: number | null };
type Status = { configured: boolean; enabled: boolean; mode?: "availability" | "replacement"; host?: string; fingerprint?: string; lastCheckAt?: string | null; lastSuccessAt?: string | null; lastOffers?: number | null; error?: string; openaiUpload?: Upload; openaiFeed?: FeedProgress };
const date = (value?: string | null) => value ? new Date(value).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "Chưa có";
const uploadLabels: Record<string, string> = {
  scanning: "Đang kiểm tra tệp", received: "Đã nhận tệp", processing: "Đang xử lý",
  completed: "Đã xử lý xong", completed_with_errors: "Hoàn tất có lỗi", skipped: "Đã bỏ qua", failed: "Xử lý thất bại",
};

export default function ChatgptCatalogSyncDialog({ feedId, feedName, request, onClose }: { feedId: string; feedName: string; request: Request; onClose: () => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [trusted, setTrusted] = useState(false);
  const [mode, setMode] = useState<"availability" | "replacement">("availability");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const base = `admin/marketing/chatgpt-ads/catalog/sync/${encodeURIComponent(feedId)}`;
  useEffect(() => {
    let active = true;
    const refresh = () => request(base).then((s) => { if (active) setStatus(s); }).catch((e) => { if (active) setError(e instanceof Error ? e.message : "Không tải được trạng thái."); });
    void refresh();
    const timer = setInterval(() => { void refresh(); }, 15_000);
    return () => { active = false; clearInterval(timer); };
  }, [base, request]);
  const action = async (name: string, body: unknown = {}) => {
    setBusy(true); setError(""); setNotice("");
    try {
      const next = await request(`${base}/${name}`, "POST", body); setStatus(next);
      setNotice(name === "setup" ? (next.fingerprint ? "Đã kiểm tra kết nối. Hãy xác nhận dấu vân tay trước khi bật." : "Chưa xác minh được máy chủ. Hãy kiểm tra lỗi bên dưới.") :
        name === "recheck" ? "Đã lấy dấu vân tay mới. Hãy kiểm tra trước khi bật lại." :
        name === "enable" ? "Đã bật tự đồng bộ. GEME đang gửi nguồn đầu tiên." :
        name === "disable" ? "Đã dừng tự đồng bộ. Nguồn trên OpenAI vẫn được giữ." : "Đã gửi yêu cầu đồng bộ.");
      setConfirmed(false); setTrusted(false);
    } catch (e) { setError(e instanceof Error ? e.message : "Không thực hiện được thao tác."); }
    finally { setBusy(false); }
  };
  return <div className={styles.modalBackdrop} style={{ zIndex: 1200 }}>
    <section className={`${styles.modal} ${styles.catalogModal}`} role="dialog" aria-modal="true" aria-label="Tự đồng bộ sản phẩm">
      <header><div><span className={styles.eyebrow}>GEME · CHATGPT ADS</span><h2>Tự đồng bộ sản phẩm</h2><small>Nguồn {feedName}</small></div><button type="button" disabled={busy} onClick={onClose} aria-label="Đóng">×</button></header>
      <div className={styles.catalogBody}>
        {error && <div className={styles.errorBox} role="alert">{error}</div>}
        {notice && <div className={styles.successBox}>{notice}</div>}
        <CatalogAuditPanel request={request} path={`admin/marketing/catalog-audit/chatgpt/${encodeURIComponent(feedId)}`} platform="ChatGPT Ads"/>
        {!status ? <p>Đang tải trạng thái…</p> : <>
          <div className={styles.catalogBlock}>
            <strong>{status.enabled ? "Đang tự đồng bộ" : "Chưa bật tự đồng bộ"}</strong>
            <p>GEME kiểm tra phạm vi, giá và tồn mỗi 15 phút. Chỉ gửi sản phẩm thuộc lựa chọn đã lưu. Nguồn này nên dành riêng cho GEME.</p>
            {status.enabled && <>
              <p>{status.mode === "availability" ? "Đồng bộ bằng trạng thái khả dụng" : "Thay toàn bộ danh mục"}</p>
              <p>Gửi qua SFTP gần nhất {date(status.lastSuccessAt)} · {status.lastOffers ?? 0} dòng đã chọn</p>
              <p>Lần kiểm tra gần nhất {date(status.lastCheckAt)}</p>
              <div className={styles.catalogBlock}>
                <strong>OpenAI tiếp nhận</strong>
                {status.openaiUpload?.state === "found" ? <>
                  <p>{uploadLabels[status.openaiUpload.status || ""] || "Chưa xác định trạng thái"} · {date(status.openaiUpload.uploadedAt)}</p>
                  <p>Đã chấp nhận {status.openaiUpload.accepted ?? "—"} dòng · Từ chối {status.openaiUpload.rejected ?? "—"} dòng · Đủ điều kiện quảng cáo {status.openaiUpload.eligible ?? "—"}</p>
                  {status.openaiUpload.diagnostics?.map((d, index) => <p key={`${d.code}-${index}`} role="alert">Cảnh báo OpenAI: {d.code}{d.field ? ` · Trường ${d.field}` : ""}{d.rows != null ? ` · ${d.rows} dòng` : ""}</p>)}
                  <small>Đây là số dòng trong lượt tải. OpenAI có thể tiếp tục cập nhật số lượng trong nguồn.</small>
                </> : <p>{status.openaiUpload?.state === "unavailable" ? "Chưa kiểm tra được trạng thái OpenAI. Hãy thử lại sau." : "OpenAI chưa ghi nhận lượt xử lý. Quá trình có thể mất vài phút đến vài giờ."}</p>}
                {status.openaiFeed?.state === "found" ? <>
                  <p>Trong nguồn hiện tại · Mục đã ghi nhận: {status.openaiFeed.items ?? "—"} · Sản phẩm: {status.openaiFeed.products ?? "—"} · Sẵn sàng: {status.openaiFeed.ready ?? "—"}</p>
                  <small>OpenAI tính các chỉ số theo những tập bản ghi khác nhau. Số sẵn sàng chưa đảm bảo có lượt hiển thị.</small>
                </> : <p>Chưa lấy được số lượng hiện tại của nguồn từ OpenAI.</p>}
              </div>
              <div className={styles.catalogPages}><button type="button" disabled={busy} onClick={() => void action("run")}>Kiểm tra và đồng bộ ngay</button><button type="button" disabled={busy} onClick={() => { if (window.confirm("Dừng tự đồng bộ từ GEME?")) void action("disable"); }}>Dừng đồng bộ</button></div>
            </>}
            {status.error && <div className={styles.errorBox} role="alert">{status.error}</div>}
          </div>
          {!status.enabled && !status.configured && <div className={styles.catalogBlock}>
            <strong>1. Thiết lập kết nối</strong>
            <p>GEME sẽ yêu cầu OpenAI cấp thông tin SFTP cho nguồn này. Việc cấp mới có thể thay thế mật khẩu SFTP đang dùng.</p>
            <label><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)}/> Tôi xác nhận thiết lập kết nối cho nguồn này</label>
            <button className={styles.primaryButton} type="button" disabled={!confirmed || busy} onClick={() => void action("setup", { confirm: true })}>Thiết lập SFTP</button>
          </div>}
          {!status.enabled && status.configured && <div className={styles.catalogBlock}>
            <strong>2. Xác nhận và bật</strong>
            <p>Máy chủ {status.host || "chưa xác định"}</p>
            {status.fingerprint ? <>
              <p>Dấu vân tay máy chủ</p><code style={{ overflowWrap: "anywhere" }}>{status.fingerprint}</code>
              <p>Đối chiếu dấu vân tay với OpenAI trước khi tin cậy nếu có thông tin xác minh. GEME sẽ chặn kết nối nếu dấu này thay đổi.</p>
              <label><input type="checkbox" checked={trusted} onChange={(e) => setTrusted(e.target.checked)}/> Tôi tin cậy dấu vân tay máy chủ này</label>
              <p>Chọn cách xử lý khi bỏ chọn sản phẩm.</p>
              <label><input type="radio" name="sync-mode" checked={mode === "availability"} onChange={() => { setMode("availability"); setConfirmed(false); }}/> Đánh dấu không khả dụng (khuyên dùng)</label>
              {mode === "availability" && <p>GEME gửi sản phẩm đã chọn. Mã từng gửi nhưng đã bỏ chọn được đánh dấu hết hàng và không chạy quảng cáo sau khi OpenAI xử lý. Bản ghi vẫn có thể còn trên OpenAI. Nguồn phải dành riêng cho GEME.</p>}
              <label><input type="radio" name="sync-mode" checked={mode === "replacement"} onChange={() => { setMode("replacement"); setConfirmed(false); }}/> Thay toàn bộ danh mục</label>
              {mode === "replacement" && <p>Chỉ dùng khi OpenAI cho phép. Sản phẩm bị bỏ chọn có thể bị xóa khỏi nguồn trong vòng một ngày.</p>}
              <label><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)}/> Tôi xác nhận nguồn dành riêng cho GEME và đồng ý cách xử lý đã chọn</label>
              <button className={styles.primaryButton} type="button" disabled={!trusted || !confirmed || busy} onClick={() => void action("enable", { fingerprint: status.fingerprint, confirm: true, mode })}>Bật tự đồng bộ</button>
              <button className={styles.secondaryButton} type="button" disabled={busy} onClick={() => void action("recheck")}>Kiểm tra lại dấu vân tay</button>
            </> : <button className={styles.secondaryButton} type="button" disabled={busy} onClick={() => void action("recheck")}>Kiểm tra lại kết nối</button>}
          </div>}
          <p>Gửi thành công qua SFTP có thể vẫn cần thời gian để OpenAI xử lý. Xem Lịch sử cập nhật của nguồn để kiểm tra kết quả.</p>
        </>}
        <footer className={styles.catalogPages}><button type="button" disabled={busy} onClick={onClose}>Đóng</button></footer>
      </div>
    </section>
  </div>;
}
