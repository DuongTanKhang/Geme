"use client";
import { useState } from "react";

export type CutRule = { id: string; code: string; name: string };
export type SizeMode = "" | "FREE" | "WIDTH_HEIGHT" | "DIAMETER";
export function sizeValue(mode: SizeMode, width: string, height: string, diameter: string) {
  if (mode === "FREE") return "FREE";
  const parse = (value: string) => {
    const s = value.trim().replace(",", ".");
    return /^\d{1,4}(?:\.\d{1,3})?$/.test(s) && Number(s) > 0 ? String(Number(s)) : "";
  };
  if (mode === "DIAMETER") return parse(diameter) ? "D" + parse(diameter) + "MM" : "";
  if (mode === "WIDTH_HEIGHT") return parse(width) && parse(height) ? parse(width) + "X" + parse(height) + "MM" : "";
  return "";
}
export function codedCutSuffix(code: string, size: string, mode: string | null, carat: string, quality: string) {
  const token = size.toUpperCase().replace(/([0-9])[.,]([0-9])/g, "$1P$2").replace(/[^A-Z0-9]/g, "");
  const ct = String(Number(carat)).replace(/([0-9])[.,]([0-9])/g, "$1P$2").replace(/[^A-Z0-9]/gi, "");
  const q = quality.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g,"d").toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,16);
  return "C" + code + (size === "FREE" ? "" : "S" + token) + (mode === "GEMSTONE_CARAT" ? "CT" + ct : mode === "GEMSTONE_CARAT_AND_QUALITY" ? "CT" + ct + "Q" + q : "");
}
export default function CutRulesDialog({ rules, revision, save, close }: {
  rules: CutRule[]; revision: string; save: (rules: CutRule[], revision: string) => Promise<void>; close: () => void;
}) {
  const [draft, setDraft] = useState<CutRule[]>(rules.map(r => ({ ...r })));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const update = (id: string, field: "code" | "name", value: string) => setDraft(rows => rows.map(r => r.id === id ? { ...r, [field]: field === "code" ? value.toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,8) : value } : r));
  async function submit() {
    setBusy(true); setError("");
    try { await save(draft, revision); close(); } catch (e) { setError(e instanceof Error ? e.message : "Không lưu được quy tắc."); }
    finally { setBusy(false); }
  }
  return <div className="inventory-modal-backdrop"><section className="inventory-modal receipt-rule-modal" role="dialog" aria-modal="true" aria-label="Quy tắc kiểu cắt đá quý">
    <header><h2>Quy tắc kiểu cắt đá quý</h2><button type="button" className="button button-quiet" onClick={close}>Đóng</button></header>
    <p>Mã dùng khi tạo SKU mới. Thay đổi hoặc xóa quy tắc không đổi SKU đã lưu.</p>
    {draft.map(r => <div key={r.id} className="receipt-new-product-pricing">
      <label>Mã<input maxLength={8} value={r.code} onChange={e => update(r.id,"code",e.target.value)}/></label>
      <label>Tên kiểu cắt<input maxLength={40} value={r.name} onChange={e => update(r.id,"name",e.target.value)}/></label>
      <button type="button" className="button button-quiet" onClick={() => setDraft(rows => rows.filter(x => x.id !== r.id))}>Xóa</button>
    </div>)}
    {error && <p role="alert">{error}</p>}
    <footer><button type="button" className="button button-quiet" onClick={() => setDraft(rows => [...rows, { id: crypto.randomUUID(), code: "", name: "" }])}>＋ Thêm kiểu cắt</button>
      <button type="button" className="button button-primary" disabled={busy} onClick={() => void submit()}>Lưu quy tắc</button></footer>
  </section></div>;
}
