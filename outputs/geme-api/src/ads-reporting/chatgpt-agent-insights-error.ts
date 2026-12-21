/** Interpret provider errors without treating every 404 as an unpublished agent. */
export function agentInsightsError(status: number, message: string): string {
  if (status === 404 && /invalid url/i.test(message)) {
    return "OpenAI hiện chưa phục vụ đường dẫn báo cáo Trợ lý doanh nghiệp cho kết nối này. Kiểm tra trợ lý đã được xuất bản trong Ads Manager và liên hệ OpenAI nếu lỗi tiếp diễn.";
  }
  if (status === 404) return "OpenAI chưa tìm thấy trợ lý đã xuất bản cho tài khoản này. Kiểm tra trong Ads Manager.";
  if (status === 401) return "Khóa kết nối ChatGPT Ads không còn hợp lệ. Nhờ quản trị viên kiểm tra khóa.";
  if (status === 403) return "Khóa kết nối chưa có quyền đọc báo cáo Trợ lý doanh nghiệp.";
  if (status === 429) return "OpenAI đang giới hạn lượt tải báo cáo. Vui lòng thử lại sau.";
  if (status >= 500) return "Báo cáo Trợ lý doanh nghiệp của OpenAI tạm thời chưa sẵn sàng. Vui lòng thử lại sau.";
  return "OpenAI chưa tải được báo cáo Trợ lý doanh nghiệp. Vui lòng kiểm tra cấu hình hoặc thử lại.";
}
