# Phát hành Điều khoản sử dụng

- Release `policy-terms-20261222t095559` đã triển khai trên host phục vụ geme.vn.
- Phạm vi 14 tệp nguồn API, Admin và Storefront. Đã đối chiếu phiên bản nguồn trên host trước khi cập nhật.
- Backup nguồn và các image quay lui tại `/opt/geme-staging/backups/policy-terms-20261222t095559`. Đã kiểm tra archive và checksum.
- Build và khởi động lại API, Admin, Storefront thành công. Cả ba báo healthy.
- Health API thành công. Trang Điều khoản sử dụng hiển thị. API công khai trả DRAFT với nội dung rỗng.
- Truy cập danh sách chính sách không đăng nhập trả 401. Đường dẫn không hợp lệ trả 404. Trang đăng ký trả 200.
- Không chạy migration, seed, sửa dữ liệu chính sách hoặc công bố văn bản.
- Chưa thao tác lưu/công bố bằng tài khoản Admin trên host.
