"use client";
import { useState } from "react";
import { apiBaseUrl } from "../lib/api";
export function PrivatePreviewControls({ storefrontOrigin, feature }: { storefrontOrigin: string; feature: string }) {
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const [code,setCode] = useState("");
  async function activate() {
    setBusy(true); setMessage(""); setCode("");
    try {
      const response = await fetch(apiBaseUrl+"/admin/private-preview/issue", {method:"POST",credentials:"include",
        headers:{"Content-Type":"application/json"},body:JSON.stringify({feature}),cache:"no-store"});
      if(!response.ok) throw new Error("Chưa được cấp quyền xem trước hoặc trang đã phát hành.");
      const {code}=await response.json();
      if(typeof code!=="string" || !/^[A-Za-z0-9_-]{43}$/.test(code)) throw new Error("Mã kích hoạt không hợp lệ.");
      setCode(code);
      setMessage("Nhấn Mở trang trong vòng 60 giây.");
    } catch(error) {setMessage(error instanceof Error?error.message:"Không thể cấp quyền xem trước.");}
    finally {setBusy(false);}
  }
  async function revoke() {
    setBusy(true);setMessage("");setCode("");
    try {
      const response=await fetch(apiBaseUrl+"/admin/private-preview/revoke",{method:"POST",credentials:"include",cache:"no-store"});
      if(!response.ok) throw new Error("Không thể thu hồi quyền xem trước.");
      setMessage("Đã thu hồi mọi phiên xem trước của tài khoản này.");
    } catch(error) {setMessage(error instanceof Error?error.message:"Không thể thu hồi.");}
    finally {setBusy(false);}
  }
  return <div className="cs-actions"><button type="button" disabled={busy} onClick={()=>void activate()}>Mở xem trước riêng tư</button>
    {code && <form method="post" action={new URL("/api/private-preview/activate",storefrontOrigin).href} target="_blank" rel="noopener" onSubmit={()=>window.setTimeout(()=>setCode(""),1000)}><input type="hidden" name="code" value={code}/><button type="submit">Mở trang</button></form>}
    <button type="button" disabled={busy} onClick={()=>void revoke()}>Thu hồi phiên</button>
    {message && <small role="status">{message}</small>}</div>;
}
