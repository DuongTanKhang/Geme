"use client";
import { useState } from "react";
import styles from "./catalog-audit-panel.module.css";

type Request = (path: string, method?: string, body?: unknown) => Promise<any>;
type Result = { local: number; remote: number; missing: number; extra: number; priceDifferences: number; availabilityDifferences: number; priceUnknown?: number; availabilityUnknown?: number; duplicateLocal?: number; duplicateRemote?: number; skipped?: number; matchedById?: number; matchedByLink?: number; sourceTypes?: Array<{ name: string; input: string }>; checkedAt: string; samples: Record<string, string[]> };

export default function CatalogAuditPanel({ request, path, platform }: { request: Request; path: string; platform: string }) {
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function check() {
    setBusy(true); setError("");
    try { setResult(await request(path)); }
    catch (e) { setResult(null); setError(e instanceof Error ? e.message : "Không đối chiếu được dữ liệu."); }
    finally { setBusy(false); }
  }
  return <section className={styles.panel}>
    <div className={styles.heading}><div><strong>Đối chiếu sản phẩm với {platform}</strong><p>Kiểm tra mã, giá và tồn kho. Thao tác này chỉ đọc dữ liệu.</p></div>
      <button type="button" disabled={busy} onClick={() => void check()}>{busy ? "Đang đối chiếu…" : "Đối chiếu"}</button></div>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {result && <><div className={styles.stats}>
      {[["GEME", result.local], [platform + " · Tổng sản phẩm", result.remote], ["Thiếu trên " + platform, result.missing], ["Có trên " + platform + " nhưng chưa khớp GEME", result.extra], ["Lệch giá", result.priceDifferences], ["Lệch tồn", result.availabilityDifferences]].map(([label, value]) => <div key={label}><small>{label}</small><b>{Number(value).toLocaleString("vi-VN")}</b></div>)}
    </div>
    {Boolean(result.priceUnknown || result.availabilityUnknown || result.duplicateLocal || result.duplicateRemote) && <p role="status">Có dữ liệu cần kiểm tra thêm: {result.priceUnknown || 0} mã chưa so được giá, {result.availabilityUnknown || 0} mã chưa so được tồn, {(result.duplicateLocal || 0) + (result.duplicateRemote || 0)} dòng trùng mã. Các mục này có thể ảnh hưởng kết quả.</p>}
    {Object.entries(result.samples).some(([, ids]) => ids.length > 0) && <details><summary>Xem mã cần kiểm tra</summary>
      {Object.entries(result.samples).filter(([, ids]) => ids.length).map(([key, ids]) => <p key={key}><b>{({ missing: "Chưa tìm thấy trên " + platform, extra: "Có trên " + platform + " nhưng chưa khớp GEME", price: "Lệch giá", availability: "Lệch tồn", priceUnknown: "Chưa so được giá", availabilityUnknown: "Chưa so được tồn" } as Record<string,string>)[key]}</b> · {ids.join(", ")}</p>)}
    </details>}
    {result.matchedByLink !== undefined && <p role="status">Khớp {result.matchedById || 0} mã theo SKU và {result.matchedByLink} sản phẩm theo đường dẫn GEME duy nhất. Đường dẫn trùng hoặc không xác minh được cần kiểm tra thủ công.</p>}
    {result.sourceTypes?.some(source => source.input === "AUTOFEED") && <p role="status">GMC đang dùng nguồn tự thu thập từ website. Google quyết định thời điểm thu thập. Để GEME gửi trực tiếp, cần thiết lập nguồn API riêng trong Merchant Center.</p>}
    <small>Kiểm tra lúc {new Date(result.checkedAt).toLocaleString("vi-VN")}. {result.matchedByLink === undefined ? "So khớp theo mã chính xác." : "So khớp theo SKU hoặc đường dẫn duy nhất."} {result.skipped ? `Có ${result.skipped} dòng bị bỏ qua khi xuất nguồn.` : ""}</small></>}
  </section>;
}
