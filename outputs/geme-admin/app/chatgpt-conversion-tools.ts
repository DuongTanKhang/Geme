import type { AdsRow } from "./chatgpt-campaign-utils";

export const eventLabels: Record<string, string> = {
  page_viewed: "Xem trang", contents_viewed: "Xem sản phẩm", items_added: "Thêm giỏ",
  checkout_started: "Bắt đầu thanh toán", order_created: "Đơn hàng",
  lead_created: "Khách hàng tiềm năng", registration_completed: "Hoàn tất đăng ký",
  appointment_scheduled: "Đặt lịch", subscription_created: "Đăng ký trả phí",
  trial_started: "Bắt đầu dùng thử", app_installed: "Cài ứng dụng", app_opened: "Mở ứng dụng", custom: "Sự kiện riêng",
};
export const eventLabel = (value: unknown) => eventLabels[String(value || "")] || String(value || "Chưa xác định");
export function conversionChecks(sources: AdsRow[], definitions: AdsRow[], samples: AdsRow[] | null) {
  const checks: Array<{ title: string; detail: string; attention: boolean }> = [];
  if (!sources.length) checks.push({ title: "Chưa có nguồn theo dõi", detail: "Tạo nguồn website trước khi cấu hình sự kiện.", attention: true });
  else checks.push({ title: "Đã có nguồn theo dõi", detail: `${sources.length} nguồn trong tài khoản.`, attention: false });
  if (!definitions.length) checks.push({ title: "Chưa có định nghĩa chuyển đổi", detail: "Tạo định nghĩa và liên kết nguồn theo dõi.", attention: true });
  for (const definition of definitions.filter((d) => !d.archived)) {
    const linked = Array.isArray(definition.campaigns) && definition.campaigns.length > 0;
    checks.push({ title: String(definition.name || eventLabel(definition.event_type)), detail: linked
      ? `Đã liên kết ${definition.campaigns.length} chiến dịch.`
      : "Chưa thấy chiến dịch liên kết trong thông tin OpenAI trả về.", attention: !linked });
  }
  checks.push({ title: samples === null ? "Chưa kiểm tra luồng sự kiện" : samples.length ? "Có sự kiện mẫu gần đây" : "Chưa thấy sự kiện mẫu",
    detail: samples === null ? "Chọn nguồn để kiểm tra." : "Luồng chỉ lấy mẫu trong 15 phút gần nhất. Kết quả trống chưa chứng minh sự kiện gửi thất bại.",
    attention: samples !== null && !samples.length });
  return checks;
}
