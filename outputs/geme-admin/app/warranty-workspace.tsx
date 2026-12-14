"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import styles from "./warranty-workspace.module.css";

type Row = Record<string, any>;
type Request = (path: string, method?: string, body?: unknown) => Promise<any>;
type Props = { request: Request; canManage: boolean; onNotify: (message: string) => void };
type FormState = {
  customerId: string; customerName: string; customerPhone: string; customerEmail: string;
  productId: string; productName: string; productSku: string; categoryName: string;
  orderId: string; orderItemId: string; invoiceCode: string;
  serviceCategoryId: string; serviceCategoryName: string; serviceFee: string; note: string;
  receivedAt: string; expectedCompletionAt: string; completedAt: string; customerConfirmedAt: string; status: string;
};
const emptyForm = (): FormState => ({ customerId: "", customerName: "", customerPhone: "", customerEmail: "", productId: "", productName: "", productSku: "", categoryName: "", orderId: "", orderItemId: "", invoiceCode: "", serviceCategoryId: "", serviceCategoryName: "", serviceFee: "0", note: "", receivedAt: toLocalDateTime(new Date()), expectedCompletionAt: "", completedAt: "", customerConfirmedAt: "", status: "RECEIVED" });
function toLocalDateTime(value?: string | Date | null) {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}
function toIso(value: string) { return value ? new Date(value).toISOString() : null; }
function dateLabel(value?: string | null) { return value ? new Date(value).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" }) : "Chưa ghi nhận"; }
function money(value: unknown) { return `${new Intl.NumberFormat("vi-VN").format(Number(value) || 0)} ₫`; }
const statusText: Record<string, string> = { RECEIVED: "Đã tiếp nhận", IN_PROGRESS: "Đang xử lý", READY: "Đã hoàn tất", CUSTOMER_CONFIRMED: "Khách đã nhận", CANCELLED: "Đã hủy" };
const statusClass: Record<string, string> = { RECEIVED: "received", IN_PROGRESS: "progress", READY: "ready", CUSTOMER_CONFIRMED: "confirmed", CANCELLED: "cancelled" };

function formFromCase(row: Row): FormState {
  return {
    customerId: row.customerId || "", customerName: row.customerName || "", customerPhone: row.customerPhone || "", customerEmail: row.customerEmail || "",
    productId: row.productId || "", productName: row.productName || "", productSku: row.productSku || "", categoryName: row.categoryName || "",
    orderId: row.orderId || "", orderItemId: row.orderItemId || "", invoiceCode: row.invoiceCode || "",
    serviceCategoryId: row.serviceCategoryId || "", serviceCategoryName: row.serviceCategoryName || "", serviceFee: String(row.serviceFee ?? 0), note: row.note || "",
    receivedAt: toLocalDateTime(row.receivedAt), expectedCompletionAt: toLocalDateTime(row.expectedCompletionAt), completedAt: toLocalDateTime(row.completedAt), customerConfirmedAt: toLocalDateTime(row.customerConfirmedAt), status: row.status || "RECEIVED",
  };
}

export default function WarrantyWorkspace({ request, canManage, onNotify }: Props) {
  const [cases, setCases] = useState<Row[]>([]);
  const [categories, setCategories] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Row | null>(null);
  const [detail, setDetail] = useState<Row | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [customerSearch, setCustomerSearch] = useState("");
  const [customerOptions, setCustomerOptions] = useState<Row[]>([]);
  const [customerLookupLoading, setCustomerLookupLoading] = useState(false);
  const [productSearch, setProductSearch] = useState("");
  const [productOptions, setProductOptions] = useState<Row[]>([]);
  const [productLookupLoading, setProductLookupLoading] = useState(false);
  const [invoiceOptions, setInvoiceOptions] = useState<Row[]>([]);
  const [invoiceLookupLoading, setInvoiceLookupLoading] = useState(false);
  const [categoryManagerOpen, setCategoryManagerOpen] = useState(false);
  const [categoryDraft, setCategoryDraft] = useState({ id: "", name: "", price: "0" });
  const [categorySaving, setCategorySaving] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [rows, serviceCategories] = await Promise.all([request("warranty?limit=500"), request("warranty/categories")]);
      setCases(Array.isArray(rows) ? rows : []);
      setCategories(Array.isArray(serviceCategories) ? serviceCategories : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không tải được hồ sơ bảo hành.");
    } finally { setLoading(false); }
  }, [request]);
  useEffect(() => { void refresh(); }, [refresh]);

  useEffect(() => {
    if (!formOpen || customerSearch.trim().length < 2) { setCustomerOptions([]); return; }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setCustomerLookupLoading(true);
      try { const rows = await request(`warranty/lookups/customers?q=${encodeURIComponent(customerSearch.trim())}`); if (!cancelled) setCustomerOptions(Array.isArray(rows) ? rows : []); }
      catch { if (!cancelled) setCustomerOptions([]); }
      finally { if (!cancelled) setCustomerLookupLoading(false); }
    }, 250);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [customerSearch, formOpen, request]);

  useEffect(() => {
    if (!formOpen || productSearch.trim().length < 2) { setProductOptions([]); return; }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setProductLookupLoading(true);
      try { const rows = await request(`warranty/lookups/products?q=${encodeURIComponent(productSearch.trim())}`); if (!cancelled) setProductOptions(Array.isArray(rows) ? rows : []); }
      catch { if (!cancelled) setProductOptions([]); }
      finally { if (!cancelled) setProductLookupLoading(false); }
    }, 250);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [productSearch, formOpen, request]);

  useEffect(() => {
    if (!formOpen || !form.productSku || !(form.customerId || form.customerPhone || form.customerEmail)) { setInvoiceOptions([]); return; }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setInvoiceLookupLoading(true);
      const params = new URLSearchParams({ sku: form.productSku });
      if (form.customerId) params.set("customerId", form.customerId);
      if (form.customerPhone) params.set("phone", form.customerPhone);
      if (form.customerEmail) params.set("email", form.customerEmail);
      try { const rows = await request(`warranty/lookups/orders?${params}`); if (!cancelled) setInvoiceOptions(Array.isArray(rows) ? rows : []); }
      catch { if (!cancelled) setInvoiceOptions([]); }
      finally { if (!cancelled) setInvoiceLookupLoading(false); }
    }, 220);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [formOpen, form.customerId, form.customerPhone, form.customerEmail, form.productSku, request]);

  const visibleCases = useMemo(() => cases.filter((row) => {
    const searchMatch = !search.trim() || `${row.code} ${row.customerName} ${row.customerPhone} ${row.productName} ${row.productSku} ${row.invoiceCode}`.toLocaleLowerCase("vi").includes(search.trim().toLocaleLowerCase("vi"));
    return searchMatch && (statusFilter === "ALL" || row.status === statusFilter);
  }), [cases, search, statusFilter]);
  const counts = useMemo(() => ({ total: cases.length, open: cases.filter((row) => ["RECEIVED", "IN_PROGRESS"].includes(row.status)).length, ready: cases.filter((row) => row.status === "READY").length, confirmed: cases.filter((row) => row.status === "CUSTOMER_CONFIRMED").length }), [cases]);
  const setField = (key: keyof FormState, value: string) => setForm((old) => ({ ...old, [key]: value }));

  const openCreate = () => {
    setEditing(null); setForm(emptyForm()); setCustomerSearch(""); setProductSearch(""); setInvoiceOptions([]); setFormOpen(true);
  };
  const openEdit = (row: Row) => {
    setEditing(row); setForm(formFromCase(row)); setCustomerSearch(""); setProductSearch(""); setFormOpen(true); setDetail(null);
  };
  const chooseCustomer = (row: Row) => {
    setField("customerId", String(row.id)); setField("customerName", row.name || ""); setField("customerPhone", row.phone || ""); setField("customerEmail", row.email || "");
    setCustomerSearch(`${row.name || "Khách"} · ${row.phone || row.email || ""}`); setCustomerOptions([]);
  };
  const chooseProduct = (row: Row) => {
    setForm((old) => ({ ...old, productId: String(row.id), productName: String(row.name || ""), productSku: String(row.sku || ""), categoryName: String(row.categoryName || row.category?.name || "Chưa phân loại"), orderId: "", orderItemId: "", invoiceCode: "" }));
    setProductSearch(`${row.name} · ${row.sku}`); setProductOptions([]); setInvoiceOptions([]);
  };
  const chooseInvoice = (order: Row, item: Row) => {
    setForm((old) => ({ ...old, orderId: String(order.id), orderItemId: String(item.id), invoiceCode: String(order.code) }));
  };

  const saveCase = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (saving) return;
    setSaving(true);
    try {
      if (!form.customerId && !form.customerPhone.trim() && !form.customerEmail.trim()) throw new Error("Cần số điện thoại hoặc email để tạo hồ sơ khách hàng.");
      const payload = {
        ...form, customerId: form.customerId || null, serviceCategoryId: form.serviceCategoryId || null,
        orderId: form.orderId || null, orderItemId: form.orderItemId || null,
        receivedAt: toIso(form.receivedAt), expectedCompletionAt: toIso(form.expectedCompletionAt), completedAt: toIso(form.completedAt), customerConfirmedAt: toIso(form.customerConfirmedAt),
        serviceFee: Number(form.serviceFee) || 0,
      };
      const saved = await request(editing ? `warranty/${encodeURIComponent(editing.id)}` : "warranty", editing ? "PATCH" : "POST", payload);
      setCases((old) => editing ? old.map((row) => row.id === saved.id ? saved : row) : [saved, ...old]);
      setFormOpen(false); setEditing(null); onNotify(editing ? "Đã cập nhật hồ sơ bảo hành." : `Đã tạo hồ sơ ${saved.code}.`);
    } catch (cause) { onNotify(cause instanceof Error ? cause.message : "Không lưu được hồ sơ bảo hành."); }
    finally { setSaving(false); }
  };

  const saveCategory = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (categorySaving) return;
    setCategorySaving(true);
    try {
      const saved = await request(categoryDraft.id ? `warranty/categories/${encodeURIComponent(categoryDraft.id)}` : "warranty/categories", categoryDraft.id ? "PATCH" : "POST", { name: categoryDraft.name, price: Number(categoryDraft.price) || 0 });
      setCategories((old) => categoryDraft.id ? old.map((row) => row.id === saved.id ? saved : row) : [...old, saved]);
      setCategoryDraft({ id: "", name: "", price: "0" }); onNotify("Đã lưu danh mục và phí bảo hành.");
    } catch (cause) { onNotify(cause instanceof Error ? cause.message : "Không lưu được danh mục bảo hành."); }
    finally { setCategorySaving(false); }
  };
  const disableCategory = async (row: Row) => {
    if (!window.confirm(`Ẩn danh mục “${row.name}”? Hồ sơ cũ vẫn giữ nguyên tên và phí đã ghi nhận.`)) return;
    try {
      await request(`warranty/categories/${encodeURIComponent(row.id)}`, "DELETE");
      setCategories((old) => old.map((item) => item.id === row.id ? { ...item, isActive: false } : item));
      if (form.serviceCategoryId === row.id) setForm((old) => ({ ...old, serviceCategoryId: "" }));
      onNotify("Đã ẩn danh mục bảo hành.");
    } catch (cause) { onNotify(cause instanceof Error ? cause.message : "Không ẩn được danh mục."); }
  };
  const chooseServiceCategory = (id: string) => {
    const row = categories.find((item) => item.id === id);
    setForm((old) => ({ ...old, serviceCategoryId: id, serviceCategoryName: row?.name || "", serviceFee: String(row?.price ?? 0) }));
  };

  return <div className={styles.page}>
    <header className={styles.header}>
      <div><span className={styles.eyebrow}>CHĂM SÓC KHÁCH HÀNG</span><h1>Quản lý bảo hành</h1><p>Tra cứu hóa đơn cũ, tiếp nhận sản phẩm và theo dõi đến khi khách xác nhận đã nhận lại.</p></div>
      <div className={styles.headerActions}><button type="button" className={styles.secondaryButton} onClick={() => void refresh()} disabled={loading}>↻ Làm mới</button>{canManage && <button type="button" className={styles.primaryButton} onClick={openCreate}>＋ Tạo hồ sơ bảo hành</button>}</div>
    </header>

    <section className={styles.metrics} aria-label="Tổng quan bảo hành">
      <article><span>Tổng hồ sơ</span><strong>{counts.total}</strong><small>Tất cả hồ sơ đã ghi nhận</small></article>
      <article><span>Đang xử lý</span><strong>{counts.open}</strong><small>Đã nhận hoặc đang làm</small></article>
      <article><span>Chờ khách nhận</span><strong>{counts.ready}</strong><small>Đã hoàn tất, chưa xác nhận</small></article>
      <article><span>Khách đã xác nhận</span><strong>{counts.confirmed}</strong><small>Đã ghi nhận thời điểm bàn giao</small></article>
    </section>

    <section className={styles.panel}>
      <div className={styles.toolbar}>
        <label className={styles.search}><span aria-hidden="true">⌕</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm mã hồ sơ, khách, số điện thoại, SKU, hóa đơn…" /></label>
        <label className={styles.filter}><span>Trạng thái</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="ALL">Tất cả</option>{Object.entries(statusText).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
        {canManage && <button type="button" className={styles.linkButton} onClick={() => setCategoryManagerOpen(true)}>⚙ Danh mục & phí</button>}
      </div>
      {error ? <div className={styles.error} role="alert">{error}<button type="button" onClick={() => void refresh()}>Thử lại</button></div> : loading ? <div className={styles.empty}>Đang tải hồ sơ bảo hành…</div> : visibleCases.length === 0 ? <div className={styles.empty}><strong>Chưa tìm thấy hồ sơ phù hợp</strong><span>{search ? "Thử đổi nội dung tìm kiếm hoặc trạng thái." : "Khi tiếp nhận sản phẩm bảo hành, tạo hồ sơ đầu tiên tại đây."}</span></div> : <div className={styles.tableWrap}><table className={styles.table}><thead><tr><th>Hồ sơ / khách hàng</th><th>Sản phẩm bảo hành</th><th>Hóa đơn mua</th><th>Thời gian tiếp nhận</th><th>Phí bảo hành</th><th>Trạng thái</th><th /></tr></thead><tbody>{visibleCases.map((row) => <tr key={row.id} onClick={() => setDetail(row)}><td><strong>{row.code}</strong><span>{row.customerName}</span><small>{row.customerPhone || row.customerEmail || "Chưa có thông tin liên hệ"}</small></td><td><strong>{row.productName}</strong><span>{row.categoryName}</span><small>SKU: {row.productSku}</small></td><td>{row.invoiceCode ? <><strong>{row.invoiceCode}</strong><small>{dateLabel(row.order?.placedAt)}</small></> : <span className={styles.muted}>Chưa liên kết hóa đơn</span>}</td><td>{dateLabel(row.receivedAt)}</td><td><strong>{money(row.serviceFee)}</strong><small>{row.serviceCategoryName || "Phí dịch vụ"}</small></td><td><span className={`${styles.status} ${styles[statusClass[row.status] || "received"]}`}>{statusText[row.status] || row.status}</span></td><td><button type="button" className={styles.rowButton} onClick={(event) => { event.stopPropagation(); setDetail(row); }} aria-label={`Xem hồ sơ ${row.code}`}>›</button></td></tr>)}</tbody></table></div>}
    </section>

    {formOpen && <div className={styles.backdrop} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setFormOpen(false); }}><section className={`${styles.dialog} ${styles.formDialog}`} role="dialog" aria-modal="true" aria-labelledby="warrantyFormTitle">
      <header className={styles.dialogHeader}><div><span className={styles.eyebrow}>{editing ? editing.code : "HỒ SƠ MỚI"}</span><h2 id="warrantyFormTitle">{editing ? "Cập nhật bảo hành" : "Tiếp nhận bảo hành"}</h2></div><button type="button" className={styles.closeButton} onClick={() => setFormOpen(false)} aria-label="Đóng">×</button></header>
      <form onSubmit={(event) => void saveCase(event)} className={styles.form}>
        <section className={styles.formSection}><h3>1. Thông tin khách hàng</h3><label className={styles.field}><span>Tìm theo số điện thoại, tên hoặc tài khoản</span><input value={customerSearch} onChange={(event) => setCustomerSearch(event.target.value)} placeholder="Nhập số điện thoại, email hoặc tên" autoComplete="off" /></label>
          {customerLookupLoading && <small className={styles.help}>Đang tìm khách hàng…</small>}
          {customerOptions.length > 0 && <div className={styles.lookupList}>{customerOptions.map((row) => <button type="button" key={row.id} onClick={() => chooseCustomer(row)}><strong>{row.name}</strong><span>{row.phone || "Chưa có số điện thoại"} · {row.email || "Chưa có email"}</span>{row.authSubjectId && <small>Tài khoản GEME</small>}</button>)}</div>}
          <div className={styles.formGrid}><label className={styles.field}><span>Họ tên khách *</span><input required value={form.customerName} onChange={(event) => { setField("customerName", event.target.value); setField("customerId", ""); }} /></label><label className={styles.field}><span>Số điện thoại</span><input value={form.customerPhone} onChange={(event) => { setField("customerPhone", event.target.value); setField("customerId", ""); }} inputMode="tel" /></label><label className={styles.field}><span>Email / tài khoản</span><input type="email" value={form.customerEmail} onChange={(event) => { setField("customerEmail", event.target.value); setField("customerId", ""); }} /></label></div>
          <small className={styles.help}>{form.customerId ? "Đã liên kết hồ sơ khách hàng hiện có." : "Khách mới sẽ được tạo hồ sơ khi lưu bảo hành; nếu trùng số điện thoại/email, hệ thống sẽ dùng hồ sơ hiện có."}</small>
        </section>
        <section className={styles.formSection}><h3>2. Sản phẩm bảo hành</h3><label className={styles.field}><span>Tìm sản phẩm theo tên hoặc SKU *</span><input value={productSearch} onChange={(event) => setProductSearch(event.target.value)} placeholder="Nhập tên sản phẩm hoặc SKU" autoComplete="off" /></label>
          {productLookupLoading && <small className={styles.help}>Đang tìm trong danh mục sản phẩm…</small>}
          {productOptions.length > 0 && <div className={styles.lookupList}>{productOptions.map((row) => <button type="button" key={row.id} onClick={() => chooseProduct(row)}><strong>{row.name}</strong><span>{row.categoryName || row.category?.name || "Chưa phân loại"} · SKU: {row.sku}</span></button>)}</div>}
          {form.productSku ? <div className={styles.selectedProduct}><span>{form.categoryName}</span><strong>{form.productName}</strong><small>SKU: {form.productSku}</small><button type="button" onClick={() => { setField("productId", ""); setField("productName", ""); setField("productSku", ""); setField("categoryName", ""); setField("orderId", ""); setField("orderItemId", ""); setField("invoiceCode", ""); }}>Đổi sản phẩm</button></div> : <small className={styles.help}>Không hiển thị giá bán sản phẩm trong hồ sơ bảo hành.</small>}
          {form.productSku && <div className={styles.invoiceLookup}><div className={styles.sectionHeading}><div><strong>Hóa đơn mua hàng cũ</strong><small>Đối chiếu theo khách hàng và SKU {form.productSku}.</small></div>{invoiceLookupLoading && <small>Đang tra cứu…</small>}</div>
            {invoiceOptions.length ? <div className={styles.invoiceList}>{invoiceOptions.flatMap((order) => (order.items || []).map((item: Row) => <button type="button" key={item.id} className={form.orderItemId === item.id ? styles.invoiceSelected : ""} onClick={() => chooseInvoice(order, item)}><span className={styles.invoiceCheck}>{form.orderItemId === item.id ? "✓" : ""}</span><span><strong>{order.code}</strong><small>{dateLabel(order.placedAt)} · {order.customerName} · {order.salesChannel === "DIRECT" ? "Mua tại cửa hàng" : "Mua online"}</small></span><span>{item.productName}<small>SKU {item.productSku} · SL {item.quantity}</small></span></button>))}</div> : !invoiceLookupLoading ? <p className={styles.noInvoice}>Chưa tìm thấy hóa đơn khớp thông tin khách và SKU. Có thể tiếp tục lập hồ sơ, hóa đơn sẽ để trống.</p> : null}
          </div>}
        </section>
        <section className={styles.formSection}><h3>3. Nội dung và phí bảo hành</h3><div className={styles.formGrid}><label className={styles.field}><span>Danh mục dịch vụ</span><select value={form.serviceCategoryId} onChange={(event) => chooseServiceCategory(event.target.value)}><option value="">Chọn danh mục (không bắt buộc)</option>{categories.filter((row) => row.isActive).map((row) => <option key={row.id} value={row.id}>{row.name} · {money(row.price)}</option>)}</select></label><label className={styles.field}><span>Phí bảo hành (₫)</span><input type="number" min="0" step="1000" value={form.serviceFee} onChange={(event) => setField("serviceFee", event.target.value)} /></label></div><label className={styles.field}><span>Ghi chú bảo hành</span><textarea rows={4} value={form.note} onChange={(event) => setField("note", event.target.value)} placeholder="Mô tả tình trạng, hạng mục xử lý, phụ kiện đi kèm…" /></label></section>
        <section className={styles.formSection}><h3>4. Mốc thời gian</h3><div className={styles.formGrid}><label className={styles.field}><span>Trạng thái xử lý</span><select value={form.status} onChange={(event) => setField("status", event.target.value)}>{Object.entries(statusText).map(([value, label]) => <option key={value} value={value} disabled={["READY", "CUSTOMER_CONFIRMED"].includes(value)}>{label}{["READY", "CUSTOMER_CONFIRMED"].includes(value) ? " · tự cập nhật theo ngày" : ""}</option>)}</select></label><label className={styles.field}><span>Thời gian nhận bảo hành *</span><input required type="datetime-local" value={form.receivedAt} onChange={(event) => setField("receivedAt", event.target.value)} /></label><label className={styles.field}><span>Dự kiến hoàn tất</span><input type="datetime-local" value={form.expectedCompletionAt} onChange={(event) => setField("expectedCompletionAt", event.target.value)} /></label><label className={styles.field}><span>Thời gian bảo hành xong</span><input type="datetime-local" value={form.completedAt} onChange={(event) => setField("completedAt", event.target.value)} /></label><label className={styles.field}><span>Khách xác nhận đã nhận lại</span><input type="datetime-local" value={form.customerConfirmedAt} onChange={(event) => setField("customerConfirmedAt", event.target.value)} /></label></div><small className={styles.help}>Trạng thái hoàn tất và khách đã nhận được xác định theo hai mốc thời gian tương ứng.</small></section>
        <footer className={styles.dialogFooter}><button type="button" className={styles.secondaryButton} onClick={() => setFormOpen(false)}>Hủy</button><button type="submit" className={styles.primaryButton} disabled={saving || !canManage}>{saving ? "Đang lưu…" : editing ? "Lưu thay đổi" : "Tạo hồ sơ bảo hành"}</button></footer>
      </form>
    </section></div>}

    {detail && <div className={styles.backdrop} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDetail(null); }}><section className={styles.detailDialog} role="dialog" aria-modal="true" aria-labelledby="warrantyDetailTitle"><header className={styles.dialogHeader}><div><span className={styles.eyebrow}>{detail.code}</span><h2 id="warrantyDetailTitle">Chi tiết bảo hành</h2></div><button type="button" className={styles.closeButton} onClick={() => setDetail(null)} aria-label="Đóng">×</button></header><div className={styles.detailBody}><div className={styles.detailTop}><span className={`${styles.status} ${styles[statusClass[detail.status] || "received"]}`}>{statusText[detail.status] || detail.status}</span><strong>{money(detail.serviceFee)}</strong><small>Phí bảo hành</small></div><div className={styles.detailGrid}><div><span>Khách hàng</span><strong>{detail.customerName}</strong><small>{detail.customerPhone || "Chưa có số điện thoại"} · {detail.customerEmail || "Chưa có email"}</small></div><div><span>Sản phẩm</span><strong>{detail.productName}</strong><small>{detail.categoryName} · SKU: {detail.productSku}</small></div><div><span>Hóa đơn cũ</span><strong>{detail.invoiceCode || "Chưa liên kết"}</strong><small>{dateLabel(detail.order?.placedAt)}</small></div><div><span>Danh mục dịch vụ</span><strong>{detail.serviceCategoryName || "Chưa chọn"}</strong></div></div><section className={styles.timeline}><h3>Các mốc bảo hành</h3>{[["Đã tiếp nhận", detail.receivedAt], ["Dự kiến hoàn tất", detail.expectedCompletionAt], ["Bảo hành hoàn tất", detail.completedAt], ["Khách xác nhận đã nhận", detail.customerConfirmedAt]].map(([label, date]) => <div className={styles.timelineItem} key={String(label)}><i className={date ? styles.timelineDone : ""}/><span>{label}</span><strong>{dateLabel(date as string | null)}</strong></div>)}</section>{detail.customerReason && <div className={styles.detailNote}><span>Khách mô tả tình trạng</span><p>{detail.customerReason}</p></div>}<div className={styles.detailNote}><span>Ghi chú bảo hành</span><p>{detail.note || "Chưa có ghi chú."}</p></div></div><footer className={styles.dialogFooter}>{canManage && <button type="button" className={styles.primaryButton} onClick={() => openEdit(detail)}>Cập nhật hồ sơ</button>}<button type="button" className={styles.secondaryButton} onClick={() => setDetail(null)}>Đóng</button></footer></section></div>}

    {categoryManagerOpen && <div className={styles.backdrop} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setCategoryManagerOpen(false); }}><section className={`${styles.dialog} ${styles.categoryDialog}`} role="dialog" aria-modal="true" aria-labelledby="categoryManagerTitle"><header className={styles.dialogHeader}><div><span className={styles.eyebrow}>CẤU HÌNH PHÍ</span><h2 id="categoryManagerTitle">Danh mục bảo hành</h2></div><button type="button" className={styles.closeButton} onClick={() => setCategoryManagerOpen(false)} aria-label="Đóng">×</button></header><p className={styles.categoryIntro}>Tạo các hạng mục dịch vụ và mức phí mặc định. Mỗi hồ sơ lưu lại mức phí tại thời điểm tiếp nhận.</p><form className={styles.categoryForm} onSubmit={(event) => void saveCategory(event)}><label className={styles.field}><span>Tên danh mục *</span><input required value={categoryDraft.name} onChange={(event) => setCategoryDraft((old) => ({ ...old, name: event.target.value }))} placeholder="Ví dụ: Đánh bóng, thay chấu…" /></label><label className={styles.field}><span>Phí mặc định (₫) *</span><input required type="number" min="0" step="1000" value={categoryDraft.price} onChange={(event) => setCategoryDraft((old) => ({ ...old, price: event.target.value }))} /></label><div className={styles.categoryActions}>{categoryDraft.id && <button type="button" className={styles.secondaryButton} onClick={() => setCategoryDraft({ id: "", name: "", price: "0" })}>Hủy sửa</button>}<button className={styles.primaryButton} disabled={categorySaving}>{categorySaving ? "Đang lưu…" : categoryDraft.id ? "Cập nhật danh mục" : "＋ Thêm danh mục"}</button></div></form><div className={styles.categoryList}>{categories.length ? categories.map((row) => <div key={row.id} className={!row.isActive ? styles.categoryDisabled : ""}><span><strong>{row.name}</strong><small>{money(row.price)} {row.isActive ? "· Đang dùng" : "· Đã ẩn"}</small></span><div><button type="button" onClick={() => setCategoryDraft({ id: row.id, name: row.name, price: String(row.price) })}>Sửa</button>{row.isActive && <button type="button" className={styles.dangerLink} onClick={() => void disableCategory(row)}>Ẩn</button>}</div></div>) : <p className={styles.noInvoice}>Chưa có danh mục. Thêm danh mục đầu tiên ở trên.</p>}</div><footer className={styles.dialogFooter}><button type="button" className={styles.secondaryButton} onClick={() => setCategoryManagerOpen(false)}>Đóng</button></footer></section></div>}
  </div>;
}
