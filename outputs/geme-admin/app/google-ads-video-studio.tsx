"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./google-ads-manager.module.css";

export default function GoogleAdsVideoStudio({ onFile }: { onFile: (file: File) => void }) {
  const [images, setImages] = useState<File[]>([]);
  const [caption, setCaption] = useState("");
  const [ratio, setRatio] = useState("landscape");
  const [seconds, setSeconds] = useState(3);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState("");
  const [extension, setExtension] = useState("webm");
  const cancel = useRef(false);
  useEffect(() => () => { cancel.current = true; }, []);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  async function generate() {
    setError("");
    if (!images.length || typeof MediaRecorder === "undefined" || !HTMLCanvasElement.prototype.captureStream) {
      setError("Trình duyệt chưa hỗ trợ tạo video. Hãy dùng Chrome hoặc Edge mới."); return;
    }
    const mime = ["video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find(t => MediaRecorder.isTypeSupported(t));
    if (!mime) { setError("Trình duyệt không hỗ trợ định dạng video phù hợp."); return; }
    setBusy(true); cancel.current = false;
    const bitmaps: ImageBitmap[] = [];
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    try {
      for (const image of images) bitmaps.push(await createImageBitmap(image));
      const canvas = document.createElement("canvas");
      canvas.width = ratio === "portrait" ? 720 : ratio === "square" ? 720 : 1280;
      canvas.height = ratio === "portrait" ? 1280 : 720;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Không khởi tạo được trình dựng video.");
      const draw = (elapsed: number) => {
        const index = Math.min(bitmaps.length - 1, Math.floor(elapsed / (seconds * 1000)));
        const image = bitmaps[index], progress = (elapsed % (seconds * 1000)) / (seconds * 1000);
        const scale = Math.min(canvas.width / image.width, canvas.height / image.height) * (0.94 + 0.04 * progress);
        ctx.fillStyle = "#173d38"; ctx.fillRect(0, 0, canvas.width, canvas.height);
        const w = image.width * scale, h = image.height * scale;
        ctx.drawImage(image, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
        if (caption.trim()) {
          const font = Math.round(canvas.width * 0.042);
          ctx.font = `600 ${font}px Georgia, serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
          const maxWidth = canvas.width * 0.88;
          ctx.fillStyle = "rgba(15,39,35,.85)"; ctx.fillRect(0, canvas.height - font * 2.6, canvas.width, font * 2.6);
          ctx.fillStyle = "#fff"; ctx.fillText(caption.trim(), canvas.width / 2, canvas.height - font * 1.3, maxWidth);
        }
      };
      draw(0); stream = canvas.captureStream(25);
      const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 1_500_000 });
      const chunks: Blob[] = [];
      const blob = await new Promise<Blob>((resolve, reject) => {
        recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
        recorder.onerror = () => reject(new Error("Không ghi được video."));
        recorder.onstop = () => resolve(new Blob(chunks, { type: mime.split(";")[0] }));
        recorder.start();
        const start = performance.now();
        timer = setInterval(() => {
          const elapsed = performance.now() - start;
          if (cancel.current || elapsed >= bitmaps.length * seconds * 1000) {
            if (timer) clearInterval(timer);
            if (recorder.state !== "inactive") recorder.stop();
          } else draw(elapsed);
        }, 40);
      });
      if (cancel.current) return;
      if (blob.size > 7.5 * 1024 * 1024 || !blob.size) throw new Error("Video vượt 7,5 MB hoặc trống. Giảm số ảnh hay thời lượng.");
      const extension = blob.type.includes("mp4") ? "mp4" : "webm";
      setExtension(extension);
      const file = new File([blob], `geme-video.${extension}`, { type: blob.type });
      setPreview(URL.createObjectURL(blob)); onFile(file);
    } catch (e) { setError(e instanceof Error ? e.message : "Không tạo được video."); }
    finally { if (timer) clearInterval(timer); stream?.getTracks().forEach(t => t.stop()); bitmaps.forEach(b => b.close()); setBusy(false); }
  }
  return <details className={styles.panel}><summary>Trình tạo video từ ảnh sản phẩm</summary>
    <p>Ghép tối đa 6 ảnh thành video trình chiếu có chữ. Video được tạo trong trình duyệt, chưa gửi lên Google. Bản tạo không có âm thanh.</p>
    <label>Ảnh theo thứ tự trình chiếu<input type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={e => {
      const files = Array.from(e.target.files || []); setError("");
      if (files.length > 6 || files.some(f => !["image/jpeg", "image/png", "image/webp"].includes(f.type) || f.size > 5 * 1024 * 1024)) {
        setImages([]); setError("Chọn tối đa 6 ảnh JPG, PNG hoặc WebP, mỗi ảnh tối đa 5 MB."); return;
      }
      setImages(files);
    }}/></label>
    {images.map((f, i) => <div key={i} className={styles.toolbar}><span>{i + 1}. {f.name}</span><button type="button" disabled={busy || i === 0} onClick={() => setImages(old => { const next = [...old]; [next[i-1], next[i]] = [next[i], next[i-1]]; return next; })}>Lên</button></div>)}
    <div className={styles.toolbar}><label>Tỷ lệ<select value={ratio} disabled={busy} onChange={e => setRatio(e.target.value)}><option value="landscape">Ngang 16:9</option><option value="portrait">Dọc 9:16</option><option value="square">Vuông 1:1</option></select></label>
      <label>Giây mỗi ảnh<select value={seconds} disabled={busy} onChange={e => setSeconds(Number(e.target.value))}>{[2,3,4,5].map(s => <option key={s}>{s}</option>)}</select></label></div>
    <label>Chữ trên video<input maxLength={60} value={caption} disabled={busy} onChange={e => setCaption(e.target.value)} placeholder="Ví dụ: Trang sức bạc GEME"/></label>
    <button type="button" disabled={busy || !images.length} onClick={() => void generate()}>{busy ? "Đang tạo video…" : "Tạo video"}</button>
    {preview && <><video src={preview} controls style={{ width: "100%", maxHeight: 300 }}/><a href={preview} download={`geme-video.${extension}`}>Tải video về</a><p>Video mới đã được chọn ở mục tải lên Google.</p></>}
    {error && <p role="alert" className={styles.error}>{error}</p>}
  </details>;
}
