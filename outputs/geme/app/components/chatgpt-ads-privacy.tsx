"use client";

import { useState } from "react";
import { chatgptAdsConsentAvailable, readChatgptAdsConsent, saveChatgptAdsConsent } from "../lib/chatgpt-ads-consent";
import { trackMarketingPageView } from "../lib/marketing-tracking";

export function ChatgptAdsPrivacy() {
  const [message, setMessage] = useState("");
  if (!chatgptAdsConsentAvailable) return null;
  async function choose(value: "granted" | "denied") {
    if (!saveChatgptAdsConsent(value)) { setMessage("Không lưu được lựa chọn trên thiết bị."); return; }
    const ok = await trackMarketingPageView(window.location.pathname, { ensure: true });
    setMessage(ok ? "Đã lưu lựa chọn đo lường quảng cáo." : "Đã lưu trên thiết bị. Chưa kết nối được máy chủ, vui lòng thử lại.");
  }
  return <section aria-label="Đo lường quảng cáo ChatGPT">
    <h2>Đo lường quảng cáo ChatGPT</h2>
    <p>Bạn có thể thay đổi lựa chọn gửi lượt xem sản phẩm, thêm giỏ, bắt đầu thanh toán, giá trị đơn đã thanh toán và mã nhấp quảng cáo (nếu có) tới OpenAI. Pixel sử dụng cookie và có thể tự nhận diện, băm thông tin liên hệ để đối sánh.</p>
    <button type="button" onClick={() => void choose("granted")}>Cho phép</button>{" "}
    <button type="button" onClick={() => void choose("denied")}>Từ chối</button>
    {message && <p role="status">{message}</p>}
  </section>;
}
