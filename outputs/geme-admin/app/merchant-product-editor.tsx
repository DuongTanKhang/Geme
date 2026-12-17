"use client";
import { useState } from "react";
import styles from "./merchant-workspace.module.css";

type Row = Record<string, any>;
type Props = { product: Row; request: (path: string, method?: string, body?: unknown) => Promise<any>; enabled: boolean; onSaved: () => void };
const fields = { title: "Tên sản phẩm", description: "Mô tả", imageLink: "Link ảnh chính", link: "Link trang sản phẩm" } as const;
type Field = keyof typeof fields;
export default function MerchantProductEditor({ product, request, enabled, onSaved }: Props) {
  const attributes: Row = product.productAttributes || product.attributes || {};
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string,string>>({});
  const [pending, setPending] = useState<Row | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const preview = async () => {
    const changes: Row = {}, original: Row = {};
    for (const key of Object.keys(fields) as Field[]) if ((draft[key] || "") !== String(attributes[key] || "")) {
      changes[key] = draft[key]; original[key] = String(attributes[key] || "");
    }
    if (!Object.keys(changes).length) { setError("Chưa có thay đổi."); return; }
    const change = { operation: "product.update", productName: product.base64EncodedName || product.name, changes, original };
    setBusy(true); setError("");
    try { await request("admin/marketing/gmc/settings-preview", "POST", change); setPending(change); }
    catch (e) { setError(e instanceof Error ? e.message : "Không kiểm tra được sản phẩm."); }
    finally { setBusy(false); }
  };
  const save = async () => {
    if (!pending || !enabled) return;
    setBusy(true); setError("");
    try { await request("admin/marketing/gmc/settings-save", "POST", { ...pending, confirmed: true }); setSent(true); onSaved(); }
    catch (e) { setError(e instanceof Error ? e.message : "Không gửi được thay đổi."); }
    finally { setBusy(false); }
  };
  if (sent) return <p role="status">Đã gửi thay đổi lên Google.</p>;
  return <section className={styles.settingsForm}>
    <h3>Chỉnh nội dung gửi Google</h3>
    <p>Chỉ áp dụng cho nguồn API. Nội dung cần khớp website và có thể được đồng bộ lại từ nguồn GEME.</p>
    {!enabled && <p>Quyền ghi GMC đang bị khóa hoặc tài khoản chưa có quyền quản lý.</p>}
    {!editing ? <button disabled={!enabled} onClick={() => { setDraft(Object.fromEntries(Object.keys(fields).map(k => [k, String(attributes[k] || "")]))); setEditing(true); }}>Chỉnh nội dung</button> :
      pending ? <><h3>Xem lại thay đổi</h3>{Object.entries(pending.changes).map(([key,value]) => <p key={key}><b>{fields[key as Field]}</b> · {String(value)}</p>)}
        <div className={styles.runActions}><button onClick={() => setPending(null)}>Quay lại</button><button disabled={busy || !enabled} onClick={() => void save()}>Xác nhận và gửi</button></div></> :
      <form className={styles.settingsForm} onSubmit={e => { e.preventDefault(); void preview(); }}>
        {(Object.entries(fields) as Array<[Field,string]>).map(([key,label]) => <label key={key}>{label}
          {key === "description" ? <textarea maxLength={5000} value={draft[key] || ""} onChange={e => setDraft(old => ({ ...old, [key]: e.target.value }))}/> :
            <input required={key === "title"} type={key === "link" || key === "imageLink" ? "url" : "text"} maxLength={key === "title" ? 150 : 2048} value={draft[key] || ""} onChange={e => setDraft(old => ({ ...old, [key]: e.target.value }))}/>}</label>)}
        <div className={styles.runActions}><button type="button" onClick={() => setEditing(false)}>Hủy</button><button disabled={busy}>Kiểm tra trước khi gửi</button></div>
      </form>}
    {error && <p role="alert" className={styles.error}>{error}</p>}
  </section>;
}
