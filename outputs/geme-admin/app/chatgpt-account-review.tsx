"use client";

import styles from "./chatgpt-ads-workspace.module.css";

type Row = Record<string, any>;
const row = (value: unknown): Row => value && typeof value === "object" && !Array.isArray(value) ? value as Row : {};
const statuses: Record<string, string> = { approved: "Đã duyệt", in_review: "Đang xét duyệt", rejected: "Chưa được duyệt", active: "Đang hoạt động", paused: "Đang tạm dừng" };
const reasons: Record<string, string> = {
  missing_favicon: "Thiếu biểu tượng thương hiệu. Cập nhật ảnh biểu tượng trong thông tin thương hiệu.",
  crawl_failed: "OpenAI chưa truy cập được website. Kiểm tra trang đích có mở công khai qua HTTPS.",
  crawler_bot_blocked: "Website đang chặn trình thu thập của OpenAI. Kiểm tra cấu hình máy chủ và robots.txt.",
  crawler_captcha: "Trang đích yêu cầu CAPTCHA khi được kiểm tra. Kiểm tra cấu hình truy cập công khai.",
  crawler_login_required: "Trang đích yêu cầu đăng nhập. Kiểm tra đường dẫn website công khai.",
  crawler_404: "Không tìm thấy trang đích. Kiểm tra lại đường dẫn website.",
  robots_txt: "Quy tắc robots.txt có thể đang chặn kiểm tra trang đích.",
  landing_page_unusable: "Trang đích chưa sử dụng được. Kiểm tra nội dung và khả năng truy cập.",
};
export default function ChatgptAccountReview({ account }: { account: Row | null }) {
  if (!account) return null;
  const integrity = row(account.account_integrity_review || account.accountIntegrityReview);
  const review = row(account.review || integrity.review);
  const details = row(integrity.details);
  const status = String(review.status || "");
  const reason = String(review.reason || details.reason || "");
  const url = String(account.url || "");
  const safeUrl = /^https:\/\//i.test(url) ? url : "";
  return <section className={styles.panel}>
    <header className={styles.panelHeader}><div><h2>Trạng thái thương hiệu</h2><p>Thông tin xét duyệt do OpenAI trả về cho tài khoản.</p></div></header>
    <div className={styles.accountSummary}>
      <div><span>Xét duyệt thương hiệu</span><strong>{statuses[status] || status || "Chưa có thông tin"}</strong></div>
      <div><span>Tên hiển thị</span><strong>{account.brand_name || account.brandName || "—"}</strong></div>
      <div><span>Tên pháp nhân</span><strong>{account.legal_name || account.legalName || "—"}</strong></div>
      <div><span>Website</span><strong>{safeUrl ? <a href={safeUrl} target="_blank" rel="noreferrer">{safeUrl} ↗</a> : "—"}</strong></div>
    </div>
    {reason && <div className={styles.privacyNotice}><strong>Lý do từ OpenAI</strong><p>{reasons[reason] || `Mã lý do: ${reason}. Kiểm tra thêm trong Ads Manager.`}</p></div>}
  </section>;
}
