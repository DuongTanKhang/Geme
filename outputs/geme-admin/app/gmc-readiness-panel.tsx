"use client";
import { useEffect, useRef, useState } from "react";
import styles from "./catalog-audit-panel.module.css";

type Request = (path: string, method?: string, body?: unknown) => Promise<any>;
type Worker = { enabled: boolean; running: boolean; intervalMinutes: number; lastRun: { createdAt: string; after: Record<string, any> } | null };
type PriceCheck = { state: "idle" | "running" | "completed" | "failed"; id?: string; total?: number;
  progress?: { read: number; total: number | null }; error?: string; checkedAt?: string;
  results?: Array<{ sku: string; price: number | null; status: string }> };
type Issue = { sku: string; title: string; noStatus: boolean; disapproved: string[]; pending: string[]; issues: Array<{ code: string; description: string; attribute: string }> };
const issueNames: Record<string, string> = {
  attribute_violated_discovery_ads_policy: "Nội dung chưa phù hợp chính sách quảng cáo Khám phá",
  attribute_violating_content_quality_policy: "Nội dung cần cải thiện chất lượng",
  low_image_quality: "Ảnh có chất lượng thấp, nên thay ảnh rõ hơn",
};
const priceNames: Record<string, string> = { found: "Có giá POS", duplicate: "Trùng SKU trong POS", not_found: "Không tìm thấy trong POS", no_price: "POS chưa có giá hợp lệ" };
const base = "admin/marketing/catalog-audit/gmc/";

export default function GmcReadinessPanel({ request, canManage }: { request: Request; canManage: boolean }) {
  const requestRef = useRef(request);
  requestRef.current = request;
  const [worker, setWorker] = useState<Worker | null>(null);
  const [prices, setPrices] = useState<PriceCheck | null>(null);
  const [visiblePrices, setVisiblePrices] = useState(100);
  const [issues, setIssues] = useState<{ total: number; items: Issue[] } | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void requestRef.current(base + "worker").then(x => { if (active) setWorker(x); }).catch(() => {});
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!canManage) return;
    let active = true;
    void requestRef.current(base + "pos-price-check").then(x => { if (active) setPrices(x); })
      .catch(() => { /* Starting a lookup will surface connection errors. */ });
    return () => { active = false; };
  }, [canManage]);
  useEffect(() => {
    if (!canManage || prices?.state !== "running") return;
    let active = true;
    let pending = false;
    const timer = window.setInterval(async () => {
      if (pending) return;
      pending = true;
      try {
        const next = await requestRef.current(base + "pos-price-check");
        if (active) { setPrices(next); setError(""); }
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : "Chưa cập nhật được tiến độ tra giá.");
      } finally { pending = false; }
    }, 3000);
    return () => { active = false; window.clearInterval(timer); };
  }, [canManage, prices?.state, prices?.id]);
  async function load(kind: "issues" | "prices" | "worker") {
    setBusy(kind); setError("");
    try {
      if (kind === "issues") setIssues(await request(base + "issues"));
      if (kind === "prices") { setPrices(await request(base + "pos-price-check", "POST")); setVisiblePrices(100); }
      if (kind === "worker") setWorker(await request(base + "worker"));
    } catch (e) { setError(e instanceof Error ? e.message : "Không kiểm tra được dữ liệu."); }
    finally { setBusy(""); }
  }
  return <section className={styles.panel}>
    <div className={styles.heading}><div><strong>Trạng thái đồng bộ GMC</strong>
      <p>{worker ? worker.enabled ? `Tự đồng bộ mỗi ${worker.intervalMinutes} phút${worker.running ? " · Đang chạy" : ""}.` : "Tự đồng bộ đang tắt trên máy chủ." : "Đang kiểm tra trạng thái máy chủ."}</p></div>
      <button type="button" disabled={!!busy} onClick={() => void load("worker")}>Kiểm tra trạng thái</button></div>
    <p>Mô tả thiếu được tạo từ tên, danh mục, loại đá và chất liệu đã lưu. Giá lấy theo giá bán trên GEME.</p>
    {worker?.lastRun && <p>Lượt gần nhất: {new Date(worker.lastRun.createdAt).toLocaleString("vi-VN")} · Đã gửi {worker.lastRun.after?.accepted || 0} · Lỗi {worker.lastRun.after?.failed || 0}
      {worker.lastRun.after?.error ? ` · ${worker.lastRun.after.error}` : ""}</p>}
    <div className={styles.heading}><div><strong>Vấn đề Google ghi nhận</strong><p>Xem sản phẩm bị từ chối, đang chờ hoặc có cảnh báo.</p></div>
      <button type="button" disabled={!!busy} onClick={() => void load("issues")}>{busy === "issues" ? "Đang tải…" : "Xem vấn đề"}</button></div>
    {issues && <details><summary>{issues.total} sản phẩm cần theo dõi · Hiển thị tối đa 100</summary>
      {issues.items.map(x => <p key={x.sku}><b>{x.title} · {x.sku}</b><br/>
        {x.noStatus ? "Google chưa cung cấp trạng thái theo kênh. Chưa thể kết luận đang xét duyệt." : ""}
        {x.disapproved.length ? ` Kênh bị từ chối: ${x.disapproved.join(", ")}.` : ""}
        {x.pending.length ? ` Đang chờ: ${x.pending.join(", ")}.` : ""}
        {x.issues.map(i => <span key={i.code + i.attribute}> · {issueNames[i.code] || i.description || i.code}</span>)}</p>)}
    </details>}
    {canManage && <><div className={styles.heading}><div><strong>Tra giá còn thiếu từ POS365</strong><p>Đọc danh mục POS theo từng trang, dùng chung bộ nhớ đệm 30 phút. Chỉ đề xuất giá theo SKU duy nhất.</p></div>
      <button type="button" disabled={!!busy || prices?.state === "running"} onClick={() => void load("prices")}>{busy === "prices" || prices?.state === "running" ? "Đang tra…" : "Tra giá POS365"}</button></div>
      {prices?.state === "running" && <p role="status">Đang tra nền · Đã đọc {(prices.progress?.read || 0).toLocaleString("vi-VN")} dòng POS
        {prices.progress?.total != null ? ` / ${prices.progress.total.toLocaleString("vi-VN")}` : ""}. Có thể rời trang và quay lại.</p>}
      {prices?.state === "failed" && <p role="alert" className={styles.error}>{prices.error || "Tra giá bị gián đoạn."}</p>}
      {prices?.state === "completed" && <details><summary>{prices.total?.toLocaleString("vi-VN")} mã thiếu giá · Xem kết quả tra cứu</summary>
        {prices.results?.slice(0, visiblePrices).map(x => <p key={x.sku}>{x.sku} · {priceNames[x.status] || x.status}{x.price ? ` · ${x.price.toLocaleString("vi-VN")} ₫` : ""}</p>)}
        {(prices.results?.length || 0) > visiblePrices && <button type="button" onClick={() => setVisiblePrices(n => n + 100)}>Xem thêm</button>}
      </details>}</>}
    {error && <p role="alert" className={styles.error}>{error}</p>}
  </section>;
}
