"use client";

import { useCallback, useEffect, useState } from "react";
import styles from "./google-ads-manager.module.css";
import GoogleAdsVideoStudio from "./google-ads-video-studio";

type Request = (path: string, method?: string, body?: unknown) => Promise<any>;
type Video = { resourceName: string; videoId?: string; state: string };
export default function GoogleAdsVideoUpload({ request, customerId, canManage, enabled, onSelect }: {
  request: Request; customerId: string; canManage: boolean; enabled: boolean; onSelect: (id: string) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [videos, setVideos] = useState<Video[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const load = useCallback(async () => {
    if (!customerId) return;
    try {
      const result = await request("admin/marketing/google-ads/query", "POST", { customerId,
        query: "SELECT you_tube_video_upload.resource_name, you_tube_video_upload.video_id, you_tube_video_upload.state FROM you_tube_video_upload LIMIT 100" });
      setVideos((result.results || []).map((r: any) => r.youTubeVideoUpload).filter(Boolean));
    } catch (e) { setError(e instanceof Error ? e.message : "Không tải được danh sách video."); }
  }, [request, customerId]);
  useEffect(() => { void load(); }, [load]);
  async function upload() {
    if (!file || !confirmed || !title.trim()) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const encoded = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
        reader.onerror = reject; reader.readAsDataURL(file);
      });
      const result = await request("admin/marketing/google-ads/video-upload", "POST", {
        customerId, title, description, videoBase64: encoded, confirm: "TẢI VIDEO LÊN GOOGLE",
      });
      setNotice(`Đã gửi ${result.resourceName}. Google cần thời gian xử lý. Bấm cập nhật để lấy video.`);
      setFile(null); setConfirmed(false); setTitle(""); setDescription(""); await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Chưa xác định kết quả tải. Kiểm tra danh sách trước khi thử lại."); }
    finally { setBusy(false); }
  }
  return <details className={styles.panel}><summary>Tạo và tải video lên Google Ads</summary>
    <p>Video được tải ở chế độ không công khai lên kênh do Google quản lý. Google xử lý xong mới có thể chọn cho quảng cáo.</p>
    <div className={styles.actions}><button type="button" disabled={busy} onClick={() => { setError(""); void load(); }}>Cập nhật danh sách</button></div>
    {videos.map(v => <div key={v.resourceName} className={styles.toolbar}><span>{v.resourceName} · {v.state === "PROCESSED" ? "Sẵn sàng" : v.state === "UPLOADED" || v.state === "PENDING" ? "Đang xử lý" : v.state}</span>
      {v.state === "PROCESSED" && v.videoId && <button type="button" onClick={() => onSelect(v.videoId!)}>Chọn video</button>}</div>)}
    <GoogleAdsVideoStudio onFile={f => { setFile(f); setConfirmed(false); }}/>
    <label>Tên video<input maxLength={100} value={title} onChange={e => setTitle(e.target.value)}/></label>
    <label>Mô tả<textarea maxLength={5000} value={description} onChange={e => setDescription(e.target.value)}/></label>
    <label>Video MP4 hoặc WebM · tối đa 7,5 MB<input type="file" accept="video/mp4,video/webm,.mp4,.webm" onChange={e => {
      const f = e.target.files?.[0]; setConfirmed(false); setError("");
      if (f && (f.size > 7.5 * 1024 * 1024 || !/\.(mp4|webm)$/i.test(f.name))) { setFile(null); setError("Chọn MP4 hoặc WebM tối đa 7,5 MB."); } else setFile(f || null);
    }}/></label>
    {file && <p>Video đã chọn để gửi · {file.name}</p>}
    <label><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)}/> Tôi xác nhận có quyền sử dụng và đồng ý tải video này lên Google.</label>
    <button type="button" disabled={!canManage || !enabled || !file || !title.trim() || !confirmed || busy} onClick={() => void upload()}>{busy ? "Đang tải…" : "Gửi video lên Google"}</button>
    {!enabled && <p>Quản trị viên cần bật quyền gửi thay đổi Google Ads.</p>}
    {error && <p className={styles.error} role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
  </details>;
}
