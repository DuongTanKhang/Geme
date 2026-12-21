"use client";
import { useState } from "react";
import { googleValue, GOOGLE_VIETNAM_LOCATION } from "./google-ads-manager-utils";
import styles from "./google-ads-workspace.module.css";

type Location = { resource: string; name: string };
export default function GoogleCampaignLocation({ value, onChange, request, customerId }: {
  value: Location; onChange: (value: Location) => void; request: (path: string, method?: string, body?: unknown) => Promise<any>; customerId: string;
}) {
  const [term, setTerm] = useState("");
  const [results, setResults] = useState<Location[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function search() {
    const text = term.trim();
    if (text.length < 2 || !/^[\p{L}\p{N} ]+$/u.test(text)) { setError("Nhập ít nhất 2 chữ hoặc số."); return; }
    setBusy(true); setError(""); setResults([]);
    try {
      const response = await request("admin/marketing/google-ads/query", "POST", { customerId,
        query: `SELECT geo_target_constant.resource_name, geo_target_constant.canonical_name FROM geo_target_constant WHERE geo_target_constant.name LIKE '%${text}%' LIMIT 30` });
      const found = (Array.isArray(response.results) ? response.results : []).map((row: any) => ({
        resource: String(googleValue(row, "geo_target_constant.resource_name") || ""),
        name: String(googleValue(row, "geo_target_constant.canonical_name") || ""),
      })).filter((item: Location) => /^geoTargetConstants\/\d+$/.test(item.resource));
      setResults(found); if (!found.length) setError("Google chưa tìm thấy khu vực phù hợp.");
    } catch (e) { setError(e instanceof Error ? e.message : "Không tìm được khu vực."); }
    finally { setBusy(false); }
  }
  return <div className={styles.wideField}>
    <label>Khu vực hiển thị<select value={value.resource} onChange={e => {
      const next = [value, { resource: GOOGLE_VIETNAM_LOCATION, name: "Việt Nam" }, ...results].find(r => r.resource === e.target.value);
      if (next) onChange(next);
    }}>
      {[...new Map([ { resource: GOOGLE_VIETNAM_LOCATION, name: "Việt Nam" }, value, ...results ].map(r => [r.resource, r])).values()].map(r => <option key={r.resource} value={r.resource}>{r.name}</option>)}
    </select></label>
    <label>Tìm khu vực khác<input value={term} onChange={e => setTerm(e.target.value)} placeholder="Tên quốc gia hoặc khu vực"/></label>
    <button type="button" disabled={busy || !customerId} onClick={() => void search()}>{busy ? "Đang tìm…" : "Tìm khu vực"}</button>
    <small>Ưu tiên người đang ở hoặc thường xuyên ở khu vực đã chọn, theo tín hiệu vị trí của Google.</small>
    {error && <p role="alert">{error}</p>}
  </div>;
}
