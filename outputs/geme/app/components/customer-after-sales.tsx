"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import styles from "./customer-after-sales.module.css";

type AfterSalesItem = { orderItemId: string; productName: string; productSku: string; quantity: number; quantityKg: number | null; returnableQuantity: number };
type DeliveredOrder = { orderId: string; code: string; deliveredAt: string; returnWindowOpen: boolean; items: AfterSalesItem[] };
type ReturnRequest = { id: string; code: string; orderCode: string; requestType: string; status: string; reason: string; decisionNote: string | null; createdAt: string; updatedAt: string; closedAt: string | null; items: Array<{ productName: string; productSku: string; quantity: number }> };
type WarrantyRequest = { id: string; code: string; orderItemId: string | null; status: string; productName: string; productSku: string; invoiceCode: string | null; customerReason: string | null; receivedAt: string; expectedCompletionAt: string | null; completedAt: string | null; customerConfirmedAt: string | null };
type ReviewEntry = { orderId: string; orderCode: string; deliveredAt: string; orderItemId: string; productId: string | null; productName: string; productSku: string; imageUrl: string | null; review: null | { id: string; status: string; rating: number; title: string | null; content: string | null } };

const statusLabels: Record<string, string> = { REQUESTED: "Chờ GEME xem xét", APPROVED: "Đã tiếp nhận", REJECTED: "Không được chấp nhận", IN_PROGRESS: "Đang xử lý", READY: "Đã hoàn tất, chờ khách nhận", CUSTOMER_CONFIRMED: "Khách đã xác nhận nhận hàng", RECEIVED: "Đã tiếp nhận", CANCELLED: "Đã đóng" };
const prettyDate = (value: string | null | undefined) => value ? new Date(value).toLocaleString("vi-VN") : "Chưa cập nhật";

async function readJson(response: Response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || "Không thực hiện được yêu cầu.");
  return data;
}

