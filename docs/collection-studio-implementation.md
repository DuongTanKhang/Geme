# GEME Collection Studio — kiểm thử và bàn giao

## Kết quả

Đã triển khai luồng Collection Studio trên local: draft → preview có token ngắn hạn → publish revision → Storefront. Migration chỉ thêm bảng/quan hệ, không sửa hàng hóa hiện hữu và không seed collection mẫu lên production.

Landing `/collections` và detail `/collections/[slug]` nhận layout đã publish từ API. Detail có phân trang, sắp xếp và bộ lọc tùy chọn. Menu chỉ bật khi landing và collection công khai tồn tại. Draft/hidden/preview không có trong sitemap. Ẩn/xóa collection không xóa sản phẩm.

## Dữ liệu và quyền

API lưu draft độc lập với immutable published revision. Publish dùng transaction, version check trả 409 nếu draft đã thay đổi ở tab khác. Giá, ảnh, tồn và khả năng bán được hydrate từ Product gốc mỗi lần đọc; revision chỉ giữ layout, metadata, thứ tự và product IDs. Migration mới là `outputs/geme-api/prisma/migrations/20261224010000_collection_studio/migration.sql`.

Quyền API tách `collections.read`, `collections.write`, `collections.manage-layout`, `collections.publish`, `collections.delete` và `catalog.read`. Preview token được hash ở DB, giới hạn scope, hết hạn sau 15 phút. Trang preview trả `no-store` và `noindex`. Iframe, CSP và postMessage dùng origin allowlist.

## API

- `GET/POST /admin/collections`; `GET/PUT/DELETE /admin/collections/:id`
- `POST /admin/collections/:id/publish`, `/hide`, `/restore`; `GET /admin/collections/:id/revisions`
- `GET/PUT /admin/collections/landing`; `POST /admin/collections/landing/publish`, `/restore`; `GET /admin/collections/landing/revisions`
- `POST /admin/collections/preview`, `/references`
- `GET /collections/public/menu-status`, `/landing`, `/preview/:token`, `/`
- `GET /collections/public/:slug` và `/products` hỗ trợ page/sort, nhóm và danh mục khi được bật

## 14 block

`page-heading`, `rich-text`, `collection-grid`, `collection-banner`, `collection-feature`, `product-grid`, `product-rail`, `shop-the-look`, `product-spotlight`, `image-text`, `editorial-mosaic`, `video`, `divider`, `related-collections`.

Mỗi block có ID, cờ bật/tắt, phạm vi desktop/mobile, theme, chiều rộng, căn chỉnh, khoảng cách và scale chữ. Cấu hình xác thực typed/discriminated union ở API. Admin có danh sách, tạo/sửa/nhân bản/xóa, chọn và sắp SKU theo trang, rules/hybrid, upload media, inspector, thứ tự kéo thả và nút bàn phím, preview chung renderer Storefront. Landing và từng collection có draft/layout riêng. Không có seed năm collection mẫu.

Cách dùng: Admin → Sản phẩm → Collection Studio → tạo bộ sưu tập → điền metadata/SKU → tab Bố cục chi tiết để thêm và xếp block → Xem trước → Lưu nháp → Đăng thay đổi. Với trang tổng hợp, mở trình chỉnh bố cục từ trang Studio. Có thể lọc rules theo nhóm/danh mục/đá/tag mới/tồn; manual pin được ưu tiên trong hybrid.

## Kiểm thử local

- Prisma validate và deploy đủ 91 migration lên DB Docker cục bộ cô lập, gồm migration Collection mới.
- API build và `tsc --noEmit`: pass.
- API unit/contract/security: 176/176 pass.
- Collection contract + permission + PostgreSQL integration: 6/6 pass trên DB cô lập.
- Admin Next build: pass, TypeScript trong build pass.
- Storefront Next build: pass, gồm các route collections và preview.
- Storefront hồi quy pricing/registration/SEO/home-favorites: 11/11 pass; policy renderer 4/4 pass bằng tsx runner từ workspace.
- Playwright toàn Storefront với DB PostgreSQL fixtures: 9/9 pass. Bài mới kiểm tra đủ 14 block, desktop/mobile, detail, sort/filter, hidden/unknown 404 và sitemap.
- Chrome QA trực tiếp cũng chạy Admin list/editor, preview iframe, chuyển preview mobile, landing, detail và overflow. Ảnh được lưu trong thư mục QA bên dưới.
- Contract sync check và `git diff --check`: pass.
- Lighthouse không chạy được vì package/CLI Lighthouse không có trong môi trường hiện tại. Không có số INP từ field data.

## Đo hiệu năng và giới hạn phép đo

Phép đo dùng Chrome production build, fixture cô lập gồm 8 sản phẩm và 4 collection. Đây không phải số liệu production hay dataset lớn. Prisma extension đếm model operations, không phải SQL statements: 8 lần hydrate product tuần tự là 17 operations/173 ms; hydrate theo batch là 2 operations/9 ms. `publicLanding` là 11 operations, 40 ms và response 11,722 bytes. Năm HTTP request đo 28–97 ms, cùng response 11,722 bytes.

Ở width 320–1920, không có overflow, CLS = 0, LCP đo được 204–712 ms. Resource transfer fixture khoảng 11.6–14.4 MB do các ảnh PNG fixture lớn được phục vụ qua media proxy, nơi Next optimizer hiện được bypass có chủ ý. Next image props và lazy loading không chuyển proxy thành optimizer. Cần đo lại với media CDN/ảnh đã nén đại diện trước khi suy ra tải production.

## Ảnh Chrome

- [Admin danh sách](../outputs/collection-studio-qa/admin-list.png)
- [Admin chi tiết](../outputs/collection-studio-qa/admin-collection.png)
- [Admin preview bố cục](../outputs/collection-studio-qa/admin-layout.png)
- [Storefront landing desktop](../outputs/collection-studio-qa/storefront-landing-desktop.png)
- [Collection detail desktop](../outputs/collection-studio-qa/storefront-detail-desktop.png)
- [Collection detail mobile](../outputs/collection-studio-qa/storefront-detail-mobile.png)

## Chưa thực hiện

Chưa deploy, publish nội dung production, commit hay push. Lighthouse chưa chạy do công cụ vắng mặt. Chưa benchmark trên lượng dữ liệu/ảnh production. Migration và endpoint cần được deploy trước khi mở tính năng trên host.
