"use client";
import { useState } from "react";
import styles from "./google-ads-manager.module.css";
type Request = (path: string, method?: string, body?: unknown) => Promise<any>;
export default function GoogleAudiencePlanning({ request, customerId, configured }: { request: Request; customerId: string; configured: boolean }) {
  const [text, setText] = useState("Jewelry");
  const [geo, setGeo] = useState("2704");
  const [attributes, setAttributes] = useState<any[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [metrics, setMetrics] = useState<any[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function read(methodId: string, body: unknown) {
    const result = await request("admin/marketing/google-ads/api-preview", "POST", { methodId, pathParams: { customerId }, body });
    if (result.kind !== "read") throw new Error(result.message || "Google chưa trả dữ liệu.");
    return result.result;
  }
  async function search() {
    if (!text.trim() || !/^\d{1,12}$/.test(geo)) { setError("Nhập chủ đề và mã quốc gia hợp lệ."); return; }
    setBusy(true); setError(""); setAttributes([]); setSelected([]); setMetrics(null);
    try {
      const result = await read("customers.searchAudienceInsightsAttributes", { queryText: text.trim(), dimensions: ["IN_MARKET_USER_INTEREST", "AFFINITY_USER_INTEREST"], locationCountryFilters: [{ geoTargetConstant: `geoTargetConstants/${geo}` }] });
      setAttributes(result.attributes || []);
    } catch (e) { setError(e instanceof Error ? e.message : "Không tải được đối tượng."); }
    finally { setBusy(false); }
  }
  async function estimate() {
    if (!selected.length || !/^\d{1,12}$/.test(geo)) return;
    setBusy(true); setError(""); setMetrics(null);
    try {
      const result = await read("customers.generateTargetingSuggestionMetrics", { audiences: selected.map(i => ({ countryLocations: [{ geoTargetConstant: `geoTargetConstants/${geo}` }], topicAudienceCombinations: [{ attributes: [attributes[i].attribute] }] })) });
      setMetrics(result.suggestions || []);
    } catch (e) { setError(e instanceof Error ? e.message : "Không ước tính được đối tượng."); }
    finally { setBusy(false); }
  }
  return <section className={styles.panel}><header><h2>Khám phá đối tượng</h2><p>Tìm nhóm sở thích và ý định mua, sau đó ước tính quy mô theo quốc gia. Quyền sử dụng do Google cấp.</p></header>
    <form onSubmit={e => { e.preventDefault(); void search(); }}><div className={styles.toolbar}>
      <label>Chủ đề<input required value={text} onChange={e => { setText(e.target.value); setAttributes([]); setSelected([]); setMetrics(null); }}/></label>
      <label>Mã quốc gia Google<input required value={geo} onChange={e => { setGeo(e.target.value); setAttributes([]); setSelected([]); setMetrics(null); }}/></label>
      <button disabled={busy || !configured || !customerId}>Tìm đối tượng</button></div></form>
    {error && <p role="alert">{error}</p>}
    {attributes.map((a, i) => <label key={i}><input type="checkbox" checked={selected.includes(i)} disabled={!a.attribute || (!selected.includes(i) && selected.length >= 10)} onChange={e => { setSelected(old => e.target.checked ? [...old, i] : old.filter(x => x !== i)); setMetrics(null); }}/> {a.displayName || a.displayInfo} · {a.dimension === "IN_MARKET_USER_INTEREST" ? "Ý định mua" : a.dimension === "AFFINITY_USER_INTEREST" ? "Sở thích" : a.dimension}</label>)}
    <button disabled={busy || !selected.length} onClick={() => void estimate()}>Ước tính quy mô</button>
    {metrics?.map((m, i) => <p key={i}>{attributes[selected[m.index ?? i]]?.displayName || "Đối tượng"} · Độ phủ {m.coverage == null ? "—" : new Intl.NumberFormat("vi-VN", { style: "percent", maximumFractionDigits: 2 }).format(m.coverage)}</p>)}
  </section>;
}
