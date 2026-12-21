"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiBaseUrl } from "../lib/api";
import type { AdminCategory } from "./categories-workspace";
import type { MaterialOption } from "./materials-workspace";
import { compressProductImage } from "./product-images";
import InventoryReceiptsWorkspace from "./inventory-receipts-workspace";
import { exportInventoryExcel } from "./order-excel-export";
import CutRulesDialog, { codedCutSuffix, sizeValue, type CutRule, type SizeMode } from "./gemstone-cut-rules";

type Variant = { id: string; sku?: string | null; shape?: string | null; quality: string; beadSize?: string | null; carat?: number | string | null; gemstoneQuality?: string | null; price?: number | string | null; stock: number; stockKg?: number | string | null; availableStock?: number; availableStockKg?: number | string | null; reservedStock?: number; reservedStockKg?: number | string | null; onHandStock?: number; onHandStockKg?: number | string | null };
type InventoryProduct = {
  id: string; sku: string; name: string; status: string; stock: number; stockKg?: number | string | null; stockCarat?: number | string | null; gemstoneCutCode?: string | null; gemstoneSize?: string | null; gemstoneQuality?: string | null; availableStock?: number; availableStockKg?: number | string | null; reservedStock?: number; reservedStockKg?: number | string | null; onHandStock?: number; onHandStockKg?: number | string | null; minimumStock: number; price?: number | string | null;
  kind: "JEWELRY" | "GEMSTONE" | "OTHER";
  soldThisMonth: number; category?: { id: string; name: string } | null;
  chainParentSku?: string | null; chainSizeMm?: string | null; chainQuality?: string | null; chainBeadShape?: string | null;
  gemstoneType?: { id: string; name: string } | null;
  materialOption?: { id: string; name: string; kind: "STONE" | "MATERIAL"; scope: "JEWELRY" | "GEMSTONE" | "OTHER" } | null;
  sphereQuality?: string | null;
  sphereStoneType?: { id: string; name: string; group?: { id: string; name: string } | null } | null;
  sphereItems?: Array<{ id: string; label?: string | null; weightKg: number | string; price?: number | string | null; status?: string; sortOrder?: number }>;
  images?: Array<{ url: string; alt?: string | null }>;
  variants: Variant[];
};
type InventoryStockConsistency = {
  checkedProducts: number;
  issueCount: number;
  issues: Array<{
    productId: string; sku: string; name: string; category: string; stoneGroup: string; stoneType: string; quality: string;
    problems: string[]; expectedCount: number | null; actualCount: number; expectedKg: number | null; actualKg: number;
  }>;
};
type InventoryPageResult = {
  products: InventoryProduct[];
  chainGroups?: Array<{ parentSku: string; name: string; products: InventoryProduct[] }>;
  total: number;
  page: number;
  pageSize: number;
  weightProducts: InventoryProduct[];
  categoryOptions: Array<{ id: string; name: string }>;
  stoneOptions: string[];
  summary: { total: number; available: number; low: number; empty: number };
  stockConsistency?: InventoryStockConsistency;
  recentMovements: Movement[];
};
type Movement = {
  id: string; productId?: string | null; productName: string; productSku: string; variantLabel?: string | null;
  type: "IN" | "OUT"; quantity: number; stockBefore: number; stockAfter: number;
  quantityKg?: number | string | null; stockBeforeKg?: number | string | null; stockAfterKg?: number | string | null;
  reference?: string | null; note?: string | null; createdAt: string;
};
export type Tab = "stock" | "inbound" | "receipts" | "outbound" | "history";
type Props = { categories: AdminCategory[]; materials: MaterialOption[]; initialTab: Tab; onNavigate: (tab: Tab) => void; onNotify: (message: string) => void; onCategoryCreated: (category: AdminCategory) => void };

const money = (value: number) => new Intl.NumberFormat("vi-VN").format(value);
const kg = (value: number | string | null | undefined) => new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 3 }).format(Number(value) || 0);
const gemstoneCutLabel = (code?: string | null) => code ? ({ A: "Tròn", H: "Tim", O: "Oval", R: "Chủ nhật", C: "Cus", T: "Tam giác", M: "Eclip" } as Record<string, string>)[code] || code : "Chờ xác nhận";
const gemstoneSizeLabel = (size?: string | null) => !size ? "Chưa có" : size === "FREE" ? "Freesize" : size.startsWith("D") ? `Ø ${size.slice(1).replace(/MM$/, "")} mm` : `${size.replace(/MM$/, "").replace("X", " × ")} mm`;
const dateLabel = (value: string) => new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
const stockKgOf = (product?: Pick<InventoryProduct, "stockKg"> | null) => Number(product?.stockKg || 0);
const normalizePhysicalItemLabel = (value: unknown) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLocaleLowerCase("vi").trim();
const isWeightBasedPhysicalItem = (product: Pick<InventoryProduct, "kind" | "sku" | "name" | "category">) => {
  if (product.kind !== "OTHER") return false;
  const sku = product.sku.trim().toLocaleUpperCase("en");
  const name = normalizePhysicalItemLabel(product.name);
  const category = normalizePhysicalItemLabel(product.category?.name);
  const weightedCategories = new Set(["soi", "bong", "tim", "bat tu bao", "mam", "chop ma nao", "nui da"]);
  return /^(?:CAU|TRU|H)(?:[- ]|$)/.test(sku)
    || name.includes("qua cau") || category.includes("qua cau")
    || /^tru(?: |$)/.test(name) || category === "tru"
    || name.includes("hoc") || category === "hoc"
    || ["tui tien", "trung", "kim tu thap"].includes(category)
    || weightedCategories.has(category);
};
const stockText = (product: Pick<InventoryProduct, "kind" | "stockKg" | "stockCarat" | "stock" | "sku" | "name" | "category">, stock?: number | string | null) => product.stockCarat != null ? `${kg(product.stockCarat)} ct` : isWeightBasedPhysicalItem(product) ? `${kg(stock ?? product.stockKg)} kg` : money(Number(stock ?? product.stock));
const inventoryStockText = (
  product: Pick<InventoryProduct, "kind" | "stock" | "stockKg" | "stockCarat" | "sku" | "name" | "category">,
  units?: number | null,
  weightKg?: number | string | null,
  caratValue?: number | null,
) => product.stockCarat != null ? `${kg(caratValue ?? product.stockCarat)} ct` : isWeightBasedPhysicalItem(product) ? stockText(product, weightKg ?? product.stockKg) : money(units ?? product.stock);
const isSphereStockProduct = (product: InventoryProduct) => product.kind === "OTHER" && Boolean(product.sphereStoneType || product.sphereQuality || product.sphereItems?.length);
const statusOf = (product: InventoryProduct) => product.stockCarat != null ? Number(product.stockCarat) > 0 ? "Còn hàng" : "Hết hàng" : isWeightBasedPhysicalItem(product)
  ? product.stock <= 0 || stockKgOf(product) <= 0 ? "Hết hàng" : "Còn hàng"
  : product.stock <= 0 ? "Hết hàng" : product.stock <= product.minimumStock ? "Sắp hết" : "Còn hàng";
const productKindLabel = (product: InventoryProduct) => product.kind === "GEMSTONE" ? "Đá quý" : product.kind === "OTHER" ? "Vật phẩm" : "Trang sức";
const variantLabel = (variant: Variant) => [({ ROUND: "Tròn", OVAL: "Oval", SQUARE: "Vuông" } as Record<string, string>)[String(variant.shape || "").toUpperCase()], variant.quality, variant.beadSize ? `${variant.beadSize} mm` : null, variant.carat != null ? `${variant.carat} ct` : null, variant.gemstoneQuality ? `Chất lượng ${variant.gemstoneQuality}` : null].filter(Boolean).join(" · ") || "Tiêu chuẩn";
const chainVariantLabel = (product: InventoryProduct) => {
  const size = product.chainSizeMm || product.name.match(/\b(\d+(?:[.,]\d+)?(?:\s*[x×*]\s*\d+(?:[.,]\d+)?)?)\s*mm\b/i)?.[1];
  const quality = product.chainQuality || product.name.match(/\b\d+A\+?/i)?.[0];
  const shape = product.chainBeadShape ? ({ bau: "Bầu", tru: "Trụ", bap: "Bắp", vuong: "Vuông", tron: "Tròn", "ngau nhien": "Ngẫu nhiên", thuan: "Thuôn" } as Record<string, string>)[product.chainBeadShape] || product.chainBeadShape : null;
  return [quality, shape, size ? `${size} mm` : null].filter(Boolean).join(" · ") || "Xem SKU";
};

function ChainInventoryDetails({ group, selectedId, onSelect }: { group: { parentSku: string; products: InventoryProduct[] }; selectedId: string; onSelect: (id: string) => void }) {
  return <section className="inventory-variants"><div className="inventory-subheading"><h3>Biến thể · {group.parentSku}</h3><span>{group.products.length}</span></div>
    <div className="inventory-variant-head"><span>Kích thước / phân loại</span><span>Khả dụng</span><span>Đang giữ</span><span>Tồn thực</span></div>
    {group.products.map((product) => <button type="button" className={`inventory-variant-row inventory-chain-detail ${selectedId === product.id ? "selected" : ""}`} key={product.id} onClick={() => onSelect(product.id)}>
      <span>{chainVariantLabel(product)}<small>{product.sku}</small></span><b>{money(product.availableStock ?? product.stock)}</b><b>{money(product.reservedStock ?? 0)}</b><b>{money(product.onHandStock ?? product.stock)}</b>
    </button>)}
  </section>;
}
const stoneNameOf = (product: InventoryProduct) => product.kind === "GEMSTONE"
  ? product.gemstoneType?.name || product.materialOption?.name || ""
  : product.sphereStoneType?.name || (product.materialOption?.kind === "STONE" ? product.materialOption.name : "");
const tabTitle: Record<Tab, string> = { stock: "Tồn kho sản phẩm", inbound: "Nhập hàng", receipts: "Phiếu nhập", outbound: "Xuất kho", history: "Lịch sử tồn kho" };

function SphereInventoryBreakdown({ product, compact = false }: { product: InventoryProduct; compact?: boolean }) {
  if (!isSphereStockProduct(product)) return null;
  const items = [...(product.sphereItems || [])].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  const available = items.filter((item) => item.status === "AVAILABLE" || !item.status);
  const unavailable = items.length - available.length;

  return <details className="inventory-sphere-dropdown">
    <summary>{compact ? `${items.length} món · ${stockText(product)}` : `Từng món · ${items.length} món · ${stockText(product)}`}</summary>
    <div>
      {!compact && <p><b>{product.sphereStoneType?.group?.name || "Nhóm đá chưa xác định"}</b> → <b>{product.sphereStoneType?.name || "Loại đá chưa xác định"}</b> → <b>{product.sphereQuality || "Chất lượng chưa xác định"}</b></p>}
      {items.length ? items.map((item, index) => <span key={item.id}><b>{item.label || `Món ${index + 1}`}</b><em>{kg(item.weightKg)} kg{item.status && item.status !== "AVAILABLE" ? ` · ${item.status}` : ""}</em></span>) : <p>Chưa có dữ liệu từng món. Không thể điều chỉnh trực tiếp; hãy bổ sung qua phiếu nhập.</p>}
      {!compact && <small>{available.length} món đang khả dụng{unavailable ? ` · ${unavailable} món đã bán/không khả dụng` : ""}</small>}
    </div>
  </details>;
}

function WeightInventoryHierarchy({ products, onSelectProduct }: { products: InventoryProduct[]; onSelectProduct: (product: InventoryProduct) => void }) {
  const eligible = products.filter((product) => isWeightBasedPhysicalItem(product) && isSphereStockProduct(product));
  const unassigned = products.filter((product) => isWeightBasedPhysicalItem(product) && !isSphereStockProduct(product));
  if (!eligible.length && !unassigned.length) return null;

  const categories = new Map<string, Map<string, Map<string, InventoryProduct[]>>>();
  for (const product of eligible) {
    const categoryName = product.category?.name || "Vật phẩm chưa phân danh mục";
    const groupName = product.sphereStoneType?.group?.name || "Nhóm đá chưa xác định";
    const typeName = product.sphereStoneType?.name || "Loại đá chưa xác định";
    const groups = categories.get(categoryName) || new Map<string, Map<string, InventoryProduct[]>>();
    const types = groups.get(groupName) || new Map<string, InventoryProduct[]>();
    const qualities = types.get(typeName) || [];
    qualities.push(product);
    types.set(typeName, qualities);
    groups.set(groupName, types);
    categories.set(categoryName, groups);
  }

  const productsKg = (rows: InventoryProduct[]) => rows.reduce((sum, product) => sum + Number(product.availableStockKg ?? product.stockKg ?? 0), 0);
  const productsCount = (rows: InventoryProduct[]) => rows.reduce((sum, product) => sum + Number(product.availableStock ?? product.stock ?? 0), 0);

  return <section className="inventory-kg-hierarchy">
    <div className="inventory-panel-title"><div><h2>Tồn kho vật phẩm theo kg</h2><p>Mở danh mục → nhóm đá → loại đá để xem từng chất lượng; mở chất lượng để xem từng quả/trụ và số kg. Tổng kg được cộng từ các món bên dưới.</p></div></div>
    {unassigned.length > 0 && <p className="inventory-kg-warning">{unassigned.length} sản phẩm tính theo kg chưa có phân cấp chất lượng và danh sách từng món, nên chưa thể đối chiếu theo cây tồn kho này.</p>}
    {[...categories.entries()].map(([categoryName, groups]) => {
      const allProducts = [...groups.values()].flatMap((types) => [...types.values()].flat());
      return <details className="inventory-kg-category" key={categoryName} open>
        <summary><strong>{categoryName}</strong><span>{groups.size} nhóm đá · {allProducts.length} chất lượng SKU</span></summary>
        {[...groups.entries()].map(([groupName, types]) => {
          const groupProducts = [...types.values()].flat();
          return <details className="inventory-kg-group" key={groupName}>
            <summary><strong>{groupName}</strong><span>{kg(productsKg(groupProducts))} kg · {productsCount(groupProducts)} món</span></summary>
            {[...types.entries()].map(([typeName, qualityProducts]) => <details className="inventory-kg-type" key={typeName}>
              <summary><strong>{typeName}</strong><span>{kg(productsKg(qualityProducts))} kg · {productsCount(qualityProducts)} món</span></summary>
              {qualityProducts.map((product) => <details className="inventory-kg-quality" key={product.id}>
                <summary><strong>{product.sphereQuality || product.name}</strong><span>{kg(product.availableStockKg ?? product.stockKg)} kg · {money(product.availableStock ?? product.stock)} quả</span></summary>
                <div className="inventory-kg-items">
                  <div><small>SKU: {product.sku}</small><button type="button" onClick={() => onSelectProduct(product)}>Mở hồ sơ tồn kho</button></div>
                  {(product.sphereItems || []).length ? product.sphereItems!.map((item, index) => <span key={item.id}><b>{item.label || `Quả ${index + 1}`}</b><em>{kg(item.weightKg)} kg</em></span>) : <p>Chưa có danh sách khối lượng từng quả.</p>}
                </div>
              </details>)}
            </details>)}
          </details>;
        })}
      </details>;
    })}
  </section>;
}

function normalizeReceiptProductSearch(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLocaleLowerCase("vi").trim();
}

function ReceiptProductPicker({ products, selectedProduct, selectedVariant, onSelect, label }: {
  products: InventoryProduct[];
  selectedProduct?: InventoryProduct;
  selectedVariant?: Variant;
  onSelect: (product: InventoryProduct, variant?: Variant) => void;
  label: string;
}) {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const normalizedSearch = normalizeReceiptProductSearch(search);
  const matches = useMemo<Array<{ product: InventoryProduct; variant?: Variant }>>(() => {
    if (!normalizedSearch) return [] as Array<{ product: InventoryProduct; variant?: Variant }>;

    const skuMatches: Array<{ product: InventoryProduct; variant?: Variant; exact: boolean }> = [];
    for (const product of products) {
      const productSku = normalizeReceiptProductSearch(product.sku);
      if (productSku.includes(normalizedSearch)) skuMatches.push({ product, exact: productSku === normalizedSearch });
      for (const variant of product.variants) {
        const variantSku = normalizeReceiptProductSearch(variant.sku || "");
        if (variantSku && variantSku.includes(normalizedSearch)) skuMatches.push({ product, variant, exact: variantSku === normalizedSearch });
      }
    }
    if (skuMatches.length) return skuMatches.sort((a, b) => Number(b.exact) - Number(a.exact)).slice(0, 20);

    return products.filter((product) => normalizeReceiptProductSearch([
      product.name,
      product.category?.name,
      stoneNameOf(product),
      ...product.variants.map(variantLabel),
    ].join(" ")).includes(normalizedSearch)).slice(0, 20).map((product) => ({ product }));
  }, [normalizedSearch, products]);

  const selectedSku = selectedVariant?.sku || selectedProduct?.sku;
  const selectMatch = (match: { product: InventoryProduct; variant?: Variant }) => {
    onSelect(match.product, match.variant);
    setSearch("");
    setOpen(false);
  };

  return <div className="receipt-product-picker">
    <input
      type="search"
      role="combobox"
      aria-label={label}
      aria-expanded={open}
      aria-autocomplete="list"
      value={open ? search : selectedProduct ? `${selectedProduct.name} · ${selectedSku}` : search}
      placeholder="Tìm theo SKU, tên sản phẩm, loại đá…"
      readOnly={Boolean(selectedProduct) && !open}
      aria-haspopup="listbox"
      onFocus={() => {
        if (!open) {
          setSearch("");
          setOpen(true);
        }
      }}
      onChange={(event) => { setSearch(event.target.value); setOpen(true); }}
      onBlur={() => window.setTimeout(() => { setOpen(false); setSearch(""); }, 120)}
      onKeyDown={(event) => {
        if (event.key === "Escape") setOpen(false);
        if (event.key === "Enter" && open && matches[0]) {
          event.preventDefault();
          selectMatch(matches[0]);
        }
      }}
    />
    {selectedProduct && !open && <small className="receipt-product-picker-meta">SKU {selectedSku || selectedProduct.sku} · {[categoryForReceiptProduct(selectedProduct), stoneNameOf(selectedProduct)].filter(Boolean).join(" · ")}</small>}
    {open && <div className="receipt-product-picker-results" role="listbox" aria-label="Kết quả sản phẩm">
      {!normalizedSearch ? <p>Nhập SKU hoặc tên để lọc sản phẩm trong kho.</p> : matches.length ? <>
        {matches.map((match) => {
          const sku = match.variant?.sku || match.product.sku;
          return <button key={`${match.product.id}:${match.variant?.id || "product"}`} type="button" role="option" aria-selected="false" onMouseDown={(event) => event.preventDefault()} onClick={() => selectMatch(match)}>
            <strong>{match.product.name}</strong>
            <small>SKU {sku}{match.variant ? ` · ${variantLabel(match.variant)}` : ""}</small>
        <small>{[categoryForReceiptProduct(match.product), stoneNameOf(match.product), `Tồn ${stockText(match.product, match.variant?.stock ?? (isWeightBasedPhysicalItem(match.product) ? match.product.stockKg : match.product.stock))}`].filter(Boolean).join(" · ")}</small>
          </button>;
        })}
        {matches.length === 20 && <small className="receipt-product-picker-limit">Đang hiển thị tối đa 20 kết quả. Hãy nhập thêm ký tự để lọc chính xác hơn.</small>}
      </> : <p>Không tìm thấy sản phẩm hoặc SKU phù hợp.</p>}
    </div>}
  </div>;
}

type ReceiptProductMatch = { product: InventoryProduct; variant?: Variant };

function ExistingReceiptProductDialog({ products, onClose, onSelect }: {
  products: InventoryProduct[];
  onClose: () => void;
  onSelect: (product: InventoryProduct, variant?: Variant) => void;
}) {
  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState<"" | InventoryProduct["kind"]>("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [stoneFilter, setStoneFilter] = useState("");
  const normalizedSearch = normalizeReceiptProductSearch(search);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  const kindProducts = useMemo(
    () => products.filter((product) => !kindFilter || product.kind === kindFilter),
    [kindFilter, products],
  );
  const categoryOptions = useMemo(() => {
    const options = new Map<string, string>();
    for (const product of kindProducts) {
      options.set(product.category?.id || "__uncategorized__", product.category?.name || "Chưa có danh mục");
    }
    return [...options].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "vi"));
  }, [kindProducts]);
  const categoryProducts = useMemo(
    () => kindProducts.filter((product) => !categoryFilter || (product.category?.id || "__uncategorized__") === categoryFilter),
    [categoryFilter, kindProducts],
  );
  const stoneOptions = useMemo(() => {
    const options = new Set<string>();
    for (const product of categoryProducts) options.add(stoneNameOf(product) || product.materialOption?.name || "__no_stone__");
    return [...options].sort((a, b) => a.localeCompare(b, "vi"));
  }, [categoryProducts]);
  const filteredProducts = useMemo(
    () => categoryProducts.filter((product) => !stoneFilter || (stoneNameOf(product) || product.materialOption?.name || "__no_stone__") === stoneFilter),
    [categoryProducts, stoneFilter],
  );
  const matches = useMemo<ReceiptProductMatch[]>(() => {
    const result: Array<ReceiptProductMatch & { exactSku: boolean; prefixSku: boolean }> = [];
    for (const product of filteredProducts) {
      const productSku = normalizeReceiptProductSearch(product.sku);
      const productText = normalizeReceiptProductSearch([
        product.name,
        product.category?.name,
        stoneNameOf(product),
        product.materialOption?.name,
        ...product.variants.map(variantLabel),
      ].join(" "));
      const productSkuMatch = Boolean(normalizedSearch && productSku.includes(normalizedSearch));
      const productTextMatch = Boolean(normalizedSearch && productText.includes(normalizedSearch));
      if (product.variants.length) {
        for (const variant of product.variants) {
          const variantSku = normalizeReceiptProductSearch(variant.sku || "");
          const variantSkuMatch = Boolean(normalizedSearch && variantSku.includes(normalizedSearch));
          if (normalizedSearch && !variantSkuMatch && !productSkuMatch && !productTextMatch) continue;
          result.push({ product, variant, exactSku: Boolean(normalizedSearch && variantSku === normalizedSearch), prefixSku: Boolean(normalizedSearch && variantSku.startsWith(normalizedSearch)) });
        }
      } else {
        if (normalizedSearch && !productSkuMatch && !productTextMatch) continue;
        result.push({ product, exactSku: Boolean(normalizedSearch && productSku === normalizedSearch), prefixSku: Boolean(normalizedSearch && productSku.startsWith(normalizedSearch) && productSku !== normalizedSearch) });
      }
    }
    if (normalizedSearch) result.sort((a, b) => Number(b.exactSku) - Number(a.exactSku) || Number(b.prefixSku) - Number(a.prefixSku));
    return result.slice(0, 60).map(({ product, variant }) => ({ product, variant }));
  }, [filteredProducts, normalizedSearch]);

  return <div className="inventory-modal-backdrop receipt-existing-product-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="inventory-modal receipt-existing-product-modal" role="dialog" aria-modal="true" aria-labelledby="existingReceiptProductTitle">
      <header><div><span className="inventory-eyebrow">NHẬP KHO</span><h2 id="existingReceiptProductTitle">Chọn sản phẩm có sẵn</h2><p>Lọc theo nhóm, danh mục, loại đá hoặc tìm trực tiếp bằng tên và SKU.</p></div><button type="button" onClick={onClose} aria-label="Đóng">×</button></header>
      <label className="receipt-existing-product-search"><span>Tìm theo tên hoặc SKU</span><input autoFocus type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Ví dụ: NSSREM110, nhẫn Topaz…"/></label>
      <div className="receipt-existing-product-filters">
        <label>Nhóm sản phẩm<select value={kindFilter} onChange={(event) => { setKindFilter(event.target.value as "" | InventoryProduct["kind"]); setCategoryFilter(""); setStoneFilter(""); }}><option value="">Tất cả nhóm</option><option value="JEWELRY">Trang sức</option><option value="GEMSTONE">Đá quý</option><option value="OTHER">Vật phẩm</option></select></label>
        <label>Danh mục<select value={categoryFilter} onChange={(event) => { setCategoryFilter(event.target.value); setStoneFilter(""); }}><option value="">Tất cả danh mục</option>{categoryOptions.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}</select></label>
        <label>Loại đá / chất liệu<select value={stoneFilter} onChange={(event) => setStoneFilter(event.target.value)}><option value="">Tất cả loại đá / chất liệu</option>{stoneOptions.map((name) => <option key={name} value={name}>{name === "__no_stone__" ? "Chưa phân loại" : name}</option>)}</select></label>
      </div>
      <div className="receipt-existing-product-results-heading"><strong>Kết quả phù hợp</strong><span>{matches.length}{matches.length === 60 ? "+ SKU" : " SKU"}</span></div>
      <div className="receipt-existing-product-results" role="listbox" aria-label="Danh sách sản phẩm có sẵn">
        {matches.length ? matches.map(({ product, variant }) => {
          const sku = variant?.sku || product.sku;
          const stock = variant?.stock ?? product.stock;
          return <button key={`${product.id}:${variant?.id || "product"}`} type="button" role="option" aria-selected="false" onClick={() => onSelect(product, variant)}>
            <span><strong>{product.name}</strong><small>{variant ? variantLabel(variant) : productKindLabel(product)} · {categoryForReceiptProduct(product)}</small></span>
        <span><b>{sku}</b><small>{stoneNameOf(product) || product.materialOption?.name || "Chưa phân loại"} · Tồn {stockText(product, isWeightBasedPhysicalItem(product) ? product.stockKg : stock)}</small></span>
          </button>;
        }) : <p>{normalizedSearch ? "Không tìm thấy sản phẩm hoặc SKU phù hợp với bộ lọc." : "Không có sản phẩm phù hợp với bộ lọc hiện tại."}</p>}
      </div>
      <footer><span>Chọn một SKU để thêm vào phiếu nhập.</span><button type="button" className="button button-quiet" onClick={onClose}>Đóng</button></footer>
    </section>
  </div>;
}

