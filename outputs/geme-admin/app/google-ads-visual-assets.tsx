"use client";
import { useEffect, useRef, useState } from "react";
import { queryRows } from "./google-ads-manager";
import type { VisualDraft } from "./google-ads-visual-campaign";
import GoogleAdsVideoUpload from "./google-ads-video-upload";

type Request = (path: string, method?: string, body?: unknown) => Promise<any>;
export default function GoogleVisualAssets({ request, customerId, value, onChange, display, canManage, mutationsEnabled }: {
  request: Request; customerId: string; value: VisualDraft; onChange: (v: VisualDraft) => void; display: boolean; canManage: boolean; mutationsEnabled: boolean;
}) {
  const [assets, setAssets] = useState<Array<{ resourceName: string; name?: string }>>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const ref = useRef(request); ref.current = request;
  useEffect(() => {
    let active = true; setAssets([]); setError("");
    if (!customerId) return;
    setBusy(true);
    void queryRows(ref.current, customerId, "SELECT asset.resource_name, asset.name, asset.type FROM asset WHERE asset.type = 'IMAGE' LIMIT 5000")
      .then(rows => { if (active) setAssets(rows.map(r => r.asset).filter(a => a?.resourceName)); })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : "Không tải được ảnh."); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [customerId]);
  function upload(key: "landscape" | "square" | "logo", file?: File) {
    if (!file) return;
    if (!["image/png", "image/jpeg"].includes(file.type) || file.size > 180 * 1024) { setError("Chọn ảnh PNG hoặc JPG tối đa 180 KB mỗi ảnh."); return; }
    const reader = new FileReader();
    reader.onload = () => { setError(""); onChange({ ...value, [key]: String(reader.result) }); };
    reader.onerror = () => setError("Không đọc được ảnh đã chọn.");
    reader.readAsDataURL(file);
  }
  return <fieldset style={{ gridColumn: "1 / -1", display: "grid", gap: 10, border: "1px solid #d5e2d8", borderRadius: 8, padding: 14 }}>
    <legend>Hình ảnh và thương hiệu</legend>
    {!display && <label>Định dạng<select value={value.format || "image"} onChange={e => onChange({ ...value, format: e.target.value as "image" | "video" })}><option value="image">Quảng cáo hình ảnh</option><option value="video">Quảng cáo video YouTube</option></select></label>}
    <label>Tên doanh nghiệp<input required maxLength={25} value={value.business} onChange={e => onChange({ ...value, business: e.target.value })}/></label>
    {!display && value.format === "video" && <label>URL hoặc mã video YouTube<input required placeholder="https://www.youtube.com/watch?v=…" value={value.youtubeId || ""} onChange={e => onChange({ ...value, youtubeId: e.target.value })}/></label>}
    {!display && value.format === "video" && <GoogleAdsVideoUpload request={request} customerId={customerId} canManage={canManage} enabled={mutationsEnabled} onSelect={id => onChange({ ...value, youtubeId: id })}/>}
    {([["landscape", "Ảnh ngang"], ["square", "Ảnh vuông"], ["logo", "Logo"]] as const).filter(([key]) => display || value.format !== "video" || key === "logo").map(([key, label]) => <label key={key}>{label}
      <select required={!value[key].startsWith("data:")} value={value[key].startsWith("data:") ? "upload" : value[key]} onChange={e => onChange({ ...value, [key]: e.target.value === "upload" ? "" : e.target.value })}><option value="">{busy ? "Đang tải…" : "Chọn ảnh đã có trong Google Ads"}</option>{value[key].startsWith("data:") && <option value="upload">Ảnh mới đã chọn</option>}{assets.map(a => <option key={a.resourceName} value={a.resourceName}>{a.name || a.resourceName}</option>)}</select>
      <input type="file" accept="image/png,image/jpeg" onChange={e => upload(key, e.target.files?.[0])}/>
    </label>)}
    {(display || value.format === "video") && <label>Tiêu đề dài<input required maxLength={90} value={value.longHeadline} onChange={e => onChange({ ...value, longHeadline: e.target.value })}/></label>}
    {error && <p role="alert">{error}</p>}
    <small>Google sẽ kiểm tra kích thước và điều kiện sử dụng ảnh khi kiểm tra nội dung.</small>
  </fieldset>;
}
