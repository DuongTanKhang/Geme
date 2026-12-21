"use client";

import { useState } from "react";

export default function GoogleAdsConsent({ initial, onChange }: { initial: boolean; onChange: (value: boolean) => void }) {
  const [consent, setConsent] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function change(value: boolean) {
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/account/google-ads-consent", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ consent: value }) });
      if (!response.ok) throw new Error();
      setConsent(value);
      onChange(value);
      setMessage(value ? "Đã lưu lựa chọn." : "Đã rút đồng ý. GEME sẽ yêu cầu Google gỡ thông tin khỏi danh sách đã gửi.");
    } catch { setMessage("Chưa lưu được lựa chọn. Vui lòng thử lại."); }
    finally { setBusy(false); }
  }
  return <section className="profile-panel profile-edit-panel">
    <div className="profile-panel-heading"><h2>Quảng cáo cá nhân hóa</h2></div>
    <p>Nếu bạn đồng ý, GEME có thể chia sẻ email đã băm với Google để đối chiếu và hiển thị quảng cáo phù hợp. Bạn có thể rút đồng ý bất cứ lúc nào.</p>
    <label><input type="checkbox" checked={consent} disabled={busy} onChange={e => void change(e.target.checked)}/> Tôi đồng ý sử dụng email cho quảng cáo cá nhân hóa trên Google.</label>
    {message && <p role="status">{message}</p>}
  </section>;
}