function categoryForReceiptProduct(product: InventoryProduct) {
  return product.category?.name || (product.kind === "GEMSTONE" ? "Đá quý" : product.kind === "OTHER" ? "Vật phẩm" : "Trang sức");
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${apiBaseUrl}/${path}`, { ...init, cache: "no-store", headers: { "Content-Type": "application/json", ...init?.headers } });
  if (!response.ok) {
    let message = `API trả về lỗi ${response.status}.`;
    try { const body = await response.json(); message = Array.isArray(body.message) ? body.message.join(" ") : body.message || message; } catch { /* empty response */ }
    throw new Error(message);
 }
  return response.json() as Promise<T>;
}

function parseCsvDocument(source: string) {
  const text = source.replace(/^\uFEFF/, "");
  const firstLine = text.split(/\r?\n/, 1)[0] || "";
  let quoted = false;
  let commaCount = 0;
  let semicolonCount = 0;
  for (let index = 0; index < firstLine.length; index += 1) {
    const character = firstLine[index];
    if (character === '"') {
      if (quoted && firstLine[index + 1] === '"') index += 1;
      else quoted = !quoted;
    } else if (!quoted && character === ",") commaCount += 1;
    else if (!quoted && character === ";") semicolonCount += 1;
  }
  const delimiter = semicolonCount > commaCount ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '"') {
      if (quoted && text[index + 1] === '"') { field += '"'; index += 1; }
      else quoted = !quoted;
    } else if (!quoted && character === delimiter) { row.push(field.trim()); field = ""; }
    else if (!quoted && (character === "\n" || character === "\r")) {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      row.push(field.trim());
      if (row.some((cell) => cell !== "")) rows.push(row);
      row = []; field = "";
    } else field += character;
  }
  row.push(field.trim());
  if (row.some((cell) => cell !== "")) rows.push(row);
  return rows;
}

function csvMoney(value: string | undefined) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  const normalized = raw.replace(/[^0-9-]/g, "");
  if (!normalized || !/^-?\d+$/.test(normalized)) throw new Error(`Giá trị tiền trong CSV không hợp lệ: ${raw}`);
  const amount = Number(normalized);
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > 1_000_000_000_000) throw new Error(`Giá trị tiền trong CSV vượt giới hạn: ${raw}`);
  return amount || null;
}

export default function InventoryWorkspace({ categories, materials, initialTab, onNavigate, onNotify, onCategoryCreated }: Props) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [products, setProducts] = useState<InventoryProduct[]>([]);
  const [inventoryPageData, setInventoryPageData] = useState<InventoryPageResult | null>(null);
  const [inventoryPageReloadKey, setInventoryPageReloadKey] = useState(0);
  const [stockConsistency, setStockConsistency] = useState<InventoryStockConsistency | null>(null);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [stoneFilter, setStoneFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [selectedRows, setSelectedRows] = useState<string[]>([]);
  const [expandedVariantIds, setExpandedVariantIds] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [saving, setSaving] = useState(false);
  const [editingMinimum, setEditingMinimum] = useState(false);
  const [minimumDraft, setMinimumDraft] = useState("5");
  const [resetOpen, setResetOpen] = useState(false);
  const [resetScope, setResetScope] = useState<"ALL" | "SELECTED">("ALL");
  const [resetPreview, setResetPreview] = useState<{ selectedProductCount: number; affectedProductCount: number; skuCount: number; totalQuantity: number } | null>(null);
  const [resetPreviewLoading, setResetPreviewLoading] = useState(false);
  const [resetPreviewError, setResetPreviewError] = useState("");
  const [resetPreviewAttempt, setResetPreviewAttempt] = useState(0);
  const [resetNote, setResetNote] = useState("");
  const [resetConfirmation, setResetConfirmation] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<InventoryProduct | null>(null);
  const [deleteReason, setDeleteReason] = useState("");
  const [deleteConfirmation, setDeleteConfirmation] = useState("");

  const loadAllProducts = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await request<{ products: InventoryProduct[]; recentMovements: Movement[]; stockConsistency?: InventoryStockConsistency }>("inventory");
      setProducts(data.products || []);
      setMovements(data.recentMovements || []);
      setStockConsistency(data.stockConsistency || null);
      setSelectedId((current) => current && data.products.some((product) => product.id === current) ? current : data.products[0]?.id || "");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không tải được tồn kho.");
    } finally { setLoading(false); }
  }, []);

  const reload = async () => {
    if (tab === "stock") {
      setInventoryPageReloadKey((value) => value + 1);
      return;
    }
    await loadAllProducts();
  };

  useEffect(() => {
    if (tab === "inbound" || tab === "outbound" || tab === "history") void loadAllProducts();
  }, [tab, loadAllProducts]);
  useEffect(() => { setTab(initialTab); setPage(1); }, [initialTab]);
  const selectedResetIds = selectedRows.join(",");
  useEffect(() => {
    if (!resetOpen) return;
    let active = true;
    setResetPreview(null);
    setResetPreviewError("");
    setResetPreviewLoading(true);
    void request<{ selectedProductCount: number; affectedProductCount: number; skuCount: number; totalQuantity: number }>("inventory/reset/preview", {
      method: "POST", body: JSON.stringify({ scope: resetScope, productIds: resetScope === "SELECTED" ? selectedResetIds.split(",").filter(Boolean) : [] }),
      }).then((result) => { if (active) setResetPreview(result); })
      .catch((cause) => { if (active) setResetPreviewError(cause instanceof Error ? cause.message : "Không xem trước được phạm vi reset."); })
      .finally(() => { if (active) setResetPreviewLoading(false); });
    return () => { active = false; };
  }, [resetOpen, resetScope, selectedResetIds, resetPreviewAttempt]);

  useEffect(() => {
    if (tab !== "stock") return;
    let active = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError("");
      const params = new URLSearchParams({ page: String(page), groupChains: "true" });
      if (search.trim()) params.set("search", search.trim());
      if (kindFilter) params.set("kind", kindFilter);
      if (categoryFilter) params.set("categoryId", categoryFilter);
      if (stoneFilter) params.set("stone", stoneFilter);
      if (statusFilter) params.set("status", statusFilter);
      void request<InventoryPageResult>(`inventory/list?${params.toString()}`)
        .then((result) => {
          if (!active) return;
          setInventoryPageData(result);
          setStockConsistency(result.stockConsistency || null);
          setMovements(result.recentMovements || []);
          setSelectedId((current) => current && [...result.products, ...result.weightProducts, ...(result.chainGroups || []).flatMap((group) => group.products)].some((product) => product.id === current)
            ? current
            : result.products[0]?.id || result.weightProducts[0]?.id || "");
        })
        .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Không tải được tồn kho."); })
        .finally(() => { if (active) setLoading(false); });
    }, search.trim() ? 180 : 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [tab, page, search, kindFilter, categoryFilter, stoneFilter, statusFilter, inventoryPageReloadKey]);

  const filtered = inventoryPageData?.products || [];
  const weightProducts = inventoryPageData?.weightProducts || [];
  const stoneOptions = inventoryPageData?.stoneOptions || [];
  const categoryOptions = inventoryPageData?.categoryOptions || [];
  const totalFiltered = inventoryPageData?.total || 0;
  const pageSize = inventoryPageData?.pageSize || 10;
  const pageCount = Math.max(1, Math.ceil(totalFiltered / pageSize));
  const pageRows = filtered;
  const chainGroups = inventoryPageData?.chainGroups || [];
  const chainByFirstId = new Map(chainGroups.map((group) => [group.products[0].id, group]));
  const selectablePageProducts = pageRows.flatMap((product) => chainByFirstId.get(product.id)?.products || [product]);
  useEffect(() => {
    if (tab === "stock" && inventoryPageData && page > pageCount) setPage(pageCount);
  }, [tab, inventoryPageData, page, pageCount]);
  const groupedPageRows = useMemo(() => [...pageRows].sort((a, b) => {
    const groupA = `${productKindLabel(a)} · ${stoneNameOf(a) || "Chưa gắn loại đá"}`;
    const groupB = `${productKindLabel(b)} · ${stoneNameOf(b) || "Chưa gắn loại đá"}`;
    return groupA.localeCompare(groupB, "vi") || a.name.localeCompare(b.name, "vi");
  }), [pageRows]);
  const selected = selectablePageProducts.find((product) => product.id === selectedId)
    || weightProducts.find((product) => product.id === selectedId)
    || filtered[0]
    || weightProducts[0];
  const selectedChain = chainGroups.find((group) => group.products.some((product) => product.id === selected?.id));
  const resetSkuCount = resetPreview?.skuCount || 0;
  const resetUnitCount = resetPreview?.totalQuantity || 0;
  const summary = inventoryPageData?.summary || { total: 0, available: 0, low: 0, empty: 0 };
  const selectedMovements = movements.filter((movement) => movement.productId === selected?.id).slice(0, 5);
  const saveMinimum = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      const updated = await request<InventoryProduct>(`inventory/products/${encodeURIComponent(selected.id)}/minimum-stock`, { method: "PATCH", body: JSON.stringify({ minimumStock: Number(minimumDraft) }) });
      setProducts((current) => current.map((product) => product.id === updated.id ? { ...product, minimumStock: updated.minimumStock } : product));
      if (tab === "stock") setInventoryPageReloadKey((value) => value + 1);
      setEditingMinimum(false);
      onNotify("Đã cập nhật mức tồn kho tối thiểu.");
    } catch (cause) { onNotify(cause instanceof Error ? cause.message : "Không thể lưu mức tồn tối thiểu."); }
    finally { setSaving(false); }
  };

  const openReset = () => {
    setResetScope(selectedRows.length ? "SELECTED" : "ALL");
    setResetNote("");
    setResetConfirmation("");
    setResetOpen(true);
  };

  const submitReset = async () => {
    if (!resetPreview || !resetNote.trim() || resetConfirmation !== "RESET" || (resetScope === "SELECTED" && !selectedRows.length)) return;
    setSaving(true);
    try {
      const result = await request<{ issueNo: string; resetSummary?: { productCount: number; skuCount: number; totalQuantity: number } }>("inventory/reset", {
        method: "POST", body: JSON.stringify({ scope: resetScope, productIds: resetScope === "SELECTED" ? selectedRows : [], note: resetNote, confirmation: resetConfirmation, expectedProductCount: resetPreview?.affectedProductCount, expectedSkuCount: resetPreview?.skuCount, expectedTotalQuantity: resetPreview?.totalQuantity }),
      });
      setResetOpen(false);
      setSelectedRows([]);
      onNotify(`Đã điều chỉnh ${money(result.resetSummary?.totalQuantity || 0)} cái từ ${money(result.resetSummary?.productCount || 0)} sản phẩm (${money(result.resetSummary?.skuCount || 0)} SKU). Phiếu ${result.issueNo} đã lưu; POS sẽ nhận tồn theo cấu hình đồng bộ.`);
      await reload();
    } catch (cause) { onNotify(cause instanceof Error ? cause.message : "Không thể reset kho."); }
    finally { setSaving(false); }
  };

  const submitHardDelete = async () => {
    if (!deleteTarget || !deleteReason.trim() || deleteConfirmation !== deleteTarget.sku) return;
    setSaving(true);
    try {
      const result = await request<{ adjustmentIssueNo?: string | null }>(`products/${encodeURIComponent(deleteTarget.id)}`, {
        method: "DELETE", body: JSON.stringify({ reason: deleteReason }),
      });
      setDeleteTarget(null);
      setDeleteReason("");
      setDeleteConfirmation("");
      setSelectedRows((current) => current.filter((id) => id !== deleteTarget.id));
      onNotify(result.adjustmentIssueNo
        ? `Đã xóa SKU khỏi hệ thống; tồn cũ được ghi vào phiếu ${result.adjustmentIssueNo}. Lịch sử cũ được giữ.`
        : "Đã xóa SKU khỏi hệ thống. Lịch sử phiếu và đơn hàng được giữ.");
      await reload();
    } catch (cause) { onNotify(cause instanceof Error ? cause.message : "Không thể xóa SKU."); }
    finally { setSaving(false); }
  };

  const exportExcel = async () => {
    const params = new URLSearchParams({ all: "true" });
    if (search.trim()) params.set("search", search.trim());
    if (kindFilter) params.set("kind", kindFilter);
    if (categoryFilter) params.set("categoryId", categoryFilter);
    if (stoneFilter) params.set("stone", stoneFilter);
    if (statusFilter) params.set("status", statusFilter);
    try {
      const result = await request<{ products: InventoryProduct[] }>(`inventory/list?${params.toString()}`);
      exportInventoryExcel(result.products.map((product) => ({
        ...product,
        isWeightBased: isWeightBasedPhysicalItem(product),
        status: statusOf(product),
      })), {
        kind: kindFilter ? productKindLabel({ kind: kindFilter } as InventoryProduct) : "",
        category: categoryOptions.find((category) => category.id === categoryFilter)?.name || "",
        stoneType: stoneFilter,
        status: statusFilter,
        search,
      });
    } catch (cause) {
      onNotify(cause instanceof Error ? cause.message : "Không thể xuất báo cáo tồn kho.");
    }
  };

  const toggleRow = (id: string) => setSelectedRows((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  const toggleGroup = (ids: string[]) => setSelectedRows((current) => ids.every((id) => current.includes(id)) ? current.filter((id) => !ids.includes(id)) : [...new Set([...current, ...ids])]);
  const toggleAll = () => setSelectedRows((current) => selectablePageProducts.every((product) => current.includes(product.id)) ? current.filter((id) => !selectablePageProducts.some((product) => product.id === id)) : [...new Set([...current, ...selectablePageProducts.map((product) => product.id)])]);

  return <div className="inventory-workspace">
    <header className="inventory-heading">
      <div><span className="inventory-eyebrow">KHO HÀNG GEME</span><h1>{tab === "outbound" ? "Xuất kho" : "Quản lý tồn kho"}</h1><p>{tab === "outbound" ? "Theo dõi và quản lý các sản phẩm đã xuất kho cho đơn hàng, khách lẻ hoặc mục đích khác." : "Theo dõi số lượng tồn kho, nhập/xuất và quản lý hàng hóa trong kho. Thao tác tại đây không thay đổi trạng thái đăng bán trên website."}</p></div>
      {(tab !== "outbound" && tab !== "receipts") && <div className="inventory-heading-actions"><span className="inventory-date">▣&nbsp; {new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(new Date().getFullYear(), new Date().getMonth(), 1))} – {new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date())}</span><button className="button button-quiet" onClick={exportExcel}>⇩&nbsp; Xuất Excel</button></div>}
    </header>

    <div className="inventory-tabs" role="tablist">{(["stock", "inbound", "receipts", "outbound", "history"] as Tab[]).map((item) => <button key={item} role="tab" aria-selected={tab === item} className={tab === item ? "active" : ""} onClick={() => { setTab(item); onNavigate(item); }}>{tabTitle[item]}</button>)}</div>

    {(tab === "stock" || tab === "history") && <section className="inventory-stats">
      <article className="inventory-stat"><span className="inventory-stat-icon mint">◇</span><div><small>Tổng sản phẩm</small><strong>{loading ? "—" : money(summary.total)}</strong><em>Trong danh mục quản lý</em></div></article>
      <article className="inventory-stat"><span className="inventory-stat-icon green">▣</span><div><small>Sản phẩm còn hàng</small><strong>{loading ? "—" : money(summary.available)}</strong><em>Tồn trên mức tối thiểu</em></div></article>
      <article className="inventory-stat"><span className="inventory-stat-icon amber">⚠</span><div><small>Sắp hết hàng</small><strong>{loading ? "—" : money(summary.low)}</strong><em>Theo mức tối thiểu từng sản phẩm</em></div></article>
      <article className="inventory-stat"><span className="inventory-stat-icon red">⊘</span><div><small>Hết hàng</small><strong>{loading ? "—" : money(summary.empty)}</strong><em>Cần nhập thêm</em></div></article>
    </section>}

    {error && <div className="inventory-error" role="alert">{error}<button onClick={() => void reload()}>Thử tải lại</button></div>}
    {tab === "history" ? <section className="inventory-history-panel"><div className="inventory-panel-title"><div><h2>Lịch sử nhập / xuất kho</h2><p>Các điều chỉnh đã được ghi trong database.</p></div><button className="button button-quiet" onClick={() => void reload()}>Làm mới</button></div><MovementTable movements={movements} empty={loading ? "Đang tải lịch sử…" : "Chưa có lượt nhập hoặc xuất kho."}/></section> : tab === "receipts" ? <InventoryReceiptsWorkspace /> : tab === "inbound" ? <InboundReceiptPage products={products} categories={categories} materials={materials} onCategoryCreated={onCategoryCreated} onCancel={() => { setTab("stock"); onNavigate("stock"); }} onComplete={async () => { await reload(); setTab("stock"); onNavigate("stock"); }} onNotify={onNotify}/> : tab === "outbound" ? <OutboundIssuePage products={products} onCancel={() => { setTab("stock"); onNavigate("stock"); }} onComplete={async () => { await reload(); }} onNotify={onNotify}/> : <>
      <div className="inventory-toolbar"><label className="inventory-search"><span>⌕</span><input type="search" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Tìm theo tên sản phẩm, mã SKU, mã vạch..."/></label><label className="inventory-filter">Nhóm sản phẩm<select value={kindFilter} onChange={(event) => { setKindFilter(event.target.value); setCategoryFilter(""); setStoneFilter(""); setPage(1); setSelectedRows([]); }}><option value="">Tất cả nhóm hàng</option><option value="JEWELRY">Trang sức</option><option value="GEMSTONE">Đá quý</option><option value="OTHER">Vật phẩm</option></select></label><label className="inventory-filter">Danh mục<select value={categoryFilter} onChange={(event) => { setCategoryFilter(event.target.value); setStoneFilter(""); setPage(1); setSelectedRows([]); }}><option value="">Tất cả</option>{categoryOptions.map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}</select></label><label className="inventory-filter">Loại đá<select value={stoneFilter} onChange={(event) => { setStoneFilter(event.target.value); setPage(1); setSelectedRows([]); }}><option value="">Tất cả loại đá</option>{stoneOptions.map((stone) => <option value={stone} key={stone}>{stone}</option>)}</select></label><label className="inventory-filter">Trạng thái tồn kho<select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); setSelectedRows([]); }}><option value="">Tất cả trạng thái</option><option>Còn hàng</option><option>Sắp hết</option><option>Hết hàng</option></select></label><label className="inventory-filter">Kho<select defaultValue="main"><option value="main">Kho chính</option></select></label><div className="inventory-toolbar-actions"><button className="button button-danger" onClick={openReset}>↺ Reset kho</button><button className="button button-quiet" onClick={() => { setTab("inbound"); onNavigate("inbound"); }}>＋ Nhập kho</button><button className="button button-primary" onClick={() => { setTab("outbound"); onNavigate("outbound"); }}>⇧ Xuất kho</button></div></div>

      {stockConsistency?.issueCount ? <details className="inventory-stock-health"><summary>Đối soát tồn: phát hiện {money(stockConsistency.issueCount)} sản phẩm lệch trong {money(stockConsistency.checkedProducts)} sản phẩm đã kiểm tra</summary><div className="inventory-stock-health-list">{stockConsistency.issues.map((issue) => <article key={issue.productId}><strong>{issue.name} <small>SKU {issue.sku}</small></strong><span>{[issue.category, issue.stoneGroup, issue.stoneType, issue.quality].filter(Boolean).join(" · ")}</span><p>{issue.problems.join(" ")}</p><small>Số lượng: {issue.expectedCount === null ? "—" : `${issue.actualCount} / ${issue.expectedCount}`} · Kg: {kg(issue.actualKg)} / {issue.expectedKg === null ? "—" : `${kg(issue.expectedKg)} kg`}</small></article>)}</div>{stockConsistency.issueCount > stockConsistency.issues.length && <small>Đang hiển thị {stockConsistency.issues.length} mục đầu tiên. Hãy xuất báo cáo hoặc lọc kho để rà tiếp.</small>}</details> : null}

      <WeightInventoryHierarchy products={weightProducts} onSelectProduct={(product) => { setSelectedId(product.id); setEditingMinimum(false); }} />

      <div className="inventory-main-grid"><section className="inventory-table-panel"><div className="inventory-table-scroll"><table className="inventory-table"><thead><tr><th><input type="checkbox" aria-label="Chọn tất cả" checked={selectablePageProducts.length > 0 && selectablePageProducts.every((product) => selectedRows.includes(product.id))} onChange={toggleAll}/></th><th>Sản phẩm</th><th>Mã SKU</th><th>Danh mục</th><th>Khả dụng ↕</th><th>Đang giữ</th><th>Tồn thực</th><th>Đã bán (tháng) ↕</th><th>Trạng thái</th></tr></thead><tbody>{loading ? <tr><td colSpan={9} className="inventory-empty">Đang tải sản phẩm…</td></tr> : pageRows.length ? groupedPageRows.map((product, index) => {
        const previous = groupedPageRows[index - 1];
        const chain = chainByFirstId.get(product.id);
        const members = chain?.products || [product];
        const sum = (field: "stock" | "availableStock" | "reservedStock" | "onHandStock" | "soldThisMonth" | "minimumStock") => members.reduce((total, item) => total + Number(item[field] ?? (field === "reservedStock" ? 0 : item.stock)), 0);
        const display = chain ? { ...product, stock: sum("stock"), availableStock: sum("availableStock"), reservedStock: sum("reservedStock"), onHandStock: sum("onHandStock"), soldThisMonth: sum("soldThisMonth"), minimumStock: sum("minimumStock") } : product;
        const memberIds = members.map((member) => member.id);
        const groupName = `${productKindLabel(product)} · ${stoneNameOf(product) || "Chưa gắn loại đá"}`;
        const previousGroupName = previous ? `${productKindLabel(previous)} · ${stoneNameOf(previous) || "Chưa gắn loại đá"}` : "";
        return <Fragment key={product.id}>
          {groupName !== previousGroupName && <tr className="inventory-group-row"><td colSpan={9}><span>{productKindLabel(product)}</span><b>{stoneNameOf(product) || "Chưa gắn loại đá"}</b></td></tr>}
          <tr className={memberIds.includes(selectedId) ? "selected" : ""} onClick={() => { setSelectedId(product.id); setEditingMinimum(false); }}>
            <td onClick={(event) => event.stopPropagation()}><input type="checkbox" aria-label={`Chọn ${chain?.name || product.name}`} checked={memberIds.every((id) => selectedRows.includes(id))} onChange={() => chain ? toggleGroup(memberIds) : toggleRow(product.id)}/></td>
            <td><span className="inventory-product-cell">{product.images?.[0]?.url ? <img src={product.images[0].url} alt={product.images[0].alt || product.name}/> : <span className="inventory-product-placeholder">◇</span>}<strong>{chain?.name || product.name}</strong></span></td>
            <td>{chain ? <>{chain.parentSku}<details className="inventory-variant-dropdown" onClick={(event) => event.stopPropagation()}><summary>{members.length} biến thể · tồn kho</summary><div>{members.map((member) => <button type="button" className="inventory-chain-variant" key={member.id} onClick={() => { setSelectedId(member.id); setEditingMinimum(false); }}><b>{chainVariantLabel(member)}</b><code>{member.sku}</code><em>Khả dụng {money(member.availableStock ?? member.stock)} · giữ {money(member.reservedStock ?? 0)} · thực {money(member.onHandStock ?? member.stock)}</em></button>)}</div></details></> : <>{product.sku}{product.variants.length > 0 && <details className="inventory-variant-dropdown"><summary>{product.variants.length} biến thể · tồn kho</summary><div>{product.variants.map((variant) => <span key={variant.id}><b>{variantLabel(variant)}</b><code>{variant.sku || "SKU chưa có"}</code><em>Khả dụng {money(variant.availableStock ?? variant.stock)} · giữ {money(variant.reservedStock ?? 0)} · thực {money(variant.onHandStock ?? variant.stock)}</em></span>)}</div></details>}{isSphereStockProduct(product) && <SphereInventoryBreakdown product={product} compact/>}</>}</td>
            <td>{product.category?.name || "Chưa phân loại"}</td>
            <td className="inventory-number">{inventoryStockText(display, display.availableStock, display.availableStockKg)}</td>
            <td className="inventory-number">{inventoryStockText(display, display.reservedStock, display.reservedStockKg, 0)}</td>
            <td className="inventory-number">{inventoryStockText(display, display.onHandStock, display.onHandStockKg)}</td>
            <td>{isWeightBasedPhysicalItem(display) ? "—" : money(display.soldThisMonth)}</td>
            <td><span className={`inventory-status ${statusOf(display) === "Còn hàng" ? "ok" : statusOf(display) === "Sắp hết" ? "low" : "out"}`}>{statusOf(display)}</span></td>
          </tr>
        </Fragment>;
      }) : <tr><td colSpan={9} className="inventory-empty">{error ? "Không lấy được dữ liệu từ API." : "Không có sản phẩm phù hợp."}</td></tr>}</tbody></table></div><div className="inventory-pagination"><span>Hiển thị {totalFiltered ? (page - 1) * pageSize + 1 : 0}–{Math.min(page * pageSize, totalFiltered)} / {money(totalFiltered)} sản phẩm</span><div><button disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>‹</button><strong>{page}</strong><button disabled={page >= pageCount} onClick={() => setPage((value) => value + 1)}>›</button></div></div></section>

      <aside className="inventory-detail-panel">{selected ? <><div className="inventory-detail-heading"><div><h2>Chi tiết tồn kho</h2><span className={`inventory-status ${statusOf(selected) === "Còn hàng" ? "ok" : statusOf(selected) === "Sắp hết" ? "low" : "out"}`}>{statusOf(selected)}</span></div><button className="inventory-refresh" title="Làm mới" onClick={() => void reload()}>↻</button></div><div className="inventory-detail-product">{selected.images?.[0]?.url ? <img src={selected.images[0].url} alt={selected.name}/> : <span className="inventory-product-placeholder">◇</span>}<div><strong>{selected.name}</strong><small>{selected.sku}</small><small>{productKindLabel(selected)} · {selected.category?.name || "Chưa phân loại"}</small>{stoneNameOf(selected) && <small>Loại đá: {stoneNameOf(selected)}</small>}{selected.stockCarat != null && <small>Kiểu cắt: {gemstoneCutLabel(selected.gemstoneCutCode)} · Size: {gemstoneSizeLabel(selected.gemstoneSize)} · Chất lượng: {selected.gemstoneQuality || "Chờ xác nhận"}</small>}</div></div><div className="inventory-detail-metrics"><div><small>Khả dụng</small><strong>{inventoryStockText(selected, selected.availableStock, selected.availableStockKg)}</strong></div><div><small>Đang giữ</small><strong>{inventoryStockText(selected, selected.reservedStock, selected.reservedStockKg, 0)}</strong></div><div><small>Tồn thực</small><strong>{inventoryStockText(selected, selected.onHandStock, selected.onHandStockKg)}</strong></div><div><small>Đã bán (tháng)</small><strong>{isWeightBasedPhysicalItem(selected) ? "—" : money(selected.soldThisMonth)}</strong></div><div className="minimum-metric"><small>Tồn kho tối thiểu</small>{isWeightBasedPhysicalItem(selected) ? <strong>—</strong> : editingMinimum ? <div className="minimum-edit"><input type="number" min="0" value={minimumDraft} onChange={(event) => setMinimumDraft(event.target.value)}/><button disabled={saving} onClick={() => void saveMinimum()}>Lưu</button></div> : <strong>{money(selected.minimumStock)} <button className="minimum-pencil" title="Sửa mức tồn tối thiểu" onClick={() => { setMinimumDraft(String(selected.minimumStock)); setEditingMinimum(true); }}>✎</button></strong>}</div></div>
        {selectedChain ? <ChainInventoryDetails group={selectedChain} selectedId={selected.id} onSelect={(id) => { setSelectedId(id); setEditingMinimum(false); }}/> : isSphereStockProduct(selected) ? <section className="inventory-variants inventory-sphere-details"><div className="inventory-subheading"><h3>Phân cấp vật phẩm</h3><span>{selected.sphereItems?.length || 0} món</span></div><SphereInventoryBreakdown product={selected}/></section> : <section className="inventory-variants"><div className="inventory-subheading"><h3>Theo kích thước / phân loại</h3><span>{selected.variants.length || 1}</span></div><div className="inventory-variant-head"><span>Kích thước / phân loại</span><span>Khả dụng</span><span>Đang giữ</span><span>Tồn thực</span></div>{selected.variants.length ? selected.variants.map((variant) => <div className="inventory-variant-row" key={variant.id}><span>{variantLabel(variant) || "Tiêu chuẩn"}{variant.sku && <small>{variant.sku}</small>}</span><b>{money(variant.availableStock ?? variant.stock)}</b><b>{money(variant.reservedStock ?? 0)}</b><b>{money(variant.onHandStock ?? variant.stock)}</b></div>) : <div className="inventory-variant-row"><span>Tồn kho chung</span><b>{inventoryStockText(selected, selected.availableStock, selected.availableStockKg)}</b><b>{inventoryStockText(selected, selected.reservedStock, selected.reservedStockKg)}</b><b>{inventoryStockText(selected, selected.onHandStock, selected.onHandStockKg)}</b></div>}</section>}
        <div className="inventory-retire-action"><button className="button button-danger button-outline" type="button" onClick={() => { setDeleteTarget(selected); setDeleteReason(""); setDeleteConfirmation(""); }}>Xóa SKU khỏi hệ thống</button><small>Xóa cứng sản phẩm này và toàn bộ SKU biến thể; lịch sử phiếu vẫn được giữ.</small></div>
        <section className="inventory-recent"><div className="inventory-subheading"><h3>Lịch sử nhập/xuất gần đây</h3><button onClick={() => { setTab("history"); onNavigate("history"); }}>Xem tất cả →</button></div>{selectedMovements.length ? selectedMovements.map((movement) => <MovementLine key={movement.id} movement={movement}/>) : <p className="inventory-no-history">Chưa có giao dịch nhập hoặc xuất kho.</p>}</section>
        {summary.low + summary.empty > 0 && <div className="inventory-alert"><strong>⚠&nbsp; Cảnh báo tồn kho</strong><span>{summary.low + summary.empty} sản phẩm sắp hết hoặc đã hết hàng.</span><button onClick={() => { setStatusFilter("Sắp hết"); setPage(1); }}>Xem danh sách →</button></div>}
      </> : <div className="inventory-detail-empty">Chọn một sản phẩm để xem tồn kho.</div>}</aside></div>
      </>}

    {resetOpen && <div className="inventory-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setResetOpen(false); }}><section className="inventory-modal inventory-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="inventory-reset-title"><header><div><span className="inventory-eyebrow">ĐIỀU CHỈNH TỒN KHO</span><h2 id="inventory-reset-title">Reset số lượng tồn</h2></div><button type="button" aria-label="Đóng" onClick={() => setResetOpen(false)}>×</button></header><p className="inventory-confirm-copy">Số lượng còn lại sẽ về 0. GEME tạo phiếu điều chỉnh và ghi từng SKU vào lịch sử; sản phẩm, SKU, phiếu nhập cũ và đơn hàng không bị xóa. Tồn mới của POS sẽ được đưa vào hàng đợi đồng bộ.</p><div className="inventory-reset-scope"><label><input type="radio" name="reset-scope" checked={resetScope === "ALL"} onChange={() => setResetScope("ALL")}/> Toàn bộ kho <small>{resetPreviewLoading ? "Đang tính…" : resetPreview ? `${money(resetPreview.selectedProductCount)} sản phẩm` : "—"}</small></label><label><input type="radio" name="reset-scope" checked={resetScope === "SELECTED"} disabled={!selectedRows.length} onChange={() => setResetScope("SELECTED")}/> Chỉ sản phẩm đã chọn <small>{money(selectedRows.length)} sản phẩm</small></label></div>{resetPreviewError && <div className="inventory-error" role="alert">Không tải được dữ liệu xem trước: {resetPreviewError}<button type="button" onClick={() => setResetPreviewAttempt((attempt) => attempt + 1)}>Thử lại</button></div>}<div className="inventory-reset-summary"><span>Sản phẩm có tồn <b>{resetPreviewLoading ? "…" : resetPreview ? money(resetPreview.affectedProductCount) : "—"}</b></span><span>SKU / số lượng <b>{resetPreviewLoading ? "…" : resetPreview ? `${money(resetSkuCount)} SKU · ${money(resetUnitCount)} cái` : "—"}</b></span></div><label>Lý do điều chỉnh<textarea rows={3} value={resetNote} onChange={(event) => setResetNote(event.target.value)} placeholder="Ví dụ: kiểm kê đầu kỳ, làm sạch dữ liệu để nhập lại kho…"/></label><label>Nhập <code>RESET</code> để xác nhận<input value={resetConfirmation} onChange={(event) => setResetConfirmation(event.target.value)} autoComplete="off" placeholder="RESET"/></label><footer><button className="button button-quiet" type="button" disabled={saving} onClick={() => setResetOpen(false)}>Hủy</button><button className="button button-danger" type="button" disabled={saving || resetPreviewLoading || !resetPreview || !resetNote.trim() || resetConfirmation !== "RESET" || (resetScope === "SELECTED" && !selectedRows.length) || resetSkuCount === 0} onClick={() => void submitReset()}>{saving ? "Đang reset…" : "Đưa tồn về 0 và lưu phiếu"}</button></footer></section></div>}

    {deleteTarget && <div className="inventory-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setDeleteTarget(null); }}><section className="inventory-modal inventory-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="inventory-delete-title"><header><div><span className="inventory-eyebrow">XÓA CỨNG SKU</span><h2 id="inventory-delete-title">Xóa khỏi hệ thống?</h2></div><button type="button" aria-label="Đóng" onClick={() => setDeleteTarget(null)}>×</button></header><p className="inventory-confirm-copy">Sản phẩm <strong>{deleteTarget.name}</strong> · SKU mẹ <code>{deleteTarget.sku}</code>{deleteTarget.variants.length ? ` cùng ${deleteTarget.variants.length} SKU biến thể` : ""} sẽ bị xóa khỏi GEME và các mã POS365 tương ứng sẽ được gỡ. Phiếu nhập, phiếu xuất, lịch sử kho và đơn hàng cũ vẫn giữ tên, SKU, số lượng và giá đã chụp; liên kết tới bản ghi sản phẩm sẽ được bỏ. {deleteTarget.stock > 0 ? `Tồn hiện tại (${money(deleteTarget.stock)} cái) sẽ được ghi thành phiếu điều chỉnh trước khi xóa.` : ""} Thao tác xóa không thể hoàn tác.</p><label>Lý do xóa<input value={deleteReason} onChange={(event) => setDeleteReason(event.target.value)} placeholder="Nhập lý do để lưu vào nhật ký quản trị"/></label><label>Nhập chính xác SKU mẹ <code>{deleteTarget.sku}</code> để xác nhận<input value={deleteConfirmation} onChange={(event) => setDeleteConfirmation(event.target.value)} autoComplete="off" placeholder={deleteTarget.sku}/></label><footer><button className="button button-quiet" type="button" disabled={saving} onClick={() => setDeleteTarget(null)}>Hủy</button><button className="button button-danger" type="button" disabled={saving || !deleteReason.trim() || deleteConfirmation !== deleteTarget.sku} onClick={() => void submitHardDelete()}>{saving ? "Đang xóa…" : "Xóa cứng SKU"}</button></footer></section></div>}

  </div>;
}

function MovementLine({ movement }: { movement: Movement }) {
  const action = movement.note?.startsWith("[RESET]") ? "Reset kho" : movement.note?.startsWith("[DELETE]") ? "Xóa SKU" : movement.type === "IN" ? "Nhập kho" : "Xuất kho";
  return <div className="inventory-movement-line"><i className={movement.type === "IN" ? "in" : "out"}>{movement.type === "IN" ? "+" : "−"}</i><span><strong>{action}{movement.variantLabel ? ` · ${movement.variantLabel}` : ""}</strong><small>{movement.reference || dateLabel(movement.createdAt)}</small></span><b className={movement.type === "IN" ? "in" : "out"}>{movement.type === "IN" ? "+" : "−"}{money(movement.quantity)}</b></div>;
}

function MovementTable({ movements, empty }: { movements: Movement[]; empty: string }) {
  return <div className="inventory-history-scroll"><table className="inventory-history-table"><thead><tr><th>Thời gian</th><th>Loại</th><th>Sản phẩm</th><th>SKU / Phiên bản</th><th>Số lượng</th><th>Tồn sau giao dịch</th><th>Tham chiếu / Ghi chú</th></tr></thead><tbody>{movements.length ? movements.map((movement) => { const action = movement.note?.startsWith("[RESET]") ? "Reset kho" : movement.note?.startsWith("[DELETE]") ? "Xóa SKU" : movement.type === "IN" ? "Nhập kho" : "Xuất kho"; return <tr key={movement.id}><td>{dateLabel(movement.createdAt)}</td><td><span className={`inventory-status ${movement.type === "IN" ? "ok" : "out"}`}>{action}</span></td><td>{movement.productName}</td><td>{movement.productSku}{movement.variantLabel && <small className="history-subline">{movement.variantLabel}</small>}</td><td className={movement.type === "IN" ? "movement-in" : "movement-out"}>{movement.type === "IN" ? "+" : "−"}{money(movement.quantity)}</td><td>{money(movement.stockAfter)}</td><td>{[movement.reference, movement.note?.replace(/^\[(RESET|DELETE)\]\s*/, "")].filter(Boolean).join(" · ") || "—"}</td></tr>; }) : <tr><td colSpan={7} className="inventory-empty">{empty}</td></tr>}</tbody></table></div>;
}

type IssueItem = { id: string; productId?: string | null; variantId?: string | null; sphereItemId?: string | null; productName: string; productSku: string; variantLabel?: string | null; categoryName?: string | null; stoneName?: string | null; kind: string; quantity: number; quantityKg?: number | string | null; unitPrice: number | string; lineTotal: number | string };
type IssueRecord = { id: string; issueNo: string; issuedAt: string; reason: "ORDER" | "CUSTOMER" | "TRANSFER" | "OTHER"; recipient?: string | null; warehouseName: string; status: string; note?: string | null; totalQuantity: number; totalAmount: number | string; items: IssueItem[] };
type IssueDraftLine = { key: string; productId: string; variantId: string; sphereItemId: string; quantity: number };
const issueReasonLabels: Record<IssueRecord["reason"], string> = { ORDER: "Đơn hàng", CUSTOMER: "Khách lẻ", TRANSFER: "Xuất chuyển kho", OTHER: "Khác" };
const localDateValue = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const issueLineStock = (product: InventoryProduct, variantId: string) => variantId ? product.variants.find((variant) => variant.id === variantId)?.stock || 0 : product.stock;
const issueLinePrice = (product: InventoryProduct, variantId: string) => Number((variantId ? product.variants.find((variant) => variant.id === variantId)?.price : product.price) || 0);

function OutboundIssuePage({ products, onCancel, onComplete, onNotify }: {
  products: InventoryProduct[]; onCancel: () => void; onComplete: () => Promise<void>; onNotify: (message: string) => void;
}) {
  const today = localDateValue();
  const [from, setFrom] = useState(localDateValue(new Date(new Date().getFullYear(), new Date().getMonth(), 1)));
  const [to, setTo] = useState(today);
  const [search, setSearch] = useState("");
  const [reasonFilter, setReasonFilter] = useState("");
  const [issues, setIssues] = useState<IssueRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [issuedAt, setIssuedAt] = useState(today);
  const [reason, setReason] = useState<IssueRecord["reason"]>("ORDER");
  const [recipient, setRecipient] = useState("");
  const [warehouseName, setWarehouseName] = useState("Kho chính");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<IssueDraftLine[]>([{ key: crypto.randomUUID(), productId: "", variantId: "", sphereItemId: "", quantity: 1 }]);
  const [saving, setSaving] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    const params = new URLSearchParams();
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    if (search.trim()) params.set("search", search.trim());
    if (reasonFilter) params.set("reason", reasonFilter);
    void request<IssueRecord[]>(`inventory/issues?${params.toString()}`).then((data) => {
      if (active) setIssues(data || []);
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : "Không tải được danh sách phiếu xuất.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [from, to, search, reasonFilter, reloadKey]);

  const rows = issues.flatMap((issue) => issue.items.map((item, index) => ({ issue, item, index })));
  const pageSize = 10;
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const pageRows = rows.slice((page - 1) * pageSize, page * pageSize);
  const totalQuantity = issues.reduce((sum, issue) => sum + issue.totalQuantity, 0);
  const totalAmount = issues.reduce((sum, issue) => sum + Number(issue.totalAmount || 0), 0);
  const reasonCounts = (["ORDER", "CUSTOMER", "TRANSFER", "OTHER"] as IssueRecord["reason"][]).map((key) => ({ key, label: issueReasonLabels[key], count: issues.filter((issue) => issue.reason === key).length }));
  const reasonTotal = Math.max(issues.length, 1);
  const availableProducts = products.filter((product) => isSphereStockProduct(product)
    ? product.stock > 0 && stockKgOf(product) > 0 && (product.sphereItems || []).some((item) => item.status === "AVAILABLE" || !item.status)
    : product.variants.length
      ? product.variants.some((variant) => variant.stock > 0)
      : product.stock > 0);
  const selectedLineData = (line: IssueDraftLine) => {
    const product = products.find((entry) => entry.id === line.productId);
    const variant = product?.variants.find((entry) => entry.id === line.variantId);
    const sphereItem = isSphereStockProduct(product || {} as InventoryProduct)
      ? product?.sphereItems?.find((entry) => entry.id === line.sphereItemId && (entry.status === "AVAILABLE" || !entry.status))
      : undefined;
    const unitPrice = sphereItem ? Number(sphereItem.price) || 0 : product ? issueLinePrice(product, line.variantId) : 0;
    const quantity = Number(line.quantity) || 0;
    const stock = isSphereStockProduct(product || {} as InventoryProduct) ? sphereItem ? 1 : 0 : product ? issueLineStock(product, line.variantId) : 0;
    return { product, variant, sphereItem, unitPrice, quantity, amount: unitPrice * quantity, stock };
  };
  const draftQuantity = lines.reduce((sum, line) => sum + (Number(line.quantity) || 0), 0);
  const draftAmount = lines.reduce((sum, line) => sum + selectedLineData(line).amount, 0);
  const draftIsValid = lines.length > 0 && lines.every((line) => {
    const selected = selectedLineData(line);
    const physical = selected.product ? isSphereStockProduct(selected.product) : false;
    return !!selected.product && selected.quantity > 0 && selected.quantity <= selected.stock
      && (physical ? selected.quantity === 1 && !!selected.sphereItem : !selected.product.variants.length || !!selected.variant);
  }) && new Set(lines.map((line) => `${line.productId}:${line.variantId || line.sphereItemId}`)).size === lines.length;

  const exportReport = () => {
    const quote = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;
    const csvRows: unknown[][] = [["Ngày xuất", "Mã phiếu", "Lý do", "Khách hàng / nơi nhận", "Sản phẩm", "SKU", "Phiên bản", "Số lượng", "Đơn giá", "Thành tiền", "Trạng thái"]];
    for (const issue of issues) for (const item of issue.items) csvRows.push([dateLabel(issue.issuedAt), issue.issueNo, issueReasonLabels[issue.reason], issue.recipient, item.productName, item.productSku, item.variantLabel, item.quantity, Number(item.unitPrice), Number(item.lineTotal), issue.status === "COMPLETED" ? "Đã xuất" : issue.status]);
    const blob = new Blob(["\uFEFF" + csvRows.map((row) => row.map(quote).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = `geme-xuat-kho-${from || today}-${to || today}.csv`; anchor.click(); URL.revokeObjectURL(url);
  };

  const createIssue = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draftIsValid || saving) return;
    setSaving(true);
    try {
      const saved = await request<IssueRecord>("inventory/issues", { method: "POST", body: JSON.stringify({ issuedAt, reason, recipient, warehouseName, note, items: lines.map((line) => ({ productId: line.productId, variantId: line.variantId || undefined, sphereItemId: line.sphereItemId || undefined, quantity: Number(line.quantity) })) }) });
      onNotify(`Đã lưu phiếu xuất ${saved.issueNo}, ${money(saved.totalQuantity)} sản phẩm vào database.`);
      setCreating(false);
      setLines([{ key: crypto.randomUUID(), productId: "", variantId: "", sphereItemId: "", quantity: 1 }]);
      setNote("");
      setReloadKey((value) => value + 1);
      await onComplete();
    } catch (cause) { onNotify(cause instanceof Error ? cause.message : "Không thể lưu phiếu xuất."); }
    finally { setSaving(false); }
  };

  if (creating) return <div className="outbound-create-page">
    <header className="outbound-create-heading"><div><button className="outbound-back" type="button" onClick={() => setCreating(false)}>← Quay lại danh sách</button><h2>Tạo phiếu xuất kho</h2><p>Ghi nhận lý do xuất và các mặt hàng cần trừ tồn kho.</p></div><div><button type="button" className="button button-quiet" onClick={() => setCreating(false)}>Hủy</button><button type="submit" form="outbound-issue-form" className="button button-primary" disabled={saving || !draftIsValid}>{saving ? "Đang lưu…" : "Lưu phiếu xuất"}</button></div></header>
    <form id="outbound-issue-form" className="outbound-create-grid" onSubmit={(event) => void createIssue(event)}>
      <main className="outbound-create-main">
        <section className="outbound-card"><h3>Thông tin phiếu xuất</h3><div className="outbound-fields"><label>Ngày xuất <b>*</b><input required type="date" value={issuedAt} onChange={(event) => setIssuedAt(event.target.value)}/></label><label>Lý do xuất kho <b>*</b><select value={reason} onChange={(event) => setReason(event.target.value as IssueRecord["reason"])}><option value="ORDER">Đơn hàng</option><option value="CUSTOMER">Khách lẻ</option><option value="TRANSFER">Xuất chuyển kho</option><option value="OTHER">Khác</option></select></label><label>Khách hàng / mã đơn<input value={recipient} onChange={(event) => setRecipient(event.target.value)} maxLength={180} placeholder="Ví dụ: Nguyễn Thị Lan · SO-20261003"/></label><label>Kho xuất<select value={warehouseName} onChange={(event) => setWarehouseName(event.target.value)}><option>Kho chính</option></select></label></div><label className="outbound-note">Ghi chú<textarea rows={3} maxLength={4000} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Thông tin bổ sung cho phiếu xuất"/></label></section>
        <section className="outbound-card outbound-lines-card"><div className="outbound-card-heading"><div><h3>Danh sách sản phẩm xuất</h3><p>Với Vật Phẩm tính theo kg, hãy chọn đúng từng món để trừ đồng thời một món và đúng số kg.</p></div><button type="button" className="button button-quiet" onClick={() => setLines((current) => [...current, { key: crypto.randomUUID(), productId: "", variantId: "", sphereItemId: "", quantity: 1 }])}>＋ Thêm sản phẩm</button></div><div className="outbound-lines-scroll"><table className="outbound-lines-table"><thead><tr><th>#</th><th>Sản phẩm</th><th>SKU / Món</th><th>Tồn</th><th>Số lượng</th><th>Đơn giá</th><th>Thành tiền</th><th></th></tr></thead><tbody>{lines.map((line, index) => {
          const selected = selectedLineData(line);
          const physical = selected.product ? isSphereStockProduct(selected.product) : false;
          return <tr key={line.key}><td>{index + 1}</td><td><select aria-label={`Sản phẩm dòng ${index + 1}`} required value={line.productId} onChange={(event) => { const product = products.find((entry) => entry.id === event.target.value); const variant = product?.variants.find((entry) => entry.stock > 0); const sphereItem = product?.sphereItems?.find((entry) => entry.status === "AVAILABLE" || !entry.status); setLines((current) => current.map((entry) => entry.key === line.key ? { ...entry, productId: product?.id || "", variantId: variant?.id || "", sphereItemId: isSphereStockProduct(product || {} as InventoryProduct) ? sphereItem?.id || "" : "" } : entry)); }}><option value="">Chọn sản phẩm</option>{availableProducts.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}</select></td><td>{physical ? <select aria-label={`Món vật phẩm dòng ${index + 1}`} required value={line.sphereItemId} onChange={(event) => setLines((current) => current.map((entry) => entry.key === line.key ? { ...entry, sphereItemId: event.target.value, quantity: 1 } : entry))}><option value="">Chọn món theo kg</option>{selected.product?.sphereItems?.filter((item) => item.status === "AVAILABLE" || !item.status).map((item, itemIndex) => <option key={item.id} value={item.id}>{item.label || `Món ${itemIndex + 1}`} · {kg(item.weightKg)} kg · {money(Number(item.price) || 0)} ₫</option>)}</select> : selected.product?.variants.length ? <select aria-label={`Phiên bản dòng ${index + 1}`} required value={line.variantId} onChange={(event) => setLines((current) => current.map((entry) => entry.key === line.key ? { ...entry, variantId: event.target.value } : entry))}><option value="">Chọn mã phiên bản</option>{selected.product.variants.filter((variant) => variant.stock > 0).map((variant) => <option key={variant.id} value={variant.id}>{variant.sku || variantLabel(variant)} · tồn {variant.stock}</option>)}</select> : <span>{selected.product?.sku || "—"}</span>}</td><td>{selected.product ? money(selected.stock) : "—"}</td><td><input aria-label={`Số lượng dòng ${index + 1}`} type="number" min="1" max={Math.max(1, selected.stock)} value={line.quantity} disabled={physical} onChange={(event) => setLines((current) => current.map((entry) => entry.key === line.key ? { ...entry, quantity: Number(event.target.value) } : entry))}/>{physical && selected.sphereItem && <small>{kg(selected.sphereItem.weightKg)} kg</small>}</td><td>{money(selected.unitPrice)} ₫</td><td>{money(selected.amount)} ₫</td><td><button type="button" className="outbound-remove-line" aria-label={`Xóa dòng ${index + 1}`} onClick={() => setLines((current) => current.length === 1 ? [{ ...current[0], productId: "", variantId: "", sphereItemId: "", quantity: 1 }] : current.filter((entry) => entry.key !== line.key))}>×</button></td></tr>;
        })}</tbody></table></div></section>
      </main>
      <aside className="outbound-create-aside"><section className="outbound-card"><h3>Tóm tắt phiếu xuất</h3><div><span>Tổng số mặt hàng</span><b>{lines.filter((line) => line.productId).length}</b></div><div><span>Tổng số lượng</span><b>{money(draftQuantity)}</b></div><div className="outbound-total"><span>Tổng giá trị</span><b>{money(draftAmount)} ₫</b></div><small>Giá trị tính theo giá bán hiện tại của từng mặt hàng.</small></section><section className="outbound-card"><h3>Kiểm tra tồn kho</h3><p>Phiếu chỉ được lưu khi số lượng xuất không vượt tồn hiện có. Tồn kho và lịch sử xuất được cập nhật cùng lúc.</p></section></aside>
    </form>
  </div>;

  return <section className="outbound-workspace">
    <header className="outbound-heading"><div><h2>Xuất kho</h2><p>Theo dõi và quản lý các sản phẩm đã xuất kho cho đơn hàng, khách lẻ hoặc mục đích khác.</p></div><div className="outbound-date-range"><label><span>▣</span><input aria-label="Từ ngày" type="date" value={from} onChange={(event) => { setFrom(event.target.value); setPage(1); }}/></label><i>–</i><label><input aria-label="Đến ngày" type="date" value={to} onChange={(event) => { setTo(event.target.value); setPage(1); }}/></label></div></header>
    {error && <div className="inventory-error" role="alert">{error}<button onClick={() => setReloadKey((value) => value + 1)}>Thử tải lại</button></div>}
    <div className="outbound-layout"><main className="outbound-main-column">
      <div className="outbound-toolbar"><label className="outbound-search"><span>⌕</span><input type="search" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Tìm theo mã đơn, mã sản phẩm, tên sản phẩm, khách hàng..."/></label><label>Loại xuất kho<select value={reasonFilter} onChange={(event) => { setReasonFilter(event.target.value); setPage(1); }}><option value="">Tất cả</option><option value="ORDER">Đơn hàng</option><option value="CUSTOMER">Khách lẻ</option><option value="TRANSFER">Xuất chuyển kho</option><option value="OTHER">Khác</option></select></label><button type="button" className="button button-quiet outbound-filter-button" onClick={() => { setSearch(""); setReasonFilter(""); setPage(1); }}>⌕ Lọc</button><button type="button" className="button button-primary" onClick={() => setCreating(true)}>＋ Tạo phiếu xuất</button></div>
      <section className="outbound-table-panel"><div className="outbound-table-scroll"><table className="outbound-table"><thead><tr><th>Ngày xuất</th><th>Mã phiếu xuất</th><th>Loại xuất</th><th>Khách hàng</th><th>Sản phẩm</th><th>Số lượng</th><th>Tổng giá trị (VND)</th><th>Trạng thái</th></tr></thead><tbody>{loading ? <tr><td colSpan={8} className="inventory-empty">Đang tải phiếu xuất…</td></tr> : pageRows.length ? pageRows.map(({ issue, item, index }) => {
        const product = products.find((entry) => entry.id === item.productId);
        return <tr key={`${issue.id}-${item.id}`}><td>{new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(issue.issuedAt))}</td><td><strong>{issue.issueNo}</strong></td><td><span className={`outbound-reason ${issue.reason.toLocaleLowerCase("en")}`}>{issueReasonLabels[issue.reason]}</span></td><td>{issue.recipient || "Khách lẻ"}</td><td><span className="outbound-product"><img src={product?.images?.[0]?.url || "/images/product-placeholder.webp"} alt=""/><span><b>{item.productName}</b><small>{item.productSku}{item.variantLabel ? ` · ${item.variantLabel}` : ""}</small></span></span></td><td>{money(item.quantity)}</td><td>{money(Number(item.lineTotal))}</td><td><span className="inventory-status ok">Đã xuất</span></td></tr>;
      }) : <tr><td colSpan={8} className="inventory-empty">{error ? "Không lấy được danh sách phiếu." : "Chưa có phiếu xuất trong khoảng thời gian này."}</td></tr>}</tbody></table></div><div className="inventory-pagination"><span>Hiển thị {rows.length ? (page - 1) * pageSize + 1 : 0}–{Math.min(page * pageSize, rows.length)} trong {money(rows.length)} mặt hàng xuất</span><div><button disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>‹</button><strong>{page}</strong><button disabled={page >= pageCount} onClick={() => setPage((value) => value + 1)}>›</button></div></div></section>
    </main><aside className="outbound-side-column"><section className="outbound-side-card"><h3>Tổng quan xuất kho</h3><div><span>◷</span><p>Tổng số phiếu xuất</p><b>{loading ? "—" : money(issues.length)}</b></div><div><span>▤</span><p>Tổng số lượng</p><b>{loading ? "—" : money(totalQuantity)}</b></div><div><span>◉</span><p>Tổng giá trị (VND)</p><b>{loading ? "—" : money(totalAmount)}</b></div><button className="button button-primary" onClick={exportReport} disabled={!issues.length}>⇩&nbsp; Xuất file báo cáo</button></section>
      <section className="outbound-side-card"><h3>Lý do xuất kho</h3><div className="outbound-reason-summary"><div className="outbound-donut" style={{ background: `conic-gradient(#4d9a7c 0% ${reasonCounts[0].count / reasonTotal * 100}%, #718bb5 ${reasonCounts[0].count / reasonTotal * 100}% ${(reasonCounts[0].count + reasonCounts[1].count) / reasonTotal * 100}%, #b05ca8 ${(reasonCounts[0].count + reasonCounts[1].count) / reasonTotal * 100}% ${(reasonCounts[0].count + reasonCounts[1].count + reasonCounts[2].count) / reasonTotal * 100}%, #d59d56 ${(reasonCounts[0].count + reasonCounts[1].count + reasonCounts[2].count) / reasonTotal * 100}% 100%)` }}><strong>{money(issues.length)}</strong><small>phiếu xuất</small></div><div className="outbound-reason-legend">{reasonCounts.map((entry, index) => <p key={entry.key}><i className={`reason-dot dot-${index}`}/><span>{entry.label}<small>{money(entry.count)} ({Math.round(entry.count / reasonTotal * 100)}%)</small></span></p>)}</div></div></section>
      <section className="outbound-side-card"><h3>Phiếu xuất gần đây</h3>{issues.slice(0, 3).map((issue) => { const item = issue.items[0]; const product = products.find((entry) => entry.id === item?.productId); return <div className="outbound-recent-slip" key={issue.id}><img src={product?.images?.[0]?.url || "/images/product-placeholder.webp"} alt=""/><span><b>{issue.issueNo}</b><small>{new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(issue.issuedAt))}</small><small>{money(Number(issue.totalAmount))} VND</small></span><i>›</i></div>; })}{!issues.length && <p className="outbound-no-recent">{loading ? "Đang tải…" : "Chưa có phiếu xuất gần đây."}</p>}</section>
    </aside></div>
  </section>;
}

