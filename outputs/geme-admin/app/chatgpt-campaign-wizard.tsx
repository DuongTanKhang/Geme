"use client";

import { useEffect, useState, type ChangeEvent } from "react";
import { adminPath } from "../lib/api";
import { readAdsPages, type AdsRow } from "./chatgpt-campaign-utils";
import { adPayload, campaignPayload, newAd, newCampaign, newGroup, groupPayload, validateDraft, type AdDraft, type CampaignDraft, type DraftProgress, type GroupDraft } from "./chatgpt-campaign-draft";
import styles from "./chatgpt-ads-workspace.module.css";

type Props = {
  accountId: string; timezone: string; currency: string;
  read: (method: string, path: string, query?: AdsRow, body?: unknown) => Promise<unknown>;
  manage: (path: string, body: AdsRow, key: string) => Promise<unknown>;
  onClose: () => void; onComplete: () => void;
};
const presets = [
  { name: "Trang sức bạc đính đá GEME", hints: "Trang sức bạc đính đá tự nhiên\nNhẫn bạc và bông tai đá quý" },
  { name: "Bộ sưu tập đá quý GEME", hints: "Đá quý tự nhiên\nTìm hiểu các loại đá và cách bảo quản" },
  { name: "Trang sức quà tặng GEME", hints: "Quà tặng trang sức bạc\nChọn trang sức cho dịp đặc biệt" },
];
const nameOf = (row: AdsRow) => String(row.name || row.title || row.id || "");
const idOf = (row: AdsRow) => String(row.id || row.feed_id || row.event_setting_id || "");

