"use client";

import { useEffect, useState } from "react";
import { type AdsRow } from "./chatgpt-campaign-utils";
import styles from "./chatgpt-ads-workspace.module.css";

type Read = (method: string, path: string, query?: AdsRow, body?: unknown) => Promise<unknown>;
export function previewSource(html: string) {
  if (typeof DOMParser === "undefined") return "";
  const doc = new DOMParser().parseFromString(html, "text/html");
  const src = doc.querySelector("iframe")?.getAttribute("src") || "";
  try {
    const url = new URL(src);
    return url.protocol === "https:" && url.hostname === "ads.openai.com" && url.pathname.startsWith("/previews/") ? url.toString() : "";
  } catch { return ""; }
}
export default function ChatgptAdPreview({ id, name, read, close }: { id: string; name: string; read: Read; close: () => void }) {
  const [src, setSrc] = useState("");
  const [error, setError] = useState("");
  const [evidence, setEvidence] = useState<AdsRow | null>(null);
  const [evidenceError, setEvidenceError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let current = true; setLoading(true); setSrc(""); setError(""); setEvidence(null); setEvidenceError("");
    const path = "ads/" + encodeURIComponent(id);
    void read("POST", path + "/preview").then((result) => {
      if (!current) return;
      const data = (result as AdsRow)?.data;
      const url = previewSource(String(data?.[0]?.body || ""));
      if (!url) throw new Error("OpenAI chưa trả đường dẫn xem trước hợp lệ.");
      setSrc(url);
    }).catch((reason: unknown) => { if (current) setError(reason instanceof Error ? reason.message : "Không tạo được bản xem trước."); })
      .finally(() => { if (current) setLoading(false); });
    void read("GET", path + "/landing_page_crawl").then((result) => { if (current) setEvidence(result as AdsRow); })
      .catch((reason: unknown) => { if (current) setEvidenceError(reason instanceof Error ? reason.message : "Chưa có kết quả kiểm tra trang đích."); });
    return () => { current = false; };
  }, [id, read, refresh]);
  return <div className={styles.modalBackdrop} onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
    <section className={styles.modal} role="dialog" aria-modal="true" aria-label="Xem trước quảng cáo">
      <header><div><span className={styles.eyebrow}>CHATGPT ADS</span><h2>Xem trước · {name}</h2></div><button type="button" onClick={close} aria-label="Đóng">×</button></header>
      <div className={styles.wizardBody}>
        <p>Bản xem trước do OpenAI cung cấp, có hiệu lực tối đa 24 giờ. Việc xem trước không xác nhận quảng cáo đủ điều kiện phân phối.</p>
        {loading && <p>Đang tải bản xem trước…</p>}
        {error && <div role="alert" className={styles.managerError}>{error}</div>}
        {src && <iframe title="Bản xem trước quảng cáo" src={src} width="390" height="360" style={{ maxWidth: "100%", border: 0 }} sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer"/>}
        <details><summary>Kiểm tra trang đích</summary>
          {evidence ? <><p>Trạng thái: {String(evidence.status || "—")}</p><p>Địa chỉ: {String(evidence.final_url || evidence.source_url || "—")}</p>
            {evidence.failure_code && <p>Mã lỗi: {String(evidence.failure_code)}</p>}
            {typeof evidence.screenshot_url === "string" && /^https:\/\//i.test(evidence.screenshot_url) && <a href={evidence.screenshot_url} target="_blank" rel="noreferrer">Mở ảnh kiểm tra</a>}</>
            : <p>{evidenceError || "Đang kiểm tra…"}</p>}
        </details>
        <button type="button" onClick={() => setRefresh((n) => n + 1)}>Làm mới bản xem trước</button>
      </div>
    </section>
  </div>;
}