export default function CustomerAfterSalesWorkspace() {
  const [section, setSection] = useState<"returns" | "warranty" | "reviews">("returns");
  const [deliveredOrders, setDeliveredOrders] = useState<DeliveredOrder[]>([]);
  const [returns, setReturns] = useState<ReturnRequest[]>([]);
  const [warranties, setWarranties] = useState<WarrantyRequest[]>([]);
  const [reviews, setReviews] = useState<ReviewEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [returnOrderId, setReturnOrderId] = useState("");
  const [returnType, setReturnType] = useState("RETURN");
  const [returnReason, setReturnReason] = useState("");
  const [returnItems, setReturnItems] = useState<Record<string, number>>({});
  const [warrantyItemId, setWarrantyItemId] = useState("");
  const [warrantyReason, setWarrantyReason] = useState("");
  const [reviewDrafts, setReviewDrafts] = useState<Record<string, { rating: number; title: string; content: string }>>({});

  const refresh = async () => {
    setLoading(true);
    setError("");
    try {
      const [afterSales, reviewRows] = await Promise.all([
        fetch("/api/account/after-sales", { cache: "no-store" }).then(readJson),
        fetch("/api/account/reviews", { cache: "no-store" }).then(readJson),
      ]);
      setDeliveredOrders(Array.isArray(afterSales.deliveredOrders) ? afterSales.deliveredOrders : []);
      setReturns(Array.isArray(afterSales.returns) ? afterSales.returns : []);
      setWarranties(Array.isArray(afterSales.warranties) ? afterSales.warranties : []);
      setReviews(Array.isArray(reviewRows) ? reviewRows : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không tải được thông tin hậu mãi.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void refresh(); }, []);

  const returnOrders = useMemo(() => deliveredOrders.filter((order) => order.returnWindowOpen && order.items.some((item) => item.returnableQuantity > 0)), [deliveredOrders]);
  const warrantyOptions = useMemo(() => deliveredOrders.flatMap((order) => order.items.map((item) => ({ ...item, orderId: order.orderId, orderCode: order.code, deliveredAt: order.deliveredAt }))), [deliveredOrders]);
  const warrantyItem = warrantyOptions.find((item) => item.orderItemId === warrantyItemId);
  const activeWarrantyIds = new Set(warranties.filter((item) => ["RECEIVED", "IN_PROGRESS", "READY"].includes(item.status)).map((item) => item.orderItemId).filter(Boolean));

  const submitReturn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const selected = Object.entries(returnItems).filter(([, quantity]) => quantity > 0).map(([orderItemId, quantity]) => ({ orderItemId, quantity }));
    if (!returnOrderId || !selected.length) { setError("Hãy chọn đơn hàng và ít nhất một sản phẩm."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await fetch("/api/account/after-sales/returns", {
        method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({ orderId: returnOrderId, requestType: returnType, reason: returnReason, items: selected }),
      }).then(readJson);
      setNotice(`Đã gửi yêu cầu ${result.code}. GEME sẽ cập nhật trạng thái tại mục Theo dõi.`);
      setReturnReason(""); setReturnItems({});
      await refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Không gửi được yêu cầu đổi trả."); }
    finally { setBusy(false); }
  };

  const submitWarranty = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!warrantyItemId) { setError("Hãy chọn sản phẩm đã mua cần bảo hành."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await fetch("/api/account/after-sales/warranty", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderItemId: warrantyItemId, reason: warrantyReason }) }).then(readJson);
      setNotice(`Đã gửi yêu cầu bảo hành ${result.code}. GEME sẽ liên hệ hướng dẫn tiếp nhận sản phẩm.`);
      setWarrantyReason(""); setWarrantyItemId("");
      await refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Không gửi được yêu cầu bảo hành."); }
    finally { setBusy(false); }
  };

  const submitReview = async (event: FormEvent<HTMLFormElement>, item: ReviewEntry) => {
    event.preventDefault();
    const draft = reviewDrafts[item.orderItemId] || { rating: 5, title: "", content: "" };
    setBusy(true); setError(""); setNotice("");
    try {
      await fetch("/api/account/reviews", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderItemId: item.orderItemId, ...draft }) }).then(readJson);
      setNotice("Đã gửi đánh giá. Đánh giá sẽ xuất hiện trên sản phẩm sau khi GEME kiểm duyệt.");
      await refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Không gửi được đánh giá."); }
    finally { setBusy(false); }
  };

  return <section className={styles.workspace}>
    <header className={styles.heading}><div><span className={styles.eyebrow}>CHĂM SÓC KHÁCH HÀNG</span><h2>Đổi trả, bảo hành &amp; đánh giá</h2><p>Gửi yêu cầu theo đơn đã giao và theo dõi tiến trình ngay trong tài khoản GEME.</p></div><button type="button" className={styles.refresh} onClick={() => void refresh()} disabled={loading}>Làm mới</button></header>
    <nav className={styles.tabs} aria-label="Hậu mãi"><button type="button" aria-current={section === "returns" ? "page" : undefined} onClick={() => setSection("returns")}>Đổi trả</button><button type="button" aria-current={section === "warranty" ? "page" : undefined} onClick={() => setSection("warranty")}>Bảo hành</button><button type="button" aria-current={section === "reviews" ? "page" : undefined} onClick={() => setSection("reviews")}>Đánh giá đã mua</button></nav>
    {notice && <p className={styles.success} role="status">{notice}</p>}{error && <p className={styles.error} role="alert">{error}</p>}{loading && <p className={styles.empty}>Đang tải dữ liệu hậu mãi…</p>}

    {!loading && section === "returns" && <div className={styles.columns}>
      <form className={styles.form} onSubmit={(event) => void submitReturn(event)}>
        <div className={styles.panelHeading}><h3>Tạo yêu cầu đổi trả</h3><span>Gửi trong vòng 24 giờ sau khi đơn được xác nhận giao thành công.</span></div>
        <label>Đơn hàng<select required value={returnOrderId} onChange={(event) => { setReturnOrderId(event.target.value); setReturnItems({}); }}><option value="">Chọn đơn đủ thời hạn</option>{returnOrders.map((order) => <option value={order.orderId} key={order.orderId}>{order.code} · giao {prettyDate(order.deliveredAt)}</option>)}</select></label>
        <label>Hình thức<select value={returnType} onChange={(event) => { const next = event.target.value; setReturnType(next); if (next === "EXCHANGE") setReturnItems((previous) => { const first = Object.entries(previous).find(([, quantity]) => quantity > 0); return first ? { [first[0]]: 1 } : {}; }); }}><option value="RETURN">Yêu cầu trả hàng</option><option value="EXCHANGE">Yêu cầu đổi sản phẩm</option></select></label>
        {returnOrders.find((order) => order.orderId === returnOrderId)?.items.filter((item) => item.returnableQuantity > 0).map((item) => <label className={styles.itemChoice} key={item.orderItemId}><input type="checkbox" checked={Boolean(returnItems[item.orderItemId])} onChange={(event) => setReturnItems((previous) => event.target.checked ? returnType === "EXCHANGE" ? { [item.orderItemId]: 1 } : { ...previous, [item.orderItemId]: 1 } : { ...previous, [item.orderItemId]: 0 })} /><span><strong>{item.productName}</strong><small>SKU {item.productSku} · còn có thể yêu cầu {item.returnableQuantity} món</small></span>{returnType === "RETURN" && returnItems[item.orderItemId] ? <input aria-label={`Số lượng ${item.productName}`} type="number" min={1} max={item.returnableQuantity} value={returnItems[item.orderItemId]} onChange={(event) => setReturnItems((previous) => ({ ...previous, [item.orderItemId]: Math.max(1, Math.min(item.returnableQuantity, Number(event.target.value) || 1)) }))} /> : null}</label>)}
        <label>Lý do<textarea required minLength={5} maxLength={2000} rows={4} value={returnReason} onChange={(event) => setReturnReason(event.target.value)} placeholder="Mô tả vấn đề để GEME xem xét theo chính sách đổi trả." /></label>
        <p className={styles.hint}>Gửi yêu cầu chưa làm thay đổi tồn kho hay tạo hoàn tiền. Admin sẽ xem xét và hướng dẫn bước tiếp theo.</p>
        <button className={styles.primary} type="submit" disabled={busy || !returnOrderId}>{busy ? "ĐANG GỬI…" : "GỬI YÊU CẦU"}</button>
      </form>
      <div className={styles.panel}><div className={styles.panelHeading}><h3>Theo dõi đổi trả</h3><span>{returns.length} yêu cầu</span></div>{returns.length ? <div className={styles.requestList}>{returns.map((item) => <article className={styles.request} key={item.id}><div className={styles.requestTop}><strong>{item.code}</strong><span className={styles.badge}>{statusLabels[item.status] || item.status}</span></div><small>Đơn {item.orderCode} · {item.requestType === "EXCHANGE" ? "Đổi sản phẩm" : "Trả hàng"} · {prettyDate(item.createdAt)}</small><p>{item.items.map((row) => `${row.productName} × ${row.quantity}`).join("; ")}</p><p className={styles.reason}>{item.reason}</p>{item.decisionNote && <p className={styles.decision}>Phản hồi GEME: {item.decisionNote}</p>}</article>)}</div> : <p className={styles.empty}>Bạn chưa gửi yêu cầu đổi trả nào.</p>}</div>
    </div>}

    {!loading && section === "warranty" && <div className={styles.columns}>
      <form className={styles.form} onSubmit={(event) => void submitWarranty(event)}>
        <div className={styles.panelHeading}><h3>Gửi yêu cầu bảo hành</h3><span>Chọn món trong đơn đã giao. GEME sẽ xác nhận cách gửi/nhận sau khi tiếp nhận.</span></div>
        <label>Sản phẩm<select required value={warrantyItemId} onChange={(event) => setWarrantyItemId(event.target.value)}><option value="">Chọn sản phẩm đã mua</option>{warrantyOptions.map((item) => <option key={item.orderItemId} value={item.orderItemId} disabled={activeWarrantyIds.has(item.orderItemId)}>{item.productName} · {item.productSku} · đơn {item.orderCode}{activeWarrantyIds.has(item.orderItemId) ? " (đang có yêu cầu)" : ""}</option>)}</select></label>
        {warrantyItem && <p className={styles.hint}>Đơn {warrantyItem.orderCode} · giao {prettyDate(warrantyItem.deliveredAt)}</p>}
        <label>Mô tả tình trạng<textarea required minLength={5} maxLength={2000} rows={5} value={warrantyReason} onChange={(event) => setWarrantyReason(event.target.value)} placeholder="Mô tả tình trạng và thời điểm phát hiện." /></label>
        <p className={styles.hint}>Bảo hành không áp dụng giới hạn 24 giờ của yêu cầu đổi trả. Thời hạn và phạm vi được đối chiếu theo thông tin đã công bố cho sản phẩm và giao dịch.</p>
        <button className={styles.primary} type="submit" disabled={busy || !warrantyItemId}>{busy ? "ĐANG GỬI…" : "GỬI YÊU CẦU BẢO HÀNH"}</button>
      </form>
      <div className={styles.panel}><div className={styles.panelHeading}><h3>Theo dõi bảo hành</h3><span>{warranties.length} hồ sơ</span></div>{warranties.length ? <div className={styles.requestList}>{warranties.map((item) => <article className={styles.request} key={item.id}><div className={styles.requestTop}><strong>{item.code}</strong><span className={styles.badge}>{statusLabels[item.status] || item.status}</span></div><small>{item.productName} · SKU {item.productSku} · đơn {item.invoiceCode || "—"}</small><p>{item.customerReason}</p><small>Nhận: {prettyDate(item.receivedAt)} · Dự kiến hoàn tất: {prettyDate(item.expectedCompletionAt)}</small>{item.completedAt && <small>Hoàn tất: {prettyDate(item.completedAt)}</small>}{item.customerConfirmedAt && <small>Khách xác nhận nhận lại: {prettyDate(item.customerConfirmedAt)}</small>}</article>)}</div> : <p className={styles.empty}>Bạn chưa có yêu cầu bảo hành nào.</p>}</div>
    </div>}

    {!loading && section === "reviews" && <div className={styles.reviewList}>{reviews.length ? reviews.map((item) => {
      const draft = reviewDrafts[item.orderItemId] || { rating: item.review?.rating || 5, title: item.review?.title || "", content: item.review?.content || "" };
      const approved = item.review?.status === "APPROVED";
      return <article className={styles.reviewCard} key={item.orderItemId}>{item.imageUrl && <img src={item.imageUrl} alt="" />}
        <div className={styles.reviewMain}><div className={styles.reviewProduct}><div><strong>{item.productName}</strong><small>SKU {item.productSku} · đơn {item.orderCode} · đã giao {prettyDate(item.deliveredAt)}</small></div>{item.review && <span className={styles.badge}>{item.review.status === "APPROVED" ? "Đã duyệt" : item.review.status === "REJECTED" ? "Cần chỉnh sửa" : "Chờ duyệt"}</span>}</div>
          {approved ? <div className={styles.approvedReview}><strong>{"★".repeat(item.review!.rating)}{"☆".repeat(5 - item.review!.rating)} {item.review!.title}</strong><p>{item.review!.content}</p></div> : <form className={styles.reviewForm} onSubmit={(event) => void submitReview(event, item)}><label>Đánh giá<select value={draft.rating} onChange={(event) => setReviewDrafts((previous) => ({ ...previous, [item.orderItemId]: { ...draft, rating: Number(event.target.value) } }))}><option value={5}>5 sao · Rất hài lòng</option><option value={4}>4 sao · Hài lòng</option><option value={3}>3 sao · Bình thường</option><option value={2}>2 sao · Chưa hài lòng</option><option value={1}>1 sao · Không hài lòng</option></select></label><label>Tiêu đề<input maxLength={160} value={draft.title} onChange={(event) => setReviewDrafts((previous) => ({ ...previous, [item.orderItemId]: { ...draft, title: event.target.value } }))} placeholder="Tóm tắt cảm nhận (không bắt buộc)" /></label><label>Nội dung<textarea required minLength={10} maxLength={2000} rows={3} value={draft.content} onChange={(event) => setReviewDrafts((previous) => ({ ...previous, [item.orderItemId]: { ...draft, content: event.target.value } }))} placeholder="Chia sẻ trải nghiệm thực tế của bạn." /></label><button className={styles.primary} type="submit" disabled={busy}>{busy ? "ĐANG GỬI…" : item.review ? "GỬI LẠI ĐỂ DUYỆT" : "GỬI ĐÁNH GIÁ"}</button></form>}
        </div>
      </article>;
    }) : <p className={styles.empty}>Chưa có đơn đã giao và thanh toán đủ để đánh giá. Khi đủ điều kiện, sản phẩm sẽ xuất hiện tại đây.</p>}</div>}
  </section>;
}
