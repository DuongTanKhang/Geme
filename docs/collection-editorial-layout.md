# Collection Studio — bố cục editorial

Các thay đổi áp dụng qua renderer chung cho cả trang Collections, trang chi tiết và iframe xem trước. Bản nháp và bản đã xuất bản không bị ghi lại khi mở trang. Snapshot cũ thiếu `bannerHeight` tiếp tục dùng chế độ Tự động.

## Phạm vi mã nguồn

- `outputs/geme/app/collections.css` điều chỉnh bố cục, tỷ lệ, spacing và điều khiển trong phạm vi Collection.
- `outputs/geme/app/components/collection-renderer.tsx` xử lý khối rỗng, chiều cao banner và tỷ lệ rail.
- `outputs/geme/app/components/collection-look-rotation.tsx` thêm điều khiển nhóm và trạng thái tạm dừng của người xem.
- `outputs/geme/app/components/collection-interactions.tsx` giới hạn thao tác an toàn trong Preview và truyền cấu hình rail.
- `outputs/geme-admin/app/collection-block-editor.tsx` bổ sung trường Chiều cao banner trong tab Hiển thị.
- `outputs/geme-api/src/collections/collection-contract.ts`, `outputs/geme-admin/app/collection-contract.ts` và `outputs/geme/app/lib/collection-contract.ts` đồng bộ kiểu dữ liệu và bộ kiểm tra.
- `outputs/geme-api/scripts/e2e-collections.mjs`, `outputs/geme-api/src/collections/collection-contract.spec.ts`, `outputs/geme-api/src/collections/collections.integration.spec.ts` bổ sung fixture, kiểm tra hợp đồng và kiểu dữ liệu kiểm thử.
- `outputs/geme/e2e/collection-editorial.spec.ts`, `outputs/geme/e2e/collection-look.spec.ts`, `outputs/geme/e2e/collection-look-admin.spec.ts`, `outputs/geme/e2e/collection-premium.spec.ts` kiểm tra bố cục và tương tác.

## Bố cục và nguyên nhân

| Khối | Trước đây | Hiện tại |
| --- | --- | --- |
| Banner + sản phẩm | Hai hoặc ba cột chia hết chiều ngang, làm card quá lớn | Tối đa 330 px/card, căn giữa nhóm ít sản phẩm, tối đa 4 cột, 2 cột trên điện thoại |
| Ảnh phong cách + sản phẩm | Cột ảnh chiếm khoảng 55%, metadata tối thiểu 112 px và 140 px trên điện thoại nhỏ | Ảnh 45%, nội dung 55%, card tối đa 220 px, tối đa 2 cột; điện thoại đặt ảnh lên trước |
| Metadata | Tên một dòng và chiều cao dư trong khối nổi bật | Tên tối đa hai dòng, metadata tối thiểu 68 px hoặc 64 px trên điện thoại, giá vẫn có thể xuống dòng |
| Grid và rail | Tỷ lệ ảnh truyền từ Admin chưa được dùng trong card | Square, Portrait và Landscape áp dụng trong phạm vi Collection |
| Khối rỗng | Tiêu đề và khoảng đệm vẫn xuất hiện | Storefront bỏ cả section không có tham chiếu hợp lệ; Preview giữ khối và cảnh báo |
| Banner | Banner full-image/centered theo tỷ lệ ảnh, đôi khi quá cao | Có thêm mức chiều cao, giữ lựa chọn Tự động cho bố cục cũ |

Ảnh phong cách giữ `cover`/`contain` và điểm lấy nét. Hotspot được tính theo vùng ảnh sau khi áp dụng tỷ lệ và điểm lấy nét; điểm nằm ngoài vùng crop sẽ không xuất hiện. Card có giá khuyến mãi hoặc nội dung dài được phép giãn theo nội dung.

Điều khiển nhóm xuất hiện khi có hơn một nhóm. Nút trước/sau hoạt động cả khi tắt tự động hoặc bật giảm chuyển động. Tạm dừng của người xem được giữ khi rời chuột. Preview chỉ cho phép điều khiển nhóm và thử lại, vẫn chặn thao tác mua và yêu thích thật.

