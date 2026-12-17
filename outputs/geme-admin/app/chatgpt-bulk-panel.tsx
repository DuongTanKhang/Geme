"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { bulkCreateOperations, bulkExample, parseBulkCsv } from "./chatgpt-bulk-import";
import { type AdsRow } from "./chatgpt-campaign-utils";
import styles from "./chatgpt-ads-workspace.module.css";

type Read = (method: string, path: string, query?: AdsRow, body?: unknown) => Promise<unknown>;
const terminal = new Set(["completed", "partially_failed", "failed"]);
export default function ChatgptBulkPanel({ read, manage, writable }: {
  read: Read; manage: (path: string, body: AdsRow, key: string) => Promise<unknown>; writable: boolean;
}) {
  const [rows, setRows] = useState<Array<Record<string, string>>>([]);
  const [fileName, setFileName] = useState("");
  const [job, setJob] = useState<AdsRow | null>(null);
  const [details, setDetails] = useState<AdsRow[]>([]);
  const [phase, setPhase] = useState<"validate" | "submit">("validate");
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const prefix = useRef("");
  const submitted = useRef(false);
  useEffect(() => {
    if (!job?.id || terminal.has(String(job.status))) return;
    let current = true;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const next = await read("GET", "bulk_mutation_jobs/" + encodeURIComponent(job.id)) as AdsRow;
          if (!current) return;
          setJob(next);
        } catch (reason) { if (current) setError(reason instanceof Error ? reason.message : "Không kiểm tra được kết quả."); }
      })();
    }, 4000);
    return () => { current = false; clearTimeout(timer); };
  }, [job, read, refresh]);
  useEffect(() => {
    if (!job?.id || !terminal.has(String(job.status))) return;
    let current = true;
    void (async () => {
      let after = ""; const all: AdsRow[] = []; const seen = new Set<string>();
      do {
        const page = await read("GET", "bulk_mutation_jobs/" + encodeURIComponent(job.id) + "/operations", { limit: 100, ...(after ? { after } : {}) }) as AdsRow;
        const data: AdsRow[] = Array.isArray(page.data) ? page.data : Array.isArray(page.operations) ? page.operations : [];
        all.push(...data);
        if (page.has_more !== true) break;
        after = String(data.at(-1)?.operation_id || "");
        if (!after || seen.has(after)) throw new Error("Không tải được đầy đủ kết quả từng mục.");
        seen.add(after);
      } while (seen.size < 1000);
      if (current) setDetails(all);
    })().catch((reason: unknown) => { if (current) setError(reason instanceof Error ? reason.message : "Không tải được kết quả từng mục."); });
    return () => { current = false; };
  }, [job, read, refresh]);
  const load = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; if (!file) return;
    setError(""); setRows([]); setFileName(""); setJob(null); setDetails([]); setConfirmed(false); setPhase("validate"); submitted.current = false;
    try {
      if (file.size > 2_000_000) throw new Error("Tệp CSV tối đa 2 MB.");
      const data = parseBulkCsv(await file.text());
      const key = crypto.randomUUID();
      bulkCreateOperations(data, key);
      prefix.current = "geme-" + key; setRows(data); setFileName(file.name);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Không đọc được tệp."); }
    event.target.value = "";
  };
  const send = async (kind: "validate" | "submit") => {
    if (!rows.length || !writable || (kind === "submit" && (!confirmed || submitted.current))) return;
    setBusy(true); setError("");
    try {
      const operations = bulkCreateOperations(rows, prefix.current);
      const result = await manage("bulk_mutation_jobs", { operations, validate_only: kind === "validate", partial_failure: false }, prefix.current + "-" + kind) as AdsRow;
      if (!result.id) throw new Error("OpenAI chưa trả mã đợt. Thử lại với cùng tệp để tránh tạo trùng.");
      if (kind === "submit") submitted.current = true;
      setPhase(kind); setDetails([]); setJob(result);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Không gửi được đợt cập nhật."); }
    finally { setBusy(false); }
  };
  const template = () => {
    const url = URL.createObjectURL(new Blob(["\ufeff" + bulkExample], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = "geme-chatgpt-ads-mau.csv"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return <section className={styles.panel}>
    <header className={styles.panelHeader}><div><h2>Tạo nhiều chiến dịch từ tệp</h2><p>Tải mẫu CSV, điền mỗi dòng một chiến dịch, nhóm và quảng cáo. Các mục mới luôn được tạo ở trạng thái tạm dừng.</p></div></header>
    <div className={styles.bulkUpload}>
      <button type="button" onClick={template}>Tải mẫu CSV</button>
      <label className={styles.filePicker}>
        <span>Chọn tệp CSV</span>
        <input type="file" accept=".csv,text/csv" disabled={!writable || busy || Boolean(job && !terminal.has(String(job.status)))} onChange={(e) => void load(e)}/>
      </label>
      <span className={styles.fileName} title={fileName || undefined}>{fileName || "Chưa chọn tệp"}</span>
      <small>Nhập quốc gia cách nhau bằng dấu chấm phẩy, ngân sách theo tiền tệ tài khoản. Thay đường dẫn ảnh mẫu bằng ảnh HTTPS công khai.</small>
    </div>
    {rows.length > 0 && <><div className={styles.tableWrap}><table><thead><tr><th>Chiến dịch</th><th>Nhóm</th><th>Quảng cáo</th><th>Ngân sách</th></tr></thead><tbody>{rows.slice(0, 100).map((r, i) => <tr key={i}><td>{r.campaign}</td><td>{r.group}</td><td>{r.ad_title}</td><td>{r.budget} · {r.budget_type}</td></tr>)}</tbody></table></div>
      {rows.length > 100 && <small>Hiển thị 100 / {rows.length} dòng.</small>}
      <div className={styles.managerOptions}><button type="button" onClick={() => void send("validate")} disabled={!writable || busy || submitted.current || Boolean(job && !terminal.has(String(job.status)))}>Kiểm tra với OpenAI</button>
        {phase === "validate" && job?.status === "completed" && details.length > 0 && details.every((d) => d.status === "validated") && <><label><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)}/> Xác nhận tạo {rows.length} chiến dịch tạm dừng</label><button type="button" className={styles.managerPrimary} onClick={() => void send("submit")} disabled={!confirmed || busy || !writable}>Tạo các mục</button></>}
      </div>
    </>}
    {job && <div className={styles.managerOptions}><strong>{phase === "validate" ? "Đợt kiểm tra" : "Đợt tạo"} · {String(job.status)}</strong><small>{String(job.id)}</small>
      <button type="button" onClick={() => setRefresh((v) => v + 1)}>Kiểm tra lại kết quả</button></div>}
    {details.length > 0 && <div className={styles.tableWrap}><table><thead><tr><th>Mục</th><th>Kết quả</th><th>Chi tiết</th></tr></thead><tbody>{details.map((d, i) => <tr key={String(d.operation_id || i)}><td>{String(d.operation_id || i)}</td><td>{String(d.status || "—")}</td><td>{String(d.error_message || d.error?.message || d.error_code || "—")}</td></tr>)}</tbody></table></div>}
    {error && <div role="alert" className={styles.managerError}>{error}</div>}
    <p className={styles.panelNote}>Chức năng hàng loạt phụ thuộc quyền được OpenAI cấp cho tài khoản. Kiểm tra hợp lệ chưa xác nhận ảnh hoặc điều kiện phân phối.</p>
  </section>;
}
