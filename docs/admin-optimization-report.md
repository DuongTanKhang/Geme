# GEME Admin — Báo cáo kiểm tra và tối ưu

## Phạm vi

Thực hiện trên checkout hiện tại, giữ các thay đổi có sẵn. Không triển khai, commit, push, sửa dữ liệu production hoặc thay đổi Shopee, Meta, Facebook và Instagram. Không sửa SKU NSSREM103.

## Thay đổi đã thực hiện

| Nhóm | Nguyên nhân và thay đổi |
| --- | --- |
| Google | Compose production thiếu biến Google Ads và GMC ở API. Bổ sung đường truyền cấu hình phía server, giữ các cờ ghi mặc định tắt. Thêm kiểm tra kết nối bằng yêu cầu đọc có timeout, cache ngắn, chống gọi trùng và thông báo đã lọc thông tin nhạy cảm. |
| POS offline | Quyền offline dựa trên grant ký, gắn tài khoản và thiết bị, có hạn sử dụng. Tách snapshot và hàng đợi theo tài khoản/thiết bị. Shell offline không chứa HTML quản trị cá nhân. Giữ đơn chờ và khóa quyền khi đăng xuất. API kiểm tra lại quyền và dùng khóa chống tạo trùng khi gửi. |
| Đơn hàng | Dùng phân trang, tìm kiếm và lọc phía API, sắp xếp ổn định. Lọc ngày theo giờ Việt Nam. Chi tiết tải theo ID. Xuất theo bộ lọc bằng các lô có tiến độ và hủy, tải thư viện Excel khi cần. |
| Sản phẩm | Dùng trang dữ liệu nhẹ, tải chi tiết khi sửa. SKU khi tạo bài đăng được tìm theo danh mục và từng trang trong kho. Tách dữ liệu trang danh sách khỏi snapshot POS. Giữ cơ chế đồng bộ theo sự kiện và bỏ phản hồi cũ khi đổi truy vấn. |
| Kho | Lọc và chọn nhóm trước khi lấy chi tiết kho. Tổng kho tính riêng. Các nhóm cần đối chiếu vật phẩm theo khối lượng vẫn cần đọc thêm dữ liệu, nên chi phí truy vấn còn đáng kể. |
| Bảo hành, đổi trả, đánh giá, khuyến mãi | Thêm phân trang phía server và giữ đường đọc cũ. Khuyến mãi cập nhật, sao chép và xóa qua API rồi tải lại trang. Kiểm tra trang cuối và bộ lọc bằng 525 bản ghi giả. |
| Báo cáo | Tách lỗi giữa các phần, bỏ phản hồi cũ khi đổi kỳ và trì hoãn chi tiết khách hàng ngoài màn hình. Báo cáo tổng hợp vẫn còn nhiều truy vấn đồng thời. |
| Giao diện | Giới hạn tải ảnh sản phẩm đồng thời, thêm hủy và tái sử dụng ảnh tải thành công khi thử lại. Poll lịch và POS365 theo trạng thái tab, có thời gian chờ tăng khi lỗi. Điều hướng bằng URL, hỗ trợ Back/Forward và cảnh báo bản nháp ở Collection Studio, blog và sản phẩm. |
| Collection và CI | Tái sử dụng phiên đăng nhập QA trong các test phù hợp, kiểm tra HTTP và dữ liệu trả về. Giữ kiểm thử luân phiên sáu thẻ, 40 sản phẩm và qua ranh giới trang. |

Các điểm sửa chính nằm ở `deploy/production/`, `outputs/geme-api/src/ads-reporting/`, `outputs/geme-api/src/commerce/`, `outputs/geme-api/src/operations/`, `outputs/geme-api/src/warranty/`, `outputs/geme-admin/app/`, `outputs/geme-admin/lib/`, `outputs/geme-admin/public/sw.js`, `outputs/geme/e2e/` và `.github/workflows/ci.yml`. Các script đo và kiểm tra nằm trong `outputs/geme-api/scripts/`.

## API và dữ liệu

Các chế độ phân trang là tùy chọn, giữ các đường đọc cũ cho consumer hiện có. Chế độ chọn SKU dùng `inventory/list?picker=true` với loại, danh mục, từ khóa và trang. Dữ liệu chi tiết tiếp tục được tải riêng trước khi lưu. Phân trang khuyến mãi dùng tham số `page` trên API hiện có.

Không thêm migration, index hoặc thay đổi schema. Không đổi công thức giá vốn, doanh thu, tồn kho hay nội dung sản phẩm. Có thể hoàn tác riêng các thay đổi mã nguồn của đợt này sau khi đối chiếu các thay đổi có sẵn trong checkout. Khi quay lại phiên bản trước, các đơn POS chưa đồng bộ cần được xử lý qua phiên bản hỗ trợ cùng định dạng hàng đợi.

## Benchmark cục bộ

PostgreSQL 17 trong container riêng, 6.000 sản phẩm giả gồm nhiều loại và đơn vị, 2.000 khách, 4.000 đơn và 801 khoản hoàn tiền. Số liệu là thời gian gọi trực tiếp service sau một lần làm nóng, mỗi phép đo 5 lượt. p95 ở đây là ước lượng từ mẫu nhỏ. Không dùng số này làm cam kết hiệu suất production.