Chiều cao banner có bốn mức. Gọn hướng tới 260–320 px, Tiêu chuẩn 320–400 px và Lớn 400–480 px trên desktop. Banner chia cột cho phép nội dung làm khối cao thêm. Mobile dùng tỷ lệ ảnh và chiều cao nội dung tự nhiên. Khoảng đệm mặc định của mỗi section là 24 px mỗi đầu trên desktop và 16 px mỗi đầu trên mobile.

## Cấu hình gợi ý trong Admin

| Khối | Cách đặt |
| --- | --- |
| Khởi đầu mới | Chọn Banner, ảnh bên phải, Chiều cao banner Tiêu chuẩn. Đặt CTA trong phần nội dung banner và chọn đích liên kết. Nếu đang có CTA ở khối riêng, kiểm tra và ẩn khối riêng sau khi xác nhận bản nháp. |
| Mỗi ngày một nét riêng | Chọn Ảnh phong cách + sản phẩm, ảnh trái hoặc phải, 4 ô. Card sản phẩm mặc định vuông. Chọn tỷ lệ ảnh phong cách, điểm lấy nét và điểm tương tác trong phần ảnh. |
| Phong cách mang dấu ấn riêng | Chọn Lưới bộ sưu tập, kiểu Đều, 3 cột desktop và chọn 3 bộ sưu tập đã xuất bản. Ảnh ô dùng tỷ lệ 4:3. |
| The Green Edit | Chọn Banner + sản phẩm, giữ màu banner và màu khu sản phẩm riêng, 4 ô, 7 giây, chuyển mờ. Chọn nguồn bộ sưu tập và bật Dùng toàn bộ sản phẩm trong bộ sưu tập nếu muốn xoay toàn bộ nguồn. |
| Một món quà, một dấu ấn | Chọn Banner + sản phẩm, 2 ô hiển thị, chọn nguồn sản phẩm và banner. Nhóm 2 card được căn giữa. |
| Bảng màu của tự nhiên | Chọn Banner full-image hoặc centered, thử Gọn hoặc Tiêu chuẩn. Dùng Contain nếu cần thấy toàn ảnh, rồi kiểm tra Preview desktop/mobile. |

## Ảnh kiểm tra

Ảnh dùng dữ liệu fixture PostgreSQL cục bộ. Chúng không thể hiện dữ liệu hay trạng thái xuất bản trên production.

- [Feature desktop](../outputs/collection-studio-qa/editorial-feature-1440.png) và [mobile](../outputs/collection-studio-qa/editorial-feature-390.png)
- [Hai card desktop](../outputs/collection-studio-qa/editorial-feature-two-1440.png)
- [Shop the look desktop](../outputs/collection-studio-qa/editorial-shop-look-1440.png) và [mobile](../outputs/collection-studio-qa/editorial-shop-look-390.png)
- [Admin desktop](../outputs/collection-studio-qa/editorial-admin-desktop.png) và [Admin mobile preview](../outputs/collection-studio-qa/editorial-admin-mobile-preview.png)

## Kiểm chứng cục bộ

- Build API bằng TypeScript và build Next.js của Admin, Storefront hoàn tất.
- Type-check API, Admin và Storefront hoàn tất.
- 10 kiểm thử hợp đồng và quyền Collection API, 2 kiểm thử nhóm sản phẩm và 2 kiểm thử tích hợp PostgreSQL đã qua.
- Playwright Chromium đạt 19/19 bài kiểm tra ở 320, 375, 390, 768, 1024, 1280, 1440 và 1920 px. Bộ kiểm tra gồm Admin Preview, lưu chiều cao banner, điều khiển xoay, lỗi tải lại, phân trang, tên dài, giá gạch ngang, tỷ lệ ảnh và vị trí điểm tương tác.
- Bộ kiểm thử dùng PostgreSQL riêng, không truy cập hay xuất bản dữ liệu production. Các ảnh chụp là từ fixture.
- Storefront local tại cổng 3000 phục vụ CSS mới. Trang `/collections` của database local hiện trả 404 vì chưa có phiên bản trang tổng hợp được xuất bản. API `collections/public/landing` cũng trả 404. Không tự xuất bản dữ liệu này. Xem bản nháp qua Preview trong Collection Studio hoặc xuất bản khi đã kiểm tra nội dung.
- Kiểm thử sử dụng Chromium và sự kiện chạm mô phỏng. Chưa kiểm tra trên thiết bị di động vật lý hoặc production.
