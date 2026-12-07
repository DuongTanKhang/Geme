# Release: Admin bảo hành và bật đồng bộ POS365

- Thời gian: 07/12/2026, khoảng 14:16 giờ Việt Nam.
- VPS: `103.252.123.8`, Docker project `geme-staging`.
- Stack Caddy trên VPS hiện phục vụ `geme.vn`, `test.geme.vn`, `testadmin.geme.vn` và `geme.vn/dashboard`; cập nhật này vì vậy áp dụng lên các admin dùng chung API/database.
- Dịch vụ cập nhật: API, Admin test và Admin `/dashboard`. Storefront không rebuild/restart.

## Bảo hành

- Thêm migration `20261207000000_warranty_management` tạo bảng hồ sơ bảo hành và danh mục dịch vụ/phí.
- Build và cập nhật API, Admin test, Admin Dashboard. Migration đã áp dụng thành công.
- API, hai Admin và các dịch vụ nền đều healthy. HTTPS trả 200 cho `/dashboard/login`, `testadmin.geme.vn/login`, API readiness và trang chủ Storefront.

## POS365

- `POS365_ENABLED=true`: đồng bộ sản phẩm, tồn kho và ảnh đã bật.
- Compose nay chuyển rõ `POS365_ORDER_SYNC_ENABLED` vào API container; giá trị runtime được đặt `true`.
- Tại 14:16 giờ Việt Nam, 1 đơn đã đồng bộ, 1 đơn đang thử lại (137 lần); POS365 báo SKU của món Nhẫn Emerald đã hết hàng. Không tự sửa tồn kho hay ép tạo đơn trên POS.
- Hàng đợi ảnh đang xử lý catalog; còn khoảng 2.783 ảnh chờ tại lần kiểm tra gần nhất. Worker tiếp tục tự xử lý.

## Bản dự phòng và quay lui

- Bản dự phòng trước triển khai: `/opt/geme-staging/backups/warranty-admin-20261207T070219Z`.
- Có dump PostgreSQL 83 MB, danh sách `pg_restore` đọc được 636 mục, source/config trước cập nhật, checksum và image cũ.
- Thư mục quyền 700; dump quyền 600; checksum đã xác minh.
- Quay lui code/container: `bash /opt/geme-staging/backups/warranty-admin-20261207T070219Z/rollback.sh`. Migration chỉ thêm bảng; kịch bản quay lui không xóa dữ liệu mới.
- Dịch vụ backup Restic toàn đĩa đang lỗi do khóa kho lưu trữ cũ từ host `gemesupi`. Bản dump triển khai này nằm trên cùng VPS, chưa phải bản sao offsite.

## Ghi chú triển khai

- Docker trên VPS chưa cài Buildx; Compose dùng builder mặc định và build thành công.
- Chưa triển khai Storefront, chưa cập nhật Git.
