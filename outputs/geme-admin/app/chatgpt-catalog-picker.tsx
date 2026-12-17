"use client";

import { useEffect, useMemo, useState } from "react";
import styles from "./chatgpt-ads-workspace.module.css";
import ChatgptCatalogSyncDialog from "./chatgpt-catalog-sync-dialog";

type Kind = "JEWELRY" | "OTHER" | "GEMSTONE";
type Selection = { mode: "all" | "selected"; kinds: Kind[]; categoryIds: string[]; productIds: string[]; excludedProductIds: string[] };
type Category = { id: string; name: string; kind: Kind; parentId: string | null; level: number };
type Product = { id: string; sku: string; name: string; kind: Kind; category: string; offers: number; price: number | null };
type Request = (path: string, method?: string, body?: unknown) => Promise<any>;
const base = "admin/marketing/chatgpt-ads/catalog";
const kinds: { id: Kind; name: string }[] = [{ id: "JEWELRY", name: "Trang sức" }, { id: "OTHER", name: "Vật phẩm" }, { id: "GEMSTONE", name: "Đá quý" }];
const empty = (): Selection => ({ mode: "selected", kinds: [], categoryIds: [], productIds: [], excludedProductIds: [] });
const toggle = <T,>(items: T[], item: T) => items.includes(item) ? items.filter((x) => x !== item) : [...items, item];
const money = (price: number | null) => price == null ? "Chưa đủ thông tin" : `${price.toLocaleString("vi-VN")} ₫`;

