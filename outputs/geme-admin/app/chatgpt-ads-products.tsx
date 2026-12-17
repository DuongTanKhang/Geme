"use client";

import { useEffect, useState } from "react";
import { CampaignTabs } from "./chatgpt-campaign-manager";
import { readAdsPages, type AdsRow, type CampaignLevel } from "./chatgpt-campaign-utils";
import styles from "./chatgpt-ads-workspace.module.css";

type Read = (method: string, path: string, query?: AdsRow, body?: unknown) => Promise<unknown>;
export default function ChatgptAdsProducts({ read, navigate }: { read: Read; navigate: (section: CampaignLevel | "products") => void }) {
  const [feeds, setFeeds] = useState<AdsRow[]>([]);
  const [feed, setFeed] = useState("");
  const [field, setField] = useState("title");
  const [value, setValue] = useState("");
  const [filter, setFilter] = useState<AdsRow[]>([]);
  const [rows, setRows] = useState<AdsRow[]>([]);
  const [counts, setCounts] = useState({ matched: 0, total: 0 });
  const [cursor, setCursor] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [after, setAfter] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let current = true;
    void readAdsPages((q) => read("GET", "feeds", q), { limit: 500 }).then((data) => {
      if (current) { setFeeds(data); setFeed((old) => old || String(data[0]?.feed_id || data[0]?.id || "")); }
    }).catch((reason: unknown) => { if (current) setError(reason instanceof Error ? reason.message : "Không tải được nguồn sản phẩm."); });
    return () => { current = false; };
  }, [read]);
  useEffect(() => {
    if (!feed) return;
    let current = true;
    setBusy(true); setError(""); setRows([]); setCursor("");
    void read("POST", "feeds/" + encodeURIComponent(feed) + "/products/query", undefined, {
      filters: filter, limit: 50, ...(after ? { after } : {}),
    }).then((raw) => {
      if (!current) return;
      const page = raw as AdsRow;
      setRows(Array.isArray(page.data) ? page.data : []);
      setCounts({ matched: Number(page.matched_count || 0), total: Number(page.total_count || 0) });
      setCursor(page.has_more && page.last_id ? String(page.last_id) : "");
    }).catch((reason: unknown) => { if (current) setError(reason instanceof Error ? reason.message : "Không tải được sản phẩm."); })
      .finally(() => { if (current) setBusy(false); });
    return () => { current = false; };
  }, [read, feed, filter, after, refresh]);
  const resetPage = () => { setAfter(""); setHistory([]); };
  return <section className={styles.panel}>
    <CampaignTabs level="products" navigate={navigate}/>
    <div className={styles.managerToolbar}>
      <label>Nguồn <select value={feed} onChange={(e) => { setFeed(e.target.value); resetPage(); }}>
        {!feeds.length && <option value="">Chưa có nguồn</option>}
        {feeds.map((r) => <option key={String(r.feed_id || r.id)} value={String(r.feed_id || r.id)}>{String(r.name || r.feed_id || r.id)}</option>)}
      </select></label>
      <form className={styles.managerOptions} onSubmit={(e) => {
        e.preventDefault(); resetPage();
        setFilter(value.trim() ? [{ field, operator: field === "title" ? "contains" : field === "price" ? "lte" : "in", values: [value.trim()] }] : []);
      }}>
        <select aria-label="Lọc theo" value={field} onChange={(e) => setField(e.target.value)}><option value="title">Tên sản phẩm</option><option value="brand">Thương hiệu</option><option value="item_id">Mã sản phẩm</option><option value="price">Giá tối đa</option></select>
        <input placeholder="Nhập giá trị lọc" value={value} onChange={(e) => setValue(e.target.value)}/>
        <button type="submit" disabled={!feed}>Lọc</button>
        <button type="button" onClick={() => { setValue(""); setFilter([]); resetPage(); }}>Xóa lọc</button>
      </form>
      <button type="button" onClick={() => setRefresh((n) => n + 1)} disabled={!feed || busy}>Làm mới</button>
    </div>
    <div className={styles.managerMeta}>Khớp bộ lọc {counts.matched.toLocaleString("vi-VN")} / {counts.total.toLocaleString("vi-VN")} sản phẩm · Nguồn OpenAI</div>
    {error && <div role="alert" className={styles.managerError}>{error}</div>}
    {busy ? <div className={styles.managerEmpty}>Đang tải sản phẩm…</div> : rows.length ? <div className={styles.tableWrap}><table>
      <thead><tr><th>Sản phẩm</th><th>Thương hiệu</th><th>Giá</th><th>Tồn bán</th><th>Chi tiết</th></tr></thead>
      <tbody>{rows.map((r, i) => <tr key={String(r.item_id || i)}>
        <td><strong>{String(r.title || r.name || "—")}</strong><small>{String(r.item_id || "—")}</small></td>
        <td>{String(r.brand || "—")}</td><td>{String(r.price || "—")}</td>
        <td>{({ in_stock: "Còn hàng", out_of_stock: "Hết hàng" } as Record<string, string>)[String(r.availability)] || String(r.availability || "—")}</td>
        <td><details><summary>Xem thông tin</summary><p>{String(r.body || "Chưa có mô tả")}</p>
          <p>Mã sản phẩm: {String(r.product_id || "—")}</p>
          {typeof r.target_url === "string" && /^https:\/\//i.test(r.target_url) && <a href={r.target_url} target="_blank" rel="noreferrer">Mở trang sản phẩm</a>}
        </details></td>
      </tr>)}</tbody></table></div> : !error && <div className={styles.managerEmpty}>{feed ? "Không có sản phẩm khớp bộ lọc." : "Chưa có nguồn sản phẩm."}</div>}
    <div className={styles.managerOptions}>
      <button type="button" disabled={!history.length || busy} onClick={() => { const previous = history.at(-1) || ""; setHistory(history.slice(0, -1)); setAfter(previous); }}>Trang trước</button>
      <span>Trang {history.length + 1}</span>
      <button type="button" disabled={!cursor || busy} onClick={() => { setHistory([...history, after]); setAfter(cursor); }}>Trang tiếp</button>
    </div>
  </section>;
}
