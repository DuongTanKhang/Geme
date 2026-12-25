"use client";
import { useEffect, useState } from "react";
import { apiBaseUrl } from "../lib/api";
import { PrivatePreviewControls } from "./private-preview-controls";

type Mode = "public" | "private" | "hidden";
const labels: Record<Mode,string> = { public:"Công khai", private:"Riêng tư", hidden:"Ẩn toàn bộ" };
const descriptions: Record<Mode,string> = {
  public:"Khách có thể xem các bộ sưu tập đã đăng.",
  private:"Khách không thấy Collections. Tài khoản được cấp quyền có thể mở xem riêng.",
  hidden:"Ẩn Collections khỏi khách và tắt cả phiên xem riêng trên website."
};
function valid(value: unknown): value is Mode { return value === "public" || value === "private" || value === "hidden"; }
export function CollectionVisibilityControls({storefrontOrigin}: {storefrontOrigin:string}) {
  const [saved,setSaved]=useState<Mode|null>(null), [selected,setSelected]=useState<Mode>("public");
  const [busy,setBusy]=useState(false), [message,setMessage]=useState("");
  const endpoint=apiBaseUrl+"/admin/collections/visibility";
  useEffect(()=>{
    const controller=new AbortController();
    fetch(endpoint,{credentials:"include",cache:"no-store",signal:controller.signal})
      .then(async r=>{ if(!r.ok) throw Error(); const data=await r.json(); if(!valid(data.mode)) throw Error();
        setSaved(data.mode);setSelected(data.mode); })
      .catch(()=>{if(!controller.signal.aborted)setMessage("Không tải được cài đặt hiển thị.");});
    return ()=>controller.abort();
  },[endpoint]);
  async function save() {
    if (!saved || saved===selected || !window.confirm("Chuyển Collections sang " + labels[selected] + "? " + descriptions[selected])) return;
    setBusy(true);setMessage("");
    try {
      const r=await fetch(endpoint,{method:"PUT",credentials:"include",cache:"no-store",
        headers:{"Content-Type":"application/json"},body:JSON.stringify({mode:selected})});
      if(!r.ok) throw Error("Không lưu được cài đặt hiển thị.");
      const data=await r.json() as {mode:unknown}; if(!valid(data.mode)) throw Error("Phản hồi không hợp lệ.");
      setSaved(data.mode);setSelected(data.mode);setMessage("Đã lưu chế độ " + labels[data.mode] + ".");
    } catch(e) {setMessage(e instanceof Error?e.message:"Không lưu được cài đặt.");}
    finally {setBusy(false);}
  }
  return <div className="cs-panel">
    <h3>Cài đặt hiển thị Collections</h3>
    <label className="cs-field">Chế độ hiển thị
      <select value={selected} disabled={!saved||busy} onChange={e=>{if(valid(e.target.value))setSelected(e.target.value);}}>
        {(Object.keys(labels) as Mode[]).map(m=><option value={m} key={m}>{labels[m]}</option>)}
      </select>
    </label>
    {saved && <p>{descriptions[selected]}</p>}
    <div className="cs-actions"><button type="button" className="cs-primary" disabled={!saved||busy||saved===selected} onClick={()=>void save()}>Lưu hiển thị</button></div>
    {message&&<p role="status">{message}</p>}
    {saved==="private" && <PrivatePreviewControls storefrontOrigin={storefrontOrigin} feature="collections"/>}
  </div>;
}
