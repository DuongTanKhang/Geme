# ChatGPT Ads – đồng bộ theo trạng thái khả dụng

- Bản phát hành chatgpt-availability-20261215T040201Z (UTC).
- OpenAI trả 403 khi bật thay toàn bộ danh mục. Nguồn GEME được kiểm tra chỉ đọc có 0 sản phẩm và chưa có lượt tải.
- Bổ sung lựa chọn đồng bộ bằng trạng thái không khả dụng. Sản phẩm bỏ chọn được gửi với out_of_stock và is_ads_eligible=false; bản ghi có thể còn tại OpenAI. Kiểm tra nguồn riêng, không bật thay toàn bộ danh mục, chặn dữ liệu ngoài GEME.
- Kiểm thử local 12/12, build API và kiểm tra TypeScript Admin đạt. Build và health API/Admin/Admin Dashboard trên host đạt. Trang dashboard và health công khai trả 200.
- Chưa gửi tệp sản phẩm hoặc tạo quảng cáo trong lần triển khai này. Người quản trị xác nhận dấu vân tay và bật đồng bộ trong giao diện.
- Đã xác minh rollback mới gồm source, cấu hình, database dump và image, sau đó xóa rollback trước.