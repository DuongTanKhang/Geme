export type GoogleConnection = {
  state: "unconfigured" | "unverified" | "connected" | "reauth_required" | "permission_denied" | "rate_limited" | "unavailable";
  lastVerifiedAt: string | null;
};

export function googleConnectionLabel(connection?: GoogleConnection) {
  switch (connection?.state) {
    case "connected": return "Kết nối thành công";
    case "reauth_required": return "Cần kết nối lại tài khoản Google";
    case "permission_denied": return "Google chưa cấp đủ quyền";
    case "rate_limited": return "Google đang giới hạn lượt tải";
    case "unavailable": return "Dịch vụ Google tạm thời không phản hồi";
    case "unconfigured": return "Chưa cấu hình";
    default: return "Đã cấu hình, chưa xác minh";
  }
}

export function googleVerificationTime(connection?: GoogleConnection) {
  return connection?.lastVerifiedAt
    ? new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" }).format(new Date(connection.lastVerifiedAt))
    : "Chưa xác minh thành công";
}