| Truy vấn | p50 / p95 (ms) | Payload (byte) | Số query |
| --- | ---: | ---: | ---: |
| Danh sách sản phẩm cũ | 122 / 177 | 4.831.281 | 8 |
| Trang sản phẩm 25 | 19 / 25 | 21.183 | 14 |
| Kho cũ, tối đa 5.000 | 124 / 205 | 3.666.647 | 13 |
| Trang kho 10 | 184 / 202 | 179.717 | 26 |
| Đơn cũ, tối đa 500 | 50 / 66 | 790.527 | 8 |
| Trang đơn 25 | 11 / 14 | 12.746 | 6 |
| Danh sách khách cũ | 20 / 23 | 920.671 | 1 |
| Trang khách 25 | 15 / 21 | 7.866 | 7 |
| Báo cáo tổng hợp | 59 / 64 | 8.936 | 16 |
| Báo cáo lợi nhuận gộp | 15 / 16 | 3.343 | 1 |

Các phép đo danh sách và kho dùng bộ fixture trước khi thêm đơn hàng. Số query có thể thay đổi theo dữ liệu quan hệ. Trang sản phẩm giảm khoảng 99,6% payload, trang kho giảm khoảng 95,1% so với đường đọc cũ được đo. Trang kho vẫn quét metadata toàn bộ và có thể lấy nhiều vật phẩm để đối chiếu khối lượng. EXPLAIN ANALYZE cho truy vấn 25 ID đơn dùng index hiện có và incremental sort, thời gian thực thi 0,14 ms. Truy vấn sắp xếp ID sản phẩm trên fixture 6.000 dòng dùng sequential scan và top-N sort, khoảng 2,26 ms. Chưa có cơ sở thêm index mới.

## Kiểm thử

- Prisma generate và build TypeScript API đạt.
- Admin type-check và production build đạt. Storefront production build đạt.
- API 179/179, Admin 82/82, security với Redis cô lập 10/10, PostgreSQL integration 28/28.
- Playwright Storefront và Admin 35/35 ở lượt chạy trước thay đổi cuối. Lượt kiểm tra bổ sung cảnh báo bản nháp và chọn SKU đạt 1/1 sau khi sửa chờ đăng nhập và locator.
- Kiểm tra khuyến mãi 525 bản ghi và kiểm tra tìm SKU trên PostgreSQL QA đều đạt.
- Compose local, staging và production qua kiểm tra cấu hình với biến giả. Git diff --check đạt.
- Chưa chạy GitHub Actions từ remote. Không có thay đổi được push lên GitHub.

## Cấu hình production

Đặt trong môi trường server các biến `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_ADS_REFRESH_TOKEN`, `GOOGLE_ADS_CUSTOMER_ID`, `GOOGLE_ADS_LOGIN_CUSTOMER_ID`, `GOOGLE_ADS_ALLOWED_CUSTOMER_IDS`, `GOOGLE_ADS_API_VERSION`, `GMC_REFRESH_TOKEN`, `GMC_MERCHANT_ID`, `GMC_CATALOG_DATA_SOURCE_ID`. Customer Match cần thêm `GOOGLE_DATA_MANAGER_REFRESH_TOKEN` và `GOOGLE_CUSTOMER_MATCH_ENABLED` khi đã đủ quyền.

Giữ `GOOGLE_ADS_MUTATIONS_ENABLED`, `GOOGLE_ADS_SENSITIVE_DATA_ENABLED`, `GOOGLE_ADS_BILLING_OPERATIONS_ENABLED`, `GMC_CATALOG_AUTOSYNC_ENABLED`, `GMC_MUTATIONS_ENABLED`, `GMC_SENSITIVE_OPERATIONS_ENABLED`, `GMC_CATEGORY_VISIBILITY_SYNC_ENABLED` ở trạng thái tắt trừ khi có chủ đích bật. `GMC_CATEGORY_VISIBILITY_ROOT_SLUGS` chỉ cần khi sử dụng phạm vi đồng bộ danh mục. Sau cấu hình, kiểm tra kết nối bằng thao tác đọc trong Admin. Không ghi secret vào Git.

## Phần còn cần xác minh

- Chưa kiểm tra thông tin xác thực thật trên host của Google, Gmail, POS365, SePay và ChatGPT Ads. Chưa gửi thư, đơn, thanh toán, hoàn tiền hay thay đổi quảng cáo ra ngoài.
- Chưa chạy đầy đủ ma trận quyền cho từng thao tác của mọi vai trò và mọi module. Chưa kiểm thử trình duyệt đầy đủ cho đổi tài khoản, hết hạn, mất phản hồi và nhiều tab của POS offline.
- Chưa có cache báo cáo phía server với cơ chế vô hiệu hóa theo mọi giao dịch. Cần đo và tách các truy vấn tổng hợp trước khi bật cache dài hơn.
- Chưa chuyển toàn bộ picker đơn hàng, khuyến mãi và hồ sơ giá sang tìm kiếm phía server. Một số luồng còn tải danh mục tóm tắt.
- Giới hạn upload và retry đã áp dụng cho luồng ảnh sản phẩm, chưa bao phủ mọi form blog, banner, tài liệu và media biến thể. Tiến độ hiện ở mức tổng.
- Chưa đo đầy đủ bộ nhớ trình duyệt, số request khi chuyển tab và thời gian thao tác UI trên dữ liệu lớn. Chưa xác minh riêng từng luồng xuất bản, khôi phục và xung đột trên host.