type SkuRule = { categoryId: string; prefix: string; skuFormat?: "SEQUENTIAL" | "BANGLE_SHAPE_QUALITY_SIZE"; materialOptionIds?: string[]; materialPrefixes: Array<{ materialOptionId: string; prefix: string }> };
// Preserve a supplier form prefix for Lam Ngọc only.
const receiptVariantSku = (parent: string, suffix: string) => {
  const form = parent === "NSBLN" ? suffix.match(/^([ORS])(\d{1,6}S\d{1,2})$/) : null;
  return form ? "NSB" + form[1] + "LN" + form[2] : parent + suffix;
};
type ReceiptVariantDraft = { bangleQualityCode?: string; shape?: string; quality: string; beadSize: string; carat?: string; gemstoneQuality?: string; cutCategoryId?: string; cutRuleId?: string; sizeMode?: SizeMode; widthMm?: string; heightMm?: string; diameterMm?: string; quantity: number; unitCost: number; skuSuffix: string; sku?: string };
type ReceiptSphereItem = { key: string; weightKg: number | null };
type SphereHierarchy = { groupName: string; typeName: string; quality: string };
type SphereCatalogGroup = { id: string; name: string; stoneTypes: Array<{ id: string; name: string }> };
type ReceiptLine = { key: string; productId?: string; variantId?: string; quantity: number; quantityCarat?: number | null; quantityKg?: number | null; sphereItems?: ReceiptSphereItem[]; sphereHierarchy?: SphereHierarchy; unitCost: number | null; newProduct?: { name: string; categoryId: string; kind?: "JEWELRY" | "GEMSTONE" | "OTHER"; gemstoneTypeId?: string; materialOptionId?: string; skuSequence?: string; bangleShape?: string; bangleQuality?: string; bangleSizeMm?: string; sku: string; legacySku?: string; allowLegacySku?: boolean; caratInventory?: boolean; cutRuleId?: string; sizeMode?: SizeMode; widthMm?: string; heightMm?: string; diameterMm?: string; gemstoneQuality?: string; zeroStockCatalog?: boolean; standalonePremiumGemstone?: boolean; isPremiumGemstone?: boolean; price?: number | null; lengthCm?: number | null; widthCm?: number | null; variants?: ReceiptVariantDraft[] } };
type ReceiptDocument = { name: string; url: string; mimeType: string };
type ReceiptRecord = { receiptNo: string; supplierName?: string | null };
type NewProductVariantMode = "SIZE" | "QUALITY" | "QUALITY_AND_BEAD_SIZE" | "BANGLE_SHAPE_QUALITY_SIZE" | "GEMSTONE_SIZE" | "GEMSTONE_CARAT" | "GEMSTONE_CARAT_AND_QUALITY" | null;
type JewelryVariantChoice = "SINGLE" | "SIZE" | "QUALITY" | "QUALITY_AND_BEAD_SIZE";
type InventorySkuLookup = {
  sku: string; sequence?: string;
  existingProduct?: { id: string; name: string; stock?: number; variantCount: number } | null;
  existingVariant?: { productSku: string; productName: string } | null;
};

