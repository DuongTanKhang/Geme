"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { apiBaseUrl } from "../lib/api";

type ReceiptSummary = {
  id: string;
  receiptNo: string;
  receivedAt: string;
  supplierName?: string | null;
  receiver?: string | null;
  warehouseName: string;
  totalQuantity: number;
  totalQuantityKg?: number | string | null;
  totalQuantityCarat?: number | string | null;
  totalAmount: number | string;
  status: string;
  pos365SyncStatus?: "PENDING" | "SYNCING" | "RETRYING" | "SYNCED" | "DELETED" | null;
  pos365SyncCode?: string | null;
  pos365SyncError?: string | null;
  pos365SyncedAt?: string | null;
};

type ReceiptItem = {
  id: string;
  productId?: string | null;
  productName: string;
  productSku: string;
  quality?: string | null;
  beadSize?: string | null;
  carat?: number | string | null;
  gemstoneQuality?: string | null;
  categoryName?: string | null;
  stoneName?: string | null;
  kind: string;
  quantity: number;
  quantityKg?: number | string | null;
  quantityCarat?: number | string | null;
  unitCost: number | string | null;
  lineTotal: number | string | null;
  variant?: { sku?: string | null; quality?: string | null; beadSize?: string | null; carat?: number | string | null; gemstoneQuality?: string | null } | null;
};

type ReceiptSphereItem = {
  id: string;
  productId: string;
  label?: string | null;
  weightKg: number | string;
  sortOrder: number;
};

type ReceiptDetail = ReceiptSummary & {
  paymentMethod?: string | null;
  note?: string | null;
  additionalNote?: string | null;
  documentUrls: string[];
  subtotalAmount: number | string;
  discountPercent: number | string;
  discountAmount: number | string;
  vatPercent: number | string;
  vatAmount: number | string;
  items: ReceiptItem[];
  sphereItems?: ReceiptSphereItem[];
};

const amount = (value: number | string | null | undefined) => new Intl.NumberFormat("vi-VN").format(Number(value) || 0);
const kg = (value: number | string | null | undefined) => new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 3 }).format(Number(value) || 0);
const dateTime = (value: string) => new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
const dateOnly = (value: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(value));
const kindName = (value: string) => value === "GEMSTONE" ? "Đá quý" : value === "OTHER" ? "Vật phẩm" : "Trang sức";
const pos365SyncLabel = (status?: ReceiptSummary["pos365SyncStatus"]) => status === "SYNCED" ? "Đã nhận" : status === "SYNCING" ? "Đang gửi" : status === "RETRYING" ? "Đang thử lại" : status === "PENDING" ? "Đang chờ" : status === "DELETED" ? "Đã xóa trên POS365" : "Chưa đồng bộ";
const receiptVariantLabel = (item: ReceiptItem) => {
  const variant = item.variant;
  return [variant?.quality ?? item.quality, variant?.beadSize ?? item.beadSize, (variant?.carat ?? item.carat) != null ? `${amount(variant?.carat ?? item.carat)} ct` : null, (variant?.gemstoneQuality ?? item.gemstoneQuality) ? `Chất lượng ${(variant?.gemstoneQuality ?? item.gemstoneQuality)}` : null].filter(Boolean).join(" · ") || variant?.sku || "Tiêu chuẩn";
};

async function request<T>(path: string): Promise<T> {
  const response = await fetch(`${apiBaseUrl}/${path}`, { cache: "no-store" });
  if (!response.ok) {
    let message = `API trả về lỗi ${response.status}.`;
    try { const body = await response.json(); message = Array.isArray(body.message) ? body.message.join(" ") : body.message || message; } catch { /* empty response */ }
    throw new Error(message);
  }
  return response.json() as Promise<T>;
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${apiBaseUrl}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  if (!response.ok) {
    let message = `API trả về lỗi ${response.status}.`;
    try { const result = await response.json(); message = Array.isArray(result.message) ? result.message.join(" ") : result.message || message; } catch { /* empty response */ }
    throw new Error(message);
  }
  return response.json() as Promise<T>;
}

