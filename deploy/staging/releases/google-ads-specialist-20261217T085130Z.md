# Google Ads – nhóm sản phẩm, phân phối, nhắm mục tiêu và báo cáo

- Triển khai API, Admin tại https://geme.vn/dashboard và https://testadmin.geme.vn.
- Backup trước triển khai tại `/opt/geme-staging/backups/google-ads-specialist-20261217T085130Z`. Đã kiểm tra SHA-256, PostgreSQL, SQL Server, Redis, Caddy và các image rollback. Hai thư mục backup cũ đã xóa.
- Đã áp dụng migration `20261217140000_google_ads_saved_reports`; 86 migration đã đồng bộ.
- API và hai Admin healthy. Hai trang Admin và API readiness trả 200; API báo cáo yêu cầu đăng nhập.
- Các truy vấn đọc Google Ads cho chiến dịch, PMax, chính sách, Shopping, lịch, nhắm mục tiêu và báo cáo đều trả 200.
- Không gửi thay đổi chiến dịch hoặc bật quyền ghi Google Ads. Cây nhiều tầng chỉ hỗ trợ xem.
- Quay lui ứng dụng bằng `bash /opt/geme-staging/backups/google-ads-specialist-20261217T085130Z/rollback.sh`. Phục hồi dữ liệu cần đánh giá riêng.
