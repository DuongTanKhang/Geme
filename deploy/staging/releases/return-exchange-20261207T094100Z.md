# Release: Quản lý yêu cầu đổi trả

- Thời gian: 07/12/2026, khoảng 16:42 giờ Việt Nam.
- VPS: `103.252.123.8` (host `gemetest`), Docker project `geme-staging`.
- Stack hiện phục vụ `geme.vn`, `test.geme.vn`, `testadmin.geme.vn` và Admin tại `geme.vn/dashboard`.
- Cập nhật: API, Admin test và Admin `/dashboard`. Storefront không rebuild hoặc restart.

## Nội dung

- Thêm trang Admin quản lý yêu cầu trả hàng/đổi sản phẩm.
- Thêm quy trình tìm khách/đơn đã giao, giới hạn 24 giờ, duyệt yêu cầu và kiểm soát hàng trả/hàng đổi trong kho.
- Với món đổi có giá cao hơn, API tạo luồng QR và chỉ cho hoàn tất sau khi xác nhận đủ phần chênh lệch.
- Migration `20261207090000_return_exchange_management` đã áp dụng thành công. Migration bổ sung cấu trúc và mốc giao hàng lịch sử; không xóa dữ liệu cũ.

## Kiểm tra sau triển khai

- Build API, Admin test và Admin Dashboard: thành công.
- Ba container trên: healthy; Storefront vẫn healthy và không bị khởi động lại.
- HTTPS trả `200`: API readiness, `/dashboard/login`, `testadmin.geme.vn/login`, trang chủ `geme.vn` và `test.geme.vn`.
- API danh sách đổi trả trả `401` khi chưa đăng nhập, đúng yêu cầu xác thực.
- Migration được xác nhận hoàn tất trong `_prisma_migrations`.
- Không chạy bộ test tự động trong lần phát hành này.

## Quay lui và lưu trữ

- Bản trước cập nhật: `/opt/geme-staging/backups/return-exchange-20261207T094100Z`.
- Dump PostgreSQL: 86,892,071 byte; `pg_restore --list` đọc được 656 dòng mục; checksum đã xác minh.
- Các file nguồn bị thay trước triển khai: `source-config-before.tar.gz`; cấu hình Compose không đổi; image API/Admin cũ được gắn tag rollback riêng.
- Quay lui code/container: `bash /opt/geme-staging/backups/return-exchange-20261207T094100Z/rollback.sh`.
- Migration chỉ bổ sung cấu trúc nên script quay lui không xóa bảng hoặc yêu cầu khôi phục database. Dữ liệu yêu cầu mới (nếu có) được giữ lại.
- Các thư mục backup cũ được giữ nguyên. Bản backup mới đang nằm trên cùng VPS, không phải bản sao offsite.

## Ghi chú

- Không rebuild/restart Storefront, Aegis, PostgreSQL, Redis, SQL Server hoặc Caddy.
- Không cập nhật Git trong bước triển khai này.
