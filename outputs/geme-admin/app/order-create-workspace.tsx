"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { getVietQrImageUrl, type BankQrSettings } from "./bank-qr";
import type { AdminProduct, ProductPriceVariant } from "./products-workspace";
import type { OfflineOrderRecord } from "./offline-pos-store";

type Customer = Record<string, any>;
type SphereItem = NonNullable<AdminProduct["sphereItems"]>[number];
type Line = { product: AdminProduct; variant?: ProductPriceVariant; sphereItem?: SphereItem; quantity: number };
type CreatedOrder = Record<string, unknown>;
type SubmitMode = "cash" | "bank-transfer-qr" | "pending";
type Props = {
  products: AdminProduct[];
  offlineOrders?: OfflineOrderRecord[];
  offline?: boolean;
  offlineStockReserves?: Record<string, number>;
  onSaveOfflineStockReserves?: (reserves: Record<string, number>) => Promise<void>;
  customers: Customer[];
  initialCustomer?: Customer | null;
  onBack: () => void;
  onCreateCustomer: (customer: { name: string; phone: string }) => Promise<Customer>;
  onCreateOrder: (order: Record<string, unknown>) => Promise<CreatedOrder>;
  onLoadBankQr: () => Promise<BankQrSettings>;
};

const money = (value: number) => `${new Intl.NumberFormat("vi-VN").format(value || 0)} ₫`;
const phoneDigits = (value: string) => value.replace(/\D/g, "");
const customerId = (customer: Customer) => String(customer.apiId || customer.id || "");

