"use client";

import { useCallback, useEffect, useState } from "react";
import styles from "./chatgpt-ads-workspace.module.css";
import { dailyLimitBody } from "./chatgpt-spend-limits-utils";

type Row = Record<string, any>;
type Call = (mode: "read" | "manage", method: string, path: string, body?: unknown) => Promise<any>;
const object = (value: unknown): Row => value && typeof value === "object" && !Array.isArray(value) ? value as Row : {};

export default function ChatgptSpendLimits({ call, writable, currency }: { call: Call; writable: boolean; currency: string }) {
  const [config, setConfig] = useState<Row>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<Row | null>(null);
  const [amount, setAmount] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const reload = useCallback(async () => {
    setLoading(true); setError("");
    try { setConfig(object(await call("read", "GET", "ad_account/spend_limit_windows"))); }
    catch (reason) { setConfig({}); setError(reason instanceof Error ? reason.message : "Không đọc được giới hạn chi tiêu."); }
    finally { setLoading(false); }
  }, [call]);
  useEffect(() => { void reload(); }, [reload]);
  const limits: Row[] = Array.isArray(config.daily_limits) ? config.daily_limits.map(object) : config.daily_limit ? [object(config.daily_limit)] : [];
  const money = (micros: unknown) => {
    if (micros == null || !Number.isFinite(Number(micros))) return "Chưa có dữ liệu";
    try { return new Intl.NumberFormat("vi-VN", { style: "currency", currency }).format(Number(micros) / 1_000_000); }
    catch { return String(Number(micros) / 1_000_000) + " " + currency; }
  };
  const open = (row: Row) => {
    setEditing(row); setAmount(row.window_id ? String(Number(row.amount_micros) / 1_000_000) : "");
    setStart(String(row.start_date || config.earliest_daily_start_date || "")); setEnd(String(row.end_date || "")); setError(""); setNotice("");
  };
  const mutate = async (remove?: Row) => {
    setError(""); setNotice("");
    try {
      const revision = Number(config.revision ?? 0);
      const body = remove ? { expected_revision: revision, ...(remove.window_id ? { window_id: remove.window_id } : {}) }
        : dailyLimitBody({ amount, start, end, windowId: editing?.window_id, revision });
      if (!window.confirm(remove ? "Gỡ giới hạn chi tiêu ngày này?" : "Xác nhận lưu giới hạn chi tiêu ngày cho tài khoản?")) return;
      setLoading(true);
      await call("manage", "POST", "ad_account/daily_spend_limit" + (remove ? "/delete" : ""), body);
      setEditing(null); setNotice(remove ? "Đã gửi yêu cầu gỡ giới hạn." : "Đã gửi yêu cầu lưu giới hạn.");
      await reload();
    } catch (reason) {
      setError((reason instanceof Error ? reason.message : "Không lưu được giới hạn.") + " Hãy làm mới để kiểm tra trạng thái trước khi thử lại.");
    } finally { setLoading(false); }
  };
  return <section className={styles.panel}>
    <header className={styles.panelHeader}><div><h3>Giới hạn chi tiêu mỗi ngày</h3><p>Áp dụng chung cho tài khoản. Ngân sách từng chiến dịch vẫn được tính riêng.</p></div>
      <div className={styles.panelActions}><button type="button" onClick={() => void reload()} disabled={loading}>Làm mới</button>
      <button type="button" onClick={() => open({})} disabled={!writable || loading || config.can_create_daily_limit !== true}>Thêm giới hạn</button></div></header>
    {error && <p role="alert" className={styles.errorBox}>{error}</p>}{notice && <p role="status" className={styles.successBox}>{notice}</p>}
    {loading && <p>Đang tải giới hạn…</p>}
    {!loading && !limits.length && <p>Chưa có giới hạn ngày được trả về.</p>}
    {limits.map((row, index) => <div key={String(row.window_id || index)} className={styles.fieldHelp}>
      <strong>{money(row.amount_micros)} / ngày</strong> · {row.start_date || "—"} → {row.end_date || "Không có ngày kết thúc"}
      <p>Đã chi: {money(row.spent_micros)} · Còn lại: {money(row.remaining_micros)} · {row.timezone || ""}</p>
      <div className={styles.panelActions}>{row.window_id && <><button type="button" disabled={!writable || loading || row.can_edit === false || config.can_manage_spend_limits === false} onClick={() => open(row)}>Sửa số tiền</button>
      <button type="button" disabled={!writable || loading || row.can_delete === false || config.can_manage_spend_limits === false} onClick={() => void mutate(row)}>Gỡ giới hạn</button></>}</div>
    </div>)}
    {editing && <form className={styles.formGrid} onSubmit={event => { event.preventDefault(); void mutate(); }}>
      <label className={styles.formField}><span>Số tiền mỗi ngày ({currency})</span><input type="number" min="0" step="any" required value={amount} onChange={e => setAmount(e.target.value)}/></label>
      <label className={styles.formField}><span>Ngày bắt đầu</span><input type="date" required={!editing.window_id} disabled={!!editing.window_id} value={start} onChange={e => setStart(e.target.value)}/></label>
      <label className={styles.formField}><span>Ngày kết thúc (không tính)</span><input type="date" value={end} onChange={e => setEnd(e.target.value)}/></label>
      <div className={styles.panelActions}><button type="submit" disabled={loading}>Lưu giới hạn</button><button type="button" onClick={() => setEditing(null)}>Hủy</button></div>
    </form>}
    <p className={styles.fieldHelp}>Chỉ áp dụng cho tài khoản có phương thức thanh toán đủ điều kiện. Thay đổi có thể ảnh hưởng phân phối quảng cáo.</p>
  </section>;
}