function categoryPath(category: AdminCategory, categories: AdminCategory[]) {
  const parts = [category.name];
  let parentId = category.parentId;
  while (parentId) {
    const parent = categories.find((item) => item.id === parentId);
    if (!parent) break;
    if (parent.parentId || parent.kind !== category.kind) parts.unshift(parent.name);
    parentId = parent.parentId;
  }
  return parts.join(" / ");
}

function variantModeForCategory(category: AdminCategory | undefined, categories: AdminCategory[]): NewProductVariantMode {
  if (!category) return null;
  if (category.kind === "Đá quý") {
    return category.pricingMode === "GEMSTONE_CARAT" || category.pricingMode === "GEMSTONE_CARAT_AND_QUALITY" ? category.pricingMode : "GEMSTONE_SIZE";
  }
  if (category.pricingMode === "QUALITY_AND_BEAD_SIZE") return "QUALITY_AND_BEAD_SIZE";
  if (category.pricingMode === "QUALITY") return "QUALITY";
  if (category.kind !== "Trang sức") return null;
  const path = categoryPath(category, categories).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLocaleLowerCase("vi");
  if (path.includes("vong chuoi")) return "QUALITY_AND_BEAD_SIZE";
  if (path.includes("vong tay") || path.includes("lac tay")) return "SIZE";
  return null;
}

function jewelryVariantChoiceForCategory(category: AdminCategory | undefined, categories: AdminCategory[]): JewelryVariantChoice {
  const mode = variantModeForCategory(category, categories);
  return mode === "SIZE" || mode === "QUALITY" || mode === "QUALITY_AND_BEAD_SIZE" ? mode : "SINGLE";
}

