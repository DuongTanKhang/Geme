# Shop the look trong Collection Studio

Khối **Ảnh phong cách + sản phẩm** giữ nguyên ảnh, vị trí, điểm tương tác và nguồn sản phẩm. Cấu hình chuyển nhóm nằm trong bản nháp của từng khối. Khối cũ chưa có cấu hình tiếp tục hiển thị tĩnh cho đến khi người quản trị bật cấu hình mới.

## Cách chỉnh

1. Vào **Sản phẩm → Collection Studio**, mở bộ sưu tập hoặc bố cục trang Collections.
2. Chọn **Bố cục chi tiết**, sau đó chọn khối **Ảnh phong cách + sản phẩm**.
3. Trong **Nguồn sản phẩm**, chọn thủ công, một bộ sưu tập hoặc bộ sưu tập hiện tại. Trang Collections tổng hợp không có bộ sưu tập hiện tại.
4. Với nguồn bộ sưu tập, nhập **Tổng sản phẩm luân phiên** hoặc bật **Dùng toàn bộ sản phẩm trong bộ sưu tập**. Với nguồn thủ công, thứ tự sản phẩm đã chọn quyết định thứ tự chuyển nhóm.
5. Trong **Bố cục & chuyển sản phẩm**, chọn 1–4 ô, bật hoặc tắt tự chuyển, chọn 5/7/10/15 giây và hiệu ứng. Mặc định cho khối mới là 4 ô, 7 giây và mờ dần.
6. Kiểm tra preview Desktop và Mobile. Nút trước, sau và tạm dừng chỉ điều khiển preview. Lưu nháp trước khi đăng nếu muốn đưa thay đổi lên website.

## Minh họa 10 sản phẩm, 4 ô, 7 giây

| Thời điểm | Các sản phẩm hiển thị |
| --- | --- |
| 0 giây | 1, 2, 3, 4 |
| 7 giây | 5, 6, 7, 8 |
| 14 giây | 9, 10, 1, 2 |
| 21 giây | 1, 2, 3, 4 |

Khi số sản phẩm không vượt số ô, mỗi sản phẩm chỉ xuất hiện một lần và không tự chuyển. Chuyển cảnh chỉ thay một lưới. Tương tác, tab ẩn, chế độ giảm chuyển động và vị trí ngoài màn hình sẽ tạm dừng tự chuyển.

## Phân trang và quyền truy cập

API trả tối đa 24 sản phẩm mỗi trang cho khối có cấu hình chuyển. Trình duyệt chỉ dựng số thẻ đang hiển thị và tải trang cần thiết, kể cả khi chuyển ngược về nhóm cuối. API công khai đọc khối từ phiên bản đã xuất bản. Preview đọc snapshot theo token có hạn sử dụng và trả dữ liệu không lưu cache. Nếu tải nhóm mới thất bại, nhóm hiện tại được giữ lại để thử lại.

Trong kiểm thử PostgreSQL cô lập với 100 sản phẩm, các trang bắt đầu ở vị trí 0, 24 và 96 lần lượt trả 24, 24 và 4 sản phẩm. Phản hồi JSON đo được khoảng 22,4 KB, 22,4 KB và 3,8 KB, với 17, 16 và 16 truy vấn SQL. Số liệu phụ thuộc dữ liệu và quan hệ thực tế của sản phẩm.

## Danh sách tệp bàn giao

### Đã sửa

- .github/workflows/ci.yml
- outputs/geme-admin/app/collection-block-editor.tsx
- outputs/geme-admin/app/collection-contract.ts
- outputs/geme-admin/app/collection-studio.tsx
- outputs/geme-api/scripts/e2e-collections.mjs
- outputs/geme-api/scripts/e2e-server.mjs
- outputs/geme-api/src/collections/collection-contract.spec.ts
- outputs/geme-api/src/collections/collection-contract.ts
- outputs/geme-api/src/collections/collections.controller.ts
- outputs/geme-api/src/collections/collections.integration.spec.ts
- outputs/geme-api/src/collections/collections.service.ts
- outputs/geme/app/collections-preview/[token]/page.tsx
- outputs/geme/app/collections.css
- outputs/geme/app/collections/[slug]/page.tsx
- outputs/geme/app/collections/page.tsx
- outputs/geme/app/components/collection-interactions.tsx
- outputs/geme/app/components/collection-renderer.tsx
- outputs/geme/app/lib/collection-contract.ts
- outputs/geme/app/lib/collections-api.ts
- outputs/geme/e2e/collections.spec.ts
- outputs/geme/e2e/home-rail.spec.ts
- outputs/geme/package.json

### Đã thêm

- outputs/geme/app/api/collection-look/route.ts
- outputs/geme/app/components/collection-look-rotation.tsx
- outputs/geme/app/lib/collection-look-groups.ts
- outputs/geme/e2e/collection-look-admin.spec.ts
- outputs/geme/e2e/collection-look.spec.ts
- outputs/geme/scripts/collection-look.test.mjs
- docs/collection-shop-the-look-rotation.md
- outputs/collection-studio-qa/shop-the-look-20260929-desktop.png
