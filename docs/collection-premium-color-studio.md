# Collection Studio — Banner, rotation và Color Studio

## Sử dụng
1. Mở Sản phẩm → Collection Studio → chọn bộ sưu tập → Bố cục chi tiết.
2. Thêm Banner bộ sưu tập hoặc Banner + sản phẩm. Trong Nội dung chọn ảnh desktop/mobile, điểm tập trung, mẫu banner và liên kết CTA.
3. Với Banner + sản phẩm, chọn nguồn thủ công hoặc bộ sưu tập, nhập tổng sản phẩm luân phiên, chọn số ô 1–4, thời gian 5/7/10/15 giây và hiệu ứng. Với nguồn bộ sưu tập có thể bật dùng toàn bộ. Trang tổng hợp không có nguồn bộ sưu tập hiện tại.
4. Trong Hiển thị, mở Màu banner và Màu khu sản phẩm. Chọn màu có sẵn, màu tùy chỉnh hoặc gradient. Bảng màu hỗ trợ kéo, phím mũi tên, hue, saturation, brightness, HEX và độ đục. Gradient có 2–3 màu, góc và vị trí.
5. Mở Màu chữ hoặc Màu CTA để chỉnh riêng. Dùng màu tự động khi cảnh báo tương phản xuất hiện. Nút Dùng màu mặc định chỉ đặt lại màu của vùng tương ứng.
6. Kiểm tra Desktop/Mobile, lưu nháp và chủ động đăng khi sẵn sàng. Lịch sử có thể khôi phục về bản nháp.

## Hành vi
- Banner 38/62 trên desktop, ảnh trên và nội dung dưới trên mobile. Màu banner và khu sản phẩm được lưu độc lập.
- Rotation dùng chung với Shop the Look. 40 sản phẩm và 4 ô tạo 10 nhóm, 7 giây/nhóm. Chỉ 4 thẻ được render, dữ liệu được phân trang 24 và tải nhóm kế tiếp khi cần.
- Snapshot cũ vẫn hợp lệ. Khối cũ thiếu rotation hiển thị tĩnh và có thể bật cấu hình mới. Lưới cũ trên 4 cột được giới hạn khi hiển thị và có cảnh báo trong Admin.
- Màu chỉ nhận HEX và số đã kiểm tra. Màu tự động tính tương phản, thêm lớp nền hỗ trợ khi cần. Màu chữ/CTA tùy chỉnh thiếu tương phản sẽ chặn đăng.
- Không thay dữ liệu sản phẩm, giá, tồn hay tự đăng bộ sưu tập.

## Kiểm thử
- API unit 176/176; contract và PostgreSQL integration 10/10; Redis security 6/6.
- Storefront regression 19/19, Admin 26/26, Playwright toàn bộ 22/22 trên PostgreSQL thử nghiệm riêng.
- Build API, Admin, Storefront thành công. Contract ba ứng dụng kiểm tra bằng node scripts/sync-collection-contract.mjs --check.
- Fixture 40 sản phẩm, trang thứ hai 16 sản phẩm, 14 truy vấn, JSON 14.958 byte. Shop the Look: 24/24/4 thẻ, 17/16/16 truy vấn, 22.368/22.398/3.800 byte.
- Ảnh minh họa kiểm thử trong outputs/collection-studio-qa/premium-*.png dùng dữ liệu fixture, không phải sản phẩm production.

## Ảnh kiểm thử

- [Color Studio](../outputs/collection-studio-qa/premium-color-studio.png)
- Banner [desktop](../outputs/collection-studio-qa/premium-banner-1440.png) và [mobile](../outputs/collection-studio-qa/premium-banner-390.png)
- Banner + sản phẩm [desktop](../outputs/collection-studio-qa/premium-feature-1440.png) và [mobile](../outputs/collection-studio-qa/premium-feature-390.png)