export default function OrderCreateWorkspace({ products, offlineOrders = [], offline = false, offlineStockReserves = {}, onSaveOfflineStockReserves, customers, initialCustomer, onBack, onCreateCustomer, onCreateOrder, onLoadBankQr }: Props) {
  const [customerMode, setCustomerMode] = useState<"guest" | "existing" | "new">(initialCustomer && !offline ? "existing" : "guest");
  const [customerSearch, setCustomerSearch] = useState("");
  const [selectedCustomerId, setSelectedCustomerId] = useState(initialCustomer && !offline ? customerId(initialCustomer) : "");
  const [newCustomer, setNewCustomer] = useState({ name: "", phone: "" });
  const [guest, setGuest] = useState({ name: "", phone: "" });
  const [lines, setLines] = useState<Line[]>([]);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("Tất cả");
  const [kind, setKind] = useState("Tất cả");
  const [variantChoices, setVariantChoices] = useState<Record<string, string>>({});
  const [paymentMethod, setPaymentMethod] = useState("COD");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sphereChoices, setSphereChoices] = useState<Record<string, string>>({});
  const [reserveSearch, setReserveSearch] = useState("");
  const [reserveDraft, setReserveDraft] = useState<Record<string, number>>(offlineStockReserves);
  const [reserveSaving, setReserveSaving] = useState(false);
  const [reserveMessage, setReserveMessage] = useState("");
  useEffect(() => setReserveDraft(offlineStockReserves), [offlineStockReserves]);
  const submitting = useRef(false);

  function pendingLocalQuantity(product: AdminProduct, variantId?: string, sphereItemId?: string) {
    return offlineOrders.filter((record) => record.status === "QUEUED" || record.status === "SYNCING" || record.status === "REVIEW").reduce((sum, record) => {
      const items = Array.isArray(record.payload.items) ? record.payload.items as Array<Record<string, unknown>> : [];
      return sum + items.filter((item) => String(item.productId || "") === String(product.apiId || "") && String(item.variantId || "") === String(variantId || "") && (!sphereItemId || String(item.sphereItemId || "") === sphereItemId)).reduce((quantity, item) => quantity + (Number(item.quantity) || 0), 0);
    }, 0);
  }

  function availableStock(product: AdminProduct, variant?: ProductPriceVariant) {
    const stock = variant?.stock ?? product.stock;
    const sku = variant?.sku || product.id;
    const offlineCap = offline ? Math.min(stock, Number(offlineStockReserves[sku]) || 0) : stock;
    return Math.max(0, offlineCap - pendingLocalQuantity(product, variant?.id));
  }

  function availableSpheres(product: AdminProduct) {
    const all = [...(product.sphereItems || [])].filter((item) => item.status === "AVAILABLE").sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
    const reserveCount = Math.min(all.length, Number(offlineStockReserves[product.id]) || 0);
    const selected = offline ? (reserveCount ? all.slice(-reserveCount) : []) : all;
    return selected.filter((item) => pendingLocalQuantity(product, undefined, item.id) === 0);
  }

  const availableProducts = useMemo(() => products.filter((product) => {
    const hasStock = product.sphereItems?.length ? availableSpheres(product).length > 0 : product.priceVariants?.length
      ? product.priceVariants.some((variant) => availableStock(product, variant) > 0)
      : availableStock(product) > 0;
    return hasStock && product.status !== "Đã gỡ bài";
  }), [products, offlineOrders, offline, offlineStockReserves]);
  const availableSkuCount = useMemo(() => availableProducts.reduce((total, product) => total + (
    product.sphereItems?.length ? availableSpheres(product).length : product.priceVariants?.length
      ? product.priceVariants.filter((variant) => availableStock(product, variant) > 0).length
      : availableStock(product) > 0 ? 1 : 0
  ), 0), [availableProducts, offline, offlineStockReserves, offlineOrders]);
  const categories = useMemo(() => [...new Set(availableProducts.map((product) => product.category || "Khác").filter(Boolean))].sort((a, b) => a.localeCompare(b, "vi")), [availableProducts]);
  const matchingProducts = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("vi");
    return availableProducts.filter((product) =>
      (category === "Tất cả" || product.category === category)
      && (kind === "Tất cả" || product.productType === kind)
      && (!query || `${product.name} ${product.id} ${(product.priceVariants || []).filter((variant) => availableStock(product, variant) > 0).map((variant) => variant.sku || "").join(" ")} ${product.category} ${product.subcategory}`.toLocaleLowerCase("vi").includes(query)),
    );
  }, [availableProducts, category, kind, search, offline, offlineStockReserves, offlineOrders]);
  const shownProducts = matchingProducts.slice(0, 9);
  const availableCustomers = useMemo(() => initialCustomer && !customers.some((customer) => customerId(customer) === customerId(initialCustomer)) ? [initialCustomer, ...customers] : customers, [customers, initialCustomer]);
  const matchingCustomers = useMemo(() => {
    const query = customerSearch.trim().toLocaleLowerCase("vi");
    return availableCustomers.filter((customer) => !query || `${customer.name || ""} ${customer.phone || ""} ${customer.email || ""}`.toLocaleLowerCase("vi").includes(query)).slice(0, 8);
  }, [availableCustomers, customerSearch]);
  const subtotal = lines.reduce((sum, line) => sum + (line.sphereItem?.price || line.variant?.price || line.product.price) * line.quantity, 0);
  const totalQuantity = lines.reduce((sum, line) => sum + line.quantity, 0);
  const selectedCustomer = availableCustomers.find((customer) => customerId(customer) === selectedCustomerId);
  const duplicatePhoneCustomer = customerMode === "new" && phoneDigits(newCustomer.phone).length >= 8
    ? customers.find((customer) => phoneDigits(String(customer.phone || "")) === phoneDigits(newCustomer.phone))
    : undefined;

  function selectedVariant(product: AdminProduct) {
    const stockedVariants = (product.priceVariants || []).filter((variant) => availableStock(product, variant) > 0);
    const wantedId = variantChoices[product.apiId || product.id];
    return stockedVariants.find((variant) => variant.id === wantedId) || stockedVariants[0];
  }

  const reserveTargets = products.flatMap((product) => (product.priceVariants?.length
    ? product.priceVariants.map((variant) => ({ sku: variant.sku || product.id, label: `${product.name} · ${[variant.quality, variant.beadSize].filter(Boolean).join(" · ") || variant.sku}`, stock: variant.stock }))
    : [{ sku: product.id, label: product.name, stock: product.stock }]))
    .filter((item) => item.sku && item.stock > 0)
    .filter((item) => !reserveSearch || `${item.sku} ${item.label}`.toLocaleLowerCase("vi").includes(reserveSearch.trim().toLocaleLowerCase("vi")))
    .slice(0, 40);

  async function saveReserveSettings() {
    if (!onSaveOfflineStockReserves || reserveSaving) return;
    setReserveSaving(true); setReserveMessage("");
    try { await onSaveOfflineStockReserves(reserveDraft); setReserveMessage("Đã lưu mức tồn dự phòng offline."); }
    catch (reason) { setReserveMessage(reason instanceof Error ? reason.message : "Không lưu được cấu hình tồn dự phòng."); }
    finally { setReserveSaving(false); }
  }

  function addProduct(product: AdminProduct) {
    if (product.sphereItems?.length) {
      const spheres = availableSpheres(product);
      const chosen = spheres.find((item) => item.id === sphereChoices[product.apiId || product.id]) || spheres[0];
      if (!chosen) return;
      const key = `${product.apiId || product.id}:sphere:${chosen.id}`;
      setLines((current) => current.some((line) => `${line.product.apiId || line.product.id}:sphere:${line.sphereItem?.id || ""}` === key) ? current : [...current, { product, sphereItem: chosen, quantity: 1 }]);
      return;
    }
    const variant = selectedVariant(product);
    if ((product.priceVariants?.length || 0) > 0 && !variant) return;
    const key = `${product.apiId || product.id}:${variant?.id || "base"}`;
    const cap = availableStock(product, variant);
    setLines((current) => {
      const found = current.find((line) => `${line.product.apiId || line.product.id}:${line.variant?.id || "base"}` === key);
      if (found) return current.map((line) => line === found ? { ...line, quantity: Math.min(cap, line.quantity + 1) } : line);
      return [...current, { product, variant, quantity: 1 }];
    });
  }

  function changeQuantity(line: Line, next: number) {
    if (line.sphereItem) return;
    const available = availableStock(line.product, line.variant);
    setLines((current) => current.map((item) => item === line ? { ...item, quantity: Math.max(1, Math.min(available, next)) } : item));
  }

  function changeLineVariant(line: Line, variantId: string) {
    const variant = (line.product.priceVariants || []).find((item) => item.id === variantId && availableStock(line.product, item) > 0);
    if (!variant) return;
    setLines((current) => current.map((item) => item === line ? { ...item, variant, quantity: Math.min(item.quantity, availableStock(line.product, variant)) } : item));
  }

  async function submit(mode: SubmitMode) {
    if (submitting.current) return;
    setError("");
      if (!lines.length) { setError("Chọn ít nhất một sản phẩm để tạo đơn."); return; }
      if (offline && customerMode !== "guest") { setError("Khi offline, chỉ dùng chế độ Khách lẻ để tránh ghi sai hồ sơ khách hàng."); return; }
    if (customerMode === "new" && duplicatePhoneCustomer) { setError("Số điện thoại này đã có trong Khách hàng. Hãy chọn khách hàng hiện có."); return; }
    if (customerMode === "new" && (!newCustomer.name.trim() || phoneDigits(newCustomer.phone).length < 8)) { setError("Nhập họ tên và số điện thoại hợp lệ để lưu hồ sơ khách hàng."); return; }
    if (customerMode === "existing" && !selectedCustomer) { setError("Chọn khách hàng đã có trong hệ thống."); return; }
    submitting.current = true;
    setBusy(true);
    try {
      let qrSettings: BankQrSettings | null = null;
      let networkAvailable = navigator.onLine;
      if (mode === "bank-transfer-qr" && navigator.onLine) {
        try { qrSettings = await onLoadBankQr(); }
        catch (reason) {
          const connectionError=reason instanceof Error&&/Mất kết nối|Không nhận được phản hồi|Failed to fetch|fetch failed/i.test(reason.message);
          if (navigator.onLine&&!connectionError) throw reason;
          networkAvailable=false;
        }
      }
      if (mode === "bank-transfer-qr" && networkAvailable && (!qrSettings?.enabled || !getVietQrImageUrl(qrSettings, 1, "GEME"))) {
        throw new Error("Chưa lấy được tài khoản nhận tiền từ SePay. Kiểm tra cấu hình SePay rồi thử lại.");
      }
      let linkedCustomer: Customer | undefined = customerMode === "existing" ? selectedCustomer : undefined;
      if (customerMode === "new") linkedCustomer = await onCreateCustomer({ name: newCustomer.name.trim(), phone: newCustomer.phone.trim() });
      const name = customerMode === "new" ? newCustomer.name.trim() : customerMode === "existing" ? String(linkedCustomer?.name || "") : guest.name.trim();
      const phone = customerMode === "new" ? newCustomer.phone.trim() : customerMode === "existing" ? String(linkedCustomer?.phone || "") : guest.phone.trim();
      await onCreateOrder({
        salesChannel: "STORE",
        paid: mode === "cash",
        qrPayment: mode === "bank-transfer-qr",
        customerId: !offline && linkedCustomer ? customerId(linkedCustomer) : undefined,
        customerName: name,
        phone,
        paymentMethod,
        expectedTotalAmount: subtotal,
        offlineCreatedAt: new Date().toISOString(),
        note: note.trim(),
        items: lines.map((line) => ({ productId: line.product.apiId, sku: line.product.id, variantId: line.variant?.id || undefined, sphereItemId: line.sphereItem?.id || undefined, quantityKg: line.sphereItem?.weightKg, quantity: line.quantity })),
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không thể lưu đơn hàng.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const primaryMode: SubmitMode = paymentMethod === "COD" ? "cash" : paymentMethod === "BANK_TRANSFER" ? "bank-transfer-qr" : "pending";
  const primaryLabel = paymentMethod === "COD"
    ? "Nhận tiền mặt & hoàn tất"
    : paymentMethod === "BANK_TRANSFER" ? offline ? "Lưu đơn chờ có mạng" : "Tạo mã QR chuyển khoản" : "Lưu đơn chờ thanh toán";

  return <main className="pos-order-page">
    <header className="pos-order-heading">
      <div><div className="pos-order-breadcrumb"><button type="button" onClick={onBack}>Đơn hàng</button><span>›</span><span>Tạo đơn hàng</span></div><h1>Tạo đơn hàng mới</h1><p>Dành cho khách mua trực tiếp tại cửa hàng. Chọn sản phẩm, kiểm tra thông tin và hoàn tất thanh toán.</p></div>
      <div className="pos-order-heading-actions"><span>{new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" }).format(new Date())}</span><button type="button" className="pos-order-channel">Cửa hàng⌄</button></div>
    </header>
    <div className="pos-order-layout">
      <div className="pos-order-main-column">
        {onSaveOfflineStockReserves && <details className="pos-panel pos-offline-reserve-panel" open={false}>
          <summary>Thiết lập tồn dự phòng cho máy POS offline</summary>
          <p>Chọn số lượng tối đa giữ riêng theo từng SKU. Website không thể bán phần tồn này; máy POS sẽ dùng mức đã lưu trước khi mất mạng.</p>
          <input value={reserveSearch} onChange={(event) => setReserveSearch(event.target.value)} placeholder="Tìm SKU hoặc tên sản phẩm" aria-label="Tìm SKU để cài tồn dự phòng" />
          <div className="pos-offline-reserve-list">{reserveTargets.map((target) => <label key={target.sku}><span><strong>{target.label}</strong><small>{target.sku} · hiện có {target.stock}</small></span><input type="number" min={0} max={target.stock} step={1} value={reserveDraft[target.sku] ?? 0} onChange={(event) => setReserveDraft((current) => ({ ...current, [target.sku]: Number(event.target.value) || 0 }))} aria-label={`Tồn dự phòng ${target.sku}`} /></label>)}{!reserveTargets.length && <p>Không tìm thấy SKU phù hợp.</p>}</div>
          <div className="pos-offline-reserve-actions"><span role="status">{reserveMessage}</span><button type="button" onClick={() => void saveReserveSettings()} disabled={reserveSaving || offline}>{offline ? "Cần kết nối mạng để lưu" : reserveSaving ? "Đang lưu…" : "Lưu mức dự phòng"}</button></div>
        </details>}
        <section className="pos-panel pos-customer-panel">
          <h2>Thông tin khách hàng</h2>
          <div className="pos-customer-tabs" role="tablist" aria-label="Chọn khách hàng">
            <button type="button" className={customerMode === "guest" ? "active" : ""} onClick={() => setCustomerMode("guest")}>Khách lẻ (không lưu)</button>
            <button type="button" className={customerMode === "existing" ? "active" : ""} disabled={offline} onClick={() => setCustomerMode("existing")}>Khách hàng đã có</button>
            <button type="button" className={customerMode === "new" ? "active" : ""} disabled={offline} onClick={() => setCustomerMode("new")}>＋ Tạo khách hàng mới</button>
          </div>
          {customerMode === "guest" && <div className="pos-customer-fields"><label>Họ tên (tùy chọn)<input value={guest.name} onChange={(event) => setGuest((value) => ({ ...value, name: event.target.value }))} placeholder="Nhập tên khách" /></label><label>Số điện thoại (tùy chọn)<input inputMode="tel" value={guest.phone} onChange={(event) => setGuest((value) => ({ ...value, phone: event.target.value }))} placeholder="Nhập số điện thoại" /></label><label>Ghi chú<input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Ví dụ: Khách mua trực tiếp tại cửa hàng" /></label></div>}
          {customerMode === "existing" && <div className="pos-existing-customer"><label>Tìm khách hàng<input value={customerSearch} onChange={(event) => setCustomerSearch(event.target.value)} placeholder="Tìm theo tên, số điện thoại hoặc email" /></label><div className="pos-customer-results">{matchingCustomers.map((customer) => <button type="button" key={customerId(customer)} className={selectedCustomerId === customerId(customer) ? "selected" : ""} onClick={() => setSelectedCustomerId(customerId(customer))}><strong>{customer.name}</strong><span>{customer.phone || "Chưa có số điện thoại"}{customer.email ? ` · ${customer.email}` : ""}</span></button>)}{!matchingCustomers.length && <span>Không tìm thấy khách hàng.</span>}</div>{selectedCustomer && <p className="pos-existing-selected">Đơn hàng sẽ được lưu vào hồ sơ {selectedCustomer.name} trong mục Khách hàng.</p>}</div>}
          {customerMode === "new" && <div className="pos-customer-fields pos-new-customer-fields"><label>Họ và tên *<input autoComplete="name" value={newCustomer.name} onChange={(event) => setNewCustomer((value) => ({ ...value, name: event.target.value }))} placeholder="Nhập họ tên khách hàng" /></label><label>Số điện thoại *<input inputMode="tel" autoComplete="tel" value={newCustomer.phone} onChange={(event) => setNewCustomer((value) => ({ ...value, phone: event.target.value }))} placeholder="Nhập số điện thoại" /></label><p>Không cần email để lưu hồ sơ tại cửa hàng. Khách có thể dùng số điện thoại này khi đăng ký tài khoản GEME trên web.</p></div>}
        </section>

        <section className="pos-panel pos-products-panel">
          <div className="pos-panel-heading"><div><h2>Thêm sản phẩm</h2><p>{availableSkuCount} SKU còn hàng trong kho</p></div></div>
          <div className="pos-product-filters"><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="⌕  Tìm tên sản phẩm, mã SKU, tên đá..." aria-label="Tìm sản phẩm"/><select value={category} onChange={(event) => setCategory(event.target.value)} aria-label="Lọc danh mục"><option>Tất cả</option>{categories.map((item) => <option key={item}>{item}</option>)}</select><select value={kind} onChange={(event) => setKind(event.target.value)} aria-label="Lọc loại sản phẩm"><option>Tất cả</option><option>Trang sức</option><option>Đá quý</option><option>Vật phẩm</option></select></div>
           <p className="pos-results-note">Hiển thị {shownProducts.length} / {matchingProducts.length} sản phẩm phù hợp. Tìm theo mã SKU hoặc dùng bộ lọc để tìm mã khác.</p>
          <div className="pos-product-grid">{shownProducts.map((product) => {
            const variants = (product.priceVariants || []).filter((variant) => availableStock(product, variant) > 0);
            const variant = selectedVariant(product);
            const spheres = product.sphereItems?.length ? availableSpheres(product) : [];
            const selectedSphere = spheres.find((item) => item.id === sphereChoices[product.apiId || product.id]) || spheres[0];
            return <article className="pos-product-card" key={product.apiId || product.id}>
              {product.image ? <img src={product.image} alt="" loading="lazy" /> : <span className="pos-product-placeholder">◇</span>}
              <div className="pos-product-card-copy"><strong>{product.name}</strong><small>{product.id} · {product.category || product.productType}</small>
                {variants.length > 0 && <select aria-label={`Biến thể ${product.name}`} value={variant?.id || ""} onChange={(event) => setVariantChoices((current) => ({ ...current, [product.apiId || product.id]: event.target.value }))}>{variants.map((item, index) => <option key={item.id || index} value={item.id}>{[item.quality, item.beadSize].filter(Boolean).join(" · ")} · Tồn {availableStock(product,item)}</option>)}</select>}
                {product.sphereItems?.length ? <select aria-label={`Chọn món cân kg ${product.name}`} value={selectedSphere?.id || ""} onChange={(event) => setSphereChoices((current) => ({ ...current, [product.apiId || product.id]: event.target.value }))}>{spheres.map((item) => <option key={item.id} value={item.id}>{item.weightKg} kg · {money(item.price)}</option>)}</select> : null}
                <span>{money(selectedSphere?.price || variant?.price || product.price)}</span>
              </div><button type="button" aria-label={`Thêm ${product.name}`} onClick={() => addProduct(product)} disabled={Boolean(product.sphereItems?.length && !selectedSphere)}>＋</button>
            </article>;
          })}{!shownProducts.length && <p className="pos-products-empty">Không có sản phẩm phù hợp còn hàng.</p>}</div>
        </section>

        <section className="pos-panel pos-cart-panel">
          <div className="pos-panel-heading"><div><h2>Danh sách sản phẩm đã chọn ({lines.length})</h2><p>Kiểm tra đúng mã hàng và số lượng trước khi thanh toán.</p></div></div>
          <div className="pos-cart-scroll"><table className="pos-cart-table"><thead><tr><th>#</th><th>Sản phẩm</th><th>Mã SKU</th><th>Đơn giá</th><th>Số lượng</th><th>Thành tiền</th><th></th></tr></thead><tbody>{lines.map((line, index) => { const unitPrice = line.sphereItem?.price || line.variant?.price || line.product.price; return <tr key={`${line.product.apiId || line.product.id}-${line.sphereItem?.id || line.variant?.id || "base"}-${index}`}>
            <td>{index + 1}</td><td><div className="pos-cart-product">{line.product.image && <img src={line.product.image} alt=""/>}<span><strong>{line.product.name}</strong>{line.sphereItem ? <small>{line.sphereItem.label || "Vật phẩm"} · {line.sphereItem.weightKg} kg</small> : (line.product.priceVariants?.length || 0) > 0 && <select aria-label={`Biến thể trong đơn ${line.product.name}`} value={line.variant?.id || ""} onChange={(event) => changeLineVariant(line, event.target.value)}>{(line.product.priceVariants || []).filter((item) => availableStock(line.product,item) > 0).map((item, itemIndex) => <option key={item.id || itemIndex} value={item.id}>{[item.quality, item.beadSize].filter(Boolean).join(" · ")} · {availableStock(line.product,item)} còn</option>)}</select>}</span></div></td>
            <td>{line.variant?.sku || line.product.id}</td><td>{money(unitPrice)}</td><td>{line.sphereItem ? "1 món" : <div className="pos-quantity"><button type="button" onClick={() => changeQuantity(line, line.quantity - 1)}>−</button><span>{line.quantity}</span><button type="button" onClick={() => changeQuantity(line, line.quantity + 1)} disabled={line.quantity >= availableStock(line.product,line.variant)}>＋</button></div>}</td><td>{money(unitPrice * line.quantity)}</td><td><button className="pos-remove-line" type="button" onClick={() => setLines((current) => current.filter((item) => item !== line))} aria-label={`Xóa ${line.product.name}`}>×</button></td>
          </tr>;})}{!lines.length && <tr><td colSpan={7} className="pos-cart-empty">Chưa có sản phẩm. Chọn sản phẩm ở phía trên để bắt đầu đơn.</td></tr>}</tbody></table></div>
          <div className="pos-cart-footer"><span>Tổng số lượng: <strong>{totalQuantity}</strong></span><b>Tổng tiền: {money(subtotal)}</b></div>
        </section>
      </div>

      <aside className="pos-order-sidebar">
        <section className="pos-panel"><h2>Thông tin đơn hàng</h2><label>Mã đơn hàng<input value="Tự tạo khi lưu đơn" readOnly /></label><label>Ngày tạo<input value={new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" }).format(new Date())} readOnly /></label><label>Hình thức bán<select value="STORE" disabled><option value="STORE">Bán trực tiếp tại cửa hàng</option></select></label><label>Ghi chú đơn hàng<textarea value={note} onChange={(event) => setNote(event.target.value)} placeholder="Nhập ghi chú (nếu có)..." maxLength={500} /></label></section>
        <section className="pos-panel pos-payment-panel"><h2>Phương thức thanh toán</h2>{[["COD", "Tiền mặt", "▣"], ["BANK_TRANSFER", "Chuyển khoản", "▤"], ["CREDIT_CARD", "Thẻ ngân hàng", "▱"], ["MOMO", "Ví điện tử (Momo, ZaloPay...) ", "◉"]].map(([value, label, icon]) => <label key={value}><input type="radio" name="payment" value={value} checked={paymentMethod === value} onChange={() => setPaymentMethod(value)} /><span aria-hidden="true">{icon}</span>{label}</label>)}</section>
        <section className="pos-panel pos-total-panel"><h2>Tóm tắt thanh toán</h2><div><span>Tổng tiền hàng</span><strong>{money(subtotal)}</strong></div><div><span>Giảm giá</span><strong>0 ₫</strong></div><div><span>Phí giao hàng</span><strong>0 ₫</strong></div><div className="pos-grand-total"><span>Tổng thanh toán</span><strong>{money(subtotal)}</strong></div>{error && <p className="pos-order-error" role="alert">{error}</p>}<button type="button" className="pos-pay-button" disabled={busy} onClick={() => void submit(primaryMode)}>{busy ? "ĐANG LƯU..." : primaryLabel}</button>{paymentMethod === "BANK_TRANSFER" && <p className="pos-payment-qr-note">{offline?"Mất mạng: đơn sẽ chờ đồng bộ, QR tạo sau khi có mạng. Chưa xác nhận thanh toán hoặc giao hàng.":"QR có thời hạn 15 phút. SePay chỉ xác nhận khi nhận đủ tổng tiền của đơn."}</p>}</section>
        <p className="pos-stock-note">Đơn QR được giữ hàng 15 phút. Đơn tiền mặt hoàn tất sẽ cập nhật tồn kho và lịch sử xuất hàng.</p>
      </aside>
    </div>
  </main>;
}