export default function InventoryReceiptsWorkspace() {
  const [receipts, setReceipts] = useState<ReceiptSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState<ReceiptDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [showCanceled, setShowCanceled] = useState(false);
  const [syncingPos, setSyncingPos] = useState(false);
  const [syncNotice, setSyncNotice] = useState("");

  const reload = async () => {
    setLoading(true);
    setError("");
    try { setReceipts(await request<ReceiptSummary[]>("inventory/receipts?limit=500")); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Không tải được danh sách phiếu nhập."); }
    finally { setLoading(false); }
  };

  useEffect(() => { void reload(); }, []);

  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("vi");
    return receipts.filter((receipt) => {
      const receivedDate = dateOnly(receipt.receivedAt);
      const matchesText = !term || `${receipt.receiptNo} ${receipt.supplierName || ""} ${receipt.receiver || ""} ${receipt.warehouseName || ""}`.toLocaleLowerCase("vi").includes(term);
      return matchesText && (!from || receivedDate >= from) && (!to || receivedDate <= to) && (showCanceled || receipt.status !== "CANCELLED");
    });
  }, [receipts, search, from, to, showCanceled]);
  const pageSize = 12;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageRows = filtered.slice((page - 1) * pageSize, page * pageSize);
  const totalQuantity = filtered.reduce((sum, receipt) => sum + (receipt.status === "CANCELLED" ? 0 : Number(receipt.totalQuantity) || 0), 0);
  const totalQuantityKg = filtered.reduce((sum, receipt) => sum + (receipt.status === "CANCELLED" ? 0 : Number(receipt.totalQuantityKg) || 0), 0);
  const totalAmount = filtered.reduce((sum, receipt) => sum + (receipt.status === "CANCELLED" ? 0 : Number(receipt.totalAmount) || 0), 0);

  const reconcileCurrentPage = async () => {
    if (syncingPos) return;
    const receiptIds = pageRows.filter((receipt) => receipt.pos365SyncCode && receipt.status === "COMPLETED").map((receipt) => receipt.id);
    if (!receiptIds.length) { setSyncNotice("Trang hiện tại không có phiếu đã đồng bộ POS365 để đối soát."); return; }
    setSyncingPos(true);
    setSyncNotice("");
    try {
      const result = await post<{ checked: number; stillInPos: number; canceled: string[]; skipped: number; errors: string[] }>("inventory/receipts/reconcile-pos", { receiptIds });
      const parts = [
        `Đã kiểm tra ${result.checked} phiếu.`,
        result.canceled.length ? `Đã hủy ${result.canceled.join(", ")} trong GEME và đối trừ tồn.` : "",
        result.stillInPos ? `${result.stillInPos} phiếu vẫn còn trên POS365.` : "",
        result.skipped ? `${result.skipped} phiếu chưa đủ mã đồng bộ để kiểm tra.` : "",
        result.errors.length ? `Lỗi: ${result.errors.join(" · ")}` : "",
      ].filter(Boolean);
      setSyncNotice(parts.join(" "));
      await reload();
    } catch (cause) {
      setSyncNotice(cause instanceof Error ? cause.message : "Không thể đối soát phiếu với POS365.");
    } finally { setSyncingPos(false); }
  };

  const openReceipt = async (receipt: ReceiptSummary) => {
    setDetail(null);
    setDetailError("");
    setDetailLoading(true);
    try { setDetail(await request<ReceiptDetail>(`inventory/receipts/${encodeURIComponent(receipt.id)}`)); }
    catch (cause) { setDetailError(cause instanceof Error ? cause.message : "Không tải được nội dung phiếu nhập."); }
    finally { setDetailLoading(false); }
  };

  const updateSearch = (value: string) => { setSearch(value); setPage(1); };
  const updateDate = (setter: (value: string) => void) => (value: string) => { setter(value); setPage(1); };

  return <section className="inventory-history-panel inventory-receipts-panel">
    <div className="inventory-panel-title"><div><h2>Danh sách phiếu nhập</h2><p>Đối soát các phiếu ở trang hiện tại với POS365; phiếu đã xóa sẽ được ẩn khỏi danh sách thường và đối trừ tồn.</p></div><div className="inventory-receipt-heading-actions"><button className="button button-quiet" type="button" onClick={() => void reconcileCurrentPage()} disabled={loading || syncingPos}>{syncingPos ? "Đang đối soát…" : "Đối soát POS365"}</button><button className="button button-quiet" onClick={() => void reload()} disabled={loading || syncingPos}>{loading ? "Đang tải…" : "↻ Làm mới"}</button></div></div>

    <div className="inventory-receipt-stats"><article><small>Số phiếu đang lọc</small><strong>{loading ? "—" : amount(filtered.length)}</strong></article><article><small>Tổng số lượng nhập</small><strong>{loading ? "—" : amount(totalQuantity)}</strong></article>{totalQuantityKg > 0 && <article><small>Tổng khối lượng nhập</small><strong>{loading ? "—" : `${kg(totalQuantityKg)} kg`}</strong></article>}<article><small>Tổng tiền nhập</small><strong>{loading ? "—" : `${amount(totalAmount)} ₫`}</strong></article></div>

    <div className="inventory-receipt-filters"><label className="inventory-search"><span>⌕</span><input type="search" value={search} onChange={(event) => updateSearch(event.target.value)} placeholder="Tìm mã phiếu, nhà cung cấp, người nhập, kho…"/></label><label>Từ ngày<input type="date" value={from} onChange={(event) => updateDate(setFrom)(event.target.value)}/></label><label>Đến ngày<input type="date" value={to} onChange={(event) => updateDate(setTo)(event.target.value)}/></label><label className="inventory-receipt-canceled-toggle"><input type="checkbox" checked={showCanceled} onChange={(event) => { setShowCanceled(event.target.checked); setPage(1); }}/> Hiện phiếu đã xóa trên POS365</label><button className="button button-quiet" type="button" onClick={() => { setFrom(""); setTo(""); updateSearch(""); }}>Xóa lọc</button></div>
    {syncNotice && <div className="inventory-receipt-sync-notice" role="status">{syncNotice}</div>}
    {error && <div className="inventory-error" role="alert">{error}<button onClick={() => void reload()}>Thử tải lại</button></div>}

    <div className="inventory-receipt-table-wrap"><table className="inventory-receipt-table"><thead><tr><th>Mã phiếu nhập</th><th>Ngày nhập</th><th>Nhà cung cấp</th><th>Người nhập</th><th>Kho</th><th>Số lượng</th><th>Tổng tiền</th><th>POS365</th><th></th></tr></thead><tbody>
      {loading ? <tr><td colSpan={9} className="inventory-empty">Đang tải phiếu nhập…</td></tr> : pageRows.length ? pageRows.map((receipt) => <tr key={receipt.id} onClick={() => void openReceipt(receipt)} tabIndex={0} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); void openReceipt(receipt); } }}>
        <td><button type="button" className="inventory-receipt-number" onClick={() => void openReceipt(receipt)}>{receipt.receiptNo}</button>{receipt.status === "CANCELLED" && <small className="inventory-receipt-canceled-label">Đã hủy · tồn đã đối trừ</small>}</td><td>{dateTime(receipt.receivedAt)}</td><td>{receipt.supplierName || "—"}</td><td>{receipt.receiver || "—"}</td><td>{receipt.warehouseName || "Kho chính"}</td><td>{amount(receipt.totalQuantity)}{Number(receipt.totalQuantityCarat) > 0 && <small className="history-subline">{kg(receipt.totalQuantityCarat)} ct</small>}{Number(receipt.totalQuantityKg) > 0 && <small className="history-subline">{kg(receipt.totalQuantityKg)} kg</small>}</td><td className="inventory-receipt-money">{amount(Number(receipt.totalAmount))} ₫</td><td><span className={`inventory-pos365-status ${receipt.pos365SyncStatus === "SYNCED" ? "is-synced" : receipt.pos365SyncStatus === "DELETED" ? "is-deleted" : receipt.pos365SyncStatus ? "is-pending" : "is-off"}`} title={receipt.pos365SyncError || receipt.pos365SyncCode || undefined}>{pos365SyncLabel(receipt.pos365SyncStatus)}</span></td><td><button type="button" className="inventory-receipt-view" aria-label={`Xem phiếu ${receipt.receiptNo}`} onClick={() => void openReceipt(receipt)}>Xem chi tiết →</button></td>
      </tr>) : <tr><td colSpan={9} className="inventory-empty">{error ? "Không lấy được danh sách phiếu nhập." : "Không tìm thấy phiếu nhập phù hợp."}</td></tr>}
    </tbody></table></div>
    <div className="inventory-pagination"><span>Hiển thị {filtered.length ? (page - 1) * pageSize + 1 : 0}–{Math.min(page * pageSize, filtered.length)} / {amount(filtered.length)} phiếu nhập</span><div><button disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>‹</button><strong>{page}</strong><button disabled={page >= pageCount} onClick={() => setPage((value) => value + 1)}>›</button></div></div>

    {(detailLoading || detailError || detail) && <div className="inventory-receipt-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !detailLoading) { setDetail(null); setDetailError(""); } }}>
      <section className="inventory-receipt-dialog" role="dialog" aria-modal="true" aria-labelledby="inventoryReceiptTitle">
        {detailLoading ? <div className="inventory-receipt-loading">Đang tải chi tiết phiếu nhập…</div> : detailError ? <div className="inventory-receipt-loading error" role="alert">{detailError}<button type="button" className="button button-quiet" onClick={() => { setDetailError(""); }}>Đóng</button></div> : detail && <>
          <header className="inventory-receipt-dialog-heading no-print"><div><span>GEME · QUẢN LÝ KHO</span><h2 id="inventoryReceiptTitle">Phiếu nhập {detail.receiptNo}</h2><small className={`inventory-pos365-status ${detail.pos365SyncStatus === "SYNCED" ? "is-synced" : detail.pos365SyncStatus ? "is-pending" : "is-off"}`} title={detail.pos365SyncError || undefined}>POS365: {pos365SyncLabel(detail.pos365SyncStatus)}{detail.pos365SyncCode ? ` · ${detail.pos365SyncCode}` : ""}{detail.pos365SyncError ? ` · ${detail.pos365SyncError}` : ""}</small></div><div><button className="button button-quiet" type="button" onClick={() => window.print()}>▣ In phiếu</button><button className="inventory-receipt-close" type="button" onClick={() => setDetail(null)} aria-label="Đóng">×</button></div></header>
          <div className="inventory-receipt-paper">
          <div className="inventory-receipt-paper-title"><div><strong>GEME</strong><span>PHIẾU NHẬP KHO</span></div><div><b>{detail.receiptNo}</b><small>Ngày nhập: {dateTime(detail.receivedAt)}</small><small>Trạng thái: {detail.status === "COMPLETED" ? "Hoàn thành" : detail.status === "CANCELLED" ? "Đã xóa trên POS365 · tồn đã đối trừ" : detail.status}</small></div></div>
            <div className="inventory-receipt-parties"><div><small>NHÀ CUNG CẤP</small><strong>{detail.supplierName || "Không ghi nhận"}</strong></div><div><small>NGƯỜI NHẬP</small><strong>{detail.receiver || "Không ghi nhận"}</strong></div><div><small>KHO NHẬP</small><strong>{detail.warehouseName || "Kho chính"}</strong></div><div><small>THANH TOÁN</small><strong>{detail.paymentMethod || "Không ghi nhận"}</strong></div></div>
            <div className="inventory-receipt-paper-table-wrap"><table className="inventory-receipt-paper-table"><thead><tr><th>#</th><th>Sản phẩm / SKU</th><th>Phân loại / biến thể</th><th>Nhóm hàng</th><th>Số lượng / kg</th><th>Đơn giá nhập</th><th>Thành tiền</th></tr></thead><tbody>{detail.items.map((item, index) => {
              const spheres = detail.sphereItems?.filter((sphere) => sphere.productId === item.productId) || [];
              const totalSphereKg = spheres.reduce((total, sphere) => total + Number(sphere.weightKg || 0), 0);
              const physicalItemLabel = /trụ/i.test(`${item.categoryName || ""} ${item.productName}`) ? "trụ" : "quả cầu";
              return <Fragment key={item.id}>
                <tr><td>{index + 1}</td><td><strong>{item.productName}</strong><small>{item.productSku}</small></td><td>{receiptVariantLabel(item)}</td><td>{[kindName(item.kind), item.categoryName, item.stoneName].filter(Boolean).join(" · ")}</td><td>{item.quantityCarat != null ? `${kg(item.quantityCarat)} ct` : Number(item.quantityKg) > 0 ? `${kg(item.quantityKg)} kg` : amount(item.quantity)}</td><td>{item.unitCost == null ? "Chưa có dữ liệu" : `${amount(Number(item.unitCost))} ₫`}</td><td>{item.lineTotal == null ? "Chưa có dữ liệu" : `${amount(Number(item.lineTotal))} ₫`}</td></tr>
                {spheres.length > 0 && <tr className="inventory-receipt-sphere-detail-row"><td colSpan={7}><details><summary>{spheres.length} {physicalItemLabel} · tổng {kg(totalSphereKg)} kg</summary><ol>{spheres.map((sphere, sphereIndex) => <li key={sphere.id}>{sphere.label || `${physicalItemLabel} ${sphereIndex + 1}`}: <strong>{kg(sphere.weightKg)} kg</strong></li>)}</ol></details></td></tr>}
              </Fragment>;
            })}</tbody></table></div>
            <div className="inventory-receipt-calculation"><div><span>Tổng số lượng</span><strong>{amount(detail.totalQuantity)} món</strong></div>{Number(detail.totalQuantityCarat) > 0 && <div><span>Tổng carat</span><strong>{kg(detail.totalQuantityCarat)} ct</strong></div>}{Number(detail.totalQuantityKg) > 0 && <div><span>Tổng khối lượng</span><strong>{kg(detail.totalQuantityKg)} kg</strong></div>}<div><span>Tiền hàng</span><strong>{amount(Number(detail.subtotalAmount))} ₫</strong></div><div><span>Chiết khấu ({amount(Number(detail.discountPercent))}%)</span><strong>− {amount(Number(detail.discountAmount))} ₫</strong></div><div><span>VAT ({amount(Number(detail.vatPercent))}%)</span><strong>+ {amount(Number(detail.vatAmount))} ₫</strong></div><div className="grand"><span>Tổng thanh toán</span><strong>{amount(Number(detail.totalAmount))} ₫</strong></div></div>
            {(detail.note || detail.additionalNote) && <div className="inventory-receipt-notes"><strong>Ghi chú</strong>{detail.note && <p>{detail.note}</p>}{detail.additionalNote && <p>{detail.additionalNote}</p>}</div>}
            {detail.documentUrls?.length > 0 && <div className="inventory-receipt-documents"><strong>Chứng từ đính kèm</strong><div>{detail.documentUrls.map((url, index) => <a key={`${url}-${index}`} href={`${apiBaseUrl}${url}`} target="_blank" rel="noreferrer">{url.toLocaleLowerCase("vi").endsWith(".pdf") ? "PDF" : "Ảnh"} chứng từ {index + 1} · Mở</a>)}</div></div>}
            <footer className="inventory-receipt-signatures"><div>Người lập phiếu<span>{detail.receiver || ""}</span></div><div>Người giao hàng<span>{detail.supplierName || ""}</span></div><div>Người nhận hàng<span>{detail.receiver || ""}</span></div></footer>
          </div>
          <div className="inventory-receipt-dialog-actions no-print"><button className="button button-quiet" type="button" onClick={() => setDetail(null)}>Đóng</button><button className="button button-primary" type="button" onClick={() => window.print()}>▣ In phiếu nhập</button></div>
        </>}
      </section>
    </div>}
  </section>;
}
