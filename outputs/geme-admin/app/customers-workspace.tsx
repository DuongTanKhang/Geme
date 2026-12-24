"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { zaloContactUrl } from "../lib/zalo-contact";

type Purchase = { id: string; date: string; product: string; image?: string; price: number; status: string };
export type CustomerRecord = {
  id: string; name: string; email: string; phone: string; orders: number; total: number;
  status: string; segment: string; joined: string; address: string; note: string; reviews: number;
  avatar?: string; history: Purchase[]; [key: string]: unknown;
};
type Props = { customers: Record<string, any>[]; request: (path: string) => Promise<any>; initialSelectedId?: string; onAdd: () => void; onNotify: (message: string) => void; canCreateOrder: boolean; onCreateOrder: (customer: CustomerRecord) => void };
const formatMoney = (value: number) => `${new Intl.NumberFormat("vi-VN").format(value || 0)} ₫`;

function Avatar({ customer, large = false }: { customer: CustomerRecord; large?: boolean }) {
  const avatarUrl = typeof customer.avatar === "string" ? customer.avatar.trim() : "";
  const initials = customer.name.split(" ").map((part) => part[0]).slice(-2).join("");
  const [failedAvatarUrl, setFailedAvatarUrl] = useState("");
  return <span className={`customer-avatar ${large ? "large" : ""} avatar-${customer.id.slice(-1)}`} aria-hidden="true">{avatarUrl && failedAvatarUrl !== avatarUrl ? <img src={avatarUrl} alt="" onError={() => setFailedAvatarUrl(avatarUrl)} /> : initials}</span>;
}
function Segment({ value }: { value: string }) {
  const variant = value === "VIP" ? "vip" : value === "Khách quen" || value === "Thành viên" ? "regular" : "new";
  return <span className={`customer-segment ${variant}`}>{value === "Thành viên" ? "Khách quen" : value === "Mới" ? "Khách mới" : value}</span>;
}