function categorySlug(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLocaleLowerCase("vi").trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function gemstoneSizeSkuToken(value: string) {
  return value.trim().toLocaleUpperCase("en").replace(/([0-9])[.,]([0-9])/g, "$1P$2").replace(/[^A-Z0-9]/g, "");
}

function gemstoneCutSkuToken(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLocaleUpperCase("en").replace(/[^A-Z0-9]/g, "");
}

function gemstoneCaratSkuToken(value: string) {
  const canonical = Number(value);
  return (Number.isFinite(canonical) ? String(canonical) : value.trim()).replace(/([0-9])[.,]([0-9])/g, "$1P$2").replace(/[^0-9A-Za-z]/g, "").toLocaleUpperCase("en");
}

function gemstoneQualitySkuToken(value: string) {
  return gemstoneCutSkuToken(value).slice(0, 16);
}

function gemstoneVariantSkuSuffix(cutName: string, mode: NewProductVariantMode, size: string, carat: string, quality: string) {
  const cut = `C${gemstoneCutSkuToken(cutName)}`;
  if (mode === "GEMSTONE_CARAT") return `${cut}CT${gemstoneCaratSkuToken(carat)}`;
  if (mode === "GEMSTONE_CARAT_AND_QUALITY") return `${cut}CT${gemstoneCaratSkuToken(carat)}Q${gemstoneQualitySkuToken(quality)}`;
  return `${cut}S${gemstoneSizeSkuToken(size)}`;
}

function InboundReceiptPage({ products, categories, materials, onCategoryCreated, onCancel, onComplete, onNotify }: {
  products: InventoryProduct[]; categories: AdminCategory[]; materials: MaterialOption[];
  onCategoryCreated: (category: AdminCategory) => void;
  onCancel: () => void; onComplete: () => Promise<void>; onNotify: (message: string) => void;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const [categoryOptions, setCategoryOptions] = useState(categories);
  const [materialOptions, setMaterialOptions] = useState(materials);
  const [receivedAt, setReceivedAt] = useState(today);
  const [receiptNo, setReceiptNo] = useState("");
  const [supplierName, setSupplierName] = useState("");
  const [supplierIsNew, setSupplierIsNew] = useState(false);
  const [supplierOptions, setSupplierOptions] = useState<string[]>([]);
  const [receiver, setReceiver] = useState("Admin");
  const [warehouseName, setWarehouseName] = useState("Kho chính");
  const [paymentMethod, setPaymentMethod] = useState("Chuyển khoản");
  const [discountPercent, setDiscountPercent] = useState("0");
  const [vatPercent, setVatPercent] = useState("0");
  const [note, setNote] = useState("");
  const [additionalNote, setAdditionalNote] = useState("");
  const [lines, setLines] = useState<ReceiptLine[]>([]);
  const [existingProductPickerOpen, setExistingProductPickerOpen] = useState(false);
  const [documents, setDocuments] = useState<ReceiptDocument[]>([]);
  const [documentBusy, setDocumentBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [receiptPasswordDialog, setReceiptPasswordDialog] = useState(false);
  const [receiptAuthorizationPassword, setReceiptAuthorizationPassword] = useState("");
  const receiptSubmitLock = useRef(false);
  const [skuRules, setSkuRules] = useState<SkuRule[]>([]);
  const [ruleModal, setRuleModal] = useState(false);
  const [ruleCategoryId, setRuleCategoryId] = useState("");
  const [rulePrefix, setRulePrefix] = useState("");
  const [ruleSkuFormat, setRuleSkuFormat] = useState<SkuRule["skuFormat"]>("SEQUENTIAL");
  const [stoneMaterialIdsDraft, setStoneMaterialIdsDraft] = useState<string[]>([]);
  const [stonePrefixDraft, setStonePrefixDraft] = useState<Record<string, string>>({});
  const [ruleSaving, setRuleSaving] = useState(false);
  const [ruleNotice, setRuleNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [addingRuleMaterial, setAddingRuleMaterial] = useState(false);
  const [savingRuleMaterial, setSavingRuleMaterial] = useState(false);
  const [ruleMaterialName, setRuleMaterialName] = useState("");
  const [sphereCatalog, setSphereCatalog] = useState<SphereCatalogGroup[]>([]);
  const [newProductModal, setNewProductModal] = useState(false);
  const [newProductKind, setNewProductKind] = useState<"Trang sức" | "Đá quý" | "Vật phẩm">("Trang sức");
  const [newProductCategoryId, setNewProductCategoryId] = useState("");
  const [newProductGemstoneTypeId, setNewProductGemstoneTypeId] = useState("");
  const [newProductMaterialId, setNewProductMaterialId] = useState("");
  const [newProductZeroStockMode, setNewProductZeroStockMode] = useState(false);
  const [newProductNameOverride, setNewProductNameOverride] = useState("");
  const [newProductSalePrice, setNewProductSalePrice] = useState("");
  const [newProductQuantity, setNewProductQuantity] = useState("1");
  const [newProductUnitCost, setNewProductUnitCost] = useState("0");
  const [newProductVariantChoice, setNewProductVariantChoice] = useState<JewelryVariantChoice>("SINGLE");
  const [newJadeBangleSingle, setNewJadeBangleSingle] = useState(true);
  const [newJadeSku, setNewJadeSku] = useState("");
  const [newJadeName, setNewJadeName] = useState("");
  const [newProductVariants, setNewProductVariants] = useState<ReceiptVariantDraft[]>([]);
  const [newVariantQuality, setNewVariantQuality] = useState("A");
  const [newVariantSize, setNewVariantSize] = useState("8mm");
  const [newVariantCarat, setNewVariantCarat] = useState("1");
  const [newVariantGemstoneQuality, setNewVariantGemstoneQuality] = useState("A");
  const [newVariantCutCategoryId, setNewVariantCutCategoryId] = useState("");
  const [cutRules, setCutRules] = useState<CutRule[]>([]);
  const [cutRevision, setCutRevision] = useState("");
  const [cutDialog, setCutDialog] = useState(false);
  const [sizeMode, setSizeMode] = useState<SizeMode>("");
  const [widthMm, setWidthMm] = useState("");
  const [heightMm, setHeightMm] = useState("");
  const [diameterMm, setDiameterMm] = useState("");
  const [newVariantSkuSuffix, setNewVariantSkuSuffix] = useState("");
  const [newVariantQuantity, setNewVariantQuantity] = useState("1");
  const [newVariantUnitCost, setNewVariantUnitCost] = useState("0");
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newCategoryPrefix, setNewCategoryPrefix] = useState("");
  const [newCategorySlug, setNewCategorySlug] = useState("");
  const [newCategorySlugEdited, setNewCategorySlugEdited] = useState(false);
  const [newCategoryLevel, setNewCategoryLevel] = useState<1 | 2 | 3>(2);
  const [newCategoryParentId, setNewCategoryParentId] = useState("");
  const [newCategoryPricingMode, setNewCategoryPricingMode] = useState<AdminCategory["pricingMode"]>("GEMSTONE_CARAT");
  const [creatingOption, setCreatingOption] = useState(false);
  const [newSkuSequence, setNewSkuSequence] = useState("");
  const [newOtherSku, setNewOtherSku] = useState("");
  const [newOtherQuantity, setNewOtherQuantity] = useState("1");
  const [newOtherKg, setNewOtherKg] = useState("");
  const [newOtherSphereHierarchy, setNewOtherSphereHierarchy] = useState<SphereHierarchy>({ groupName: "", typeName: "", quality: "" });
  const [newOtherSphereItems, setNewOtherSphereItems] = useState<ReceiptSphereItem[]>([]);
  const [newBangleQualityCode, setNewBangleQualityCode] = useState("");
  const [newBangleQuality, setNewBangleQuality] = useState("");
  const [newBangleSizeMm, setNewBangleSizeMm] = useState("");
  const [newSkuPreview, setNewSkuPreview] = useState("");
  const [newSkuError, setNewSkuError] = useState("");
  const [newSkuLookup, setNewSkuLookup] = useState<InventorySkuLookup | null>(null);

  const ruleCategories = useMemo(() => categoryOptions.filter((category) =>
    Boolean(category.id.trim())
    && category.status === "Hoạt động"
    && category.level !== undefined
    && category.level > 1
    && (category.kind === "Đá quý" ? category.level === 2 : category.usage === "product" && (category.kind === "Trang sức" || category.kind === "Vật phẩm"))
    && (category.kind === "Trang sức" || category.kind === "Đá quý" || category.kind === "Vật phẩm")), [categoryOptions]);
  const gemstoneTypeOptions = categoryOptions.filter((category) => category.kind === "Đá quý" && category.level === 2 && category.status === "Hoạt động");
  const gemstoneCutOptions = categoryOptions.filter((category) => category.kind === "Đá quý" && category.usage === "product" && category.level === 3 && category.parentId === newProductGemstoneTypeId && category.status === "Hoạt động");
  const newProductCategories = newProductKind === "Đá quý" ? gemstoneTypeOptions : ruleCategories.filter((category) => category.kind === newProductKind);
  const newCategoryParents = newCategoryLevel > 1 ? categoryOptions.filter((category) => (category.status === "Hoạt động" || newProductKind === "Đá quý" && newCategoryLevel === 2 && category.level === 1) && category.kind === newProductKind && category.level === newCategoryLevel - 1 && (newProductKind !== "Đá quý" || newCategoryLevel !== 2 || category.slug === "da-quy" || category.name === "Đá quý") && (newProductKind === "Đá quý" && newCategoryLevel === 3 ? category.level === 2 : category.usage !== "stone")) : [];
  const selectedNewCategoryParent = newCategoryParents.find((category) => category.id === newCategoryParentId) || newCategoryParents[0];
  const newProductCategory = newProductCategories.find((category) => category.id === newProductCategoryId);
  const newProductRule = skuRules.find((rule) => rule.categoryId === (newProductKind === "Đá quý" ? newProductGemstoneTypeId : newProductCategoryId));
  const newProductIsJadeBangle = newProductKind === "Trang sức" && newProductCategory?.slug === "vong-kieng"
    && materialOptions.find(m => m.id === newProductMaterialId)?.name.trim().normalize("NFC").toLocaleLowerCase("vi") === "cẩm thạch";
  const newProductJadeSingle = newProductIsJadeBangle && newJadeBangleSingle;
  const newProductUsesBangleSku = newProductKind === "Trang sức" && newProductCategory?.slug === "vong-kieng" && newProductRule?.skuFormat === "BANGLE_SHAPE_QUALITY_SIZE" && !newProductJadeSingle;
  const newProductVariantMode: NewProductVariantMode = newProductJadeSingle ? null : newProductZeroStockMode && newProductKind !== "Đá quý" && !newProductUsesBangleSku ? null : newProductKind === "Đá quý" ? variantModeForCategory(newProductCategories.find((category) => category.id === newProductCategoryId), categoryOptions) : newProductKind === "Vật phẩm" ? null : newProductUsesBangleSku ? "BANGLE_SHAPE_QUALITY_SIZE" : newProductVariantChoice === "SINGLE" ? null : newProductVariantChoice;
  const newProductIsCarat = newProductVariantMode === "GEMSTONE_CARAT" || newProductVariantMode === "GEMSTONE_CARAT_AND_QUALITY";
  const newOtherInventoryProduct = newProductKind === "Vật phẩm" ? {
    kind: "OTHER" as const,
    sku: newOtherSku,
    name: newProductCategory?.name || "",
    category: newProductCategory || null,
  } : null;
  const newOtherIsWeightBased = Boolean(newOtherInventoryProduct && isWeightBasedPhysicalItem(newOtherInventoryProduct));
  const newOtherIsSphere = Boolean(newOtherInventoryProduct && (
    /^(?:CAU|TRU)(?:[-\s]|$)/.test(newOtherSku.trim().toLocaleUpperCase("en"))
    || /qua cau|trụ|tru/i.test(`${newProductCategory?.name || ""} ${newOtherSku}`)
  ));
  const newProductScopeMaterials = materialOptions.filter((material) => material.active && material.kind === "STONE" && material.scope === newProductKind && (!Array.isArray(material.appliedCategoryIds) || material.appliedCategoryIds.includes(newProductCategoryId)));
  const newProductAllowedMaterialIds = newProductRule
    ? new Set(Array.isArray(newProductRule.materialOptionIds) ? newProductRule.materialOptionIds : newProductScopeMaterials.map((material) => material.id))
    : new Set<string>();
  const newProductMaterials = newProductScopeMaterials.filter((material) => Array.isArray(material.appliedCategoryIds)
    ? material.appliedCategoryIds.includes(newProductCategoryId)
    : newProductAllowedMaterialIds.has(material.id));
  const ruleCategory = ruleCategories.find((category) => category.id === ruleCategoryId);
  const ruleScopeMaterials = materialOptions.filter((material) => material.active && material.kind === "STONE" && material.scope === (ruleCategory?.kind === "Đá quý" ? "Đá quý" : ruleCategory?.kind === "Vật phẩm" ? "Vật phẩm" : "Trang sức") && (!Array.isArray(material.appliedCategoryIds) || material.appliedCategoryIds.includes(ruleCategoryId)));
  const ruleMaterials = ruleScopeMaterials.filter((material) => stoneMaterialIdsDraft.includes(material.id));
  const savedSkuRules = skuRules.filter((rule) => ruleCategories.some((category) => category.id === rule.categoryId)).map((rule) => ({
    ...rule,
    category: categoryOptions.find((category) => category.id === rule.categoryId),
    materialSummary: (Array.isArray(rule.materialOptionIds) ? rule.materialOptionIds : rule.materialPrefixes.map((entry) => entry.materialOptionId)).map((materialOptionId) => {
      const materialName = materialOptions.find((material) => material.id === materialOptionId)?.name || "Loại đá";
      const prefix = rule.materialPrefixes.find((entry) => entry.materialOptionId === materialOptionId)?.prefix;
      return `${prefix ? `${prefix} ` : ""}(${materialName})`;
    }).join(" · "),
  }));
  const productForReceiptLine = (line: ReceiptLine) => products.find((product) => product.id === line.productId);
  const isWeightReceiptLine = (line: ReceiptLine) => {
    const product = productForReceiptLine(line);
    if (product) return isWeightBasedPhysicalItem(product);
    if (line.newProduct?.kind === "OTHER") {
      const category = categoryOptions.find((item) => item.id === line.newProduct?.categoryId);
      return isWeightBasedPhysicalItem({ kind: "OTHER", sku: line.newProduct.sku, name: line.newProduct.name, category });
    }
    return false;
  };
  const isSphereReceiptProduct = (product?: InventoryProduct) => {
    if (!product) return false;
    if (product.sphereStoneType || product.sphereQuality || product.sphereItems?.length) return true;
    const normalized = `${product.name} ${product.category?.name || ""}`
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[đĐ]/g, "d")
      .toLocaleLowerCase("vi");
    return /^(?:CAU|TRU)(?:[-\s]|$)/.test(product.sku.trim().toLocaleUpperCase("en")) || normalized.includes("qua cau") || /^tru(?:\s|$)/.test(normalized) || product.category?.name.trim().toLocaleLowerCase("vi") === "trụ";
  };
  const isSphereReceiptLine = (line: ReceiptLine) => {
    const product = productForReceiptLine(line);
    if (product) return isWeightReceiptLine(line) && isSphereReceiptProduct(product);
    if (line.newProduct?.kind !== "OTHER" || !isWeightReceiptLine(line)) return false;
    const category = categoryOptions.find((item) => item.id === line.newProduct?.categoryId);
    const normalized = `${line.newProduct.sku} ${line.newProduct.name} ${category?.name || ""}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLocaleLowerCase("vi");
    return /^(?:CAU|TRU)(?:[-\s]|$)/.test(line.newProduct.sku.trim().toLocaleUpperCase("en")) || normalized.includes("qua cau") || /(?:^|\s)tru(?:\s|$)/.test(normalized) || category?.name.trim().toLocaleLowerCase("vi") === "trụ";
  };
  const sphereWeightTotal = (line: ReceiptLine) => Math.round((line.sphereItems || []).reduce((sum, sphere) => sum + (Number(sphere.weightKg) || 0), 0) * 1000) / 1000;
  const sphereHierarchyForProduct = (product?: InventoryProduct): SphereHierarchy => ({
    groupName: product?.sphereStoneType?.group?.name || "",
    typeName: product?.sphereStoneType?.name || "",
    quality: product?.sphereQuality || "",
  });
  const sphereHierarchyComplete = (line: ReceiptLine) => Boolean(
    line.sphereHierarchy?.groupName.trim()
    && line.sphereHierarchy?.typeName.trim()
    && line.sphereHierarchy?.quality.trim(),
  );
  const sphereWeightsMatch = (line: ReceiptLine) => {
    const spheres = line.sphereItems || [];
    const declaredKg = Number(line.quantityKg);
    return spheres.length > 0
      && Number.isFinite(declaredKg)
      && declaredKg > 0
      && spheres.every((sphere) => Number.isFinite(Number(sphere.weightKg)) && Number(sphere.weightKg) > 0 && Math.abs(Math.round(Number(sphere.weightKg) * 1000) - Number(sphere.weightKg) * 1000) < 1e-8)
      && sphereWeightTotal(line) === Math.round(declaredKg * 1000) / 1000;
  };
  const receiptLineAmount = (line: ReceiptLine) => line.quantityCarat != null ? Math.round(Number(line.quantityCarat) * Number(line.unitCost || 0)) : line.newProduct?.variants?.length
    ? line.newProduct.variants.reduce((sum, variant) => sum + variant.quantity * variant.unitCost, 0)
    : line.unitCost == null ? 0 : (isWeightReceiptLine(line) ? Number(line.quantityKg) || 0 : Number(line.quantity) || 0) * line.unitCost;
  const totalQuantity = lines.reduce((total, line) => total + (line.newProduct?.variants?.length ? line.newProduct.variants.reduce((sum, variant) => sum + variant.quantity, 0) : isSphereReceiptLine(line) ? (line.sphereItems?.length || 0) : Number(line.quantity) || 0), 0);
  const totalQuantityCarat = lines.reduce((total, line) => total + Number(line.quantityCarat || 0), 0);
  const totalQuantityKg = lines.reduce((total, line) => total + (isWeightReceiptLine(line) ? Number(line.quantityKg) || 0 : 0), 0);
  const subtotalAmount = lines.reduce((total, line) => total + receiptLineAmount(line), 0);
  const discountRate = Math.min(100, Math.max(0, Number(discountPercent) || 0));
  const vatRate = Math.min(100, Math.max(0, Number(vatPercent) || 0));
  const discountAmount = Math.round(subtotalAmount * discountRate / 100);
  const vatAmount = Math.round((subtotalAmount - discountAmount) * vatRate / 100);
  const totalAmount = subtotalAmount - discountAmount + vatAmount;
  const completeLines = lines.filter((line) => (line.productId || line.newProduct)
    && (line.quantityCarat != null ? Number.isFinite(Number(line.quantityCarat)) && (Number(line.quantityCarat) > 0 || Boolean(line.newProduct && Number(line.quantityCarat) === 0)) : isWeightReceiptLine(line) ? Number(line.quantityKg) > 0 && (isSphereReceiptLine(line) ? Boolean(line.sphereItems?.length) : Number.isInteger(Number(line.quantity)) && Number(line.quantity) > 0) : line.newProduct?.zeroStockCatalog === true ? Number.isInteger(Number(line.quantity)) && Number(line.quantity) === 0 : line.quantity > 0)
    && (!isSphereReceiptLine(line) || (sphereHierarchyComplete(line) && sphereWeightsMatch(line))));
  const suppliers = [...new Set(supplierOptions.filter(Boolean))];

  useEffect(() => { setCategoryOptions(categories); }, [categories]);
  useEffect(() => {
    if (ruleCategories.some((category) => category.id === ruleCategoryId)) return;
    setRuleCategoryId(ruleCategories[0]?.id || "");
  }, [ruleCategories, ruleCategoryId]);

  useEffect(() => {
    let alive = true;
    void request<{ rules: CutRule[]; revision: string }>("inventory/gemstone-cut-rules")
      .then(data => { if (alive) { setCutRules(data.rules); setCutRevision(data.revision); } })
      .catch(e => { if (alive) onNotify(e instanceof Error ? e.message : "Không tải được kiểu cắt đá quý."); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    let alive = true;
    void Promise.all([
      request<{ rules: SkuRule[] }>("inventory/sku-rules"),
      request<ReceiptRecord[]>("inventory/receipts?limit=200"),
      request<SphereCatalogGroup[]>("inventory/spheres/catalog"),
    ]).then(([ruleData, receiptData, hierarchyData]) => {
      if (!alive) return;
      const loadedRules = ruleData.rules || [];
      setSkuRules(loadedRules);
      setSupplierOptions([...new Set(receiptData.map((receipt) => receipt.supplierName || "").filter(Boolean))]);
      setSphereCatalog(hierarchyData || []);
    }).catch((cause) => onNotify(cause instanceof Error ? cause.message : "Không tải được thông tin phiếu nhập."));
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    let alive = true;
    if (!receivedAt) { setReceiptNo(""); return () => { alive = false; }; }
    void request<{ receiptNo: string }>(`inventory/receipts/next-number?date=${encodeURIComponent(receivedAt)}`)
      .then((result) => { if (alive) setReceiptNo(result.receiptNo); })
      .catch(() => { if (alive) setReceiptNo(`PN${receivedAt.replaceAll("-", "")}-01`); });
    return () => { alive = false; };
  }, [receivedAt]);

  useEffect(() => {
    if (!ruleCategoryId) { setRulePrefix(""); setRuleSkuFormat("SEQUENTIAL"); setStoneMaterialIdsDraft([]); setStonePrefixDraft({}); return; }
    const existing = skuRules.find((rule) => rule.categoryId === ruleCategoryId);
    setRulePrefix(existing?.prefix || "");
    const selectedCategory = ruleCategories.find((category) => category.id === ruleCategoryId);
    setRuleSkuFormat(existing?.skuFormat || (selectedCategory?.slug === "vong-kieng" ? "BANGLE_SHAPE_QUALITY_SIZE" : "SEQUENTIAL"));
    setStonePrefixDraft(Object.fromEntries((existing?.materialPrefixes || []).map((entry) => [entry.materialOptionId, entry.prefix])));
    const selectedRuleKind = ruleCategories.find((category) => category.id === ruleCategoryId)?.kind;
    const scope = selectedRuleKind === "Đá quý" ? "Đá quý" : selectedRuleKind === "Trang sức" ? "Trang sức" : null;
    setStoneMaterialIdsDraft(existing
      ? Array.isArray(existing.materialOptionIds)
        ? existing.materialOptionIds.filter((id) => scope && materialOptions.some((material) => material.id === id && material.active && material.scope === scope))
        : scope ? materialOptions.filter((material) => material.active && material.kind === "STONE" && material.scope === scope).map((material) => material.id) : []
      : []);
  }, [ruleCategoryId, skuRules]);

  useEffect(() => {
    if (newCategoryLevel === 1 || newCategoryParents.some((category) => category.id === newCategoryParentId)) return;
    const firstParent = newCategoryParents[0];
    if (firstParent) setNewCategoryParentId(firstParent.id);
  }, [categoryOptions, newProductKind, newCategoryLevel, newCategoryParentId]);

  useEffect(() => {
    let alive = true;
    setNewSkuPreview(""); setNewSkuError(""); setNewSkuLookup(null);
    if (newProductKind === "Vật phẩm") return () => { alive = false; };
    if (newProductJadeSingle) {
      const sku = newJadeSku.trim().toUpperCase();
      if (!/^NSB[A-Z0-9]{2,48}$/.test(sku)) return () => { alive = false; };
      const query = new URLSearchParams({ categoryId: newProductCategoryId, materialOptionId: newProductMaterialId, standaloneJadeSku: sku });
      void request<InventorySkuLookup>(`inventory/sku-next?${query.toString()}`)
        .then(result => { if (alive) { setNewSkuPreview(result.sku); setNewSkuLookup(result); } })
        .catch(cause => { if (alive) setNewSkuError(cause instanceof Error ? cause.message : "Không kiểm tra được SKU."); });
      return () => { alive = false; };
    }
    const needsSequence = newProductKind !== "Đá quý" && !newProductUsesBangleSku && !newProductVariantMode;
    if (!newProductCategoryId || (!newProductUsesBangleSku && needsSequence && !newSkuSequence) || (newProductUsesBangleSku && !newProductMaterialId)) return () => { alive = false; };
    const query = new URLSearchParams({ categoryId: newProductCategoryId });
    if (newProductKind === "Đá quý") query.set("autoSequence", "true");
    if (newProductMaterialId) query.set("materialOptionId", newProductMaterialId);
    if (needsSequence && newSkuSequence) query.set("sequence", newSkuSequence);
    void request<InventorySkuLookup & { prefix?: string }>(`inventory/sku-next?${query.toString()}`)
      .then((result) => { if (alive) { setNewSkuPreview(result.sku || (newProductVariantMode ? result.prefix || "" : "")); setNewSkuLookup(result); if (result.sequence) setNewSkuSequence(result.sequence); } })
      .catch((cause) => { if (alive) { setNewSkuPreview(""); setNewSkuError(cause instanceof Error ? cause.message : "Chưa có quy tắc mã hàng."); } });
    return () => { alive = false; };
  }, [newProductCategoryId, newProductMaterialId, newSkuSequence, newProductVariantMode, newProductKind, newProductUsesBangleSku, newBangleQualityCode, newBangleQuality, newBangleSizeMm, skuRules, newProductJadeSingle, newJadeSku]);

  const updateLine = (key: string, update: Partial<ReceiptLine>) => setLines((current) => current.map((line) => line.key === key ? { ...line, ...update } : line));
  const addEmptyLine = () => setLines((current) => [...current, { key: crypto.randomUUID(), quantity: 1, unitCost: 0 }]);
  const addExistingProductLine = (product: InventoryProduct, variant?: Variant) => {
    const isSphere = isSphereReceiptProduct(product);
    setLines((current) => [...current, {
      key: crypto.randomUUID(),
      productId: product.id,
      variantId: variant?.id,
      quantity: product.stockCarat != null ? 0 : isWeightBasedPhysicalItem(product) ? (isSphere ? 0 : 1) : 1,
      quantityCarat: product.stockCarat != null ? null : undefined,
      quantityKg: isWeightBasedPhysicalItem(product) ? null : undefined,
      sphereItems: isSphere ? [] : undefined,
      sphereHierarchy: isSphere ? sphereHierarchyForProduct(product) : undefined,
      unitCost: 0,
    }]);
    setExistingProductPickerOpen(false);
  };
  const addSphereItem = (lineKey: string) => {
    setLines((current) => current.map((line) => line.key === lineKey
      ? { ...line, sphereItems: [...(line.sphereItems || []), { key: crypto.randomUUID(), weightKg: null }] }
      : line));
  };
  const updateSphereItemWeight = (lineKey: string, sphereKey: string, weightKg: number | null) => {
    setLines((current) => current.map((line) => line.key === lineKey
      ? { ...line, sphereItems: (line.sphereItems || []).map((sphere) => sphere.key === sphereKey ? { ...sphere, weightKg } : sphere) }
      : line));
  };
  const removeSphereItem = (lineKey: string, sphereKey: string) => {
    setLines((current) => current.map((line) => line.key === lineKey
      ? { ...line, sphereItems: (line.sphereItems || []).filter((sphere) => sphere.key !== sphereKey) }
      : line));
  };
  const createInventoryCategory = async () => {
    const name = newCategoryName.trim();
    const rawPrefix = newCategoryPrefix.trim().toLocaleUpperCase("en").replace(/[^A-Z0-9]/g, "");
    const isGemstoneTypeCategory = newProductKind === "Đá quý" && newCategoryLevel === 2;
    if (isGemstoneTypeCategory && newCategoryPricingMode === "GEMSTONE_CARAT" && !/^[A-Z0-9]{2}$/.test(rawPrefix)) {
      onNotify("Mã đá theo quy ước NCT cần đúng 2 ký tự, ví dụ PA → NCTPA.");
      return;
    }
    const prefix = isGemstoneTypeCategory && newCategoryPricingMode === "GEMSTONE_CARAT" ? `NCT${rawPrefix}` : rawPrefix;
    let parentCategory = selectedNewCategoryParent;
    if (!name) { onNotify("Nhập tên danh mục trước khi lưu."); return; }
    if (newProductKind === "Đá quý" && newCategoryLevel !== 2) { onNotify("Dạng cắt được tạo trong Sản phẩm → Loại đá → Mặt đá quý."); return; }
    if (newCategoryLevel > 1 && !parentCategory && newCategoryLevel !== 2) { onNotify(`Hãy tạo danh mục cấp ${newCategoryLevel - 1} trước.`); return; }
    if (newCategoryLevel > 1 && !rawPrefix) { onNotify("Nhập mã nhận diện cho danh mục cấp dưới."); return; }
    setCreatingOption(true);
    try {
      const apiKind = newProductKind === "Đá quý" ? "GEMSTONE" : newProductKind === "Vật phẩm" ? "OTHER" : "JEWELRY";
      const toAdminCategory = (record: Record<string, any>): AdminCategory => ({
        id: String(record.id), name: String(record.name), slug: String(record.slug || ""), products: 0,
        status: record.status === "INACTIVE" ? "Đã ẩn" : "Hoạt động", kind: record.kind === "GEMSTONE" ? "Đá quý" : record.kind === "OTHER" ? "Vật phẩm" : "Trang sức",
        usage: record.usage === "GEMSTONE_TYPE" ? "stone" : "product", level: Number(record.level || 2),
        parentId: record.parentId || undefined, pricingMode: record.pricingMode || "FIXED", sortOrder: String(record.sortOrder ?? 0),
      });
      if (newCategoryLevel === 2 && !parentCategory) {
        const inactiveParent = categoryOptions.find((category) => category.kind === newProductKind && category.level === 1 && category.usage !== "stone");
        if (inactiveParent) throw new Error(`Nhóm cấp 1 “${inactiveParent.name}” đang bị ẩn. Hãy bật nhóm này trong Danh mục rồi lưu lại.`);
        const rootName = newProductKind;
        const rootRecord = await request<Record<string, any>>("categories", { method: "POST", body: JSON.stringify({
          name: rootName, slug: categorySlug(rootName), kind: apiKind, usage: "PRODUCT_CATEGORY", level: 1,
          parentId: null, pricingMode: "FIXED", status: "ACTIVE",
          sortOrder: categoryOptions.filter((category) => category.kind === newProductKind && category.level === 1).reduce((max, category) => Math.max(max, Number(category.sortOrder) || 0), 0) + 1,
        }) });
        parentCategory = toAdminCategory(rootRecord);
        setCategoryOptions((current) => current.some((item) => item.id === parentCategory!.id) ? current : [...current, parentCategory!]);
        onCategoryCreated(parentCategory);
      }
      const nextSortOrder = categoryOptions.filter((category) => category.kind === newProductKind && category.level === newCategoryLevel && (category.parentId || "") === (parentCategory?.id || "")).reduce((max, category) => Math.max(max, Number(category.sortOrder) || 0), 0) + 1;
      const record = await request<Record<string, any>>("categories", { method: "POST", body: JSON.stringify({
        name,
        slug: newCategorySlug.trim() || categorySlug(name),
        kind: apiKind,
        usage: isGemstoneTypeCategory ? "GEMSTONE_TYPE" : "PRODUCT_CATEGORY",
        level: newCategoryLevel,
        parentId: parentCategory?.id || null,
        pricingMode: newCategoryLevel === 1 ? "FIXED" : newCategoryPricingMode || (newProductKind === "Đá quý" ? "GEMSTONE_CARAT" : "FIXED"),
        status: "ACTIVE",
        sortOrder: nextSortOrder,
      }) });
      const category = toAdminCategory(record);
      setCategoryOptions((current) => current.some((item) => item.id === category.id) ? current : [...current, category]);
      onCategoryCreated(category);
      setNewCategoryName(""); setNewCategorySlug(""); setNewCategorySlugEdited(false); setNewCategoryPrefix("");
      if (newCategoryLevel === 1) {
        setNewCategoryLevel(2);
        setNewCategoryParentId(category.id);
        setNewCategoryPricingMode(newProductKind === "Đá quý" ? "GEMSTONE_CARAT" : "FIXED");
        onNotify(`Đã tạo nhóm cấp 1 “${category.name}”. Chọn cấp 2 để thêm danh mục con vào menu.`);
        return;
      }

      if (isGemstoneTypeCategory) {
        setNewProductGemstoneTypeId(category.id);
        setNewProductCategoryId(category.id);
        setNewProductMaterialId("");
        setNewProductVariants([]);
        setNewVariantSkuSuffix("");
        setNewVariantCutCategoryId("");
        setCreatingCategory(false);
        const rule: SkuRule = { categoryId: category.id, prefix, materialOptionIds: [], materialPrefixes: [] };
        setRuleCategoryId(category.id);
        setRulePrefix(prefix);
        try {
          const rules = await request<{ rules: SkuRule[] }>("inventory/sku-rules", { method: "PATCH", body: JSON.stringify({ rules: [...skuRules.filter((item) => item.categoryId !== category.id), rule] }) });
          setSkuRules(rules.rules || []);
          onNotify(`Đã tạo loại đá “${category.name}” và lưu quy tắc SKU. Chọn mã thứ tự rồi chọn dạng cắt cho từng biến thể.`);
        } catch (cause) {
          setRuleModal(true);
          onNotify(`Đã tạo loại đá “${category.name}”. Chưa lưu được quy tắc SKU: ${cause instanceof Error ? cause.message : "hãy thử lưu quy tắc lại."}`);
        }
        return;
      }

      setNewProductCategoryId(category.id);
      if (newProductKind === "Đá quý" && parentCategory) setNewProductGemstoneTypeId(parentCategory.id);
      setNewProductMaterialId("");
      setNewProductVariantChoice(jewelryVariantChoiceForCategory(category, [...categoryOptions, category]));
      setNewProductVariants([]);
      setNewVariantSkuSuffix("");
      setCreatingCategory(false);
      setRuleCategoryId(category.id);
      setRulePrefix(prefix);
      const rule: SkuRule = { categoryId: category.id, prefix, materialOptionIds: [], materialPrefixes: [] };
      try {
        const rules = await request<{ rules: SkuRule[] }>("inventory/sku-rules", { method: "PATCH", body: JSON.stringify({ rules: [...skuRules.filter((item) => item.categoryId !== category.id), rule] }) });
        setSkuRules(rules.rules || []);
        onNotify(`Đã tạo danh mục ${category.name}, lưu quy tắc mã hàng và đồng bộ lên menu.`);
      } catch (cause) {
        setRuleModal(true);
        onNotify(`Danh mục “${category.name}” đã được tạo. Chưa lưu được quy tắc SKU: ${cause instanceof Error ? cause.message : "hãy thử lưu quy tắc lại."}`);
      }
    } catch (cause) { onNotify(cause instanceof Error ? cause.message : "Không tạo được danh mục mới."); }
    finally { setCreatingOption(false); }
  };
  const createRuleMaterial = async () => {
    const name = ruleMaterialName.trim();
    if (!ruleCategory || !name) return;
    if (ruleCategory.kind === "Vật phẩm") return;
    const scope = ruleCategory.kind === "Đá quý" ? "Đá quý" : "Trang sức";
    const duplicate = materialOptions.find((material) => material.active && material.kind === "STONE" && material.scope === scope && material.name.localeCompare(name, "vi", { sensitivity: "accent" }) === 0);
    if (duplicate) {
      setRuleNotice({ kind: "error", text: `Loại đá “${duplicate.name}” đã có trong danh sách.` });
      return;
    }
    setSavingRuleMaterial(true);
    setRuleNotice(null);
    try {
      const record = await request<Record<string, any>>("materials", { method: "POST", body: JSON.stringify({ name, scope: scope === "Đá quý" ? "GEMSTONE" : "JEWELRY", kind: "STONE", active: true }) });
      const material: MaterialOption = { id: String(record.id), name: String(record.name), scope: record.scope === "GEMSTONE" ? "Đá quý" : "Trang sức", kind: "STONE", active: record.active !== false, ...(record.imageUrl ? { imageUrl: record.imageUrl } : {}), sortOrder: Number(record.sortOrder || 0) };
      setMaterialOptions((current) => current.some((item) => item.id === material.id) ? current : [...current, material]);
      setStoneMaterialIdsDraft((current) => current.includes(material.id) ? current : [...current, material.id]);
      setStonePrefixDraft((current) => ({ ...current, [material.id]: "" }));
      setRuleMaterialName("");
      setAddingRuleMaterial(false);
      setRuleNotice({ kind: "success", text: `Đã thêm loại đá “${material.name}” vào database. Có thể để trống tiền tố riêng.` });
    } catch (cause) {
      setRuleNotice({ kind: "error", text: cause instanceof Error ? cause.message : "Không thêm được loại đá." });
    } finally { setSavingRuleMaterial(false); }
  };
  const addNewProductLine = () => {
    const quantity = Number(newProductQuantity);
    const unitCost = Number(newProductUnitCost);
    if (newProductKind === "Vật phẩm") {
      const category = newProductCategory;
      const sku = newOtherSku.trim().toLocaleUpperCase("en");
      if (!category || !sku || !newProductRule) { onNotify("Chọn danh mục Vật Phẩm có quy tắc SKU và nhập mã SKU theo quy ước đã chốt."); return; }
      if (lines.some((line) => line.newProduct?.sku.toLocaleUpperCase("en") === sku)) { onNotify(`Mã ${sku} đã có trong phiếu nhập.`); return; }
      if (!Number.isInteger(unitCost) || unitCost < 0) { onNotify("Đơn giá nhập phải là số nguyên không âm."); return; }
      if (newOtherIsWeightBased && (!Number.isInteger(Number(newOtherQuantity)) || Number(newOtherQuantity) < 1 || Number(newOtherQuantity) > 100000)) { onNotify("Số lượng sản phẩm phải từ 1 đến 100.000."); return; }
      if (newOtherIsWeightBased && !newOtherIsSphere && (!Number.isFinite(Number(newOtherKg)) || Number(newOtherKg) <= 0)) { onNotify("Nhập tổng khối lượng lớn hơn 0 kg."); return; }
      if (newOtherIsSphere && (!newOtherSphereHierarchy.groupName.trim() || !newOtherSphereHierarchy.typeName.trim() || !newOtherSphereHierarchy.quality.trim())) { onNotify("Chọn đủ Nhóm đá → Loại đá → Chất lượng cho Cầu/Trụ."); return; }
      if (newOtherIsSphere && (!newOtherSphereItems.length || newOtherSphereItems.some((item) => !Number.isFinite(Number(item.weightKg)) || Number(item.weightKg) <= 0))) { onNotify("Thêm từng quả/trụ và nhập kg lớn hơn 0 cho mỗi món."); return; }
      const sphereKg = Math.round(newOtherSphereItems.reduce((sum, item) => sum + Number(item.weightKg || 0), 0) * 1000) / 1000;
      const count = newOtherIsSphere ? newOtherSphereItems.length : newOtherIsWeightBased ? Number(newOtherQuantity) : quantity;
      if (!newOtherIsWeightBased && (!Number.isInteger(count) || count < 1 || count > 100000)) { onNotify("Số lượng nhập phải từ 1 đến 100.000."); return; }
      const generatedName = newOtherIsSphere
        ? [category.name, newOtherSphereHierarchy.typeName.trim(), newOtherSphereHierarchy.quality.trim()].filter(Boolean).join(" ")
        : category.name;
      const newProduct = { kind: "OTHER" as const, name: generatedName, categoryId: category.id, sku, legacySku: sku, allowLegacySku: true };
      setLines((current) => [...current, {
        key: crypto.randomUUID(),
        quantity: count,
        ...(newOtherIsWeightBased ? { quantityKg: newOtherIsSphere ? sphereKg : Number(newOtherKg) } : {}),
        ...(newOtherIsSphere ? { sphereHierarchy: { ...newOtherSphereHierarchy }, sphereItems: newOtherSphereItems.map((item) => ({ ...item })) } : {}),
        unitCost,
        newProduct,
      }]);
      setNewProductModal(false);
      setNewOtherSku(""); setNewSkuPreview(""); setNewOtherQuantity("1"); setNewOtherKg("");
      setNewOtherSphereHierarchy({ groupName: "", typeName: "", quality: "" }); setNewOtherSphereItems([]);
      setNewProductUnitCost("0");
      onNotify(`Đã thêm SKU Vật Phẩm ${sku} vào phiếu nhập; tồn theo số lượng và kg sẽ được cập nhật cùng giao dịch.`);
      return;
    }
    if (!newProductCategoryId || (newProductKind === "Đá quý" ? !newProductGemstoneTypeId : !newProductMaterialId) || !newSkuPreview) return;
    if (newProductZeroStockMode && ((newProductKind !== "Trang sức" && newProductKind !== "Đá quý") || quantity !== 0 || !newProductNameOverride.trim() || (!newProductUsesBangleSku && !newProductJadeSingle && (!newProductSalePrice.trim() || !Number.isSafeInteger(Number(newProductSalePrice)) || Number(newProductSalePrice) <= 0)))) {
      onNotify("Mã tồn 0 cần có tên hàng, giá bán hợp lệ và số lượng đúng 0.");
      return;
    }
    if (newProductIsCarat) {
      if (!newProductVariants.length || newProductVariants.some(v => !v.cutRuleId || !v.sizeMode || !Number.isFinite(Number(v.carat)) || (newProductZeroStockMode ? Number(v.carat) !== 0 : Number(v.carat) <= 0))) { onNotify("Nhập đủ kiểu cắt, size và khối lượng carat."); return; }
      const gemstoneType = gemstoneTypeOptions.find(c => c.id === newProductGemstoneTypeId);
      if (!gemstoneType) return;
      const drafts: ReceiptLine[] = newProductVariants.map(v => {
        const sku = newSkuPreview + v.skuSuffix;
        return { key: crypto.randomUUID(), quantity: 0, quantityCarat: Number(v.carat), unitCost: newProductZeroStockMode ? null : v.unitCost,
          newProduct: { name: newProductZeroStockMode ? newProductNameOverride.trim() : gemstoneType.name, kind: "GEMSTONE", categoryId: newProductCategoryId, gemstoneTypeId: newProductGemstoneTypeId,
            sku, legacySku: sku, allowLegacySku: true, caratInventory: true, cutRuleId: v.cutRuleId, sizeMode: v.sizeMode, widthMm: v.widthMm, heightMm: v.heightMm, diameterMm: v.diameterMm, gemstoneQuality: v.gemstoneQuality,
            ...(newProductZeroStockMode ? { price: Number(newProductSalePrice) } : {}) } };
      });
      if (drafts.some(d => lines.some(l => l.newProduct?.sku === d.newProduct?.sku) || products.some(p => p.sku === d.newProduct?.sku))) { onNotify("SKU đã tồn tại. Hãy chọn sản phẩm có sẵn để nhập thêm hoặc mở lại biểu mẫu để cấp mã mới."); return; }
      setLines(current => [...current, ...drafts]); setNewProductModal(false); setNewProductZeroStockMode(false); setNewProductNameOverride(""); setNewProductSalePrice(""); setNewProductVariants([]); setNewSkuSequence(""); setNewSkuLookup(null); setNewVariantCutCategoryId("");
      onNotify("Đã thêm dòng đá quý theo carat vào phiếu nhập."); return;
    }
    if (!newProductJadeSingle && !newProductUsesBangleSku && (!newProductVariantMode || newProductKind === "Đá quý") && (!/^\d+$/.test(newSkuSequence) || Number(newSkuSequence) <= 0)) return;
    if (newProductJadeSingle && !newProductZeroStockMode && !newJadeName.trim()) { onNotify("Nhập tên kiềng Cẩm thạch."); return; }
    if (lines.some((line) => line.newProduct?.sku === newSkuPreview)) { onNotify(`Mã ${newSkuPreview} đã có trong phiếu nhập. Hãy chọn số khác.`); return; }
    if (newProductVariantMode && (!newProductVariants.length || newProductVariants.some((variant) => !Number.isInteger(variant.quantity) || (newProductZeroStockMode ? variant.quantity !== 0 : variant.quantity < 1) || !Number.isInteger(variant.unitCost) || variant.unitCost < 0))) return;
    if (!newProductVariantMode && !newProductZeroStockMode && (!Number.isInteger(quantity) || quantity < 1 || quantity > 100000 || !Number.isInteger(unitCost) || unitCost < 0)) return;
    const variants = newProductVariantMode ? newProductVariants.map((variant) => {
      const quality = newProductKind === "Đá quý" ? variant.quality : newProductVariantMode === "SIZE" ? "Kích thước" : variant.quality;
      return { ...variant, quality, sku: receiptVariantSku(newSkuPreview, variant.skuSuffix) };
    }) : undefined;
    const itemQuantity = variants?.reduce((sum, variant) => sum + variant.quantity, 0) ?? quantity;
    const weightedUnitCost = variants?.length && itemQuantity > 0 ? Math.round(variants.reduce((sum, variant) => sum + variant.quantity * variant.unitCost, 0) / itemQuantity) : unitCost;
    const gemstoneType = gemstoneTypeOptions.find((category) => category.id === newProductGemstoneTypeId);
    const bangleMaterialName = newProductMaterials.find((material) => material.id === newProductMaterialId)?.name || "";
    const generatedName = newProductZeroStockMode ? newProductNameOverride.trim() : newSkuLookup?.existingProduct?.name || (newProductJadeSingle ? newJadeName.trim() : "") || (newProductKind === "Đá quý" ? gemstoneType?.name : [newProductCategory?.name, bangleMaterialName].filter(Boolean).join(" ")) || `Mặt hàng ${newSkuPreview}`;
    const newProduct = {
      name: generatedName,
      kind: newProductKind === "Đá quý" ? "GEMSTONE" as const : newProductKind === "Trang sức" ? "JEWELRY" as const : undefined,
      categoryId: newProductCategoryId,
      ...(newProductKind === "Đá quý"
        ? { gemstoneTypeId: newProductGemstoneTypeId, skuSequence: newSkuSequence }
        : newProductMaterialId
          ? { materialOptionId: newProductMaterialId, ...(!newProductUsesBangleSku && !newProductJadeSingle && !variants ? { skuSequence: newSkuSequence } : {}) }
          : {}),
      ...(!newProductUsesBangleSku && !newProductJadeSingle && !variants && newProductKind !== "Đá quý" ? { skuSequence: newSkuSequence } : {}),
      sku: newSkuPreview,
      ...(newProductJadeSingle ? { standaloneJadeBangle: true, allowLegacySku: true, legacySku: newSkuPreview } : {}),
      ...(newProductZeroStockMode ? { zeroStockCatalog: true, price: newProductSalePrice.trim() ? Number(newProductSalePrice) : null } : {}),
      ...(variants ? { variants } : {}),
    };
    setLines((current) => [...current, { key: crypto.randomUUID(), quantity: itemQuantity, unitCost: newProductZeroStockMode ? null : weightedUnitCost, newProduct }]);
    setNewProductModal(false);
    setNewProductZeroStockMode(false); setNewProductNameOverride(""); setNewProductSalePrice("");
    setNewProductQuantity("1"); setNewProductUnitCost("0"); setNewProductVariants([]); setNewSkuSequence(""); setNewSkuLookup(null); setNewVariantCutCategoryId(""); setNewBangleQualityCode(""); setNewBangleQuality(""); setNewBangleSizeMm("");
    setNewJadeSku(""); setNewJadeName("");
    onNotify(newProduct.zeroStockCatalog
      ? `Đã thêm ${newProduct.sku} vào phiếu nhập với tồn ban đầu 0. Khi chốt phiếu, Admin phải nhập mật khẩu; mã sẽ được ghi nhận ở POS365 nhưng không đăng bán trên website.`
      : newSkuLookup?.existingProduct
      ? `Đã thêm dòng nhập cho SKU ${newSkuPreview}; tồn kho của sản phẩm sẽ được cộng dồn khi lưu phiếu.`
      : `Đã thêm dòng nhập cho SKU ${newSkuPreview}. Sản phẩm mới sẽ được tạo nháp nếu mã chưa có.`);
  };

  const addNewProductVariant = () => {
    const cutCategory = cutRules.find((rule) => rule.id === newVariantCutCategoryId);
    const isBangle = newProductVariantMode === "BANGLE_SHAPE_QUALITY_SIZE";
    const quality = isBangle ? newBangleQuality.trim().toLocaleUpperCase("en") : newProductKind === "Đá quý" ? cutCategory?.name || "" : newProductVariantMode === "SIZE" ? "Kích thước" : newVariantQuality.trim();
    const gemstoneSizeMode = newProductVariantMode === "GEMSTONE_SIZE";
    const gemstoneCaratMode = newProductVariantMode === "GEMSTONE_CARAT" || newProductVariantMode === "GEMSTONE_CARAT_AND_QUALITY";
    const beadSize = isBangle ? newBangleSizeMm.trim() : newProductKind === "Đá quý" ? sizeValue(sizeMode, widthMm, heightMm, diameterMm) : newProductVariantMode === "QUALITY" ? "" : newVariantSize.trim();
    const carat = gemstoneCaratMode ? String(newProductZeroStockMode ? 0 : Number(newVariantCarat)) : "";
    const gemstoneQuality = newProductVariantMode === "GEMSTONE_CARAT_AND_QUALITY" ? newVariantGemstoneQuality.trim() : "";
    const skuSuffix = isBangle ? (newBangleQualityCode === "A" ? String(Number(beadSize)) : `${newBangleQualityCode}S${Number(beadSize)}`) : newProductKind === "Đá quý" ? codedCutSuffix(cutCategory?.code || "", beadSize, newProductVariantMode, carat, gemstoneQuality) : newVariantSkuSuffix.toLocaleUpperCase("en").replace(/[^A-Z0-9]/g, "");
    const quantity = gemstoneCaratMode || newProductZeroStockMode ? 0 : Number(newVariantQuantity);
    const unitCost = newProductZeroStockMode ? 0 : Number(newVariantUnitCost);
    const validCarat = !gemstoneCaratMode || (Number.isFinite(Number(newVariantCarat)) && (newProductZeroStockMode ? Number(newVariantCarat) === 0 : Number(newVariantCarat) > 0) && Number(newVariantCarat) <= 1000 && Math.abs(Math.round(Number(newVariantCarat) * 1000) - Number(newVariantCarat) * 1000) < 1e-8);
    const validBangle = !isBangle || Boolean((/^[ORS]?\d{1,6}$/.test(newBangleQualityCode) || (newBangleQualityCode === "A" && quality === "A")) && /^\d{1,2}$/.test(beadSize) && Number(beadSize) >= 1 && Number(beadSize) <= 99);
    if (!quality || !validBangle || (newProductKind === "Đá quý" && !beadSize) || !validCarat || (newProductVariantMode === "GEMSTONE_CARAT_AND_QUALITY" && !gemstoneQuality) || (newProductKind !== "Đá quý" && !isBangle && newProductVariantMode !== "QUALITY" && !beadSize) || !skuSuffix || (newSkuPreview + skuSuffix).length > 64 || !Number.isInteger(quantity) || (gemstoneCaratMode || newProductZeroStockMode ? quantity !== 0 : quantity < 1) || quantity > 100000 || !Number.isInteger(unitCost) || unitCost < 0) {
      onNotify(newProductKind === "Đá quý" ? "Chọn dạng cắt, nhập size hoặc carat/chất lượng theo danh mục, số lượng và đơn giá nhập hợp lệ." : "Nhập đủ phân loại, SKU con, số lượng và đơn giá nhập hợp lệ cho biến thể.");
      return;
    }
    if (newProductVariants.some((variant) => (!isBangle && variant.quality === quality && variant.beadSize === beadSize && String(variant.carat || "") === carat && String(variant.gemstoneQuality || "") === gemstoneQuality) || variant.skuSuffix.toLocaleUpperCase("en") === skuSuffix)) {
      onNotify("SKU con hoặc tổ hợp biến thể này đã có trong danh sách nhập.");
      return;
    }
    setNewProductVariants((current) => [...current, { ...(isBangle ? { bangleQualityCode: newBangleQualityCode } : {}), quality, beadSize, ...(carat ? { carat } : {}), ...(gemstoneQuality ? { gemstoneQuality } : {}), ...(cutCategory ? { cutRuleId: cutCategory.id, sizeMode, widthMm, heightMm, diameterMm } : {}), quantity, unitCost, skuSuffix }]);
    setNewVariantSkuSuffix("");
  };

  const saveCutRules = async (rules: CutRule[], revision: string) => {
    const result = await request<{ rules: CutRule[]; revision: string }>("inventory/gemstone-cut-rules", {
      method: "PATCH", body: JSON.stringify({ rules, revision }),
    });
    setCutRules(result.rules); setCutRevision(result.revision);
    setNewVariantCutCategoryId(""); onNotify("Đã lưu quy tắc kiểu cắt đá quý.");
  };

  const uploadDocuments = async (files: FileList | null) => {
    if (!files?.length) return;
    setDocumentBusy(true);
    try {
      for (const file of Array.from(files).slice(0, Math.max(0, 10 - documents.length))) {
        if (file.size > 8 * 1024 * 1024) throw new Error(`${file.name} vượt quá giới hạn 8 MB.`);
        if (file.type !== "application/pdf" && !file.type.startsWith("image/")) throw new Error("Chỉ nhận ảnh JPG, PNG, WebP hoặc tệp PDF.");
        const dataUrl = file.type.startsWith("image/") ? await compressProductImage(file) : await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Không đọc được tệp chứng từ."));
          reader.onerror = () => reject(new Error("Không đọc được tệp chứng từ."));
          reader.readAsDataURL(file);
        });
        const response = await fetch(`${apiBaseUrl}/media`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ filename: file.name, mimeType: file.type.startsWith("image/") ? "image/webp" : "application/pdf", base64: dataUrl.slice(dataUrl.indexOf(",") + 1), alt: `Chứng từ nhập hàng ${file.name}`, isPrivate: true }) });
        if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error(body.message || `Không tải được ${file.name}.`); }
        const asset = await response.json() as { url?: string; id?: string };
        setDocuments((current) => [...current, { name: file.name, url: String(asset.url || `/media/${asset.id}`), mimeType: file.type.startsWith("image/") ? "image/webp" : "application/pdf" }]);
      }
    } catch (cause) { onNotify(cause instanceof Error ? cause.message : "Không tải được chứng từ vào database."); }
    finally { setDocumentBusy(false); }
  };

  const saveSkuRule = async () => {
    if (!ruleCategories.some((category) => category.id === ruleCategoryId)) { setRuleNotice({ kind: "error", text: "Chỉ tạo quy tắc cho danh mục sản phẩm đang hoạt động đã được tạo." }); return; }
    if (!rulePrefix.trim()) { setRuleNotice({ kind: "error", text: "Nhập tiền tố mã hàng." }); return; }
    setRuleSaving(true);
    setRuleNotice(null);
    const eligibleCategoryIds = new Set(ruleCategories.map((category) => category.id));
    const current = skuRules.filter((rule) => rule.categoryId !== ruleCategoryId && eligibleCategoryIds.has(rule.categoryId));
    const isGemstoneTypeRule = ruleCategory?.kind === "Đá quý";
    const rule: SkuRule = { categoryId: ruleCategoryId, prefix: rulePrefix.trim(), skuFormat: ruleCategory?.slug === "vong-kieng" ? "BANGLE_SHAPE_QUALITY_SIZE" : "SEQUENTIAL", materialOptionIds: isGemstoneTypeRule ? [] : [...new Set(stoneMaterialIdsDraft)], materialPrefixes: isGemstoneTypeRule ? [] : Object.entries(stonePrefixDraft).filter(([materialOptionId, prefix]) => stoneMaterialIdsDraft.includes(materialOptionId) && prefix.trim()).map(([materialOptionId, prefix]) => ({ materialOptionId, prefix: prefix.trim() })) };
    try {
      const response = await request<{ rules: SkuRule[] }>("inventory/sku-rules", { method: "PATCH", body: JSON.stringify({ rules: [...current, rule] }) });
      setSkuRules(response.rules || []);
      setRuleNotice({ kind: "success", text: `Đã lưu quy tắc mã hàng cho ${ruleCategory?.name || "danh mục"} vào database.` });
    } catch (cause) { setRuleNotice({ kind: "error", text: cause instanceof Error ? cause.message : "Không lưu được quy tắc mã hàng." }); }
    finally { setRuleSaving(false); }
  };

  const removeSkuRule = async () => {
    setRuleSaving(true);
    setRuleNotice(null);
    try {
      const eligibleCategoryIds = new Set(ruleCategories.map((category) => category.id));
      const response = await request<{ rules: SkuRule[] }>("inventory/sku-rules", { method: "PATCH", body: JSON.stringify({ rules: skuRules.filter((rule) => rule.categoryId !== ruleCategoryId && eligibleCategoryIds.has(rule.categoryId)) }) });
      setSkuRules(response.rules || []);
      setRuleNotice({ kind: "success", text: "Đã xóa quy tắc mã hàng khỏi database." });
    } catch (cause) { setRuleNotice({ kind: "error", text: cause instanceof Error ? cause.message : "Không xóa được quy tắc mã hàng." }); }
    finally { setRuleSaving(false); }
  };

  const saveReceipt = async (authorizationPassword?: string): Promise<boolean> => {
    if (receiptSubmitLock.current || saving || documentBusy) return false;
    if (!supplierName.trim()) { onNotify("Chọn hoặc nhập nhà cung cấp trước khi lưu phiếu."); return false; }
    const incompleteSphereHierarchy = lines.find((line) => isSphereReceiptLine(line) && !sphereHierarchyComplete(line));
    if (incompleteSphereHierarchy) {
      const product = productForReceiptLine(incompleteSphereHierarchy);
      onNotify(`${product?.sku || "SKU vật phẩm"}: chọn đủ Nhóm đá → Loại đá → Chất lượng trước khi nhập từng món.`);
      return false;
    }
    const invalidSphere = lines.find((line) => isSphereReceiptLine(line) && !sphereWeightsMatch(line));
    if (invalidSphere) {
      const product = productForReceiptLine(invalidSphere);
      onNotify(`${product?.sku || "SKU vật phẩm"}: tổng kg của từng món (${kg(sphereWeightTotal(invalidSphere))} kg) phải đúng bằng tổng kg SKU (${kg(invalidSphere.quantityKg)} kg). Hãy thêm hoặc chỉnh lại từng món.`);
      return false;
    }
    if (!lines.length || completeLines.length !== lines.length) { onNotify("Mỗi dòng cần chọn sản phẩm và có số lượng hợp lệ."); return false; }
    if (lines.some((line) => { const product = products.find((item) => item.id === line.productId); return Boolean(product?.variants.length && !line.variantId); })) { onNotify("Chọn đúng biến thể tồn kho cho từng dòng sản phẩm có phân loại."); return false; }
    if (authorizationPassword === undefined) {
      setReceiptAuthorizationPassword("");
      setReceiptPasswordDialog(true);
      return false;
    }
    receiptSubmitLock.current = true;
    setSaving(true);
    try {
      const saved = await request<{ receiptNo: string; pos365SyncStatus?: string | null; pos365SyncCode?: string | null; pos365SyncError?: string | null }>("inventory/receipts", { method: "POST", body: JSON.stringify({ receivedAt, supplierName, receiver, warehouseName, paymentMethod, discountPercent: discountRate, vatPercent: vatRate, note, additionalNote, documentUrls: documents.map((document) => document.url), items: lines.map((line) => ({
        productId: line.productId,
        variantId: line.variantId,
        quantity: Number(line.quantity),
        ...(line.quantityCarat != null ? { quantityCarat: Number(line.quantityCarat) } : {}),
        ...(isWeightReceiptLine(line) ? { quantityKg: Number(line.quantityKg) } : {}),
        ...(isSphereReceiptLine(line) ? {
          sphereStoneGroupName: line.sphereHierarchy?.groupName.trim(),
          sphereStoneTypeName: line.sphereHierarchy?.typeName.trim(),
          sphereQuality: line.sphereHierarchy?.quality.trim(),
          sphereItems: (line.sphereItems || []).map((sphere) => ({ weightKg: Number(sphere.weightKg) })),
        } : {}),
        unitCost: line.unitCost,
        newProduct: line.newProduct,
      })), authorizationPassword }) });
      const posMessage = saved.pos365SyncCode?.startsWith("CATALOG-ONLY-") ? " POS365 đã lưu mã hàng tồn 0; không tạo phiếu mua hàng 0 đồng." : saved.pos365SyncStatus === "SYNCED" ? " POS365 đã nhận phiếu." : saved.pos365SyncStatus ? " Phiếu đang chờ POS365; hệ thống sẽ tự thử lại." : " POS365 chưa bật đồng bộ.";
      onNotify(`Đã lưu phiếu nhập ${saved.receiptNo} vào GEME.${posMessage}${saved.pos365SyncError ? ` ${saved.pos365SyncError}` : ""}`);
      try { await onComplete(); } catch { onNotify(`Phiếu ${saved.receiptNo} đã lưu thành công; hãy làm mới trang để tải lại tồn kho.`); }
      return true;
    } catch (cause) { onNotify(cause instanceof Error ? cause.message : "Không thể lưu phiếu nhập."); return false; }
    finally { receiptSubmitLock.current = false; setSaving(false); }
  };

  const confirmSaveReceipt = async () => {
    if (!receiptAuthorizationPassword || saving) return;
    const saved = await saveReceipt(receiptAuthorizationPassword);
    if (saved) {
      setReceiptPasswordDialog(false);
      setReceiptAuthorizationPassword("");
    }
  };

  const categoryLabel = (category: AdminCategory) => categoryPath(category, categoryOptions);
  const categoryForProduct = (product: InventoryProduct) => product.category?.name || "Chưa phân loại";
  const materialForProduct = (product: InventoryProduct) => stoneNameOf(product) || "—";
  const amountForLine = receiptLineAmount;

  const importReceiptCsv = async (file: File) => {
    if (lines.length) throw new Error("Phiếu đã có dòng hàng. Hãy lưu hoặc xóa các dòng hiện tại trước khi nhập CSV Emerald.");
    const rows = parseCsvDocument(await file.text());
    if (rows.length < 2) throw new Error("CSV không có dòng dữ liệu để nhập.");
    const headers = rows[0].map((header) => header.trim());
    const skuColumn = headers.indexOf("SKUDeXuat");
    if (skuColumn < 0) {
      const delimiter = headers[0]?.includes(";") ? ";" : ",";
      const records = rows.slice(1).map((row) => row);
      const imported: ReceiptLine[] = [];
      for (const record of records) {
        const [sku, qty, cost] = record.map((value) => value.trim());
        const product = products.find((item) => item.sku.toLocaleLowerCase("vi") === sku.toLocaleLowerCase("vi") || item.variants.some((variant) => variant.sku?.toLocaleLowerCase("vi") === sku.toLocaleLowerCase("vi")));
        if (!product) continue;
        const variant = product.variants.find((item) => item.sku?.toLocaleLowerCase("vi") === sku.toLocaleLowerCase("vi"));
        imported.push({ key: crypto.randomUUID(), productId: product.id, variantId: variant?.id, quantity: Math.max(1, Number(qty) || 1), unitCost: Math.max(0, Number(String(cost || "").replace(/\D/g, "")) || 0) });
      }
      if (!imported.length) throw new Error(`Không tìm thấy SKU khớp với ${delimiter === ";" ? "danh sách" : "file"} CSV.`);
      setLines(imported);
      onNotify(`Đã thêm ${imported.length} dòng SKU có sẵn. Kiểm tra phiếu rồi bấm Lưu phiếu nhập.`);
      return;
    }

    const indexes = new Map(headers.map((header, index) => [header, index]));
    const cell = (record: string[], column: string) => record[indexes.get(column) ?? -1] || "";
    const data = rows.slice(1).filter((record) => cell(record, "SKUDeXuat").trim());
    if (!data.length) throw new Error("CSV không có SKUDeXuat nào để nhập.");
    const emeraldRoot = categoryOptions.find((category) => category.kind === "Đá quý" && category.level === 1 && category.status === "Hoạt động" && (/^mặt đá$/i.test(category.name) || category.slug === "mat-da"))
      || categoryOptions.find((category) => category.kind === "Đá quý" && category.level === 1 && category.status === "Hoạt động");
    if (!emeraldRoot) throw new Error("Không tìm thấy nhóm đá quý cấp 1 đang hoạt động để tạo loại Emerald.");
    let emerald = categoryOptions.find((category) => category.kind === "Đá quý" && category.level === 2 && (category.slug === "emerald" || category.name.toLocaleLowerCase("vi") === "emerald"));
    if (!emerald) {
      const record = await request<Record<string, any>>("categories", { method: "POST", body: JSON.stringify({
        name: "Emerald", slug: "emerald", kind: "GEMSTONE", usage: "GEMSTONE_TYPE", level: 2,
        parentId: emeraldRoot.id, pricingMode: "GEMSTONE_CARAT", status: "ACTIVE",
        sortOrder: categoryOptions.filter((category) => category.parentId === emeraldRoot.id).reduce((max, category) => Math.max(max, Number(category.sortOrder) || 0), 0) + 1,
      }) });
      emerald = { id: String(record.id), name: String(record.name), slug: String(record.slug || "emerald"), products: 0, status: record.status === "INACTIVE" ? "Đã ẩn" : "Hoạt động", kind: "Đá quý", usage: record.usage === "GEMSTONE_TYPE" ? "stone" : "product", level: Number(record.level || 2), parentId: String(record.parentId || emeraldRoot.id), pricingMode: record.pricingMode || "GEMSTONE_CARAT", sortOrder: String(record.sortOrder ?? 0) };
      setCategoryOptions((current) => current.some((item) => item.id === emerald!.id) ? current : [...current, emerald!]);
      onCategoryCreated(emerald);
    } else if (emerald.usage !== "stone" || emerald.parentId !== emeraldRoot.id || emerald.pricingMode !== "GEMSTONE_CARAT") {
      throw new Error("Danh mục Emerald hiện có không khớp loại đá NCT/carats. Mình chưa tự đổi cấu hình danh mục.");
    }
    if (emerald.status !== "Hoạt động") throw new Error("Danh mục Emerald đang bị ẩn. Hãy bật danh mục trước khi nhập kho.");

    const currentRuleData = await request<{ rules: SkuRule[] }>("inventory/sku-rules");
    const currentRules = currentRuleData.rules || [];
    const emeraldRule = currentRules.find((rule) => rule.categoryId === emerald!.id);
    if (emeraldRule?.prefix !== "NCTEM") {
      if (products.some((product) => product.category?.id === emerald!.id)) throw new Error("Danh mục Emerald đã có sản phẩm nên mình không đổi tiền tố SKU đang dùng.");
      const nextRules = [...currentRules.filter((rule) => rule.categoryId !== emerald!.id), { categoryId: emerald.id, prefix: "NCTEM", skuFormat: "SEQUENTIAL" as const, materialOptionIds: [], materialPrefixes: [] }];
      const savedRules = await request<{ rules: SkuRule[] }>("inventory/sku-rules", { method: "PATCH", body: JSON.stringify({ rules: nextRules }) });
      setSkuRules(savedRules.rules || []);
    }

    const importedSkus = new Set<string>();
    const imported: ReceiptLine[] = data.map((record) => {
      const sku = cell(record, "SKUDeXuat").trim();
      if (!/^NCTEM[A-Z0-9]+(?:-[A-Z0-9]+)*$/i.test(sku)) throw new Error(`SKU ${sku} không đúng tiền tố NCTEM hoặc sai định dạng.`);
      const normalizedSku = sku.toLocaleUpperCase("en");
      if (importedSkus.has(normalizedSku) || products.some((product) => product.sku.toLocaleUpperCase("en") === normalizedSku || product.variants.some((variant) => variant.sku?.toLocaleUpperCase("en") === normalizedSku))) throw new Error(`SKU ${sku} bị lặp trong CSV hoặc đã tồn tại trong GEME.`);
      importedSkus.add(normalizedSku);
      const quantity = Number(cell(record, "SoLuongNhap"));
      if (quantity !== 1) throw new Error(`SKU ${sku} chưa có số lượng đúng 1 như yêu cầu.`);
      if (cell(record, "Carat").trim()) throw new Error(`SKU ${sku} đang có carat trong CSV; lô này phải để trống carat.`);
      const lengthCm = Number(cell(record, "Dai_cm"));
      const widthCm = Number(cell(record, "Rong_cm"));
      if (!Number.isFinite(lengthCm) || lengthCm <= 0 || !Number.isFinite(widthCm) || widthCm <= 0) throw new Error(`SKU ${sku} thiếu chiều dài hoặc chiều rộng cm.`);
      const oldSalePrice = csvMoney(cell(record, "GiaCu_SQL_VND"));
      const unitCost = csvMoney(cell(record, "GiaNhapDuKien_VND"));
      if (oldSalePrice !== null && unitCost !== null && Math.round(oldSalePrice / 3) !== unitCost) throw new Error(`SKU ${sku} có giá nhập không khớp giá SQL cũ chia 3.`);
      return {
        key: crypto.randomUUID(), quantity, unitCost,
        newProduct: {
          name: cell(record, "TenChung") || "Mặt đá Emerald", kind: "GEMSTONE", categoryId: emerald!.id,
          gemstoneTypeId: emerald!.id, sku, legacySku: sku, allowLegacySku: true,
          standalonePremiumGemstone: true, isPremiumGemstone: true, price: oldSalePrice,
          lengthCm, widthCm,
        },
      };
    });
    const missingCosts = imported.filter((line) => line.unitCost === null).length;
    setLines(imported);
    setSupplierIsNew(true);
    setSupplierName("Chưa ghi nhận");
    setNote("Nhập kho mặt đá Emerald đối chiếu SQL cũ; mỗi SKU 1 viên. Carat chưa có dữ liệu nên để trống. Giá nhập theo SQL cũ chia 3; dòng chưa có giá để trống.");
    onNotify(`Đã nạp ${imported.length} SKU Emerald để rà soát: mỗi SKU 1 viên, carat để trống${missingCosts ? `, ${missingCosts} SKU chưa có giá nhập` : ""}. Bấm Lưu phiếu nhập để ghi tồn.`);
  };

  return <div className="receipt-page">
    <header className="receipt-page-heading"><div><h1>Nhập hàng</h1><p>Tạo phiếu nhập hàng mới để cập nhật sản phẩm vào kho.</p></div><div><button className="button button-quiet" onClick={onCancel}>Hủy</button><button className="button button-primary" onClick={() => void saveReceipt()} disabled={saving || documentBusy || !lines.length}>{saving ? "Đang lưu…" : "Lưu phiếu nhập"}</button></div></header>
    <div className="receipt-layout">
      <main className="receipt-main">
        <section className="receipt-card"><h2>Thông tin phiếu nhập</h2><div className="receipt-fields receipt-fields-three">
          <label>Mã phiếu nhập <b>*</b><input readOnly value={receiptNo || "Đang tạo mã…"}/></label><label>Ngày nhập <b>*</b><input type="date" required value={receivedAt} onChange={(event) => setReceivedAt(event.target.value)}/></label>
          <label className="receipt-supplier-field">Nhà cung cấp <b>*</b>{supplierIsNew ? <input autoFocus value={supplierName} onChange={(event) => setSupplierName(event.target.value)} placeholder="Nhập tên nhà cung cấp"/> : <select value={supplierName} onChange={(event) => { if (event.target.value === "__new") { setSupplierIsNew(true); setSupplierName(""); } else setSupplierName(event.target.value); }}><option value="">Chọn nhà cung cấp</option>{suppliers.map((supplier) => <option key={supplier} value={supplier}>{supplier}</option>)}<option value="__new">＋ Thêm nhà cung cấp mới</option></select>}</label>
          <label>Người nhập<input value={receiver} onChange={(event) => setReceiver(event.target.value)} placeholder="Tên người nhập"/></label><label>Kho nhập <b>*</b><select value={warehouseName} onChange={(event) => setWarehouseName(event.target.value)}><option>Kho chính</option></select></label><label>Hình thức thanh toán<select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}><option>Chuyển khoản</option><option>Tiền mặt</option><option>Công nợ</option></select></label>
        </div><label className="receipt-note-field">Ghi chú<textarea rows={2} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Nhập ghi chú cho phiếu nhập..."/><small>{note.length}/500</small></label></section>

        <section className="receipt-card receipt-items-card"><div className="receipt-card-heading"><div><h2>Danh sách sản phẩm nhập</h2><p>Tạo mặt hàng mới hoặc chọn sản phẩm đã có trong kho.</p></div><div className="receipt-card-actions"><button type="button" className="button button-quiet" onClick={() => setRuleModal(true)}>⚙ Quy tắc mã hàng</button><button type="button" className="button button-quiet" onClick={() => setCutDialog(true)} disabled={!cutRules.length && !cutRevision}>Quy tắc kiểu cắt đá quý</button><button type="button" className="button button-quiet" onClick={() => setExistingProductPickerOpen(true)}>＋ Chọn hàng có sẵn</button><button type="button" className="button button-primary" onClick={() => { setNewProductZeroStockMode(false); setNewProductNameOverride(""); setNewProductSalePrice(""); setNewProductQuantity("1"); setNewSkuSequence(""); setNewSkuPreview(""); setNewSkuError(""); setNewSkuLookup(null); setNewBangleQualityCode(""); setNewBangleQuality(""); setNewBangleSizeMm(""); setSizeMode(""); setWidthMm(""); setHeightMm(""); setDiameterMm(""); setNewVariantCutCategoryId(""); setNewVariantQuantity("1"); setNewProductModal(true); }}>＋ Thêm sản phẩm mới</button><label className="button button-quiet receipt-file-import">⇧ Thêm từ CSV<input type="file" accept=".csv,.txt,text/csv" onChange={(event) => {
            const file = event.target.files?.[0]; event.currentTarget.value = ""; if (!file) return;
            void importReceiptCsv(file).catch((cause) => onNotify(cause instanceof Error ? cause.message : "Không thể đọc file CSV."));
          }}/></label></div></div>
          <div className="receipt-table-wrap"><table className="receipt-table"><thead><tr><th>#</th><th>Sản phẩm</th><th>Mã SKU</th><th>Phân loại</th><th>Số lượng / kg *</th><th>Đơn giá nhập *</th><th>Thành tiền</th><th></th></tr></thead><tbody>{lines.length ? lines.map((line, index) => {
            const product = products.find((item) => item.id === line.productId);
            const variant = product?.variants.find((item) => item.id === line.variantId);
            const productName = line.newProduct?.name || product?.name || "";
            const productSku = variant?.sku || product?.sku || line.newProduct?.sku || "—";
            const classification = line.newProduct ? `${categoryOptions.find((item) => item.id === line.newProduct?.categoryId)?.name || "—"} · ${line.sphereHierarchy ? [line.sphereHierarchy.groupName, line.sphereHierarchy.typeName, line.sphereHierarchy.quality].filter(Boolean).join(" · ") : line.newProduct.materialOptionId ? materialOptions.find((material) => material.id === line.newProduct?.materialOptionId)?.name || "Loại đá" : "—"}` : product ? `${categoryForProduct(product)} · ${materialForProduct(product)}` : "—";
            const newVariants = line.newProduct?.variants || [];
            const isWeight = isWeightReceiptLine(line);
            const isSphere = isSphereReceiptLine(line);
            const sphereItems = line.sphereItems || [];
            const sphereTotal = sphereWeightTotal(line);
            const sphereMatches = sphereWeightsMatch(line);
            const selectedSphereGroup = sphereCatalog.find((group) => group.name.localeCompare(line.sphereHierarchy?.groupName || "", "vi", { sensitivity: "accent" }) === 0);
            const sphereTypeOptions = selectedSphereGroup?.stoneTypes || [];
            const sphereHierarchyLocked = Boolean(product?.sphereStoneType && product?.sphereQuality);
            return <Fragment key={line.key}>
              <tr>
                <td>{index + 1}</td>
                <td>{line.newProduct ? <span className="receipt-new-item"><strong>{productName}</strong><small>{line.newProduct.zeroStockCatalog ? "Mã hàng nội bộ · tồn 0 · chưa đăng bán" : line.newProduct.standalonePremiumGemstone ? `SKU đã đối chiếu · ${line.newProduct.lengthCm} × ${line.newProduct.widthCm} cm` : "Mã do người nhập chọn"}</small>{newVariants.length > 0 && <details className="receipt-variant-summary"><summary>{newVariants.length} biến thể · xem số lượng và SKU</summary>{newVariants.map((item) => <span key={`${item.quality}:${item.beadSize}`}><b>{[item.quality !== "Kích thước" ? item.quality : "", item.beadSize].filter(Boolean).join(" · ")}</b><small>{money(item.quantity)} cái · SKU {item.sku || "Mã sẽ được tạo khi lưu"} · Đơn giá nhập {money(item.unitCost)} ₫/cái</small></span>)}</details>}</span> : <ReceiptProductPicker products={products} selectedProduct={product} selectedVariant={variant} label={`Tìm sản phẩm hoặc SKU cho dòng ${index + 1}`} onSelect={(selected, selectedVariant) => updateLine(line.key, {
                  productId: selected.id,
                  variantId: isWeightBasedPhysicalItem(selected) ? undefined : selectedVariant?.id || selected.variants[0]?.id,
                  quantity: selected.stockCarat != null ? 0 : isWeightBasedPhysicalItem(selected) ? (isSphereReceiptProduct(selected) ? 0 : Math.max(1, line.quantity || 1)) : Math.max(1, line.quantity),
                  quantityCarat: selected.stockCarat != null ? (line.quantityCarat ?? null) : undefined,
                  quantityKg: isWeightBasedPhysicalItem(selected) ? null : undefined,
                  sphereItems: isSphereReceiptProduct(selected) ? [] : undefined,
                  sphereHierarchy: isSphereReceiptProduct(selected) ? sphereHierarchyForProduct(selected) : undefined,
                })}/>}</td>
                <td><strong className="receipt-sku">{productSku}</strong></td>
                <td>{classification}{product?.variants.length ? <select aria-label={`Phiên bản dòng ${index + 1}`} value={line.variantId || ""} onChange={(event) => updateLine(line.key, { variantId: event.target.value || undefined })}><option value="">Chọn biến thể</option>{product.variants.map((item) => <option key={item.id} value={item.id}>{variantLabel(item)} · {item.sku || "Không có mã riêng"}</option>)}</select> : null}{newVariants.length > 0 && <small className="receipt-variant-kind">{line.newProduct?.variants?.length} biến thể</small>}</td>
                <td>{line.newProduct?.caratInventory ? <small>{kg(line.quantityCarat)} ct</small> : product?.stockCarat != null ? <label><input type="number" min="0.001" step="0.001" aria-label="Khối lượng carat" value={line.quantityCarat ?? ""} onChange={e => updateLine(line.key, { quantityCarat: e.target.value === "" ? null : Number(e.target.value) })}/><small>ct</small></label> : newVariants.length > 0 ? money(line.quantity) : isWeight ? <div className="receipt-weight-input">{isSphere ? <small>{line.sphereItems?.length || 0} quả</small> : <label><input type="number" min="1" max="100000" aria-label={`Số lượng sản phẩm dòng ${index + 1}`} placeholder="Số lượng" value={line.quantity || ""} onChange={(event) => updateLine(line.key, { quantity: Number(event.target.value) || 0 })}/><small>sản phẩm</small></label>}<label><input type="text" inputMode="decimal" aria-label={`Khối lượng kg dòng ${index + 1}`} placeholder="Ví dụ: 20,35" value={line.quantityKg ?? ""} onChange={(event) => { const normalized = event.target.value.replace(",", "."); updateLine(line.key, { quantityKg: normalized === "" ? null : Number(normalized) }); }}/><small>kg · tối đa 3 số lẻ</small></label></div> : <input type="number" min={line.newProduct?.zeroStockCatalog ? "0" : "1"} max="100000" value={line.quantity} disabled={line.newProduct?.zeroStockCatalog === true} onChange={(event) => updateLine(line.key, { quantity: Number(event.target.value) })}/>}</td>
                <td>{newVariants.length > 0 ? <small>Theo từng biến thể</small> : line.newProduct?.zeroStockCatalog ? <small>Không phát sinh</small> : <input type="text" inputMode="numeric" pattern="[0-9]*" aria-label={`Đơn giá nhập dòng ${index + 1}; để trống nếu chưa có dữ liệu`} value={line.unitCost ?? ""} onFocus={(event) => event.currentTarget.select()} onChange={(event) => { const raw = event.target.value.replace(/\D/g, ""); updateLine(line.key, { unitCost: raw ? Number(raw) : null }); }}/>}</td>
                <td>{line.newProduct?.zeroStockCatalog ? <small>0 ₫</small> : line.unitCost == null ? <small>Chưa có giá</small> : money(amountForLine(line))}</td>
                <td><button type="button" className="receipt-remove-line" aria-label={`Xóa dòng ${index + 1}`} onClick={() => setLines((current) => current.filter((item) => item.key !== line.key))}>×</button></td>
              </tr>
              {isSphere && <tr className="receipt-sphere-detail-row"><td colSpan={8}><section className="receipt-sphere-items">
                <div className="receipt-sphere-hierarchy"><div><strong>Phân cấp tồn kho theo kg <b>*</b></strong><small>Quả cầu/Trụ chỉ là danh mục gốc, không cộng kg. Tổng kg được tính từ từng món lên Chất lượng → Loại đá → Nhóm đá.</small></div><div className="receipt-sphere-hierarchy-fields">
                  <label>Nhóm đá <b>*</b><input list={`sphere-group-options-${line.key}`} disabled={sphereHierarchyLocked} value={line.sphereHierarchy?.groupName || ""} onChange={(event) => updateLine(line.key, { sphereHierarchy: { groupName: event.target.value, typeName: "", quality: line.sphereHierarchy?.quality || "" } })} placeholder="Ví dụ: Thạch Anh"/><datalist id={`sphere-group-options-${line.key}`}>{sphereCatalog.map((group) => <option key={group.id} value={group.name}/>)}</datalist></label>
                  <label>Loại đá <b>*</b><input list={`sphere-type-options-${line.key}`} disabled={sphereHierarchyLocked || !(line.sphereHierarchy?.groupName || "").trim()} value={line.sphereHierarchy?.typeName || ""} onChange={(event) => updateLine(line.key, { sphereHierarchy: { groupName: line.sphereHierarchy?.groupName || "", typeName: event.target.value, quality: line.sphereHierarchy?.quality || "" } })} placeholder="Ví dụ: Thạch Anh Trắng"/><datalist id={`sphere-type-options-${line.key}`}>{sphereTypeOptions.map((type) => <option key={type.id} value={type.name}/>)}</datalist></label>
                  <label>Chất lượng <b>*</b><input disabled={sphereHierarchyLocked} value={line.sphereHierarchy?.quality || ""} onChange={(event) => updateLine(line.key, { sphereHierarchy: { groupName: line.sphereHierarchy?.groupName || "", typeName: line.sphereHierarchy?.typeName || "", quality: event.target.value } })} placeholder="Ví dụ: 4A"/></label>
                </div>{sphereHierarchyLocked && <small className="receipt-sphere-hierarchy-locked">Phân cấp của SKU này đã được xác nhận ở lần nhập trước; không thể đổi tại phiếu nhập.</small>}</div>
                <div className="receipt-sphere-items-heading"><div><strong>Nhập chi tiết từng món <b>*</b></strong><small>Chỉ nhập số kg của mỗi món. Không cần ảnh hoặc video khi nhập kho.</small></div><button type="button" className="button button-quiet" onClick={() => addSphereItem(line.key)}>＋ Thêm món</button></div>
                {sphereItems.length ? <div className="receipt-sphere-items-list">{sphereItems.map((sphere, sphereIndex) => <div key={sphere.key} className="receipt-sphere-item"><span>Món {sphereIndex + 1}</span><label><input type="text" inputMode="decimal" aria-label={`Khối lượng món ${sphereIndex + 1}`} placeholder="kg" value={sphere.weightKg ?? ""} onChange={(event) => { const normalized = event.target.value.replace(",", "."); updateSphereItemWeight(line.key, sphere.key, normalized === "" ? null : Number(normalized)); }}/><small>kg</small></label><button type="button" aria-label={`Xóa món ${sphereIndex + 1}`} onClick={() => removeSphereItem(line.key, sphere.key)}>×</button></div>)}</div> : <p className="receipt-sphere-empty">Chưa có món nào. Bấm “Thêm món” để nhập kg của từng món.</p>}
                <p className={`receipt-sphere-total ${sphereMatches ? "is-valid" : "is-invalid"}`}>Tổng từng món: <b>{kg(sphereTotal)} kg</b> / Tổng SKU: <b>{kg(line.quantityKg)} kg</b>{sphereMatches ? " · Đã khớp" : " · Chưa khớp, chưa thể lưu phiếu"}</p>
              </section></td></tr>}
            </Fragment>;
          }) : <tr><td className="receipt-empty" colSpan={8}>Chưa có mặt hàng. Hãy thêm sản phẩm hoặc tạo mã hàng mới.</td></tr>}</tbody></table></div>
          <div className="receipt-table-footer"><button className="button button-quiet" onClick={addEmptyLine}>＋ Thêm dòng</button><div><span>Tiền hàng trước điều chỉnh</span><strong>{money(subtotalAmount)} VND</strong></div></div>
        </section>
      </main>

      <aside className="receipt-sidebar">
        <section className="receipt-card receipt-summary"><h2>Tóm tắt phiếu nhập</h2><div><span>▦&nbsp; Tổng mặt hàng</span><strong>{completeLines.length}</strong></div>{completeLines.length > 0 && <div><span>▥&nbsp; Tổng số lượng</span><strong>{money(totalQuantity)} cái</strong></div>}{totalQuantityCarat > 0 && <div><span>Tổng khối lượng đá quý</span><strong>{kg(totalQuantityCarat)} ct</strong></div>}{totalQuantityKg > 0 && <div><span>⚖&nbsp; Tổng khối lượng</span><strong>{new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 3 }).format(totalQuantityKg)} kg</strong></div>}<div><span>Tiền hàng</span><strong>{money(subtotalAmount)} VND</strong></div><label className="receipt-percent-field">Chiết khấu (%)<input type="number" min="0" max="100" step="0.01" value={discountPercent} onChange={(event) => setDiscountPercent(event.target.value)}/></label><div className="receipt-calculation-line"><span>Tiền chiết khấu</span><strong>− {money(discountAmount)} VND</strong></div><label className="receipt-percent-field">VAT (%)<input type="number" min="0" max="100" step="0.01" value={vatPercent} onChange={(event) => setVatPercent(event.target.value)}/></label><div className="receipt-calculation-line"><span>Tiền VAT</span><strong>+ {money(vatAmount)} VND</strong></div><div className="receipt-grand-total"><span>Thành tiền</span><strong>{money(totalAmount)} VND</strong></div><small>VAT tính trên tiền hàng sau khi trừ chiết khấu.</small></section>
        <section className="receipt-card"><div className="receipt-card-heading"><h2>Nhà cung cấp</h2>{supplierIsNew && <button className="receipt-text-button" onClick={() => { setSupplierIsNew(false); setSupplierName(""); }}>Chọn đã có</button>}</div>{supplierIsNew ? <label className="receipt-side-field">Tên nhà cung cấp<input value={supplierName} onChange={(event) => setSupplierName(event.target.value)} placeholder="Ví dụ: Đá Quý Việt"/></label> : <><select className="receipt-side-select" value={supplierName} onChange={(event) => { if (event.target.value === "__new") { setSupplierIsNew(true); setSupplierName(""); } else setSupplierName(event.target.value); }}><option value="">Chọn nhà cung cấp</option>{suppliers.map((supplier) => <option key={supplier} value={supplier}>{supplier}</option>)}<option value="__new">＋ Thêm mới</option></select>{supplierName && <div className="receipt-supplier-card"><span>{supplierName.slice(0, 2).toLocaleUpperCase("vi")}</span><strong>{supplierName}</strong><small>Nhà cung cấp được lưu cùng phiếu nhập</small></div>}</>}</section>
        <section className="receipt-card"><h2>Hình ảnh chứng từ</h2><label className="receipt-upload-box"><input type="file" accept="image/*,.pdf,application/pdf" multiple disabled={documentBusy || documents.length >= 10} onChange={(event) => void uploadDocuments(event.target.files)}/><span>{documentBusy ? "Đang tải lên database…" : "⇧"}</span><strong>Kéo thả ảnh vào đây hoặc chọn file</strong><small>Hỗ trợ JPG, PNG, PDF · tối đa 8 MB/tệp</small></label>{documents.length > 0 && <div className="receipt-documents">{documents.map((document, index) => <div key={`${document.url}-${index}`}>{document.mimeType.startsWith("image/") ? <img src={`${apiBaseUrl}${document.url}`} alt={document.name}/> : <span className="receipt-pdf-icon">PDF</span>}<a href={`${apiBaseUrl}${document.url}`} target="_blank" rel="noreferrer">{document.name}</a><button aria-label={`Xóa ${document.name}`} onClick={() => setDocuments((current) => current.filter((_, itemIndex) => itemIndex !== index))}>×</button></div>)}</div>}</section>
        <section className="receipt-card"><h2>Ghi chú thêm</h2><textarea className="receipt-extra-note" rows={4} maxLength={500} value={additionalNote} onChange={(event) => setAdditionalNote(event.target.value)} placeholder="Thêm thông tin khác cho phiếu nhập..."/><small className="receipt-note-count">{additionalNote.length}/500</small></section>
      </aside>
    </div>

    {existingProductPickerOpen && <ExistingReceiptProductDialog products={products} onClose={() => setExistingProductPickerOpen(false)} onSelect={addExistingProductLine}/>}
    {cutDialog && <CutRulesDialog rules={cutRules} revision={cutRevision} save={saveCutRules} close={() => setCutDialog(false)}/>}
    {ruleModal && <div className="inventory-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setRuleModal(false); }}><section className="inventory-modal receipt-rule-modal" role="dialog" aria-modal="true" aria-labelledby="skuRuleTitle"><header><div><span className="inventory-eyebrow">THIẾT LẬP KHO</span><h2 id="skuRuleTitle">Quy tắc mã hàng</h2></div><button onClick={() => setRuleModal(false)} aria-label="Đóng">×</button></header><p className="receipt-rule-intro">Tạo tiền tố SKU theo danh mục. Đá quý theo quy ước NCT dùng mã mẹ NCT + mã đá, sau đó nối số thứ tự, dạng cắt và carat.</p>{savedSkuRules.length > 0 ? <div className="receipt-saved-rules"><div className="receipt-saved-rules-heading"><strong>Quy tắc đã tạo</strong><span>{savedSkuRules.length}</span></div><div className="receipt-saved-rules-list">{savedSkuRules.map((rule) => <button key={rule.categoryId} type="button" className={`receipt-saved-rule${rule.categoryId === ruleCategoryId ? " active" : ""}`} onClick={() => { setRuleCategoryId(rule.categoryId); setRuleNotice(null); }}><span className="receipt-saved-rule-copy"><b>{rule.category ? categoryPath(rule.category, categoryOptions) : "Danh mục không còn hoạt động"}</b><small>{rule.prefix}{rule.materialSummary ? ` + ${rule.materialSummary}` : ""}{rule.skuFormat === "BANGLE_SHAPE_QUALITY_SIZE" ? " · Mã chất lượng + size" : " · Số thứ tự"}</small></span><span className="receipt-saved-rule-action">{rule.categoryId === ruleCategoryId ? "Đang chọn" : "Chỉnh sửa →"}</span></button>)}</div></div> : <div className="receipt-saved-rules empty"><strong>Quy tắc đã tạo</strong><p>Chưa có quy tắc nào. Tạo tiền tố bên dưới rồi bấm “Lưu quy tắc”.</p></div>}<label>Danh mục đã tạo<select disabled={!ruleCategories.length} value={ruleCategoryId} onChange={(event) => setRuleCategoryId(event.target.value)}><option value="">{ruleCategories.length ? "Chọn danh mục" : "Chưa có danh mục sản phẩm đang hoạt động"}</option>{ruleCategories.map((category) => <option key={category.id} value={category.id}>{categoryLabel(category)}</option>)}</select></label><label>{ruleCategory?.usage === "stone" ? "Mã mẹ NCT · loại đá" : "Tiền tố danh mục"}<input value={rulePrefix} onChange={(event) => setRulePrefix(event.target.value.toLocaleUpperCase("en").replace(/[^A-Z0-9]/g, ""))} placeholder={ruleCategory?.usage === "stone" ? "Ví dụ: NCTPA" : "Ví dụ: NSSR"} maxLength={16}/><small>{ruleCategory?.usage === "stone" ? "Nhập mã mẹ đầy đủ theo quy tắc: NCT + mã đá 2 ký tự, ví dụ NCTPA." : "Chỉ chữ và số, tối đa 16 ký tự."}</small></label>{ruleCategory?.slug === "vong-kieng" && <div className="receipt-stone-prefixes"><strong>Cách tạo SKU kiềng</strong><small>NSB + mã đá + mã chất lượng theo file sỉ + S + size. Kiểu dáng không nằm trong SKU.</small></div>}{ruleCategory?.kind === "Đá quý" && <div className="receipt-stone-prefixes"><strong>Quy tắc SKU cho loại đá</strong><small>Quy tắc này áp dụng cho loại đá {ruleCategory.name}. SKU cha thêm số thứ tự; SKU con nối thêm mã dạng cắt và size.</small></div>}{ruleCategory?.kind === "Trang sức" && <div className="receipt-stone-prefixes"><strong>Loại đá áp dụng cho {ruleCategory.name}</strong><small>Chọn riêng loại đá được dùng cho danh mục này. Các danh mục cấp 3 khác có thể có danh sách riêng.</small>{ruleScopeMaterials.length ? ruleScopeMaterials.map((material) => <div className="receipt-stone-choice" key={material.id}><label><input type="checkbox" checked={stoneMaterialIdsDraft.includes(material.id)} onChange={(event) => setStoneMaterialIdsDraft((current) => event.target.checked ? [...new Set([...current, material.id])] : current.filter((id) => id !== material.id))}/><span>{material.name}</span></label>{stoneMaterialIdsDraft.includes(material.id) && <label className="receipt-stone-prefix-input"><span>Tiền tố SKU (không bắt buộc)</span><input value={stonePrefixDraft[material.id] || ""} maxLength={16} placeholder="Ví dụ: EM" onChange={(event) => setStonePrefixDraft((current) => ({ ...current, [material.id]: event.target.value.toLocaleUpperCase("en").replace(/[^A-Z0-9]/g, "") }))}/></label>}</div>) : <small>Chưa có loại đá hoạt động trong nhóm này. Bạn có thể thêm một loại bên dưới.</small>}{addingRuleMaterial ? <div className="receipt-rule-material-form"><input autoFocus value={ruleMaterialName} onChange={(event) => setRuleMaterialName(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void createRuleMaterial(); } }} placeholder="Tên loại đá mới" maxLength={120}/><div><button type="button" className="button button-quiet" onClick={() => { setAddingRuleMaterial(false); setRuleMaterialName(""); }}>Hủy</button><button type="button" className="button button-primary" onClick={() => void createRuleMaterial()} disabled={savingRuleMaterial || !ruleMaterialName.trim()}>{savingRuleMaterial ? "Đang lưu…" : "Lưu loại đá"}</button></div></div> : <button type="button" className="receipt-add-rule-material" onClick={() => { setRuleNotice(null); setAddingRuleMaterial(true); }}>＋ Thêm loại đá</button>}</div>}{ruleCategory?.kind === "Vật phẩm" && <div className="receipt-stone-prefixes"><strong>Quy tắc theo danh mục vật phẩm</strong><small>Với vật phẩm, tiền tố được gắn trực tiếp theo từng cấp danh mục (ví dụ Quả cầu → Thạch Anh → Thạch Anh Trắng); hệ thống không dùng danh sách loại đá của Trang sức.</small></div>}<div className="receipt-rule-preview">Mã sẽ có dạng <b>{ruleSkuFormat === "BANGLE_SHAPE_QUALITY_SIZE" ? `${rulePrefix || "NSB"} + mã đá + mã chất lượng + S + size` : `${rulePrefix || "MÃ DANH MỤC"}${ruleCategory?.kind === "Trang sức" && ruleCategory && ruleMaterials.find((material) => stonePrefixDraft[material.id]) ? stonePrefixDraft[ruleMaterials.find((material) => stonePrefixDraft[material.id])!.id] : ""}0001`}</b></div>{ruleNotice && <div className={`receipt-rule-notice ${ruleNotice.kind}`} role={ruleNotice.kind === "error" ? "alert" : "status"}>{ruleNotice.text}</div>}<footer><button className="button button-quiet" onClick={() => void removeSkuRule()} disabled={ruleSaving || !skuRules.some((rule) => rule.categoryId === ruleCategoryId)}>Xóa quy tắc</button><button type="button" className="button button-quiet" onClick={() => setRuleModal(false)}>Đóng</button><button type="button" className="button button-primary" onClick={() => void saveSkuRule()} disabled={ruleSaving || !ruleCategoryId}>{ruleSaving ? "Đang lưu…" : "Lưu quy tắc"}</button></footer></section></div>}

    {newProductModal && <div className="inventory-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !creatingOption) setNewProductModal(false); }}><section className="inventory-modal receipt-new-product-modal receipt-new-product-flow" role="dialog" aria-modal="true" aria-labelledby="newInventoryProductTitle"><header><div><span className="inventory-eyebrow">TẠO MẶT HÀNG NHẬP KHO</span><h2 id="newInventoryProductTitle">Thêm sản phẩm mới</h2></div><button type="button" onClick={() => setNewProductModal(false)} aria-label="Đóng">×</button></header>
      <label>Danh mục chính <b>*</b><select value={newProductKind} onChange={(event) => { const kind = event.target.value as "Trang sức" | "Đá quý" | "Vật phẩm"; setNewProductKind(kind); setNewProductZeroStockMode(false); setNewProductNameOverride(""); setNewProductSalePrice(""); setNewProductCategoryId(""); setNewProductGemstoneTypeId(""); setNewProductMaterialId(""); setNewProductVariants([]); setNewVariantSkuSuffix(""); setNewVariantCutCategoryId(""); setNewProductVariantChoice("SINGLE"); setNewSkuSequence(""); setNewOtherSku(""); setNewSkuPreview(""); setNewOtherQuantity("1"); setNewOtherKg(""); setNewOtherSphereHierarchy({ groupName: "", typeName: "", quality: "" }); setNewOtherSphereItems([]); setCreatingCategory(false); setNewCategoryLevel(2); setNewCategoryParentId(categoryOptions.find((category) => category.kind === kind && category.level === 1 && category.status === "Hoạt động")?.id || ""); setNewCategoryPricingMode(kind === "Đá quý" ? "GEMSTONE_CARAT" : "FIXED"); }}><option>Trang sức</option><option>Đá quý</option><option>Vật phẩm</option></select></label>
      {newProductKind === "Đá quý" ? <>
        <label>Loại đá / danh mục cấp 2 <b>*</b><select value={newProductGemstoneTypeId} onChange={(event) => { if (event.target.value === "__create") { setCreatingCategory(true); setNewCategoryLevel(2); setNewCategoryParentId(categoryOptions.find((category) => category.kind === "Đá quý" && category.level === 1 && category.status === "Hoạt động")?.id || ""); setNewCategoryPricingMode("GEMSTONE_CARAT"); return; } setNewProductGemstoneTypeId(event.target.value); setNewProductCategoryId(event.target.value); setNewProductVariants([]); setNewVariantCutCategoryId(""); setNewVariantSkuSuffix(""); setNewSkuSequence(""); setCreatingCategory(false); }}><option value="">Chọn loại đá cấp 2</option>{gemstoneTypeOptions.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}<option value="__create">＋ Tạo loại đá cấp 2</option></select><small>SKU mẹ theo NCT + mã đá + số thứ tự (ví dụ NCTPA0001); chọn dạng cắt và carat thực tế cho từng biến thể.</small></label>
      </> : <label>Danh mục sản phẩm <b>*</b><select value={newProductCategoryId} onChange={(event) => { if (event.target.value === "__create") { setCreatingCategory(true); setNewCategoryLevel(2); setNewCategoryParentId(categoryOptions.find((category) => category.kind === newProductKind && category.level === 1 && category.status === "Hoạt động")?.id || ""); setNewCategoryPricingMode("FIXED"); } else { setNewProductCategoryId(event.target.value); setNewProductMaterialId(""); setNewProductVariants([]); setNewVariantSkuSuffix(""); setNewBangleQualityCode(""); setNewBangleQuality(""); setNewBangleSizeMm(""); setNewProductVariantChoice(jewelryVariantChoiceForCategory(newProductCategories.find((category) => category.id === event.target.value), categoryOptions)); setNewOtherSphereHierarchy({ groupName: "", typeName: "", quality: "" }); setNewOtherSphereItems([]); setCreatingCategory(false); } }}><option value="">Chọn danh mục {newProductKind.toLocaleLowerCase("vi")}</option>{newProductCategories.map((category) => <option key={category.id} value={category.id}>{categoryPath(category, categoryOptions)}</option>)}<option value="__create">＋ Tạo danh mục mới</option></select></label>}
      {(newProductKind === "Trang sức" || newProductKind === "Đá quý") && <section className="receipt-zero-stock-option"><label className="receipt-zero-stock-toggle"><input type="checkbox" checked={newProductZeroStockMode} onChange={(event) => { const enabled = event.target.checked; setNewProductZeroStockMode(enabled); setNewProductVariantChoice(enabled ? "SINGLE" : jewelryVariantChoiceForCategory(newProductCategories.find((category) => category.id === newProductCategoryId), categoryOptions)); setNewProductVariants([]); setNewVariantSkuSuffix(""); setNewSkuSequence(""); setNewProductQuantity(enabled ? "0" : "1"); setNewVariantQuantity(enabled ? "0" : "1"); setNewProductUnitCost("0"); if (!enabled) { setNewProductNameOverride(""); setNewProductSalePrice(""); } }}/><span><strong>Lưu mã hàng với tồn kho 0</strong><small>Ghi mã vào POS365 và lưu lịch sử phiếu nhập; không đăng bán trên website.</small></span></label>{newProductZeroStockMode && <><label>Tên sản phẩm <b>*</b><input value={newProductNameOverride} onChange={(event) => setNewProductNameOverride(event.target.value)} placeholder="Tên theo danh sách kho sỉ" maxLength={180}/></label><label>Giá bán tham khảo (VND) <b>*</b><input type="text" inputMode="numeric" pattern="[0-9]*" value={newProductSalePrice} onChange={(event) => setNewProductSalePrice(event.target.value.replace(/\D/g, ""))}/><small>Với kiềng, có thể để trống và cập nhật giá sau. Sản phẩm vẫn chưa đăng bán.</small></label><p className="receipt-zero-stock-password-note">Khi chốt phiếu, hệ thống bắt buộc Admin nhập mật khẩu phiếu nhập đã thiết lập trong Cài đặt.</p></>}</section>}
      {newProductKind === "Vật phẩm" && <>
        <label>Mã SKU theo quy ước đã chốt <b>*</b><input value={newOtherSku} onChange={(event) => { const sku = event.target.value.toLocaleUpperCase("en").replace(/[^A-Z0-9-]/g, "").replace(/-{2,}/g, "-").slice(0, 64); setNewOtherSku(sku); setNewSkuPreview(sku); }} placeholder="Ví dụ: CAU-TAT4" maxLength={64}/><small>Nhập đúng SKU Vật Phẩm. Nếu SKU đã tồn tại, phiếu sẽ cộng vào sản phẩm đó; hệ thống kiểm tra SKU thuộc đúng danh mục.</small></label>
        {newOtherIsSphere && <section className="receipt-sphere-items receipt-new-sphere-items"><div className="receipt-sphere-hierarchy"><div><strong>Phân cấp tồn kho <b>*</b></strong><small>Tồn số quả và kg được tính theo từng món; tổng kg là tổng kg các món đã nhập.</small></div><div className="receipt-sphere-hierarchy-fields">
          <label>Nhóm đá <b>*</b><input list="new-other-sphere-groups" value={newOtherSphereHierarchy.groupName} onChange={(event) => setNewOtherSphereHierarchy({ groupName: event.target.value, typeName: "", quality: newOtherSphereHierarchy.quality })} placeholder="Ví dụ: Thạch Anh"/><datalist id="new-other-sphere-groups">{sphereCatalog.map((group) => <option key={group.id} value={group.name}/>)}</datalist></label>
          <label>Loại đá <b>*</b><input list="new-other-sphere-types" value={newOtherSphereHierarchy.typeName} onChange={(event) => setNewOtherSphereHierarchy({ ...newOtherSphereHierarchy, typeName: event.target.value })} placeholder="Ví dụ: Thạch Anh Trắng"/><datalist id="new-other-sphere-types">{sphereCatalog.find((group) => group.name.localeCompare(newOtherSphereHierarchy.groupName, "vi", { sensitivity: "accent" }) === 0)?.stoneTypes.map((type) => <option key={type.id} value={type.name}/>)}</datalist></label>
          <label>Chất lượng <b>*</b><input value={newOtherSphereHierarchy.quality} onChange={(event) => setNewOtherSphereHierarchy({ ...newOtherSphereHierarchy, quality: event.target.value })} placeholder="Ví dụ: 4A"/></label>
        </div></div><div className="receipt-sphere-items-heading"><div><strong>Từng quả / trụ <b>*</b></strong><small>{newOtherSphereItems.length} món · {kg(newOtherSphereItems.reduce((sum, item) => sum + (Number(item.weightKg) || 0), 0))} kg tổng</small></div><button type="button" className="button button-quiet" onClick={() => setNewOtherSphereItems((current) => [...current, { key: crypto.randomUUID(), weightKg: null }])}>＋ Thêm món</button></div>
          {newOtherSphereItems.map((item, index) => <div key={item.key} className="receipt-sphere-item"><span>Món {index + 1}</span><label><input type="text" inputMode="decimal" placeholder="kg" value={item.weightKg ?? ""} onChange={(event) => { const raw = event.target.value.replace(",", "."); setNewOtherSphereItems((current) => current.map((row) => row.key === item.key ? { ...row, weightKg: raw === "" ? null : Number(raw) } : row)); }}/><small>kg</small></label><button type="button" aria-label={`Xóa món ${index + 1}`} onClick={() => setNewOtherSphereItems((current) => current.filter((row) => row.key !== item.key))}>×</button></div>)}
        {newOtherIsSphere && <label>Đơn giá nhập / kg<input type="text" inputMode="numeric" pattern="[0-9]*" value={newProductUnitCost} onChange={(event) => setNewProductUnitCost(event.target.value.replace(/\D/g, ""))}/></label>}</section>}
        {newOtherIsWeightBased && !newOtherIsSphere && <div className="receipt-new-product-pricing"><label>Số lượng sản phẩm <b>*</b><input type="number" min="1" max="100000" value={newOtherQuantity} onChange={(event) => setNewOtherQuantity(event.target.value)}/></label><label>Tổng khối lượng (kg) <b>*</b><input type="text" inputMode="decimal" placeholder="Ví dụ: 20,35" value={newOtherKg} onChange={(event) => setNewOtherKg(event.target.value.replace(",", "."))}/></label><label>Đơn giá nhập / kg<input type="text" inputMode="numeric" pattern="[0-9]*" value={newProductUnitCost} onChange={(event) => setNewProductUnitCost(event.target.value.replace(/\D/g, ""))}/></label></div>}
        {!newOtherIsWeightBased && <div className="receipt-new-product-pricing"><label>Số lượng nhập <b>*</b><input type="number" min={newProductZeroStockMode ? "0" : "1"} max="100000" step="1" value={newProductQuantity} disabled={newProductZeroStockMode} onChange={(event) => setNewProductQuantity(event.target.value)}/></label><label>Đơn giá nhập (VND) <b>*</b><input type="text" inputMode="numeric" pattern="[0-9]*" value={newProductUnitCost} onChange={(event) => setNewProductUnitCost(event.target.value.replace(/\D/g, ""))}/></label></div>}
      </>}
      {creatingCategory && <div className="receipt-inline-option"><strong>Tạo danh mục {newProductKind.toLocaleLowerCase("vi")}</strong>
        <label>Cấp danh mục<select value={newCategoryLevel} onChange={(event) => { const level = Number(event.target.value) as 1 | 2 | 3; setNewCategoryLevel(level); const parent = level > 1 ? categoryOptions.find((category) => category.kind === newProductKind && category.level === level - 1 && category.status === "Hoạt động" && category.usage !== "stone") : undefined; setNewCategoryParentId(parent?.id || ""); if (level === 1) setNewCategoryPrefix(""); }}>{(newProductKind === "Đá quý" ? [2] : [1, 2, 3]).map((level) => <option key={level} value={level}>Cấp {level} · {level === 1 ? "Nhóm chính" : newProductKind === "Đá quý" ? "Loại đá" : level === 2 ? "Danh mục" : "Danh mục con"}</option>)}</select></label>
        {newCategoryLevel > 1 && <label>Danh mục cha cấp {newCategoryLevel - 1}<select value={newCategoryParents.some((category) => category.id === newCategoryParentId) ? newCategoryParentId : ""} onChange={(event) => setNewCategoryParentId(event.target.value)}><option value="">Chọn danh mục cha</option>{newCategoryParents.map((category) => <option key={category.id} value={category.id}>{categoryPath(category, categoryOptions)}</option>)}</select>{!newCategoryParents.length && <small>{newCategoryLevel === 2 ? `Chưa có nhóm cấp 1 “${newProductKind}”. Khi lưu, hệ thống sẽ tạo nhóm này cùng danh mục.` : `Chưa có danh mục cấp ${newCategoryLevel - 1}. Hãy tạo cấp đó trước.`}</small>}</label>}
        <label>Tên danh mục<input value={newCategoryName} onChange={(event) => { setNewCategoryName(event.target.value); if (!newCategorySlugEdited) setNewCategorySlug(categorySlug(event.target.value)); }} placeholder="Tên danh mục mới" maxLength={120}/></label>
        <label>Slug<input value={newCategorySlug} onChange={(event) => { setNewCategorySlugEdited(true); setNewCategorySlug(categorySlug(event.target.value)); }} placeholder="ten-danh-muc" maxLength={160}/><small>Slug tự tạo từ tên; có thể chỉnh lại.</small></label>
        {newCategoryLevel > 1 && <label>Cách định giá<select value={newCategoryPricingMode || "FIXED"} onChange={(event) => setNewCategoryPricingMode(event.target.value as AdminCategory["pricingMode"])}>{newProductKind === "Đá quý" ? <><option value="GEMSTONE_SIZE">Giá theo size</option><option value="GEMSTONE_CARAT">NCT · Theo carat (đơn giá / 1 ct)</option><option value="GEMSTONE_CARAT_AND_QUALITY">Giá theo carat và chất lượng</option></> : <><option value="FIXED">Giá cố định</option><option value="QUALITY">Giá theo chất lượng</option><option value="QUALITY_AND_BEAD_SIZE">Giá theo chất lượng và size hạt</option></>}</select></label>}
        {newProductKind !== "Đá quý" && newCategoryLevel > 1 && <label>Mã nhận diện danh mục<input value={newCategoryPrefix} onChange={(event) => setNewCategoryPrefix(event.target.value.toLocaleUpperCase("en").replace(/[^A-Z0-9]/g, ""))} placeholder={newProductKind === "Vật phẩm" ? "Ví dụ: CAU, TRU" : "Ví dụ: NSSR"} maxLength={16}/></label>}
        {newProductKind === "Đá quý" && newCategoryLevel === 2 && <label>Mã loại đá<input value={newCategoryPrefix} onChange={(event) => setNewCategoryPrefix(event.target.value.toLocaleUpperCase("en").replace(/[^A-Z0-9]/g, "").slice(0, newCategoryPricingMode === "GEMSTONE_CARAT" ? 2 : 16))} placeholder={newCategoryPricingMode === "GEMSTONE_CARAT" ? "Ví dụ: PA" : "Mã loại đá"} maxLength={newCategoryPricingMode === "GEMSTONE_CARAT" ? 2 : 16}/><small>{newCategoryPricingMode === "GEMSTONE_CARAT" ? `NCT · Theo carat. Mã mẹ sẽ là NCT${newCategoryPrefix || "XX"}; ví dụ PA → NCTPA.` : "Mã loại đá được dùng làm tiền tố SKU mẹ; mã dạng cắt và size/carat được nối tiếp."}</small></label>}
        <small>{newCategoryLevel === 1 ? "Danh mục cấp 1 sẽ lưu làm nhóm chính. Sau đó có thể thêm cấp 2 và cấp 3 bên dưới để hiện các mục con trên menu." : newProductKind === "Đá quý" && newCategoryLevel === 2 ? "Loại đá cấp 2 được dùng làm danh mục cha cho các dạng cắt cấp 3." : "Danh mục được lưu vào database, xuất hiện trong trang Danh mục và menu website. Tiền tố sẽ lưu cùng quy tắc SKU."}</small>
        <button type="button" className="button button-primary" onClick={() => void createInventoryCategory()} disabled={creatingOption || !newCategoryName.trim() || (newCategoryLevel > 1 && !(newProductKind === "Đá quý" && newCategoryLevel === 3) && !newCategoryPrefix.trim()) || (newCategoryLevel > 1 && !selectedNewCategoryParent)}>{creatingOption ? "Đang lưu…" : newProductKind === "Đá quý" && newCategoryLevel === 2 ? "Lưu loại đá & quy tắc SKU" : newCategoryLevel === 1 ? "Lưu nhóm cấp 1" : newProductKind === "Đá quý" ? "Lưu dạng cắt" : "Lưu danh mục & quy tắc SKU"}</button></div>}
      {newProductKind === "Trang sức" && <label>Loại đá <b>*</b><select value={newProductMaterialId} disabled={!newProductCategoryId} onChange={(event) => setNewProductMaterialId(event.target.value)}><option value="">Chọn loại đá</option>{newProductMaterials.map((material) => <option key={material.id} value={material.id}>{material.name}</option>)}</select><small>{newProductCategory ? newProductMaterials.length ? `Danh sách loại đá được giới hạn theo danh mục ${newProductCategory.name}.` : `Danh mục ${newProductCategory.name} chưa có loại đá áp dụng. Hãy thêm loại đá trong quy tắc mã hàng.` : "Chọn danh mục trước để tải đúng loại đá."}</small></label>}

      {newProductIsJadeBangle && <label>Kiểu quản lý tồn<select value={newJadeBangleSingle ? "SINGLE" : "BANGLE"} onChange={e => { setNewJadeBangleSingle(e.target.value === "SINGLE"); setNewSkuSequence(""); setNewProductVariants([]); }}><option value="SINGLE">Một SKU duy nhất</option>{newProductRule?.skuFormat === "BANGLE_SHAPE_QUALITY_SIZE" && <option value="BANGLE">Theo chất lượng và size</option>}</select><small>Kiềng Cẩm thạch một mã được nhập trực tiếp, không tạo biến thể.</small></label>}
      {newProductJadeSingle && <><label>Mã SKU <b>*</b><input value={newJadeSku} onChange={e => setNewJadeSku(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 51))} placeholder="Ví dụ: NSBJCHQ"/><small>Nhập nguyên mã trong file sỉ.</small></label>{!newProductZeroStockMode && <label>Tên kiềng <b>*</b><input value={newJadeName} onChange={e => setNewJadeName(e.target.value)} placeholder="Ví dụ: Kiềng Cẩm thạch Hẹ tứ quý" maxLength={180}/></label>}</>}
      {newProductKind === "Trang sức" && !newProductJadeSingle && !newProductUsesBangleSku && !newProductVariantMode && <label className="receipt-sku-sequence-field">Số thứ tự mã hàng <b>*</b><input type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off" maxLength={64} value={newSkuSequence} onChange={(event) => setNewSkuSequence(event.target.value.replace(/[^0-9]/g, ""))} placeholder="Nhập số nguyên dương, ví dụ: 1"/><small>Dùng để xác định SKU. Nếu SKU đã có, phiếu nhập sẽ cộng dồn tồn kho.</small></label>}
      <div className={`receipt-sku-preview${newSkuError ? " error" : ""}`}><span>{newProductKind === "Vật phẩm" ? "Mã SKU Vật Phẩm" : newProductJadeSingle || newProductUsesBangleSku ? "Mã SKU kiềng" : newProductVariantMode ? "Mã sản phẩm mẹ" : "Mã sản phẩm xem trước"}</span><strong>{newSkuPreview || newSkuError || (newProductUsesBangleSku ? "Chọn đá, dáng, chất lượng và size" : newProductVariantMode ? "Đang tạo mã mẹ…" : newSkuSequence ? "Đang kiểm tra mã…" : "Hệ thống đang cấp mã")}</strong><small>{newProductKind === "Vật phẩm" ? `Quy tắc SKU danh mục: ${newProductRule?.prefix || "chưa có"}. Nhập SKU cũ/chung đúng tiền tố; phần còn lại không tự suy đoán.` : newProductJadeSingle ? "Lưu một SKU độc lập, không có biến thể." : newProductUsesBangleSku ? "SKU = mã mẹ + mã chất lượng + S + size. Nếu chỉ có chất lượng A, SKU = mã mẹ + size. SKU trùng sẽ cộng tồn vào sản phẩm sẵn có." : newProductKind === "Đá quý" ? `SKU mẹ = ${newProductRule?.prefix || "NCT + mã đá"} + số thứ tự. SKU con gồm dạng cắt và ${newProductVariantMode === "GEMSTONE_SIZE" ? "size" : "carat"}${newProductVariantMode === "GEMSTONE_CARAT_AND_QUALITY" ? " + chất lượng" : ""}; nhập lại đúng SKU con sẽ cộng dồn.` : newProductVariantMode ? "Mã mẹ lấy từ quy tắc danh mục và loại đá. SKU con đã có sẽ cộng dồn; SKU con mới sẽ được tạo." : "Mã giữ nguyên số đã nhập: 1 thành hậu tố 1, 001 thành hậu tố 001. Hệ thống không tự đệm hoặc tự tăng."}</small>{newSkuLookup?.existingProduct && <small className="receipt-sku-match" role="status">SKU đã tồn tại: {newSkuLookup.existingProduct.name}{newSkuLookup.existingProduct.variantCount ? ` · ${newSkuLookup.existingProduct.variantCount} biến thể · tổng tồn ${money(newSkuLookup.existingProduct.stock || 0)}` : ` · tồn hiện tại ${money(newSkuLookup.existingProduct.stock || 0)}`}. Phiếu sẽ cộng vào sản phẩm này.{newSkuLookup.existingProduct.variantCount && !newProductVariantMode ? " Hãy chọn quản lý theo biến thể." : !newSkuLookup.existingProduct.variantCount && newProductVariantMode ? " Sản phẩm hiện là một SKU duy nhất; hãy chọn một SKU duy nhất." : ""}</small>}{newSkuLookup?.existingVariant && <small className="receipt-sku-match error" role="status">Mã này đang là SKU con của {newSkuLookup.existingVariant.productName} ({newSkuLookup.existingVariant.productSku}); hãy dùng SKU mẹ để nhập biến thể.</small>}</div>{newProductKind === "Đá quý" ? <div className="receipt-fixed-variant-mode"><strong>{newProductVariantMode === "GEMSTONE_SIZE" ? "Đá quý · định giá theo size" : newProductVariantMode === "GEMSTONE_CARAT" ? "Đá quý · NCT · Theo carat" : "Đá quý · định giá theo carat và chất lượng"}</strong><small>SKU mẹ: {newSkuPreview || "hệ thống đang cấp mã"}. Chọn dạng cắt và nhập đúng thông số của từng biến thể. Giá bán thiết lập sau trong Hồ sơ giá.</small></div> : newProductUsesBangleSku ? <div className="receipt-fixed-variant-mode"><strong>Kiềng · mã chất lượng và size</strong><small>SKU mẹ: {newSkuPreview || "đang tải"}. Mỗi tổ hợp mã chất lượng và size là một SKU con; nhập giá bán sau trong Hồ sơ giá.</small></div> : newProductKind !== "Vật phẩm" ? <label>Kiểu quản lý tồn<select value={newProductVariantChoice} onChange={(event) => { setNewProductVariantChoice(event.target.value as "SINGLE" | "SIZE" | "QUALITY" | "QUALITY_AND_BEAD_SIZE"); setNewProductVariants([]); setNewVariantSkuSuffix(""); setNewSkuSequence(""); }}><option value="SINGLE">Một SKU duy nhất</option><option value="SIZE">Nhiều size</option><option value="QUALITY">Nhiều chất lượng</option><option value="QUALITY_AND_BEAD_SIZE">Chất lượng và kích thước hạt</option></select><small>{newProductVariantMode ? `Mã mẹ là ${newSkuPreview || "đang tải"}; nhập hậu tố riêng để tạo mã cho từng biến thể.` : `Mã SKU là ${newSkuPreview || "mã sản phẩm"}.`}</small></label> : null}
      {newProductKind !== "Vật phẩm" && (newProductVariantMode ? <section className="receipt-new-variants"><div><strong>{newProductKind === "Đá quý" ? newProductVariantMode === "GEMSTONE_SIZE" ? "Biến thể theo dạng cắt · size" : newProductVariantMode === "GEMSTONE_CARAT" ? "Biến thể theo dạng cắt · carat" : "Biến thể theo dạng cắt · carat và chất lượng" : newProductUsesBangleSku ? "Biến thể theo mã chất lượng · size" : newProductVariantMode === "SIZE" ? "Biến thể theo size" : newProductVariantMode === "QUALITY" ? "Biến thể theo chất lượng" : "Biến thể chất lượng · kích thước hạt"}</strong><small>{newProductKind === "Đá quý" ? newProductVariantMode === "GEMSTONE_SIZE" ? "Giá từng size áp dụng chung cho mọi viên cùng size. SKU con tự sinh theo dạng cắt và size." : newProductVariantMode === "GEMSTONE_CARAT" ? "Nhập carat thực tế; Hồ sơ giá lưu đơn giá cho 1 ct và GEME tính giá viên theo carat." : "Nhập carat và chất lượng; Hồ sơ giá lưu đơn giá 1 ct riêng theo chất lượng." : newProductUsesBangleSku ? "Nhập mã chất lượng, chất lượng, size, số lượng và giá nhập. SKU con tự tạo theo quy tắc đã chốt." : "Nhập SKU con riêng bằng chữ/số và số lượng thực nhập. Giá bán được thiết lập sau ở trang Sản phẩm."}</small></div><div className="receipt-new-variant-entry">
        {newProductUsesBangleSku && <><label>Mã chất lượng <b>*</b><input value={newBangleQualityCode} onChange={(event) => { const code = event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 7); setNewBangleQualityCode(code); if (code === "A") setNewBangleQuality("A"); }} placeholder="31 hoặc A"/><small>Nhập A nếu chỉ có một chất lượng để SKU chỉ nối size. Lam Ngọc giữ O/R/S khi có trong file.</small></label><label>Chất lượng <b>*</b><input value={newBangleQuality} onChange={(event) => setNewBangleQuality(event.target.value.toLocaleUpperCase("en").slice(0, 40))} placeholder="Ví dụ: 3A"/></label><label>Size (mm) <b>*</b><input type="number" min="1" max="99" step="1" value={newBangleSizeMm} onChange={(event) => setNewBangleSizeMm(event.target.value.replace(/\D/g, "").slice(0, 2))} placeholder="Ví dụ: 51"/></label></>}\n        {newProductKind !== "Đá quý" && (newProductVariantMode === "QUALITY" || newProductVariantMode === "QUALITY_AND_BEAD_SIZE") && <label>Chất lượng<input list="receipt-quality-options" value={newVariantQuality} onChange={(event) => setNewVariantQuality(event.target.value)} placeholder="Chọn hoặc nhập chất lượng"/><datalist id="receipt-quality-options"><option value="A"/><option value="AA"/><option value="AAA"/><option value="AAAA"/><option value="A+"/><option value="Sưu tầm"/></datalist></label>}
        {newProductKind === "Đá quý" && <label>Kiểu cắt <b>*</b><select value={newVariantCutCategoryId} onChange={e => setNewVariantCutCategoryId(e.target.value)}><option value="">Chọn kiểu cắt</option>{cutRules.map(r => <option key={r.id} value={r.id}>{r.code} · {r.name}</option>)}</select><small>Quản lý tại Quy tắc kiểu cắt đá quý.</small></label>}
        {newProductKind === "Đá quý" && <><label>Kiểu nhập size <b>*</b><select value={sizeMode} onChange={e => setSizeMode(e.target.value as SizeMode)}><option value="">Chọn kiểu size</option><option value="FREE">Freesize</option><option value="WIDTH_HEIGHT">Ngang × cao (mm)</option><option value="DIAMETER">Đường kính (mm)</option></select></label>{sizeMode === "WIDTH_HEIGHT" && <><label>Ngang (mm) <b>*</b><input inputMode="decimal" value={widthMm} onChange={e => setWidthMm(e.target.value)}/></label><label>Cao (mm) <b>*</b><input inputMode="decimal" value={heightMm} onChange={e => setHeightMm(e.target.value)}/></label></>}{sizeMode === "DIAMETER" && <label>Đường kính (mm) <b>*</b><input inputMode="decimal" value={diameterMm} onChange={e => setDiameterMm(e.target.value)}/></label>}{newProductVariantMode !== "GEMSTONE_SIZE" && <label>Carat (ct) <b>*</b><input type="number" min="0.001" max="1000" step="0.001" value={newProductZeroStockMode ? "0" : newVariantCarat} disabled={newProductZeroStockMode} onChange={e => setNewVariantCarat(e.target.value)}/></label>}</>}
        {newProductKind !== "Đá quý" && newProductVariantMode !== "QUALITY" && !newProductUsesBangleSku && <label>Kích thước hạt<input value={newVariantSize} onChange={e => setNewVariantSize(e.target.value)}/></label>}{newProductKind === "Đá quý" && newProductVariantMode === "GEMSTONE_CARAT_AND_QUALITY" && <label>Chất lượng đá <b>*</b><input list="receipt-gemstone-quality-options" value={newVariantGemstoneQuality} onChange={(event) => setNewVariantGemstoneQuality(event.target.value)} placeholder="Ví dụ: A, AA, AAA"/><datalist id="receipt-gemstone-quality-options"><option value="A"/><option value="AA"/><option value="AAA"/><option value="AAAA"/><option value="Sưu tầm"/></datalist></label>}
        {newProductKind === "Đá quý" ? <label>SKU con tự tạo<input readOnly value={newSkuPreview && newVariantCutCategoryId && sizeValue(sizeMode, widthMm, heightMm, diameterMm) ? newSkuPreview + codedCutSuffix(cutRules.find(r => r.id === newVariantCutCategoryId)?.code || "", sizeValue(sizeMode, widthMm, heightMm, diameterMm), newProductVariantMode, newProductZeroStockMode ? "0" : newVariantCarat, newVariantGemstoneQuality) : ""}/><small>Mã gồm SKU mẹ, dạng cắt và thông số định giá theo danh mục.</small></label> : newProductUsesBangleSku ? <label>SKU con tự tạo<input readOnly value={newSkuPreview && (/^[ORS]?\d{1,6}$/.test(newBangleQualityCode) || (newBangleQualityCode === "A" && newBangleQuality === "A")) && newBangleQuality && newBangleSizeMm ? receiptVariantSku(newSkuPreview, newBangleQualityCode === "A" ? String(Number(newBangleSizeMm)) : newBangleQualityCode + "S" + Number(newBangleSizeMm)) : ""}/><small>SKU con được sinh từ mã chất lượng và size.</small></label> : <label>Mã SKU con<input value={newVariantSkuSuffix} onChange={(event) => setNewVariantSkuSuffix(event.target.value.toLocaleUpperCase("en").replace(/[^A-Z0-9]/g, "").slice(0, 48))} placeholder="Ví dụ: 105" maxLength={48}/><small>SKU hoàn chỉnh: {newSkuPreview}{newVariantSkuSuffix || "[mã phân biệt]"}</small></label>}
        <label style={newProductIsCarat ? { opacity: 0.5 } : undefined}>Số lượng nhập<input type="number" min={newProductZeroStockMode ? "0" : "1"} max="100000" step="1" disabled={newProductZeroStockMode || newProductIsCarat} value={newProductIsCarat ? "" : newVariantQuantity} placeholder={newProductIsCarat ? "Theo carat" : ""} onChange={(event) => setNewVariantQuantity(event.target.value)}/>{newProductIsCarat && <small>NCT tính tồn theo carat.</small>}</label><label>{newProductIsCarat ? "Đơn giá nhập (VND/ct)" : "Đơn giá nhập (VND)"}<input type="text" inputMode="numeric" pattern="[0-9]*" disabled={newProductZeroStockMode} value={newProductZeroStockMode ? "0" : newVariantUnitCost} onFocus={(event) => event.currentTarget.select()} onChange={(event) => setNewVariantUnitCost(event.target.value.replace(/\D/g, ""))}/></label><button type="button" className="button button-quiet" onClick={addNewProductVariant}>＋ Thêm biến thể</button>
      </div>{newProductVariants.length > 0 ? <div className="receipt-new-variant-list">{newProductVariants.map((variant, index) => <div key={`${variant.quality}:${variant.beadSize}`}><span><b>{[variant.shape === "ROUND" ? "Tròn" : variant.shape === "OVAL" ? "Oval" : variant.shape === "SQUARE" ? "Vuông" : "", variant.quality !== "Kích thước" ? variant.quality : "", variant.beadSize ? `${variant.beadSize}${variant.shape ? " mm" : ""}` : "", variant.carat ? `${variant.carat} ct` : "", variant.gemstoneQuality ? `Chất lượng ${variant.gemstoneQuality}` : ""].filter(Boolean).join(" · ")}</b><small>{newProductIsCarat ? `${variant.carat} ct · ${money(variant.unitCost)} ₫/ct` : `${money(variant.quantity)} cái · ${money(variant.unitCost)} ₫ nhập/cái`} · SKU {receiptVariantSku(newSkuPreview, variant.skuSuffix)}</small></span><button type="button" aria-label="Xóa biến thể" onClick={() => setNewProductVariants((current) => current.filter((_, rowIndex) => rowIndex !== index))}>×</button></div>)}</div> : <p className="receipt-new-variant-empty">Thêm ít nhất một biến thể để ghi tồn kho theo từng lựa chọn.</p>}<div className="receipt-new-variant-total"><span>Tổng số lượng nhập của sản phẩm</span><strong>{newProductIsCarat ? `${kg(newProductVariants.reduce((sum, v) => sum + Number(v.carat || 0), 0))} ct` : `${money(newProductVariants.reduce((sum, variant) => sum + variant.quantity, 0))} cái`}</strong></div></section> : <div className="receipt-new-product-pricing"><label>Số lượng nhập <b>*</b><input type="number" min={newProductZeroStockMode ? "0" : "1"} max="100000" step="1" value={newProductQuantity} disabled={newProductZeroStockMode} onChange={(event) => setNewProductQuantity(event.target.value)}/></label>{newProductZeroStockMode ? <p className="receipt-zero-stock-cost-note">Mã tồn 0 chỉ ghi nhận SKU và hồ sơ giá bán; chưa phát sinh giá vốn hay tiền nhập.</p> : <label>Đơn giá nhập (VND) <b>*</b><input type="text" inputMode="numeric" pattern="[0-9]*" value={newProductUnitCost} onFocus={(event) => event.currentTarget.select()} onChange={(event) => setNewProductUnitCost(event.target.value.replace(/\\D/g, ""))}/></label>}</div>)}\n      <footer><button type="button" className="button button-quiet" onClick={() => setNewProductModal(false)}>Hủy</button><button type="button" className="button button-primary" onClick={addNewProductLine} disabled={creatingOption || !newProductCategory || (newProductKind === "Đá quý" ? !newProductGemstoneTypeId : newProductKind === "Trang sức" && !newProductMaterialId) || (newProductKind === "Vật phẩm" ? !newOtherSku.trim() || !newProductRule : !newSkuPreview) || Boolean(newSkuLookup?.existingVariant) || Boolean(newSkuLookup?.existingProduct && (newProductVariantMode ? !newSkuLookup.existingProduct.variantCount : newSkuLookup.existingProduct.variantCount > 0)) || (newProductKind !== "Vật phẩm" && !newProductJadeSingle && !newProductUsesBangleSku && !newProductVariantMode && (!/^\d+$/.test(newSkuSequence) || Number(newSkuSequence) <= 0)) || (newProductJadeSingle && !newProductZeroStockMode && !newJadeName.trim()) || (newProductUsesBangleSku && (!(/^[ORS]?\d{1,6}$/.test(newBangleQualityCode) || (newBangleQualityCode === "A" && newBangleQuality === "A")) || !newBangleQuality || !/^\d{1,2}$/.test(newBangleSizeMm))) || (newProductKind !== "Vật phẩm" && newProductVariantMode ? !newProductVariants.length : newProductKind !== "Vật phẩm" && (newProductZeroStockMode ? (!Number.isInteger(Number(newProductQuantity)) || Number(newProductQuantity) !== 0 || !newProductNameOverride.trim() || (!newProductJadeSingle && !newProductUsesBangleSku && (!newProductSalePrice.trim() || !Number.isSafeInteger(Number(newProductSalePrice)) || Number(newProductSalePrice) <= 0))) : (!Number.isInteger(Number(newProductQuantity)) || Number(newProductQuantity) < 1 || !Number.isInteger(Number(newProductUnitCost)) || Number(newProductUnitCost) < 0)))}>Thêm vào phiếu</button></footer></section></div>}
    {receiptPasswordDialog && <div className="inventory-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setReceiptPasswordDialog(false); }}>
      <section className="inventory-modal" role="dialog" aria-modal="true" aria-labelledby="receiptPasswordTitle">
        <header><div><span className="inventory-eyebrow">XÁC NHẬN ADMIN</span><h2 id="receiptPasswordTitle">Chốt phiếu nhập kho</h2></div><button type="button" onClick={() => { if (!saving) setReceiptPasswordDialog(false); }} aria-label="Đóng">×</button></header>
        <p>Nhập mật khẩu Admin đã thiết lập trong Cài đặt để lưu phiếu và cập nhật tồn kho.</p>
        <label>Mật khẩu xác nhận<input type="password" autoFocus autoComplete="current-password" value={receiptAuthorizationPassword} onChange={(event) => setReceiptAuthorizationPassword(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && receiptAuthorizationPassword && !saving) { event.preventDefault(); void confirmSaveReceipt(); } }}/></label>
        <footer><button type="button" className="button button-quiet" onClick={() => setReceiptPasswordDialog(false)} disabled={saving}>Hủy</button><button type="button" className="button button-primary" onClick={() => void confirmSaveReceipt()} disabled={saving || !receiptAuthorizationPassword}>{saving ? "Đang lưu…" : "Xác nhận và lưu phiếu"}</button></footer>
      </section>
    </div>}
  </div>;
}