export default function ChatgptCampaignWizard({ accountId, timezone, currency, read, manage, onClose, onComplete }: Props) {
  const storageKey = "geme-chatgpt-campaign-draft:" + accountId;
  const [draft, setDraft] = useState<CampaignDraft>(() => newCampaign());
  const [progress, setProgress] = useState<DraftProgress>({});
  const [locked, setLocked] = useState(false);
  const [ready, setReady] = useState(false);
  const [saved, setSaved] = useState(false);
  const [step, setStep] = useState(0);
  const [groupIndex, setGroupIndex] = useState(0);
  const [adIndex, setAdIndex] = useState(0);
  const [options, setOptions] = useState<{ feeds: AdsRow[]; audiences: AdsRow[]; bidAudiences: AdsRow[]; events: AdsRow[] }>({ feeds: [], audiences: [], bidAudiences: [], events: [] });
  const [optionError, setOptionError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [geoQuery, setGeoQuery] = useState("");
  const [geoResults, setGeoResults] = useState<AdsRow[]>([]);
  const [geoBusy, setGeoBusy] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [preview, setPreview] = useState("");
  const [uploading, setUploading] = useState(false);
  const [showPresets, setShowPresets] = useState(false);
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(storageKey);
      if (raw) {
        const stored = JSON.parse(raw);
        if (stored?.draft?.key && Array.isArray(stored.draft.groups) && stored.draft.groups.length) {
          setDraft(stored.draft); setProgress(stored.progress || {}); setLocked(stored.locked === true); setSaved(true);
          if (stored.locked) setStep(3);
        }
      }
    } catch { /* Ignore invalid or unavailable browser storage. */ }
    setReady(true);
  }, [storageKey]);
  useEffect(() => {
    let current = true;
    const load = async () => {
      const result = await Promise.allSettled([
        ["feeds", {}], ["custom_audiences", { intended_use: "inclusion" }],
        ["custom_audiences", { intended_use: "exclusion" }], ["custom_audiences", { intended_use: "bid_multiplier" }],
        ["conversions/event_settings", {}],
      ].map(([path, filters]) => readAdsPages((query) => read("GET", String(path), query), { limit: 500, ...filters as AdsRow })));
      if (!current) return;
      const get = (index: number): AdsRow[] => result[index].status === "fulfilled" ? result[index].value : [];
      const included = get(1); const excluded = get(2);
      const audiences = [...new Map([...included, ...excluded].map((r) => [idOf(r), r])).values()].map((r) => ({
        ...r, canInclude: included.some((i) => idOf(i) === idOf(r)), canExclude: excluded.some((i) => idOf(i) === idOf(r)),
      }));
      setOptions({ feeds: get(0), audiences, bidAudiences: get(3), events: get(4) });
      if (result.some((r) => r.status === "rejected")) setOptionError("Một số nguồn lựa chọn chưa tải được. Kiểm tra quyền kết nối hoặc mở lại trình hướng dẫn.");
    };
    void load();
    return () => { current = false; };
  }, [read]);
  useEffect(() => {
    if (!files[0]) { setPreview(""); return; }
    const url = URL.createObjectURL(files[0]); setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [files]);
  const persist = (nextDraft: CampaignDraft, nextProgress: DraftProgress, nextLocked: boolean) => {
    try { sessionStorage.setItem(storageKey, JSON.stringify({ draft: nextDraft, progress: nextProgress, locked: nextLocked })); setSaved(true); return true; }
    catch { setError("Trình duyệt không lưu được bản nháp. Hãy giữ trang này mở."); return false; }
  };
  const change = (patch: Partial<CampaignDraft>) => { if (!locked) { setDraft((old) => ({ ...old, ...patch })); setSaved(false); setConfirmed(false); } };
  const group = draft.groups[groupIndex] || draft.groups[0];
  const ad = group?.ads[adIndex] || group?.ads[0];
  const changeGroup = (patch: Partial<GroupDraft>) => change({ groups: draft.groups.map((g) => g.key === group.key ? { ...g, ...patch } : g) });
  const changeAd = (patch: Partial<AdDraft>) => changeGroup({ ads: group.ads.map((a) => a.key === ad.key ? { ...a, ...patch } : a) });
  const go = (next: number) => { setError(""); setConfirmed(false); setStep(next); setFiles([]); };
  const searchGeo = async () => {
    if (geoQuery.trim().length < 2) return;
    setGeoBusy(true); setError("");
    try {
      const result = await read("GET", "geo_lookup/search", { q: geoQuery.trim(), limit: 10 }) as AdsRow;
      setGeoResults(Array.isArray(result.data) ? result.data : Array.isArray(result.results) ? result.results : []);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Không tìm được vị trí."); }
    finally { setGeoBusy(false); }
  };
  const upload = async () => {
    if (!files.length || !ad) return;
    setUploading(true); setError("");
    const uploaded = [...ad.files];
    try {
      for (const file of files) {
        const form = new FormData(); form.set("file", file);
        const response = await fetch(adminPath("/api/admin/marketing/chatgpt-ads/creative-upload"), { method: "POST", body: form, cache: "no-store" });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !(result.id || result.file_id)) throw new Error(typeof result.message === "string" ? result.message : "Không tải được ảnh lên OpenAI.");
        uploaded.push({ id: String(result.id || result.file_id), name: file.name });
        changeAd({ files: [...uploaded] });
      }
      setFiles([]);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Tải ảnh thất bại."); setFiles([]); }
    finally { setUploading(false); }
  };
  const next = () => {
    if (step === 2) {
      const problem = validateDraft(draft);
      if (problem) { setError(problem); return; }
    }
    go(step + 1);
  };
  const publishPaused = async () => {
    const problem = validateDraft(draft);
    if (problem || !confirmed) { setError(problem || "Xác nhận trước khi tạo."); return; }
    const done: DraftProgress = { ...progress };
    if (!persist(draft, done, true)) return;
    setBusy(true); setError(""); setLocked(true);
    const run = async (key: string, path: string, body: AdsRow) => {
      if (done[key]) return done[key];
      const result = await manage(path, body, "geme-" + key) as AdsRow;
      const id = String(result?.id || "");
      if (!id) throw new Error("OpenAI chưa trả mã mục vừa tạo. Thử lại với cùng bản nháp để tránh tạo trùng.");
      done[key] = id; setProgress({ ...done }); persist(draft, done, true);
      return id;
    };
    try {
      const campaignId = await run(draft.key, "campaigns", campaignPayload(draft, timezone));
      for (const g of draft.groups) {
        const groupId = await run(g.key, "ad_groups", groupPayload(g, draft, campaignId));
        for (const a of g.ads) await run(a.key, "ads", adPayload(a, draft, groupId));
      }
      sessionStorage.removeItem(storageKey); onComplete();
    } catch (reason) { setError((reason instanceof Error ? reason.message : "Chưa hoàn tất.") + " Các mục đã tạo được giữ tạm dừng. Có thể thử tiếp bằng bản nháp này."); }
    finally { setBusy(false); }
  };
  const input = (label: string, value: string, update: (value: string) => void, type = "text", placeholder = "") =>
    <label className={styles.formField}><span>{label}</span><input type={type} value={value} placeholder={placeholder} onChange={(e) => update(e.target.value)} disabled={locked}/></label>;
  const select = (label: string, value: string, choices: Array<[string, string]>, update: (value: string) => void) =>
    <label className={styles.formField}><span>{label}</span><select value={value} onChange={(e) => update(e.target.value)} disabled={locked}>{choices.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>;
  const toggle = (key: "platforms" | "audiences" | "excludedAudiences", value: string, checked: boolean) => change({ [key]: checked ? [...draft[key], value] : draft[key].filter((v) => v !== value) });
  const locationList = (key: "locations" | "excludedLocations") => <div className={styles.managerOptions}>
    {draft[key].map((p) => <button type="button" key={String(p.id)} disabled={locked} onClick={() => change({ [key]: draft[key].filter((x) => x.id !== p.id) })}>{nameOf(p)} ×</button>)}
    {geoResults.map((p) => <button type="button" key={String(p.id)} disabled={locked} onClick={() => { if (!draft[key].some((x) => x.id === p.id)) change({ [key]: [...draft[key], p] }); }}>{nameOf(p)} +</button>)}
  </div>;
  if (!ready) return null;
  return <div className={styles.modalBackdrop}><section className={styles.modal + " " + styles.wizardModal} role="dialog" aria-modal="true" aria-label="Tạo chiến dịch">
    <header><div><span className={styles.eyebrow}>GEME · CHATGPT ADS</span><h2>Tạo chiến dịch</h2></div><button type="button" onClick={onClose} disabled={busy || uploading} aria-label="Đóng">×</button></header>
    <div className={styles.wizardBody}>
      <nav className={styles.managerTabs}>{["Chiến dịch", "Nhóm quảng cáo", "Quảng cáo", "Xem lại"].map((name, i) => <button type="button" key={name} className={step === i ? styles.managerTabActive : ""} onClick={() => go(i)} disabled={busy || (locked && i !== 3)}>{i + 1}. {name}</button>)}</nav>
      {saved && <div className={styles.managerOptions}>Đã khôi phục hoặc lưu bản nháp trên trình duyệt này. {!locked && <button type="button" onClick={() => { setDraft(newCampaign()); setProgress({}); sessionStorage.removeItem(storageKey); setSaved(false); go(0); }}>Bắt đầu bản mới</button>}</div>}
      {optionError && <div className={styles.managerError}>{optionError}</div>}
      {locked && <div className={styles.managerOptions}>Đang hoàn tất bản đã gửi. Các mục đã tạo được giữ tạm dừng. Giữ nguyên nội dung khi thử lại.</div>}
      {step === 0 && <div className={styles.wizardFields}>
        <button type="button" onClick={() => setShowPresets(!showPresets)} disabled={locked}>Gợi ý theo ngành hàng GEME</button>
        {showPresets && <div className={styles.managerOptions}>{presets.map((p) => <button type="button" key={p.name} onClick={() => { change({ name: p.name, groups: draft.groups.map((g) => ({ ...g, hints: p.hints })) }); setShowPresets(false); }}>{p.name}</button>)}</div>}
        {input("Tên chiến dịch", draft.name, (name) => change({ name }), "text", "Ví dụ: Trang sức bạc đính đá")}
        {select("Loại chiến dịch", draft.mode, [["standard", "Tiêu chuẩn"], ["product_feed", "Nguồn sản phẩm"]], (mode) => change({ mode: mode as CampaignDraft["mode"] }))}
        {draft.mode === "product_feed" && select("Nguồn sản phẩm", draft.feed, [["", "Chọn nguồn"], ...options.feeds.map((r): [string, string] => [idOf(r), nameOf(r)])], (feed) => change({ feed }))}
        {select("Mục tiêu", draft.objective, [["clicks", "Lượt nhấp"], ["reach", "Lượt hiển thị"], ["conversions", "Chuyển đổi"]], (objective) => change({
          objective: objective as CampaignDraft["objective"], billing: "click",
          ...(objective === "reach" ? { groups: draft.groups.map((g) => ({ ...g, strategy: "fixed_bid" })) } : {}),
        }))}
        {draft.objective === "conversions" && select("Cách tính phí", draft.billing || "click", [["click", "Theo lượt nhấp"], ["impression", "Theo lượt hiển thị · tùy quyền tài khoản"]], (billing) => change({
          billing: billing as CampaignDraft["billing"],
          ...(billing === "impression" ? { groups: draft.groups.map((g) => ({ ...g, strategy: "fixed_bid" })) } : {}),
        }))}
        {draft.objective === "conversions" && select("Sự kiện chuyển đổi", draft.conversion, [["", "Chọn sự kiện"], ...options.events.filter((r) => !r.archived && !r.custom_event_name && r.event_type !== "custom" && Array.isArray(r.source_ids) && r.source_ids.length > 0).map((r): [string, string] => [idOf(r), nameOf(r)])], (conversion) => change({ conversion }))}
        <div className={styles.formGrid}>
          {select("Loại ngân sách", draft.period, [["daily", "Mỗi ngày"], ["lifetime", "Toàn chiến dịch"]], (period) => change({ period: period as CampaignDraft["period"] }))}
          {input("Ngân sách (" + currency + ")", draft.budget, (budget) => change({ budget }), "number")}
          {input("Ngày bắt đầu", draft.since, (since) => change({ since }), "date")}
          {input("Ngày kết thúc", draft.until, (until) => change({ until }), "date")}
        </div>
        {input("Mã quốc gia, phân cách bằng dấu phẩy", draft.countries, (countries) => change({ countries: countries.toUpperCase() }), "text", "VN")}
        {draft.mode === "standard" && <div className={styles.managerOptions}>
          {input("Tìm khu vực cụ thể", geoQuery, setGeoQuery)}
          <button type="button" onClick={() => void searchGeo()} disabled={geoBusy || locked}>Tìm vị trí</button>
          <strong>Chọn vị trí bao gồm</strong>{locationList("locations")}<strong>Chọn vị trí loại trừ</strong>{locationList("excludedLocations")}
        </div>}
        <fieldset><legend>Nền tảng hiển thị</legend>{([["web", "Web"], ["ios_app", "Ứng dụng iOS"], ["android_app", "Ứng dụng Android"], ["desktop_web", "Web máy tính"], ["ios_web", "Web iOS"], ["android_web", "Web Android"]] as const).map(([v, n]) => <label key={v}><input type="checkbox" checked={draft.platforms.includes(v)} onChange={(e) => toggle("platforms", v, e.target.checked)} disabled={locked}/> {n} </label>)}</fieldset>
        <fieldset><legend>Đối tượng tùy chỉnh</legend>{options.audiences.length ? options.audiences.map((r) => <div key={idOf(r)}><strong>{nameOf(r)}</strong> {(["audiences", "excludedAudiences"] as const).map((k) => <label key={k}><input type="checkbox" checked={draft[k].includes(idOf(r))} disabled={locked || (k === "audiences" ? !r.canInclude : !r.canExclude) || (k === "audiences" ? draft.excludedAudiences : draft.audiences).includes(idOf(r))} onChange={(e) => toggle(k, idOf(r), e.target.checked)}/> {k === "audiences" ? "Bao gồm" : "Loại trừ"} </label>)}</div>) : <span>Chưa có nhóm đối tượng khả dụng.</span>}</fieldset>
        {input("Tham số theo dõi", draft.tracking, (tracking) => change({ tracking }))}
        <label><input type="checkbox" checked={draft.dynamic} disabled={locked} onChange={(e) => change({ dynamic: e.target.checked })}/> Cho phép cải tiến mẫu quảng cáo tự động</label>
      </div>}
      {step === 1 && group && <div className={styles.wizardFields}>
        <div className={styles.managerOptions}>{draft.groups.map((g, i) => <button type="button" key={g.key} onClick={() => { setGroupIndex(i); setAdIndex(0); }}>{g.name || "Nhóm " + (i + 1)}</button>)}
          <button type="button" disabled={locked} onClick={() => { const next = newGroup(); if (draft.objective === "reach" || draft.billing === "impression") next.strategy = "fixed_bid"; change({ groups: [...draft.groups, next] }); setGroupIndex(draft.groups.length); setAdIndex(0); }}>+ Thêm nhóm</button></div>
        {input("Tên nhóm quảng cáo", group.name, (name) => changeGroup({ name }))}
        {select("Chiến lược giá thầu", group.strategy, [
          ...(draft.objective === "reach" || draft.billing === "impression" ? [] : [["automatic", "Tự động"] as [string, string]]),
          ["fixed_bid", "Giá thầu cố định"],
          ...(draft.objective === "clicks" ? [["target_cpc", "Chi phí mỗi nhấp mục tiêu"], ["maximize_clicks", "Tối đa lượt nhấp"]] as Array<[string, string]> :
            draft.objective === "conversions" && draft.billing !== "impression" ? [["target_cpa", "Chi phí mỗi chuyển đổi mục tiêu"], ["maximize_conversions", "Tối đa chuyển đổi"]] as Array<[string, string]> : []),
        ], (strategy) => changeGroup({ strategy }))}
        {!["automatic", "maximize_clicks", "maximize_conversions"].includes(group.strategy) && input("Giá thầu (" + currency + (draft.objective === "reach" ? ") mỗi lượt hiển thị" : ")"), group.bid, (bid) => changeGroup({ bid }), "number")}
        {group.strategy === "fixed_bid" && options.bidAudiences.length > 0 && <fieldset><legend>Điều chỉnh giá theo nhóm đối tượng</legend>
          {options.bidAudiences.map((r) => {
            const id = idOf(r); const current = group.multipliers?.find((m) => m.id === id);
            const update = (value: string | null) => {
              const rest = (group.multipliers || []).filter((m) => m.id !== id);
              changeGroup({ multipliers: value === null ? rest : [...rest, { id, value }] });
            };
            return <div key={id}><label><input type="checkbox" checked={Boolean(current)} disabled={locked} onChange={(e) => update(e.target.checked ? "1" : null)}/> {nameOf(r)}</label>
              {current && input("Hệ số (0,1–10)", current.value, (v) => update(v), "number")}</div>;
          })}
        </fieldset>}
        <label className={styles.formField}><span>Gợi ý ngữ cảnh, mỗi dòng một gợi ý</span><textarea rows={4} value={group.hints} disabled={locked} onChange={(e) => changeGroup({ hints: e.target.value })}/></label>
        {input("Tham số theo dõi riêng của nhóm", group.tracking, (tracking) => changeGroup({ tracking }))}
        {draft.groups.length > 1 && <button type="button" disabled={locked} onClick={() => { change({ groups: draft.groups.filter((g) => g.key !== group.key) }); setGroupIndex(0); setAdIndex(0); }}>Bỏ nhóm này</button>}
      </div>}
      {step === 2 && group && ad && <div className={styles.wizardFields}>
        {select("Nhóm đang chỉnh", String(groupIndex), draft.groups.map((g, i) => [String(i), g.name || "Nhóm " + (i + 1)]), (i) => { setGroupIndex(Number(i)); setAdIndex(0); setFiles([]); })}
        <div className={styles.managerOptions}>{group.ads.map((a, i) => <button type="button" key={a.key} onClick={() => { setAdIndex(i); setFiles([]); }}>{a.name || "Quảng cáo " + (i + 1)}</button>)}
          {draft.mode !== "product_feed" && <button type="button" disabled={locked} onClick={() => { changeGroup({ ads: [...group.ads, newAd()] }); setAdIndex(group.ads.length); setFiles([]); }}>+ Thêm quảng cáo</button>}</div>
        {input("Tên nội bộ", ad.name, (name) => changeAd({ name }))}
        {draft.mode === "standard" && select("Định dạng", ad.format, [["single", "Một hình ảnh"], ["multi", "Nhiều hình ảnh"]], (format) => changeAd({ format: format as AdDraft["format"], files: [] }))}
        {input("Tiêu đề", ad.title, (title) => changeAd({ title }))}
        <label className={styles.formField}><span>Mô tả</span><textarea maxLength={100} rows={3} value={ad.body} disabled={locked} onChange={(e) => changeAd({ body: e.target.value })}/></label>
        {draft.mode === "standard" && <>
          {input("URL đích HTTPS", ad.url, (url) => changeAd({ url }), "url")}
          <label className={styles.formField}><span>Chọn ảnh {ad.format === "multi" ? "4–6 ảnh" : "một ảnh"}</span><input type="file" accept="image/png,image/jpeg,image/webp" multiple={ad.format === "multi"} disabled={locked || uploading} onChange={(e: ChangeEvent<HTMLInputElement>) => setFiles(Array.from(e.target.files || []))}/></label>
          <button type="button" onClick={() => void upload()} disabled={!files.length || uploading || locked || (ad.format === "multi" && files.length > 6) || (ad.format === "single" && files.length !== 1)}>{uploading ? "Đang tải…" : "Tải ảnh lên OpenAI"}</button>
          {ad.files.map((f) => <div key={f.id}>{f.name} <button type="button" disabled={locked} onClick={() => changeAd({ files: ad.files.filter((x) => x.id !== f.id) })}>Bỏ</button></div>)}
          <div className={styles.wizardPreview}><small>Xem trước trên điện thoại</small>{preview && <img src={preview} alt="Ảnh xem trước"/>}<strong>{ad.title || "Tiêu đề quảng cáo"}</strong><p>{ad.body || "Mô tả quảng cáo"}</p><small>{ad.url}</small></div>
        </>}
        {group.ads.length > 1 && <button type="button" disabled={locked} onClick={() => { changeGroup({ ads: group.ads.filter((a) => a.key !== ad.key) }); setAdIndex(0); }}>Bỏ quảng cáo này</button>}
      </div>}
      {step === 3 && <div className={styles.wizardFields}>
        <h3>{draft.name || "Chiến dịch chưa đặt tên"}</h3>
        <p>{draft.objective} · {draft.budget} {currency} · {draft.period === "daily" ? "Mỗi ngày" : "Toàn chiến dịch"} · {timezone}</p>
        <p>Vị trí: {draft.locations.length ? draft.locations.map(nameOf).join(", ") : draft.countries} · Nền tảng: {draft.platforms.join(", ")}</p>
        {draft.groups.map((g) => <div key={g.key} className={styles.managerOptions}><strong>{g.name || "Nhóm chưa đặt tên"}</strong><span>{g.strategy}</span>{g.ads.map((a) => <span key={a.key}>{a.name || "Quảng cáo chưa đặt tên"} {progress[a.key] ? "· Đã tạo" : ""}</span>)}</div>)}
        <div className={styles.caution}>Tất cả mục mới được tạo ở trạng thái tạm dừng. Bạn có thể kiểm tra rồi bật trong danh sách.</div>
        <label><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)}/> Tôi xác nhận tạo các mục trên trong tài khoản ChatGPT Ads</label>
      </div>}
      {error && <div className={styles.managerError} role="alert">{error}</div>}
    </div>
    <footer className={styles.wizardFooter}>
      <button type="button" onClick={() => { if (persist(draft, progress, locked)) onClose(); }} disabled={busy || uploading}>Lưu nháp trên trình duyệt</button>
      {step > 0 && !locked && <button type="button" onClick={() => go(step - 1)}>Quay lại</button>}
      {step < 3 ? <button type="button" className={styles.managerPrimary} onClick={next} disabled={busy || uploading}>Tiếp theo</button>
        : <button type="button" className={styles.managerPrimary} onClick={() => void publishPaused()} disabled={!confirmed || busy}>{busy ? "Đang tạo…" : locked ? "Thử hoàn tất" : "Tạo ở trạng thái tạm dừng"}</button>}
    </footer>
  </section></div>;
}
