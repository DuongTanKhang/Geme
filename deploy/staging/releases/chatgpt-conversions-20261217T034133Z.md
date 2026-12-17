# GEME – cập nhật ChatGPT Ads và giao diện

- Host: https://geme.vn và https://geme.vn/dashboard; Admin phụ https://testadmin.geme.vn.
- Release: `chatgpt-conversions-20261217T034133Z`.
- Cập nhật API, Storefront và hai dịch vụ Admin. Gồm sửa nhận diện biến thể, quyền dữ liệu nhạy cảm, luồng chuyển đổi có đồng ý của khách và các cập nhật giao diện hiện có trong mã nguồn.
- Backup trước triển khai: `/opt/geme-staging/backups/chatgpt-conversions-20261217T034133Z/`. Đã kiểm tra checksum, PostgreSQL, SQL Server, Redis, cấu hình và image quay lui. Backup cũ đã xóa sau khi xác minh backup mới.
- Migration `20261217000000_chatgpt_conversion_delivery` đã áp dụng. Không reset hoặc seed cơ sở dữ liệu.
- Cả bốn dịch vụ ứng dụng healthy. Trang chủ, hai trang đăng nhập Admin và API readiness trả HTTP 200.
- Tự động gửi chuyển đổi vẫn tắt mặc định. Cần Pixel, khóa CAPI, ngày bắt đầu và cấu hình đồng ý trước khi bật. Chưa gửi sự kiện thật hoặc tạo quảng cáo.
- Quay lui ứng dụng bằng `bash /opt/geme-staging/backups/chatgpt-conversions-20261217T034133Z/rollback.sh`. Script không tự khôi phục cơ sở dữ liệu.