export default function CustomersWorkspace({ request, initialSelectedId, onAdd, onNotify, canCreateOrder, onCreateOrder }: Props) {
  const [selectedId, setSelectedId] = useState("");
  const [search, setSearch] = useState("");
  const [segment, setSegment] = useState("Tất cả nhóm khách hàng");
  const [status, setStatus] = useState("Tất cả trạng thái");
  const [page, setPage] = useState(1);
  const [customers, setCustomers] = useState<Record<string, any>[]>([]);
  const [total, setTotal] = useState(0);
  const [statsData, setStatsData] = useState({ total: 0, newCustomers: 0, returning: 0, inactive: 0 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [history, setHistory] = useState<Purchase[]>([]);
  const [historyPosition, setHistoryPosition] = useState({ customerId: "", page: 1 });
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [historyRetry, setHistoryRetry] = useState(0);
  const historyPage = historyPosition.customerId === selectedId ? historyPosition.page : 1;
  useEffect(() => {
    const refresh = () => setRetry(value => value + 1);
    window.addEventListener("geme:customers-changed", refresh);
    return () => window.removeEventListener("geme:customers-changed", refresh);
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ page: String(page), pageSize: "10" });
    if (debouncedSearch) params.set("search", debouncedSearch);
    if (segment !== "Tất cả nhóm khách hàng") params.set("segment", segment);
    if (status !== "Tất cả trạng thái") params.set("status", status === "Active" ? "ACTIVE" : "INACTIVE");
    setLoading(true); setError("");
    void request("admin/customers/page?" + params).then(result => {
      if (!active) return;
      setCustomers((result.items || []).map((row: any) => ({
        ...row, orders: row._count?.orders ?? 0, total: row.netCaptured,
        reviews: row._count?.reviews ?? 0, address: row.defaultAddress,
        joined: row.createdAt ? new Date(row.createdAt).toLocaleDateString("vi-VN") : "",
        status: row.status === "INACTIVE" ? "Inactive" : "Active",
      })));
      setTotal(result.total); setStatsData(result.stats);
    }).catch((e: unknown) => { if (active) setError(e instanceof Error ? e.message : "Không tải được khách hàng."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [request, page, debouncedSearch, segment, status, retry]);
  useEffect(() => {
    if (!selectedId) { setHistory([]); setHistoryTotal(0); setHistoryLoading(false); setHistoryError(""); return; }
    let active = true;
    setHistory([]); setHistoryLoading(true); setHistoryError("");
    const params = new URLSearchParams({ page: String(historyPage), pageSize: "10" });
    void request("admin/customers/" + encodeURIComponent(selectedId) + "/orders?" + params).then(result => {
      if (active) { setHistoryTotal(result.total); setHistory((result.items || []).map((order: any) => ({
        id: order.code, date: new Date(order.placedAt).toLocaleDateString("vi-VN"),
        product: order.items?.[0]?.productName || "Đơn hàng", price: Number(order.totalAmount) || 0, status: order.status,
      }))); }
    }).catch((error: unknown) => { if (active) setHistoryError(error instanceof Error ? error.message : "Không tải được lịch sử mua hàng."); })
      .finally(() => { if (active) setHistoryLoading(false); });
    return () => { active = false; };
  }, [selectedId, request, historyPage, historyRetry]);
  const appliedSearchTarget = useRef<string | undefined>(undefined);
  const allCustomers = useMemo(() => customers.map((customer, index) => ({
    ...customer,
    id: String(customer.id || `KH-${index + 1}`),
    name: String(customer.name || ""),
    email: String(customer.email || ""),
    phone: String(customer.phone || ""),
    orders: Number(customer.orders) || 0,
    total: Number(customer.total) || 0,
    status: customer.status === "Inactive" || customer.status === "Không hoạt động" ? "Inactive" : "Active",
    segment: String(customer.segment || "Khách mới"),
    joined: String(customer.joined || ""),
    address: String(customer.address || ""),
    note: String(customer.note || ""),
    reviews: Number(customer.reviews) || 0,
    history: Array.isArray(customer.history) ? customer.history : [],
  } as CustomerRecord)), [customers]);
  useEffect(() => {
    if (!initialSelectedId) return;
    let active = true;
    void request("admin/customers/" + encodeURIComponent(initialSelectedId)).then(row => {
      if (!active) return;
      setCustomers(old => old.some(item => item.id === row.id) ? old : [{
        ...row, orders: row._count?.orders ?? 0, reviews: row._count?.reviews ?? 0,
        address: row.defaultAddress, status: row.status === "INACTIVE" ? "Inactive" : "Active",
        joined: row.createdAt ? new Date(row.createdAt).toLocaleDateString("vi-VN") : "",
      }, ...old]);
    }).catch(() => {});
    return () => { active = false; };
  }, [initialSelectedId, request]);
  useEffect(() => {
    if (!initialSelectedId) { appliedSearchTarget.current = undefined; return; }
    if (appliedSearchTarget.current === initialSelectedId) return;
    const index = allCustomers.findIndex((customer) => customer.id === initialSelectedId);
    if (index < 0) return;
    appliedSearchTarget.current = initialSelectedId;
    setSelectedId(initialSelectedId); setSearch("");
    setSegment("Tất cả nhóm khách hàng"); setStatus("Tất cả trạng thái");
    setPage(Math.floor(index / 10) + 1);
  }, [initialSelectedId, allCustomers]);
  const filtered = allCustomers;
  const selected = filtered.find((customer) => customer.id === selectedId);
  const zaloUrl = zaloContactUrl(selected?.phone);
  const pageCount = Math.max(1, Math.ceil(total / 10));
  const pageRows = filtered;
  const stats = [
    { label: "Tổng khách hàng", value: statsData.total, tone: "mint" },
    { label: "Khách hàng mới", value: statsData.newCustomers, tone: "blue" },
    { label: "Khách hàng quay lại", value: statsData.returning, tone: "amber" },
    { label: "Không hoạt động", value: statsData.inactive, tone: "lilac" },
  ];

  return <div className="customers-workspace">
    <main className="customers-main">
      <div className="customers-heading"><div><h1>Khách hàng</h1><p>Quản lý danh sách khách hàng và lịch sử mua hàng.</p></div></div>
      <section className="customer-stats" aria-label="Thống kê khách hàng">
        {stats.map((item) => <article className="customer-stat" key={item.label}><span className={`customer-stat-icon ${item.tone}`}>♙</span><div><small>{item.label}</small><strong>{item.value.toLocaleString("vi-VN")}</strong></div></article>)}
      </section>
      <section className="customer-list-panel">
        <div className="customer-toolbar">
          <label className="customer-search"><span>⌕</span><input aria-label="Tìm kiếm khách hàng" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Tìm kiếm tên, số điện thoại, email..."/></label>
          <select aria-label="Nhóm khách hàng" value={segment} onChange={(event) => { setSegment(event.target.value); setPage(1); }}><option>Tất cả nhóm khách hàng</option><option>Khách mới</option><option>Khách quen</option><option>VIP</option></select>
          <select aria-label="Trạng thái khách hàng" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}><option>Tất cả trạng thái</option><option>Active</option><option>Inactive</option></select>
          <button className="button button-primary customer-add-button" onClick={onAdd}><span>＋</span>Thêm khách hàng</button>
        </div>
        <div className="customer-table-scroll"><table className="customer-table"><thead><tr><th><input type="checkbox" aria-label="Chọn tất cả khách hàng"/></th><th>Khách hàng</th><th>Số điện thoại</th><th>Email</th><th>Tổng đơn hàng</th><th>Tổng chi tiêu</th><th>Trạng thái</th><th>Ngày đăng ký</th><th>Thao tác</th></tr></thead><tbody>
          {error ? <tr><td colSpan={9} className="customer-empty">{error} <button onClick={() => setRetry(v => v + 1)}>Thử lại</button></td></tr> : loading && !pageRows.length ? <tr><td colSpan={9} className="customer-empty">Đang tải khách hàng…</td></tr> : pageRows.length ? pageRows.map((customer) => <tr key={customer.id} className={selected?.id === customer.id ? "selected" : ""} onClick={() => setSelectedId(customer.id)}>
            <td onClick={(event) => event.stopPropagation()}><input type="checkbox" aria-label={`Chọn ${customer.name}`}/></td>
            <td><div className="customer-table-person"><Avatar customer={customer}/><span><strong>{customer.name || "Chưa có tên"}</strong><Segment value={customer.segment}/></span></div></td>
            <td>{customer.phone || "—"}</td><td className="customer-email-cell">{customer.email || "—"}</td><td>{customer.orders}</td><td className="customer-spend-cell">{formatMoney(customer.total)}</td>
            <td><span className={`customer-state ${customer.status === "Active" ? "active" : "inactive"}`}>{customer.status}</span></td><td className="customer-date-cell">{customer.joined || "—"}</td>
            <td onClick={(event) => event.stopPropagation()}><button className="customer-row-more" aria-label={`Tùy chọn ${customer.name}`} onClick={() => onNotify(`Thao tác khách hàng ${customer.name}.`)}>•••</button></td>
          </tr>) : <tr><td colSpan={9} className="customer-empty">{allCustomers.length ? "Không tìm thấy khách hàng phù hợp." : "Chưa có khách hàng."}</td></tr>}
        </tbody></table></div>
        <div className="customer-pagination"><span>Hiển thị {total ? (page - 1) * 10 + 1 : 0} - {Math.min(page * 10, total)} / {total} khách hàng</span><div><button aria-label="Trang trước" disabled={page === 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>‹</button>{Array.from({ length: pageCount }, (_, index) => index + 1).filter(number => number === 1 || number === pageCount || Math.abs(number - page) <= 2).map((number) => <button key={number} className={page === number ? "current" : ""} onClick={() => setPage(number)}>{number}</button>)}<button aria-label="Trang sau" disabled={page === pageCount} onClick={() => setPage((value) => Math.min(pageCount, value + 1))}>›</button></div></div>
      </section>
    </main>
    <aside className="customer-detail-panel">
      {selected ? <>
        <div className="customer-detail-heading"><h2>Thông tin khách hàng</h2><button aria-label="Đóng chi tiết khách hàng" onClick={() => setSelectedId("")}>×</button></div>
        <section className="customer-profile"><Avatar customer={selected} large/><div className="customer-profile-copy"><div className="customer-profile-title"><strong>{selected.name}</strong><Segment value={selected.segment}/></div><p><span>⌕</span>{selected.phone || "Chưa có số điện thoại"}</p><p><span>✉</span>{selected.email || "Chưa có email"}</p><p><span>▦</span>{selected.joined || "Chưa có ngày đăng ký"}</p></div></section>
        <div className="customer-detail-metrics"><div><strong>{selected.orders}</strong><span>Tổng đơn hàng</span></div><div><strong>{formatMoney(selected.total)}</strong><span>Tổng chi tiêu</span></div><div><strong>{selected.reviews}</strong><span>Đánh giá</span></div></div>
        <section className="customer-detail-section customer-address-section"><div className="customer-section-heading"><h3><span>⌖</span> Địa chỉ giao hàng</h3></div><p>{selected.address || "Chưa có địa chỉ giao hàng."}</p></section>
        <section className="customer-detail-section customer-history-section"><div className="customer-section-heading"><h3><span>▣</span> Lịch sử mua hàng</h3></div>
          {historyLoading ? <p>Đang tải lịch sử…</p> : historyError ? <p role="alert">{historyError} <button onClick={() => setHistoryRetry(value => value + 1)}>Thử lại</button></p> : history.length ? history.map((purchase) => <article className="customer-purchase" key={purchase.id}>{purchase.image ? <img src={purchase.image} alt=""/> : <span className="product-thumb">◇</span>}<div className="customer-purchase-name"><strong>{purchase.id} · {purchase.product}</strong><Segment value={purchase.status}/></div><time>{purchase.date}</time><b>{formatMoney(purchase.price)}</b></article>) : <p className="customer-no-history">Chưa có lịch sử mua hàng.</p>}
          {!historyLoading && !historyError && historyTotal > 10 && <div className="customer-pagination"><span>Trang {historyPage} / {Math.ceil(historyTotal / 10)}</span><div><button disabled={historyPage <= 1} onClick={() => setHistoryPosition({ customerId: selectedId, page: historyPage - 1 })}>Trước</button><button disabled={historyPage * 10 >= historyTotal} onClick={() => setHistoryPosition({ customerId: selectedId, page: historyPage + 1 })}>Sau</button></div></div>}
        </section>
        <section className="customer-detail-section customer-note-section"><div className="customer-section-heading"><h3><span>☑</span> Ghi chú</h3></div><p>{selected.note || "Chưa có ghi chú."}</p></section>
        <div className="customer-detail-actions">{zaloUrl
          ? <a className="button button-quiet" href={zaloUrl} target="_blank" rel="noopener noreferrer" title="Mở hồ sơ Zalo theo số điện thoại khách"><span>☏</span>Chat Zalo</a>
          : <button className="button button-quiet" disabled title="Khách chưa có số điện thoại hợp lệ"><span>☏</span>Chat Zalo</button>}
          <button className="button button-primary" disabled={!canCreateOrder} title={canCreateOrder ? "Tạo đơn cho khách này" : "Bạn chưa có quyền tạo đơn"} onClick={() => onCreateOrder(selected)}><span>▣</span>Tạo đơn hàng</button></div>
      </> : <div className="customer-detail-empty"><strong>{allCustomers.length ? "Chọn khách hàng" : "Chưa có dữ liệu khách hàng"}</strong><span>{allCustomers.length ? "Chọn một dòng trong danh sách để xem thông tin chi tiết." : "Thông tin sẽ xuất hiện tại đây sau khi có khách hàng."}</span></div>}
    </aside>
  </div>;
}
