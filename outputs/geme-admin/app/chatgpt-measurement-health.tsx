"use client";
import { useEffect, useState } from "react";
import styles from "./catalog-audit-panel.module.css";

type Request = (path: string, method?: string, body?: unknown) => Promise<any>;
type Health = { configured: boolean; consented: number; attributed: number; sent: number; stopped: number; pending: number; failures: Array<{reason:string;count:number}> };
export default function ChatgptMeasurementHealth({ request }: { request: Request }) {
  const [data, setData] = useState<Health | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    request("admin/marketing/chatgpt-ads/measurement/health").then(v => { if (active) setData(v); })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : "Chưa kiểm tra được đo lường."); });
    return () => { active = false; };
  }, [request]);
  return <section className={styles.panel}><strong>Kiểm tra luồng đo lường · 30 ngày</strong>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {!data && !error && <p>Đang kiểm tra…</p>}
    {data && <><p>{data.configured ? "Đã cấu hình tự gửi đơn thanh toán." : "Chưa bật hoặc thiếu cấu hình tự gửi."}</p>
      <div className={styles.stats}>{[["Phiên đồng ý",data.consented],["Phiên có mã nhấp",data.attributed],["Đã gửi",data.sent],["Đang chờ",data.pending],["Đã dừng",data.stopped]].map(([label,count]) => <div key={label}><small>{label}</small><b>{count}</b></div>)}</div>
      {data.failures.length > 0 && <details><summary>Nguyên nhân đã dừng</summary>{data.failures.map(f => <p key={f.reason}>{f.reason} · {f.count}</p>)}</details>}
      <small>Không gửi đơn thử giả. Số đang chờ là toàn bộ hàng đợi hiện tại.</small></>}
  </section>;
}
