"use client";

import { useCallback, useEffect, useState } from "react";
import styles from "./product-reviews-workspace.module.css";

type ReviewRow = {
  id: string; rating: number; title: string | null; content: string | null; status: string; createdAt: string; orderItemId: string | null;
  product: { id: string; name: string; sku: string };
  customer: { id: string; name: string; email: string | null } | null;
  orderItem: { productName: string; productSku: string; order: { code: string; placedAt: string } } | null;
};
type Props = { request: (path: string, method?: string, body?: unknown) => Promise<unknown>; canManage: boolean; onNotify: (message: string) => void };

export default function ProductReviewsWorkspace({ request, canManage, onNotify }: Props) {
  const [status, setStatus] = useState("PENDING");
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const params = new URLSearchParams({ status, ...(search.trim() ? { search: search.trim() } : {}) });
      const response = await request(`admin/product-reviews?${params.toString()}`);
      setRows(Array.isArray(response) ? response as ReviewRow[] : []);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Không tải được đánh giá."); }
    finally { setLoading(false); }
  }, [request, status, search]);

  useEffect(() => { void load(); }, [load]);

  const moderate = async (row: ReviewRow, nextStatus: "APPROVED" | "REJECTED") => {
    setBusyId(row.id); setError("");
    try {
      await request(`admin/product-reviews/${encodeURIComponent(row.id)}`, "PATCH", { status: nextStatus });
      onNotify(nextStatus === "APPROVED" ? "Đã duyệt đánh giá; đánh giá sẽ hiển thị trên trang sản phẩm." : "Đã từ chối đánh giá.");
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Không cập nhật được trạng thái đánh giá."); }
    finally { setBusyId(""); }
  };

  return <section className={styles.workspace}>
    <header className={styles.header}><div><span className={styles.eyebrow}>NỘI DUNG DO KHÁCH GỬI</span><h2>Đánh giá sản phẩm</h2><p>Đánh giá được nối với đơn hàng đã giao và thanh toán đủ. Chỉ đánh giá được duyệt mới xuất hiện công khai.</p></div><button type="button" onClick={() => void load()} disabled={loading}>Làm mới</button></header>
    <div className={styles.toolbar}><label>Trạng thái<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="PENDING">Chờ duyệt</option><option value="APPROVED">Đã duyệt</option><option value="REJECTED">Đã từ chối</option></select></label><label className={styles.search}>Tìm kiếm<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Sản phẩm, SKU, khách hàng…" /></label><span>{rows.length} đánh giá</span></div>
    {error && <p className={styles.error} role="alert">{error}</p>}
    {loading ? <p className={styles.empty}>Đang tải đánh giá…</p> : rows.length ? <div className={styles.list}>{rows.map((row) => <article className={styles.card} key={row.id}>
      <div className={styles.product}><strong>{row.product.name}</strong><small>SKU {row.orderItem?.productSku || row.product.sku} · Đơn {row.orderItem?.order.code || "Đánh giá cũ"}</small></div>
      <div className={styles.rating} aria-label={`${row.rating} trên 5 sao`}>{"★".repeat(row.rating)}{"☆".repeat(5 - row.rating)}</div>
      <div className={styles.customer}><strong>{row.customer?.name || "Khách hàng đã ẩn danh"}</strong><small>{row.orderItemId ? "Đã mua hàng · khớp dòng sản phẩm trong đơn" : "Đánh giá cũ · chưa gắn giao dịch"}{row.customer?.email ? ` · ${row.customer.email}` : ""}</small></div>
      {row.title && <h3>{row.title}</h3>}<p className={styles.content}>{row.content}</p><small className={styles.date}>Gửi lúc {new Date(row.createdAt).toLocaleString("vi-VN")}</small>
      {status === "PENDING" && canManage && <div className={styles.actions}><button type="button" onClick={() => void moderate(row, "REJECTED")} disabled={busyId === row.id}>Từ chối</button><button type="button" className={styles.approve} onClick={() => void moderate(row, "APPROVED")} disabled={busyId === row.id}>{busyId === row.id ? "Đang lưu…" : "Duyệt đánh giá"}</button></div>}
    </article>)}</div> : <p className={styles.empty}>Không có đánh giá trong trạng thái này.</p>}
    {!canManage && <p className={styles.hint}>Tài khoản hiện có quyền xem. Muốn duyệt hoặc từ chối cần được cấp quyền quản lý đánh giá.</p>}
  </section>;
}
