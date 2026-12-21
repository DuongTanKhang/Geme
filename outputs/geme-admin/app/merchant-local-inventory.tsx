"use client";

import { useEffect, useState } from "react";
import styles from "./merchant-workspace.module.css";

type Request = (path: string, method?: string, body?: unknown) => Promise<any>;
type Product = { name?: string; offerId?: string; productAttributes?: { title?: string } };

export default function MerchantLocalInventory({ request, merchantId }: { request: Request; merchantId: string | null }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [cursor, setCursor] = useState("");
  const [nextCursor, setNextCursor] = useState("");
  const [selected, setSelected] = useState("");
  const [rows, setRows] = useState<Record<string, any>[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    if (!merchantId) return;
    let cancelled = false;
    setBusy(true); setMessage(""); setRows([]);
    const parent = "accounts/" + merchantId;
    request("admin/marketing/gmc/api-preview", "POST", {
      methodId: "products_v1.accounts.products.list", pathParams: { parent },
      queryParams: { pageSize: "100", ...(cursor ? { pageToken: cursor } : {}) }, body: {},
    }).then(response => {
      if (!cancelled) {
        setProducts(Array.isArray(response.result?.products) ? response.result.products : []);
        setNextCursor(response.result?.nextPageToken || "");
        setSelected("");
      }
    }).catch(() => { if (!cancelled) setMessage("Không tải được sản phẩm. Kiểm tra kết nối Merchant Center."); })
      .finally(() => { if (!cancelled) setBusy(false); });
    return () => { cancelled = true; };
  }, [request, merchantId, cursor, generation]);
  async function loadInventory(name: string) {
    setSelected(name); setRows([]); setMessage("");
    if (!name || !merchantId || !name.startsWith("accounts/" + merchantId + "/products/")) return;
    setBusy(true);
    try {
      const list: Record<string, any>[] = [];
      const seen = new Set<string>();
      let page = "";
      do {
        const response = await request("admin/marketing/gmc/api-preview", "POST", {
          methodId: "inventories_v1.accounts.products.localInventories.list",
          pathParams: { parent: name }, queryParams: page ? { pageToken: page } : {}, body: {},
        });
        if (Array.isArray(response.result?.localInventories)) list.push(...response.result.localInventories);
        page = response.result?.nextPageToken || "";
        if (page && (seen.has(page) || seen.size >= 100)) throw new Error("Chưa tải hết tồn kho Google.");
        if (page) seen.add(page);
      } while (page);
      setRows(list);
      if (!list.length) setMessage("Google chưa trả tồn kho tại cửa hàng cho sản phẩm này.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không tải được tồn kho tại cửa hàng. Kiểm tra quyền Google.");
    } finally { setBusy(false); }
  }
  return <section className={styles.workspace}><div className={styles.content}>
    <h2>Tồn kho theo cửa hàng</h2>
    <p>Chọn sản phẩm để xem thông tin tồn tại từng cửa hàng mà Google đã nhận.</p>
    <select aria-label="Chọn sản phẩm" value={selected} disabled={busy} onChange={e => void loadInventory(e.target.value)}>
      <option value="">Chọn sản phẩm</option>
      {products.filter(p => p.name).map(p => <option key={p.name} value={p.name}>{p.productAttributes?.title || p.offerId || p.name} · {p.offerId}</option>)}
    </select>
    <div className={styles.runActions}>
      <button disabled={busy || !selected} onClick={() => void loadInventory(selected)}>Làm mới tồn</button>
      <button disabled={busy || !cursor} onClick={() => setCursor("")}>Trang đầu</button>
      <button disabled={busy || !nextCursor} onClick={() => setCursor(nextCursor)}>Trang tiếp</button>
      <button disabled={busy || products.length < 100} onClick={() => setGeneration(g => g + 1)}>Tải lại</button>
    </div>
    {message && <p role="status">{message}</p>}
    {rows.map((row, index) => <article key={row.name || index}>
      <strong>{row.storeCode || "Cửa hàng"}</strong>
      <p>Trạng thái: {row.availability || "Chưa có"} · Số lượng: {row.quantity ?? "Chưa có"}</p>
    </article>)}
  </div></section>;
}
