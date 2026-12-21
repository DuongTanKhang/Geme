# Đồng bộ danh mục GMC

Worker mặc định tắt. Để chạy, cấu hình `GMC_CATALOG_DATA_SOURCE_ID` trỏ tới nguồn API chính dành riêng cho GEME, ngôn ngữ `vi`, nhãn `VN`, quốc gia `VN`. Bật `GMC_CATALOG_AUTOSYNC_ENABLED=true` và cấu hình Redis qua `REDIS_URL`. Các biến OAuth và Merchant ID dùng cấu hình GMC hiện có.

Worker kiểm tra mỗi 5 phút, tối đa 50 mã mỗi lượt. Chỉ thêm mã chưa khớp SKU/đường dẫn duy nhất và cập nhật giá, tồn của mã thuộc nguồn API đã cấu hình. Không xóa sản phẩm hoặc thay đổi dữ liệu bán hàng trên GEME. Lượt gửi và kết quả được ghi trong nhật ký kiểm toán. Sau khi gửi, hệ thống chờ Google xử lý trước khi thử lại cùng nội dung.

Mô tả gửi Google ưu tiên nội dung đã lưu, sau đó dùng tên, danh mục, loại đá và chất liệu hiện có. Trang quản trị có thể tra giá POS365 theo SKU duy nhất; giá đề xuất cần được cập nhật và xác nhận trên GEME trước khi đồng bộ. POS365 cần được cấu hình để tra giá.

Xem trạng thái worker và lỗi Google tại GMC → Sản phẩm hoặc Tổng quan. Việc Google tiếp nhận dữ liệu chưa bảo đảm sản phẩm được duyệt hiển thị.
