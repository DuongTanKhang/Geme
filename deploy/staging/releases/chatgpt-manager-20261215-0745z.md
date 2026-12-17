# ChatGPT Ads Manager — GEME Admin

- Đã cập nhật giao diện ChatGPT Ads trên `https://geme.vn/dashboard` và `https://testadmin.geme.vn`.
- Chỉ dựng lại hai dịch vụ Admin. Giữ nguyên API, cơ sở dữ liệu và các dịch vụ khác.
- Bản sao lưu trước cập nhật nằm tại `/opt/geme-staging/backups/chatgpt-manager-20261215-0745z/`. Đã kiểm tra checksum, bản sao PostgreSQL và SQL Server; giữ ảnh Docker quay lui. Bản sao lưu trước đó đã được xóa.
- Quay lui bằng `bash /opt/geme-staging/backups/chatgpt-manager-20261215-0745z/rollback.sh` trên host.
- Hai dịch vụ Admin hoạt động bình thường. Trang đăng nhập hai địa chỉ và kiểm tra sẵn sàng API trả HTTP 200.
- Chưa kiểm tra thao tác tạo hoặc bật quảng cáo thật trên tài khoản OpenAI.
