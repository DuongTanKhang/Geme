"use client";

import { useMemo, useState } from "react";
import styles from "./pos365-catalog-import-workspace.module.css";

type Category = { id: string; name: string; kind: string; usage: string; level: number };
type Candidate = {
  sku: string;
  name: string;
  price: number;
  onHand: number;
  unit: string;
  posCategory: string;
  suggestedCategoryId: string | null;
  suggestedCategoryName: string | null;
  suggestedKind: string | null;
};
type Preview = {
  readOnly: true;
  posProductCount: number;
  zeroStockCount: number;
  alreadyInGeme: number;
  missingZeroStockCount: number;
  duplicatePosSkuCount: number;
  unknownStockCount: number;
  candidates: Candidate[];
  categories: Category[];
};
type Request = (path: string, method?: string, body?: unknown) => Promise<unknown>;

const money = (value: number) => new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(value);

export default function Pos365CatalogImportWorkspace({ request, onNotify }: { request: Request; onNotify: (message: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [categoryBySku, setCategoryBySku] = useState<Record<string, string>>({});
  const [lastImport, setLastImport] = useState<{ created: number; alreadyExists: number; skipped: number } | null>(null);
  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("vi");
    return (preview?.candidates || []).filter((item) => !query || `${item.sku} ${item.name} ${item.posCategory}`.toLocaleLowerCase("vi").includes(query));
  }, [preview, search]);
  const pageSize = 50;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageItems = filtered.slice(page * pageSize, (page + 1) * pageSize);
  const selectedReady = [...selected].filter((sku) => Boolean(categoryBySku[sku]));

  const loadPreview = async () => {
    if (loading) return;
    setLoading(true);
    setLastImport(null);
    try {
      const data = await request("integrations/pos365/catalog-preview") as Preview;
      setPreview(data);
      setSelected(new Set());
      setCategoryBySku(Object.fromEntries(data.candidates.map((item) => [item.sku, item.suggestedCategoryId || ""])));
      setPage(0);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Không tải được danh sách đối chiếu POS365.");
    } finally {
      setLoading(false);
    }
  };

  const toggleSelected = (sku: string) => setSelected((current) => {
    const next = new Set(current);
    if (next.has(sku)) next.delete(sku); else next.add(sku);
    return next;
  });

  const selectAllCategorized = () => {
    const ready = (preview?.candidates || []).filter((item) => Boolean(categoryBySku[item.sku])).map((item) => item.sku);
    setSelected(new Set(ready));
  };

  const importSelected = async () => {
    if (!preview || !selectedReady.length || importing) return;
    if (selectedReady.length > 2000) { onNotify("Chia danh sách thành tối đa 2.000 SKU mỗi lượt."); return; }
    if (!window.confirm(`Tạo ${selectedReady.length} bản nháp GEME từ SKU POS365 đã chọn? Các bản ghi mới sẽ giữ tồn 0 và không hiển thị trên website. Hãy chắc chắn danh sách chỉ gồm mã thuộc file hàng tồn nguồn.`)) return;
    setImporting(true);
    let created = 0;
    let alreadyExists = 0;
    let skipped = 0;
    try {
      const readyItems = selectedReady.map((sku) => ({ sku, categoryId: categoryBySku[sku] }));
      const result = await request("integrations/pos365/catalog-import", "POST", { items: readyItems }) as { created?: number; alreadyExists?: number; skipped?: number };
      created += Number(result.created) || 0;
      alreadyExists += Number(result.alreadyExists) || 0;
      skipped += Number(result.skipped) || 0;
      setLastImport({ created, alreadyExists, skipped });
      setSelected(new Set());
      onNotify(`Đã tạo ${created} bản nháp trong GEME; tồn kho giữ bằng 0. Bỏ qua ${alreadyExists + skipped} SKU.`);
      await loadPreview();
      setLastImport({ created, alreadyExists, skipped });
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Không hoàn tất được việc đưa sản phẩm vào GEME.");
    } finally {
      setImporting(false);
    }
  };

  return <section className={styles.wrapper}>
    <header className={styles.header}>
      <div><h3>Danh mục POS365 → GEME</h3><p>Đối chiếu chỉ đọc trước. Chỉ SKU POS365 tồn đúng 0 và chưa có trong GEME mới được chọn.</p></div>
      <div className={styles.actions}>
        <button className="button button-quiet" type="button" onClick={() => setExpanded((value) => !value)}>{expanded ? "Thu gọn" : "Mở đối chiếu"}</button>
        {expanded && <button className="button button-primary" type="button" onClick={() => void loadPreview()} disabled={loading}>{loading ? "Đang đọc POS365…" : preview ? "Làm mới đối chiếu" : "Tải danh sách"}</button>}
      </div>
    </header>
    {expanded && <>
      <div className={styles.safetyNote}>Thao tác nhập chỉ tạo bản nháp trong GEME, chép SKU, tên, giá POS365 và danh mục đã chọn. Hãy đối chiếu các SKU với file hàng tồn nguồn trước khi chọn; không chọn mặt hàng nằm ngoài phạm vi. Không ghi ngược vào POS365, không tạo phiếu nhập, không cộng tồn và không đưa sản phẩm lên website.</div>
      {preview && <>
        <div className={styles.stats}>
          <div><strong>{preview.posProductCount.toLocaleString("vi-VN")}</strong><span>Mặt hàng POS365</span></div>
          <div><strong>{preview.zeroStockCount.toLocaleString("vi-VN")}</strong><span>SKU tồn 0</span></div>
          <div><strong>{preview.alreadyInGeme.toLocaleString("vi-VN")}</strong><span>Đã có trong GEME</span></div>
          <div><strong>{preview.missingZeroStockCount.toLocaleString("vi-VN")}</strong><span>Thiếu trong GEME</span></div>
          <div><strong>{preview.duplicatePosSkuCount.toLocaleString("vi-VN") + preview.unknownStockCount.toLocaleString("vi-VN")}</strong><span>Trùng / chưa đọc được tồn</span></div>
        </div>
        {lastImport && <p className={styles.importResult}>Lần nhập gần nhất: tạo {lastImport.created}, đã có {lastImport.alreadyExists}, bỏ qua {lastImport.skipped}.</p>}
        <div className={styles.listToolbar}>
          <input value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} placeholder="Tìm theo SKU, tên hoặc danh mục POS" aria-label="Tìm SKU POS365" />
          <button type="button" className="button button-quiet" onClick={selectAllCategorized} disabled={!preview.candidates.length}>Chọn SKU đã có danh mục gợi ý</button>
          <button type="button" className="button button-quiet" onClick={() => setSelected(new Set())} disabled={!selected.size}>Bỏ chọn</button>
        </div>
        <div className={styles.tableWrap}><table>
          <thead><tr><th>Chọn</th><th>SKU / mặt hàng</th><th>Giá POS</th><th>Danh mục POS</th><th>Danh mục GEME</th></tr></thead>
          <tbody>{pageItems.map((item) => <tr key={item.sku}>
            <td><input type="checkbox" checked={selected.has(item.sku)} disabled={!categoryBySku[item.sku]} onChange={() => toggleSelected(item.sku)} aria-label={`Chọn SKU ${item.sku}`} /></td>
            <td><strong>{item.sku}</strong><span>{item.name}</span></td>
            <td>{money(item.price)}</td>
            <td>{item.posCategory || "—"}</td>
            <td><select value={categoryBySku[item.sku] || ""} onChange={(event) => setCategoryBySku((old) => ({ ...old, [item.sku]: event.target.value }))} aria-label={`Danh mục GEME cho ${item.sku}`}>
              <option value="">Chọn danh mục…</option>
              {preview.categories.map((category) => <option key={category.id} value={category.id}>{category.name} · {category.kind === "GEMSTONE" ? "Đá quý" : category.kind === "OTHER" ? "Vật phẩm" : "Trang sức"}</option>)}
            </select></td>
          </tr>)}</tbody>
        </table>{!pageItems.length && <p className={styles.empty}>Không có SKU nào phù hợp bộ lọc.</p>}</div>
        <footer className={styles.footer}><span>Trang {page + 1}/{pageCount} · {filtered.length.toLocaleString("vi-VN")} SKU · Đã chọn {selected.size}, đủ danh mục {selectedReady.length}</span><div><button className="button button-quiet" type="button" disabled={page <= 0} onClick={() => setPage((value) => Math.max(0, value - 1))}>Trước</button><button className="button button-quiet" type="button" disabled={page + 1 >= pageCount} onClick={() => setPage((value) => Math.min(pageCount - 1, value + 1))}>Sau</button><button className="button button-primary" type="button" onClick={() => void importSelected()} disabled={importing || !selectedReady.length}>{importing ? "Đang tạo bản nháp…" : `Đưa ${selectedReady.length} SKU vào GEME`}</button></div></footer>
      </>}
    </>}
  </section>;
}
