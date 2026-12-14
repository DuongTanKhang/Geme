"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import styles from "./returns-workspace.module.css";
import { getVietQrImageUrl, type BankQrSettings } from "./bank-qr";
import { adminPath } from "../lib/api";

type Row = Record<string, any>;
type Props = { request: (path: string, method?: string, body?: unknown, headers?: Record<string, string>) => Promise<any>; permissions: string[]; onNotify: (message: string) => void };
type Evidence = { id: string; filename: string; mimeType: string; size: number };
const labels: Record<string, string> = { REQUESTED: "Chờ Admin duyệt", APPROVED: "Đã duyệt", REJECTED: "Không duyệt", RECEIVED: "Đã nhận hàng trả", CLOSED: "Hoàn tất", RETURN: "Hoàn trả", EXCHANGE: "Đổi sản phẩm", NONE: "Không phát sinh", PENDING: "Chờ xác nhận", PAID: "Đã nhận đủ", READY: "Sẵn sàng xác nhận", WAITING_PAYMENT: "Chờ thanh toán chênh lệch", RESERVED: "Đang giữ sản phẩm", COMPLETED: "Đã đổi", CANCELLED: "Đã hủy", EXPIRED: "Hết hạn" };
const money = (value: unknown) => `${new Intl.NumberFormat("vi-VN").format(Number(value) || 0)} ₫`;
const date = (value: unknown) => { const parsed = new Date(String(value || "")); return Number.isNaN(parsed.getTime()) ? "—" : parsed.toLocaleString("vi-VN"); };
const key = () => `return-${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
const fileToDataUrl = (file: File) => new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onerror = () => reject(new Error(`Không đọc được tệp ${file.name}.`)); reader.onload = () => resolve(String(reader.result || "")); reader.readAsDataURL(file); });

export default function ReturnsWorkspace({ request, permissions, onNotify }: Props) {
  const [cases, setCases] = useState<Row[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [orderSearch, setOrderSearch] = useState("");
  const [orders, setOrders] = useState<Row[]>([]);
  const [selectedOrder, setSelectedOrder] = useState<Row | null>(null);
  const [requestType, setRequestType] = useState("RETURN");
  const [reason, setReason] = useState("");
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [attachments, setAttachments] = useState<Evidence[]>([]);
  const [uploading, setUploading] = useState(false);
  const [restock, setRestock] = useState<Record<string, boolean>>({});
  const [conditionNotes, setConditionNotes] = useState<Record<string, string>>({});
  const [productSearch, setProductSearch] = useState<Record<string, string>>({});
  const [exchangeProducts, setExchangeProducts] = useState<Record<string, Row[]>>({});
  const [qr, setQr] = useState<Record<string, { image: string; code: string; amount: number; expiresAt?: string }>>({});
  const canCreate = permissions.includes("returns.create") || permissions.includes("returns.manage");
  const canManage = permissions.includes("returns.manage");

  const refresh = useCallback(async () => {
    setLoading(true); setError("");
    try { const result = await request("returns?limit=200"); setCases(Array.isArray(result) ? result : []); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Không tải được danh sách đổi trả."); }
    finally { setLoading(false); }
  }, [request]);
  useEffect(() => { void refresh(); }, [refresh]);

  const visibleCases = useMemo(() => cases.filter((item) => {
    if (statusFilter !== "ALL" && item.status !== statusFilter) return false;
    if (typeFilter !== "ALL" && item.requestType !== typeFilter) return false;
    const q = search.trim().toLocaleLowerCase("vi");
    if (!q) return true;
    return [item.code, item.order?.code, item.order?.customerName, item.order?.customerPhone, item.order?.customerEmail, ...((item.items || []).flatMap((line: Row) => [line.productName, line.productSku]))].some((value) => String(value || "").toLocaleLowerCase("vi").includes(q));
  }), [cases, search, statusFilter, typeFilter]);

  const findOrders = async (event?: React.FormEvent) => {
    event?.preventDefault(); setError("");
    if (orderSearch.trim().length < 2) { setError("Nhập tên, số điện thoại, email/tài khoản hoặc mã đơn (ít nhất 2 ký tự)."); return; }
    setBusy(true);
    try { const result = await request(`operations/return-eligible-orders?limit=100&q=${encodeURIComponent(orderSearch.trim())}`); setOrders(Array.isArray(result) ? result : []); setSelectedOrder(null); setQuantities({}); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Không tìm thấy đơn đủ điều kiện."); }
    finally { setBusy(false); }
  };

  const uploadEvidence = async (files: FileList | null) => {
    if (!files?.length) return;
    const selected = Array.from(files);
    if (attachments.length + selected.length > 6) { setError("Mỗi yêu cầu đính kèm tối đa 6 tệp."); return; }
    if (selected.some((file) => file.size > 8 * 1024 * 1024 || (!file.type.startsWith("image/") && !["video/mp4", "video/webm"].includes(file.type)))) { setError("Chỉ nhận ảnh hoặc video MP4/WebM, tối đa 8 MB mỗi tệp."); return; }
    setUploading(true); setError("");
    try {
      const saved: Evidence[] = [];
      for (const file of selected) {
        const base64 = await fileToDataUrl(file);
        const asset = await request("returns/evidence", "POST", { filename: file.name, mimeType: file.type, base64, isPrivate: true });
        saved.push({ id: String(asset.id), filename: String(asset.filename || file.name), mimeType: String(asset.mimeType || file.type), size: Number(asset.size || file.size) });
      }
      setAttachments((current) => [...current, ...saved]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Không tải được ảnh/video minh chứng."); }
    finally { setUploading(false); }
  };

  const createRequest = async (event: React.FormEvent) => {
    event.preventDefault(); if (!selectedOrder) return;
    const items = selectedOrder.items.flatMap((item: Row) => { const quantity = Number(quantities[item.id] || 0); return quantity > 0 ? [{ orderItemId: item.id, quantity }] : []; });
    if (!items.length || reason.trim().length < 5) { setError("Chọn ít nhất một sản phẩm và nhập lý do từ 5 ký tự."); return; }
    setBusy(true); setError("");
    try {
      await request(`orders/${selectedOrder.id}/returns`, "POST", { requestType, reason: reason.trim(), items, attachments: attachments.map((asset) => asset.id), idempotencyKey: key() });
      setCreateOpen(false); setSelectedOrder(null); setOrders([]); setOrderSearch(""); setReason(""); setQuantities({}); setAttachments([]);
      await refresh(); onNotify("Đã tạo yêu cầu đổi trả.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Không tạo được yêu cầu."); }
    finally { setBusy(false); }
  };

  const run = async (action: () => Promise<unknown>, message: string) => {
    setBusy(true); setError("");
    try { await action(); await refresh(); onNotify(message); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Không hoàn tất được thao tác."); }
    finally { setBusy(false); }
  };
  const decide = (item: Row, status: string) => {
    const note = status === "REJECTED" ? window.prompt("Lý do không duyệt (tối thiểu 5 ký tự):")?.trim() : (window.prompt("Ghi chú duyệt (có thể bỏ trống):") || "").trim();
    if (status === "REJECTED" && (!note || note.length < 5)) return;
    void run(() => request(`returns/${item.id}/status`, "PATCH", { status, note }), status === "APPROVED" ? "Đã duyệt yêu cầu." : "Đã từ chối yêu cầu.");
  };
  const receiveReturn = (item: Row) => {
    const rows = (item.items || []).map((line: Row) => ({ id: line.id, restock: Boolean(restock[line.id] ?? true), conditionNote: conditionNotes[line.id] || "Đã kiểm tra hàng trả" }));
    void run(() => request(`returns/${item.id}/status`, "PATCH", { status: "RECEIVED", items: rows }), "Đã xác nhận nhận hàng và cập nhật kho.");
  };
  const refund = (item: Row) => {
    const amountText = window.prompt("Số tiền hoàn thực tế (₫):"); if (!amountText) return;
    const amount = Number(amountText.replace(/[^0-9]/g, "")); if (!Number.isSafeInteger(amount) || amount <= 0) { setError("Số tiền hoàn không hợp lệ."); return; }
    const externalReference = window.prompt("Mã giao dịch hoàn tiền thực tế:")?.trim(); if (!externalReference) return;
    const note = window.prompt("Ghi chú hoàn tiền:")?.trim() || "Hoàn tiền theo yêu cầu đã duyệt";
    void run(() => request(`returns/${item.id}/refunds`, "POST", { amount, externalReference, note, idempotencyKey: key() }), "Đã ghi nhận khoản hoàn tiền thực tế.");
  };
  const closeReturn = (item: Row) => {
    const note = window.prompt("Ghi chú đóng phiếu (tối thiểu 5 ký tự):")?.trim(); if (!note || note.length < 5) return;
    void run(() => request(`returns/${item.id}/status`, "PATCH", { status: "CLOSED", note }), "Đã đóng yêu cầu trả hàng.");
  };
  const findReplacement = async (item: Row) => {
    setError("");
    try { const result = await request(`returns/exchange-products?search=${encodeURIComponent(productSearch[item.id] || "")}`); setExchangeProducts((current) => ({ ...current, [item.id]: Array.isArray(result) ? result : [] })); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Không tải được sản phẩm còn hàng."); }
  };
  const chooseReplacement = (item: Row, product: Row) => {
    setBusy(true); setError("");
    void (async () => {
      try {
        const result = await request(`returns/${item.id}/exchange`, "PATCH", { productId: product.productId, variantId: product.variantId, sphereItemId: product.sphereItemId });
        await refresh(); onNotify("Đã giữ sản phẩm thay thế trong kho.");
        if (Number(result.differenceAmount) > 0) await loadQr(item.id, result).catch((cause) => setError(cause instanceof Error ? cause.message : "Không tạo được QR thanh toán."));
      } catch (cause) { setError(cause instanceof Error ? cause.message : "Không giữ được sản phẩm thay thế."); }
      finally { setBusy(false); }
    })();
  };
  const loadQr = async (id: string, known?: Row) => {
    const payload = known ? { exchange: known, bankQr: (await request(`returns/${id}/exchange-qr`)).bankQr } : await request(`returns/${id}/exchange-qr`);
    const exchange = payload.exchange;
    if (Number(exchange.differenceAmount) <= 0) return;
    const image = payload.bankQr ? getVietQrImageUrl(payload.bankQr as BankQrSettings, Number(exchange.differenceAmount), exchange.code) : null;
    if (!image) throw new Error("Chưa cấu hình tài khoản QR SePay; chưa thể yêu cầu thanh toán chênh lệch.");
    setQr((current) => ({ ...current, [id]: { image, code: exchange.code, amount: Number(exchange.differenceAmount), expiresAt: exchange.qrExpiresAt } }));
  };
  const cancelExchange = (item: Row) => {
    const reason = window.prompt("Lý do hủy giữ sản phẩm thay thế:")?.trim(); if (!reason || reason.length < 5) return;
    void run(() => request(`returns/${item.id}/exchange/cancel`, "POST", { reason }), "Đã hủy giữ hàng và trả tồn kho.");
  };
  const completeExchange = (item: Row) => {
    const rows = (item.items || []).map((line: Row) => ({ id: line.id, restock: Boolean(restock[line.id] ?? true), conditionNote: conditionNotes[line.id] || "Đã kiểm tra hàng trả" }));
    void run(() => request(`returns/${item.id}/exchange/complete`, "POST", { items: rows }), "Đã hoàn tất đổi hàng và cập nhật tồn kho.");
  };

  return <div className={styles.workspace}>
    <header className={styles.header}><div><span className={styles.eyebrow}>CHĂM SÓC KHÁCH HÀNG</span><h1>Đổi trả hàng</h1><p>Tra đơn trong 24 giờ sau khi giao thành công, duyệt yêu cầu và theo dõi tiền cùng hàng hóa về kho.</p></div>{canCreate && <button className="button button-primary" onClick={() => { setError(""); setCreateOpen(true); }}>＋ Tạo yêu cầu</button>}</header>
    <section className={styles.toolbar}><input aria-label="Tìm yêu cầu" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm mã yêu cầu, đơn, khách, SKU…"/><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="ALL">Tất cả trạng thái</option>{["REQUESTED", "APPROVED", "REJECTED", "RECEIVED", "CLOSED"].map((value) => <option key={value} value={value}>{labels[value]}</option>)}</select><select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}><option value="ALL">Hoàn trả và đổi hàng</option><option value="RETURN">Hoàn trả</option><option value="EXCHANGE">Đổi sản phẩm</option></select><button className="button button-quiet" onClick={() => void refresh()} disabled={loading}>Tải lại</button></section>
    {error && <div className={styles.error} role="alert">{error}</div>}
    {loading ? <div className={styles.empty}>Đang tải yêu cầu…</div> : visibleCases.length ? <div className={styles.list}>{visibleCases.map((item) => {
      const exchange = item.exchange;
      const canDecide = canManage && item.status === "REQUESTED";
      const attachmentList: Evidence[] = Array.isArray(item.attachments) ? item.attachments : [];
      return <article className={styles.caseCard} key={item.id}>
        <div className={styles.caseHeader}><div><span className={styles.code}>{item.code}</span><span className={`${styles.badge} ${item.status === "REQUESTED" ? styles.pending : item.status === "REJECTED" ? styles.rejected : item.status === "CLOSED" ? styles.done : ""}`}>{labels[item.status] || item.status}</span><span className={styles.typeBadge}>{labels[item.requestType] || "Hoàn trả"}</span></div><time>{date(item.createdAt)}</time></div>
        <div className={styles.customer}><strong>{item.order?.customerName || item.order?.customer?.name || "Khách"}</strong><span>{item.order?.customerPhone || item.order?.customer?.phone || "Chưa có số điện thoại"}</span><span>{item.order?.customerEmail || item.order?.customer?.email || ""}</span><span>Đơn <b>{item.order?.code}</b> · Giao thành công {date(item.order?.deliveredAt)}</span></div>
        <p className={styles.reason}><b>Lý do nhân viên ghi:</b> {item.reason}</p>
        <div className={styles.lines}>{(item.items || []).map((line: Row) => <div className={styles.line} key={line.id}><div><strong>{line.productName}</strong><small>SKU {line.productSku} · SL {line.quantity}{line.quantityKg ? ` · ${Number(line.quantityKg).toFixed(3)} kg` : ""}</small></div><span>Giá mua: {money(line.orderItem?.unitPrice)} / món<br/><small>Thành tiền dòng gốc: {money(line.orderItem?.lineTotal)}</small></span>{item.status === "APPROVED" && (item.requestType === "RETURN" ? <label className={styles.stockCheck}><input type="checkbox" checked={Boolean(restock[line.id] ?? true)} onChange={(event) => setRestock((current) => ({ ...current, [line.id]: event.target.checked }))}/>Đủ điều kiện nhập kho</label> : exchange?.status !== "COMPLETED" && <label className={styles.stockCheck}><input type="checkbox" checked={Boolean(restock[line.id] ?? true)} onChange={(event) => setRestock((current) => ({ ...current, [line.id]: event.target.checked }))}/>Đủ điều kiện nhập kho</label>)}</div>)}</div>
        {!!attachmentList.length && <div className={styles.attachments}><b>Ảnh/video minh chứng</b><div>{attachmentList.map((asset) => { const href = adminPath(`/api/admin/returns/${encodeURIComponent(item.id)}/evidence/${encodeURIComponent(asset.id)}`); return asset.mimeType.startsWith("video/") ? <a key={asset.id} href={href} target="_blank" rel="noreferrer">▶ {asset.filename}</a> : <a key={asset.id} href={href} target="_blank" rel="noreferrer"><img src={href} alt={asset.filename}/></a>; })}</div></div>}
        {item.decisionNote && <p className={styles.note}><b>Ghi chú Admin:</b> {item.decisionNote}</p>}
        {exchange && <section className={styles.exchangeBox}><div className={styles.caseHeader}><div><b>Sản phẩm đổi</b><span className={`${styles.badge} ${exchange.paymentStatus === "PAID" ? styles.done : styles.pending}`}>{labels[exchange.status] || exchange.status}</span></div><span>Thanh toán: {labels[exchange.paymentStatus] || exchange.paymentStatus}</span></div><p>{exchange.replacementName} · SKU {exchange.replacementSku} · Giá {money(exchange.replacementPrice)}</p><p>Giá trị hàng trả {money(exchange.returnValue)} · Chênh lệch khách cần trả <b>{money(exchange.differenceAmount)}</b></p>{exchange.paymentStatus === "PENDING" && <p>Chờ SePay xác nhận đủ tiền. Mã chuyển khoản: <b>GEME{String(exchange.code).replace(/[^a-z0-9]/gi, "")}</b>{exchange.qrExpiresAt ? ` · QR hết hạn ${date(exchange.qrExpiresAt)}` : ""}</p>}{exchange.paymentStatus === "PAID" && <p className={styles.paidNotice}>Đã nhận đủ tiền qua SePay {exchange.paidAt ? `· ${date(exchange.paidAt)}` : ""}. Có thể xác nhận hoàn tất.</p>}{qr[item.id] && exchange.paymentStatus === "PENDING" && <div className={styles.qr}><img src={qr[item.id].image} alt={`QR thanh toán chênh lệch ${money(qr[item.id].amount)}`}/><span>Quét QR trả đúng {money(qr[item.id].amount)}<small>Nội dung: GEME{String(qr[item.id].code).replace(/[^a-z0-9]/gi, "")}</small></span></div>}</section>}
        <div className={styles.actions}>
          {canDecide && <><button className="button button-primary" disabled={busy} onClick={() => decide(item, "APPROVED")}>Duyệt yêu cầu</button><button className="button button-quiet" disabled={busy} onClick={() => decide(item, "REJECTED")}>Không duyệt</button></>}
          {canManage && item.status === "APPROVED" && item.requestType === "EXCHANGE" && (!exchange || ["CANCELLED", "EXPIRED"].includes(exchange.status)) && <div className={styles.exchangeSelector}><div className={styles.searchRow}><input value={productSearch[item.id] || ""} onChange={(event) => setProductSearch((current) => ({ ...current, [item.id]: event.target.value }))} placeholder="Tìm SKU/tên món thay thế"/><button className="button button-quiet" onClick={() => void findReplacement(item)}>Tìm món</button></div>{(exchangeProducts[item.id] || []).map((product) => <button className={styles.productOption} key={`${product.productId}-${product.variantId || product.sphereItemId || "base"}`} disabled={busy} onClick={() => chooseReplacement(item, product)}><span><strong>{product.name}</strong><small>{product.sku} · Còn {product.stock}{product.weightKg ? ` · ${Number(product.weightKg).toFixed(3)} kg` : ""}</small></span><b>{money(product.price)}</b></button>)}</div>}
          {canManage && item.status === "APPROVED" && item.requestType === "EXCHANGE" && exchange && ["WAITING_PAYMENT", "READY", "RESERVED"].includes(exchange.status) && <>{exchange.differenceAmount > 0 && <button className="button button-quiet" disabled={busy} onClick={() => void loadQr(item.id)}>Hiện QR chênh lệch</button>}{exchange.status === "READY" && <button className="button button-primary" disabled={busy} onClick={() => completeExchange(item)}>Xác nhận đã giao món đổi</button>}<button className="button button-quiet" disabled={busy || exchange.paymentStatus === "PAID"} onClick={() => cancelExchange(item)}>Hủy giữ sản phẩm</button></>}
          {canManage && item.status === "APPROVED" && item.requestType === "RETURN" && <button className="button button-primary" disabled={busy} onClick={() => receiveReturn(item)}>Xác nhận đã nhận hàng trả</button>}
          {canManage && item.status === "RECEIVED" && item.requestType === "RETURN" && item.refundStatus !== "REFUNDED" && <button className="button button-quiet" disabled={busy || !permissions.includes("finance.manage")} onClick={() => refund(item)}>Ghi nhận hoàn tiền thực tế</button>}
          {canManage && item.status === "RECEIVED" && item.requestType === "RETURN" && item.refundStatus === "REFUNDED" && <button className="button button-quiet" disabled={busy} onClick={() => closeReturn(item)}>Đóng phiếu</button>}
        </div>
      </article>;
    })}</div> : <div className={styles.empty}>Chưa có yêu cầu đổi trả phù hợp.</div>}

    {createOpen && <div className={styles.backdrop} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy && !uploading) setCreateOpen(false); }}><section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="return-create-title"><header><div><span className={styles.eyebrow}>GEME ADMIN</span><h2 id="return-create-title">Tạo yêu cầu đổi trả</h2><p>Chỉ chọn đơn đã giao thành công trong vòng 24 giờ gần nhất.</p></div><button className="button button-quiet" type="button" onClick={() => setCreateOpen(false)}>Đóng</button></header>
      <form onSubmit={createRequest} className={styles.form}><div className={styles.searchRow}><input value={orderSearch} onChange={(event) => setOrderSearch(event.target.value)} placeholder="Tên, số điện thoại, email/tài khoản hoặc mã đơn"/><button className="button button-quiet" type="button" disabled={busy} onClick={() => void findOrders()}>Tìm đơn</button></div>
        {!!orders.length && <div className={styles.orderOptions}>{orders.map((order) => <button type="button" key={order.id} disabled={!order.returnEligible} className={`${styles.orderOption} ${selectedOrder?.id === order.id ? styles.selected : ""}`} onClick={() => { if (!order.returnEligible) return; setSelectedOrder(order); setQuantities({}); }}><span><b>{order.code}</b><small>{order.customerName} · {order.customerPhone || order.customerEmail || order.customer?.email || "Chưa có liên hệ"}</small><small>Giao thành công {date(order.deliveredAt)} · đơn mua {money(order.totalAmount)}</small>{!order.returnEligible && <small>{order.returnEligibilityReason || "Đơn không đủ điều kiện xử lý."}</small>}</span><span>{selectedOrder?.id === order.id ? "Đã chọn" : order.returnEligible ? "Chọn đơn" : "Không thể chọn"}</span></button>)}</div>}
        {selectedOrder && <><div className={styles.selectedCustomer}><b>{selectedOrder.customerName}</b><span>{selectedOrder.customerPhone || selectedOrder.customer?.phone || "Chưa có số điện thoại"} · {selectedOrder.customerEmail || selectedOrder.customer?.email || ""}</span><small>Đơn {selectedOrder.code} · Giao lúc {date(selectedOrder.deliveredAt)}</small></div><label>Loại yêu cầu<select value={requestType} onChange={(event) => { setRequestType(event.target.value); setQuantities({}); }}><option value="RETURN">Hoàn trả hàng</option><option value="EXCHANGE">Đổi sản phẩm</option></select>{requestType === "EXCHANGE" && <small>Mỗi phiếu đổi xử lý một món để so khớp giá và giữ tồn chính xác. Nếu đổi nhiều món, tạo từng phiếu riêng.</small>}</label><div className={styles.lines}>{selectedOrder.items.map((item: Row) => <label key={item.id} className={styles.line}><span><strong>{item.productName}</strong><small>SKU {item.productSku} · Đã mua {item.quantity}{item.quantityKg ? ` · ${Number(item.quantityKg).toFixed(3)} kg` : ""} · Giá mua {money(item.unitPrice)}</small><small>Còn được yêu cầu: {item.remainingQuantity}{item.remainingQuantityKg != null ? ` · ${Number(item.remainingQuantityKg).toFixed(3)} kg` : ""}</small></span><input aria-label={`Số lượng trả ${item.productName}`} type="number" min="0" max={requestType === "EXCHANGE" ? Math.min(1, item.remainingQuantity) : item.remainingQuantity} step="1" value={quantities[item.id] || 0} disabled={item.remainingQuantity < 1} onChange={(event) => { const quantity = Number(event.target.value) || 0; setQuantities((current) => requestType === "EXCHANGE" && quantity > 0 ? { [item.id]: quantity } : { ...current, [item.id]: quantity }); }}/></label>)}</div><label>Lý do nhân viên ghi<textarea required minLength={5} maxLength={2000} rows={4} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Mô tả lý do khách yêu cầu đổi/trả…"/></label><label>Ảnh/video minh chứng (không bắt buộc)<input type="file" accept="image/*,video/mp4,video/webm" multiple disabled={uploading || attachments.length >= 6} onChange={(event) => { void uploadEvidence(event.target.files); event.currentTarget.value = ""; }}/><small>Tối đa 6 ảnh/video, mỗi tệp không quá 8 MB. Tệp được lưu riêng tư.</small></label>{attachments.length > 0 && <div className={styles.fileList}>{attachments.map((asset) => <span key={asset.id}>✓ {asset.filename} · {(asset.size / 1024 / 1024).toFixed(1)} MB</span>)}</div>}</>}
        <footer><button className="button button-quiet" type="button" onClick={() => setCreateOpen(false)}>Hủy</button><button className="button button-primary" type="submit" disabled={busy || uploading || !selectedOrder}>{busy ? "Đang gửi…" : uploading ? "Đang tải tệp…" : "Gửi yêu cầu"}</button></footer>
      </form></section></div>}
  </div>;
}
