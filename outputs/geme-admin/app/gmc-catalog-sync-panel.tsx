"use client";
import { useEffect, useRef, useState } from "react";
import styles from "./catalog-audit-panel.module.css";

type Request = (path: string, method?: string, body?: unknown) => Promise<any>;
type Plan = { missingDetails?: Array<{ id: string; title: string; reasons: string[]; ready: boolean }>; eligible: number; blocked: number; missing: number; inserts: number; insertSourceConfigured: boolean; writesEnabled: boolean; samples: Array<{ id: string; action: "insert" | "update"; price: number; inStock: boolean; fingerprint: string }> };
export default function GmcCatalogSyncPanel({ request }: { request: Request }) {
  const requestRef = useRef(request);
  requestRef.current = request;
  const [visibility, setVisibility] = useState<{ enabled: boolean; configured: boolean; scope?: string[]; last?: { action: string; createdAt: string; after?: { changed?: number; failed?: number; message?: string } } | null; failures?: Array<{ id: string; message: string }> } | null>(null);
  const [visibilityError, setVisibilityError] = useState("");
  useEffect(() => {
    let active = true;
    requestRef.current("admin/marketing/catalog-audit/gmc/category-visibility")
      .then(value => { if (active) setVisibility(value); })
      .catch(() => { if (active) setVisibilityError("Chưa kiểm tra được đồng bộ hiển thị danh mục."); });
    return () => { active = false; };
  }, []);
  const [missingSearch, setMissingSearch] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function preview() {
    setBusy(true); setMessage(""); setConfirmed(false);
    try { setPlan(await request("admin/marketing/catalog-audit/gmc/sync-preview")); }
    catch (e) { setPlan(null); setMessage(e instanceof Error ? e.message : "Không kiểm tra được GMC."); }
    finally { setBusy(false); }
  }
  async function apply() {
    if (!plan || !confirmed || !plan.writesEnabled || !plan.samples.length) return;
    setBusy(true); setMessage("");
    try {
      const result = await request("admin/marketing/catalog-audit/gmc/sync", "POST", { confirmed: true, items: plan.samples.map(x => ({ id: x.id, fingerprint: x.fingerprint })) });
      const rows: Array<{ id: string; success: boolean; reason?: string }> = result.results || [];
      setPlan(null); setConfirmed(false);
      setMessage(`Google đã nhận ${rows.filter(x => x.success).length}/${rows.length} cập nhật. ${rows.filter(x => !x.success).map(x => x.id + ": " + (x.reason || "Chưa gửi")).join(" · ")}`);
    } catch (e) { setMessage(e instanceof Error ? e.message : "Không cập nhật được GMC."); }
    finally { setBusy(false); }
  }
  return <section className={styles.panel}>
    <div role="status">
      <strong>Hiển thị sản phẩm trên Google Shopping</strong>
      {visibility && <p>{!visibility.enabled ? "Chưa bật đồng bộ tự động trên máy chủ." : !visibility.configured ? "Thiếu cấu hình nguồn API hoặc Redis." : "Đang bật · kiểm tra mỗi 5 phút."}
        {visibility.last && <> · Lần kiểm tra {new Date(visibility.last.createdAt).toLocaleString("vi-VN")}{visibility.last.action === "RUN_FAILED" ? " · Kiểm tra thất bại." : ` · ${visibility.last.after?.changed || 0} mã cập nhật, ${visibility.last.after?.failed || 0} mã lỗi.`}</>}
      </p>}
      {visibilityError && <p>{visibilityError}</p>}
      {!!visibility?.scope?.length && <p>Phạm vi · {visibility.scope.includes("*") ? "Tất cả danh mục và sản phẩm" : visibility.scope.join(", ")}</p>}
      {visibility?.last?.action === "RUN_FAILED" && <p role="alert">{visibility.last.after?.message || "Lần kiểm tra gần nhất thất bại."}</p>}
      {!!visibility?.failures?.length && <details><summary>Mã cần kiểm tra lại</summary>
        {visibility.failures.map(row => <p key={row.id}>{row.id} · {row.message}</p>)}</details>}
      <p>Sản phẩm hoặc danh mục ẩn trên GEME được loại khỏi Shopping và trang sản phẩm miễn phí đối với nguồn API đã xác minh. Nguồn Google tự thu thập cần quản lý trong Merchant Center.</p>
    </div>
    <div className={styles.heading}><div><strong>Đồng bộ sản phẩm với GMC</strong><p>Kiểm tra trước khi gửi sản phẩm mới hoặc cập nhật giá và tồn vào nguồn API của Google.</p></div>
      <button type="button" disabled={busy} onClick={() => void preview()}>{busy ? "Đang xử lý…" : "Kiểm tra đồng bộ"}</button></div>
    {message && <p role="status">{message}</p>}
    {plan && <><p>{plan.eligible} mã có thể cập nhật · {plan.blocked} mã bị chặn do nguồn chưa xác minh · {plan.missing} mã chưa có trên GMC.</p>
      <p>{plan.inserts} mã đủ thông tin để thêm. {plan.insertSourceConfigured ? "Đã xác minh nguồn API dành cho sản phẩm mới." : "Chưa cấu hình nguồn API dành cho sản phẩm mới."} Nguồn tự thu thập hoặc nguồn tệp cần được sửa tại nguồn.</p>
      {!plan.writesEnabled && <p>Máy chủ đang khóa cập nhật GMC.</p>}
      {!!plan.missingDetails?.length && <details>
        <summary>Xem {plan.missingDetails.length} mã cần đối chiếu</summary>
        <input className={styles.search} aria-label="Tìm SKU hoặc tên sản phẩm cần đối chiếu" placeholder="Tìm mã hoặc tên sản phẩm…" value={missingSearch} onChange={event => setMissingSearch(event.target.value)}/>
        <div className={styles.diagnostics}><table><thead><tr><th>SKU</th><th>Sản phẩm</th><th>Thông tin cần xử lý</th></tr></thead><tbody>
          {plan.missingDetails.filter(item => (item.id + " " + item.title).toLocaleLowerCase("vi").includes(missingSearch.trim().toLocaleLowerCase("vi"))).map(item =>
            <tr key={item.id}><td>{item.id}</td><td>{item.title}</td><td>{item.ready ? "Đủ điều kiện gửi trong lượt đồng bộ tiếp theo." : item.reasons.map(reason => <p key={reason}>{reason}</p>)}</td></tr>)}
        </tbody></table></div>
      </details>}
      {!!plan.samples.length && <><details><summary>Xem tối đa 20 mã sẽ gửi</summary>{plan.samples.map(x => <p key={x.id}>{x.id} · {x.action === "insert" ? "Thêm" : "Cập nhật"} · {x.price.toLocaleString("vi-VN")} ₫ · {x.inStock ? "Còn hàng" : "Hết hàng"}</p>)}</details>
        <label><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} /> Tôi xác nhận gửi các mã trên đến GMC.</label>
        <button type="button" disabled={busy || !confirmed || !plan.writesEnabled} onClick={() => void apply()}>Gửi các mã trên</button></>}
    </>}
  </section>;
}