export default function ChatgptCatalogPicker({ feedId, feedName, request, onClose, canSync }: { feedId: string; feedName: string; request: Request; onClose: () => void; canSync: boolean }) {
  const [selection, setSelection] = useState<Selection>(empty);
  const [savedSelection, setSavedSelection] = useState("");
  const [syncOpen, setSyncOpen] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [labels, setLabels] = useState<Record<string, Product>>({});
  const [kind, setKind] = useState("");
  const [category, setCategory] = useState("");
  const [categoryKind, setCategoryKind] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [url, setUrl] = useState("");
  const [preview, setPreview] = useState<{ products: number; offers: number; skipped: number; skippedReasons: Record<string, number> } | null>(null);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [ready, setReady] = useState(false);
  const id = encodeURIComponent(feedId);
  useEffect(() => {
    let active = true;
    Promise.all([request(`${base}/config/${id}`), request(`${base}/categories`)]).then(([config, cats]) => {
      if (!active) return;
      const saved = config.selection || empty();
      setSelection(saved); setSavedSelection(JSON.stringify(saved)); setUrl(config.url || ""); setCategories(Array.isArray(cats) ? cats : []); setReady(true);
      const ids = [...(config.selection?.productIds || []), ...(config.selection?.excludedProductIds || [])];
      if (ids.length) void request(`${base}/search`, "POST", { ids }).then((result) => {
        if (active) setLabels((old) => ({ ...old, ...Object.fromEntries((result.products || []).map((p: Product) => [p.id, p])) }));
      }).catch(() => {});
    }).catch((e) => { if (active) setError(e instanceof Error ? e.message : "Không tải được lựa chọn nguồn."); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [request, id]);
  useEffect(() => {
    if (!ready) return;
    let active = true; setSearching(true);
    const timer = setTimeout(() => {
      request(`${base}/search`, "POST", { q: query, kind, categoryId: category, page }).then((result) => {
        if (!active) return;
        const list: Product[] = result.products || []; setProducts(list); setTotal(result.total || 0);
        setLabels((old) => ({ ...old, ...Object.fromEntries(list.map((p) => [p.id, p])) }));
      }).catch((e) => { if (active) setError(e instanceof Error ? e.message : "Không tìm được sản phẩm."); }).finally(() => { if (active) setSearching(false); });
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [request, ready, query, kind, category, page]);
  const categoryOptions = useMemo(() => categories.filter((c) => !categoryKind || c.kind === categoryKind), [categories, categoryKind]);
  const change = (next: Selection) => { setSelection(next); setPreview(null); setNotice(""); };
  const changeProduct = (productId: string, value: string) => change({ ...selection,
    productIds: [...selection.productIds.filter((x) => x !== productId), ...(value === "include" ? [productId] : [])],
    excludedProductIds: [...selection.excludedProductIds.filter((x) => x !== productId), ...(value === "exclude" ? [productId] : [])],
  });
  const runPreview = async () => {
    setBusy(true); setError(""); setNotice("");
    try { setPreview(await request(`${base}/preview`, "POST", selection)); }
    catch (e) { setError(e instanceof Error ? e.message : "Không xem được số lượng."); }
    finally { setBusy(false); }
  };
  const save = async () => {
    if (selection.mode === "selected" && !selection.kinds.length && !selection.categoryIds.length && !selection.productIds.length &&
      !window.confirm("Bạn đang bỏ chọn toàn bộ sản phẩm. Nếu tự đồng bộ đang bật, các sản phẩm đã gửi sẽ được đánh dấu không khả dụng. Tiếp tục?")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await request(`${base}/config/${id}`, "POST", selection);
      setUrl(result.url || ""); setSavedSelection(JSON.stringify(result.selection || selection)); setNotice("Đã lưu phạm vi sản phẩm của GEME.");
    } catch (e) { setError(e instanceof Error ? e.message : "Không lưu được lựa chọn."); }
    finally { setBusy(false); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setNotice("Đã sao chép đường dẫn nguồn."); }
    catch { setError("Không sao chép tự động được. Hãy chọn và sao chép đường dẫn bên dưới."); }
  };
  const rotate = async () => {
    if (!window.confirm("Đổi đường dẫn sẽ làm đường dẫn cũ ngừng hoạt động. Bạn cần cập nhật URL trong Ads Manager. Tiếp tục?")) return;
    setBusy(true); setError(""); setNotice("");
    try { const result = await request(`${base}/config/${id}/rotate`, "POST", {}); setUrl(result.url); setNotice("Đã đổi đường dẫn. Hãy cập nhật URL trong Ads Manager."); }
    catch (e) { setError(e instanceof Error ? e.message : "Không đổi được đường dẫn."); }
    finally { setBusy(false); }
  };
  const chosen = [...selection.productIds.map((x) => ({ id: x, mode: "include" })), ...selection.excludedProductIds.map((x) => ({ id: x, mode: "exclude" }))];
  return <div className={styles.modalBackdrop} onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
    <section className={`${styles.modal} ${styles.catalogModal}`} role="dialog" aria-modal="true" aria-label="Liên kết sản phẩm GEME">
      <header><div><span className={styles.eyebrow}>GEME · CHATGPT ADS</span><h2>Chọn sản phẩm từ GEME</h2><small>Nguồn {feedName}</small></div><button type="button" onClick={onClose} disabled={busy} aria-label="Đóng">×</button></header>
      <div className={styles.catalogBody}>
        {loading && <p>Đang tải cấu hình…</p>}
        {error && <div className={styles.errorBox} role="alert">{error}</div>}{notice && <div className={styles.successBox}>{notice}</div>}
        {ready && <>
          <div className={styles.catalogBlock}><strong>1. Phạm vi sản phẩm</strong><p>Chọn cả danh mục để tự thêm sản phẩm mới, hoặc chọn từng sản phẩm bên dưới.</p>
            <label><input type="radio" checked={selection.mode === "all"} onChange={() => change({ ...selection, mode: "all" })}/> Tất cả sản phẩm công khai</label>
            <label><input type="radio" checked={selection.mode === "selected"} onChange={() => change({ ...selection, mode: "selected" })}/> Theo loại, danh mục và sản phẩm đã chọn</label>
            {selection.mode === "selected" && <><div className={styles.catalogChecks}>{kinds.map((k) => <label key={k.id}><input type="checkbox" checked={selection.kinds.includes(k.id)} onChange={() => change({ ...selection, kinds: toggle(selection.kinds, k.id) })}/> {k.name}</label>)}</div>
              <label>Lọc danh mục theo loại <select value={categoryKind} onChange={(e) => setCategoryKind(e.target.value)}><option value="">Tất cả loại</option>{kinds.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></label>
              <div className={styles.catalogCategories}>{categoryOptions.map((c) => <label key={c.id}><input type="checkbox" checked={selection.categoryIds.includes(c.id)} onChange={() => change({ ...selection, categoryIds: toggle(selection.categoryIds, c.id) })}/> {kinds.find((k) => k.id === c.kind)?.name} · {"　".repeat(Math.max(0, Math.min(3, c.level - 1)))}{c.name}</label>)}</div>
            </>}
          </div>
          <div className={styles.catalogBlock}><strong>2. Chọn hoặc loại trừ từng sản phẩm</strong>
            <div className={styles.catalogFilters}><input placeholder="Tìm tên hoặc SKU" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }}/>
              <select value={kind} onChange={(e) => { setKind(e.target.value); setCategory(""); setPage(1); }}><option value="">Mọi loại</option>{kinds.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select>
              <select value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }}><option value="">Mọi danh mục</option>{categories.filter((c) => !kind || c.kind === kind).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
            <div className={styles.catalogProducts}>{searching ? <p>Đang tìm sản phẩm…</p> : products.length ? products.map((p) => <div key={p.id}><span><b>{p.name}</b><small>{p.sku} · {p.category || kinds.find((k) => k.id === p.kind)?.name} · {money(p.price)}{!p.offers ? " · Thiếu dữ liệu để gửi" : ""}</small></span>
              <select aria-label={`Lựa chọn ${p.name}`} value={selection.productIds.includes(p.id) ? "include" : selection.excludedProductIds.includes(p.id) ? "exclude" : "auto"} onChange={(e) => changeProduct(p.id, e.target.value)}><option value="auto">Theo phạm vi</option><option value="include" disabled={selection.mode === "all"}>Luôn chọn</option><option value="exclude">Loại trừ</option></select></div>) : <p>Không có sản phẩm phù hợp.</p>}</div>
            <div className={styles.catalogPages}><button type="button" disabled={page <= 1 || searching} onClick={() => setPage(page - 1)}>Trước</button><span>Trang {page} · {total.toLocaleString("vi-VN")} sản phẩm</span><button type="button" disabled={page * 30 >= total || searching} onClick={() => setPage(page + 1)}>Sau</button></div>
            {!!chosen.length && <details><summary>{chosen.length} lựa chọn riêng</summary><div className={styles.catalogCategories}>{chosen.map((item) => <label key={item.id}>{item.mode === "include" ? "Chọn" : "Loại"} · {labels[item.id]?.name || item.id} <button type="button" onClick={() => changeProduct(item.id, "auto")}>Bỏ</button></label>)}</div></details>}
          </div>
          <div className={styles.catalogBlock}><strong>3. Kiểm tra và kết nối</strong><button type="button" className={styles.secondaryButton} disabled={busy} onClick={() => void runPreview()}>Xem số lượng sẽ gửi</button>
            {preview && <p>{preview.products} sản phẩm · {preview.offers} dòng bán · {preview.skipped} sản phẩm thiếu dữ liệu hoặc chưa hỗ trợ.</p>}
            {preview && Object.keys(preview.skippedReasons || {}).length > 0 && <p>Chưa gửi được vì {Object.entries(preview.skippedReasons).map(([key, count]) => `${count} ${(({ image: "thiếu ảnh HTTPS", description: "thiếu mô tả", price: "thiếu giá", unsupported: "chưa hỗ trợ cách bán", incomplete: "thiếu thông tin" } as Record<string, string>)[key] || key)}`).join(" · ")}.</p>}
            <p>Lưu lựa chọn rồi bật tự đồng bộ để GEME gửi sản phẩm, giá và tồn sang OpenAI qua SFTP.</p>
            <button type="button" className={styles.primaryButton} disabled={!canSync || !url || busy || savedSelection !== JSON.stringify(selection) || selection.mode !== "selected"} onClick={() => setSyncOpen(true)}>Thiết lập tự đồng bộ</button>
            {savedSelection !== JSON.stringify(selection) && <p>Hãy lưu phạm vi trước khi mở thiết lập.</p>}
            {!canSync && <p>Cần quyền quản lý kết nối ChatGPT Ads để bật tự đồng bộ.</p>}
            {url && <details><summary>Đường dẫn Hosted URL dùng thủ công</summary><div className={styles.catalogFilters}><input readOnly value={url} aria-label="Đường dẫn nguồn đã lưu" onFocus={(e) => e.target.select()}/><button type="button" onClick={() => void copy()}>Sao chép</button><button type="button" disabled={busy} onClick={() => void rotate()}>Đổi đường dẫn</button></div></details>}
          </div>
        </>}
        <footer className={styles.catalogPages}><button type="button" className={styles.secondaryButton} disabled={busy} onClick={onClose}>Đóng</button><button type="button" className={styles.primaryButton} disabled={!ready || busy} onClick={() => void save()}>{busy ? "Đang xử lý…" : "Lưu phạm vi"}</button></footer>
      </div>
    </section>
    {syncOpen && <ChatgptCatalogSyncDialog feedId={feedId} feedName={feedName} request={request} onClose={() => setSyncOpen(false)}/>}
  </div>;
}
