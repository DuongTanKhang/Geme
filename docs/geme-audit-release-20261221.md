# Báo cáo kiểm tra GEME — 21/12/2026

## Kết luận

**Chưa đề xuất phát hành.** Các bản sửa nằm trong checkout hiện tại. Chưa triển khai host, chưa commit, push hoặc mở PR. Còn thiếu kiểm tra duyệt chính thức của SKU thực, Lighthouse và QA đầy đủ từng trang. Cổng kiểm tra phát hành yêu cầu manifest và lockfile được commit.

## Mốc và phạm vi

- Branch `main`, HEAD `47f0b9408eacba57a33cbf165c9eeaff43c85022`. Mốc audit trùng HEAD, nhưng working tree có nhiều thay đổi và file chưa theo dõi từ trước. Không reset, clean hoặc ghi đè các thay đổi đó.
- Local Windows, Node 22.19, PostgreSQL 17 cô lập với dữ liệu giả. Build API, storefront và admin riêng. Không chạy migration trên host, không sửa SKU thật, không gửi đơn hoặc webhook thật.
- GET công khai tải thấp trên `geme.vn` tìm NSSREM103 trả một sản phẩm ACTIVE, tên hiện tại là “Nhẫn Emerald”, slug `nhan-emerald-nssrem103`. Chưa có bằng chứng từ API công khai về lịch sử duyệt hoặc revision đang chạy. Người có quyền cần đối chiếu hồ sơ duyệt trong admin. Không sửa bản ghi thực.

## Nguyên nhân và sửa đổi

| Hạng mục | Kết quả |
|---|---|
| Xuất bản | Public list, detail, sitemap và checkout dùng trạng thái ACTIVE cùng điều kiện danh mục hiển thị. Khi lấy lại chi tiết trang danh mục, kiểm tra trạng thái và visibility lần nữa để tránh cache cũ. Test bản nháp, ACTIVE và ẩn sau khi thêm giỏ. Không hardcode SKU. |
| CSP | Giới hạn nguồn Google Analytics/Tag Manager theo host cụ thể ở storefront, giữ nonce, cấm eval và event handler; admin giữ chính sách riêng. Test CSP chung. |
| Dependency | Nâng BullMQ lên 6.9.0, lockfile dùng semver đã vá advisory GHSA-rfgr-cjwv-66j6. Audit production API, admin và storefront không báo lỗ hổng tại thời điểm chạy. |
| Đổi trả | Tách điều kiện thời hạn 24 giờ thành hàm dùng chung. Test thời điểm cố định, sát hạn, quá hạn, thiếu ngày giao và trạng thái không hợp lệ. Bổ sung deliveredAt trong fixture tích hợp. |
| Trang chủ | Endpoint top 8 dùng dữ liệu bán hoặc cờ nổi bật, không dùng danh sách mới nhất làm kết quả được yêu thích. Bỏ tải tối đa 500 sản phẩm để lấy 8. Footer bỏ liên kết mạng xã hội không hợp lệ. |
| Danh mục | Tính cây danh mục một lần cho mỗi facet thay vì mỗi sản phẩm, giữ thứ tự và kết quả trên fixture đối chứng. Đọc lại chi tiết có kiểm tra visibility. Phần lọc và sort phức tạp vẫn chạy ở Node trên tập tối đa 20.001 dòng, chưa hoàn tất đẩy toàn bộ xuống SQL. |
| Smoke | Thêm Playwright và job CI với PostgreSQL riêng. Seed chỉ chấp nhận database `geme_e2e_ci` trên loopback, từ chối dữ liệu có sẵn. Kiểm tra tìm kiếm, PDP, giỏ, trang thanh toán, COD qua API, gửi lại cùng khóa, duyệt/ẩn và trả hàng qua API. Chặn request bên ngoài trong trình duyệt. |

Các file chính nằm tại `outputs/geme-api/src/commerce`, `src/operations`, `src/queue`, `outputs/geme/app`, `outputs/geme/security`, `scripts/security-csp.test.mjs` và `.github/workflows/ci.yml`. Benchmark ở `outputs/geme-api/scripts/audit-catalog-benchmark.ts`.

## Đối chứng danh mục

PostgreSQL 17 cô lập, 6.000 sản phẩm giả, 12 danh mục con, một phần bản ghi ẩn và có biến thể. Baseline đọc trực tiếp từ commit audit, cùng fixture và tiến trình. Mỗi trường hợp có 3 lần mỗi phiên bản. Cột thời gian là thời gian service bằng ms, cold và trung bình hai lần warm. Số query là cold/warm. Không phải thời gian HTTP hoặc p95.

| Ca | Trước cold / warm | Sau cold / warm | Query trước | Query sau |
|---|---:|---:|---:|---:|
| Không lọc | 480,5 / 87,0 | 200,9 / 75,9 | 17/11 | 17/11 |
| Danh mục | 146 / 29,2 | 122,1 / 16,2 | 16/11 | 16/11 |
| Kết hợp | 109,5 / 26,6 | 95,6 / 11,2 | 16/11 | 16/11 |
| Tên có dấu | 229,4 / 106,8 | 153,5 / 76,8 | 16/11 | 16/11 |
| Tên không dấu | 193,8 / 99,2 | 184,6 / 87,6 | 17/11 | 17/11 |
| SKU | 150,6 / 46,6 | 137,1 / 34,9 | 16/11 | 16/11 |
| SKU biến thể | 155 / 51,9 | 115,9 / 36,8 | 16/11 | 16/11 |
| Trang 2 | 166,5 / 73,3 | 154,8 / 60,5 | 16/11 | 16/11 |
| Trang sâu | 173,2 / 76,3 | 142,6 / 62,5 | 17/11 | 17/11 |
| Giá | 123,9 / 36,8 | 125,6 / 25,0 | 16/11 | 16/11 |
| Rỗng | 143,5 / 39,5 | 154,4 / 58,7 | 6/1 | 6/1 |

11/11 ca khớp ID, thứ tự, total và facet. Ca rỗng chậm hơn, ca giá cold tăng nhẹ. Số query chưa giảm trong phép đo này. EXPLAIN SELECT trên fixture cho Limit → Incremental Sort → Index Scan, 5.647 hàng, 332 shared hits, 0 reads, 3,528 ms. Không thêm index. Các lần warm dùng cache ứng dụng 2 giây. Không đo RSS, lượng hàng truyền qua mạng hay p95 do mẫu nhỏ.

## Ma trận kiểm thử

PASS chỉ áp dụng cho ca được ghi. BLOCKED nghĩa là chưa có bằng chứng kiểm thử chức năng đầy đủ.

| Trang / vai trò | Thiết bị, dữ liệu, thao tác | Kết quả |
|---|---|---|
| `/` khách | Desktop/mobile, tải trang với dữ liệu giả; endpoint top N | PASS render/service, BLOCKED kiểm tra hình ảnh và Lighthouse |
| `/san-pham` khách | Desktop Edge, tìm SKU giả, mở kết quả | PASS Playwright |
| `/san-pham` khách | Bộ lọc, sort, trang 2, trang sâu, tiếng Việt và biến thể | PASS đối chứng service, BLOCKED thao tác trình duyệt toàn bộ |
| `/da-quy`, `/new-arrivals` khách | Render desktop/mobile với dữ liệu giả | PASS render, BLOCKED thao tác bộ lọc |
| `/san-pham/[slug]` khách | PDP có hàng, thêm giỏ; draft và ẩn qua API | PASS smoke desktop và integration |
| Giỏ, `/thanh-toan` khách | Mở giỏ, sang trang thanh toán, COD và gửi lại qua API | PASS phần nêu trên, BLOCKED nhập bản đồ và gửi COD qua UI |
| Thanh toán QR | Fixture và test quy tắc QR, thời hạn, trạng thái | PASS unit, BLOCKED luồng ngân hàng sandbox |
| Blog, cẩm nang, giới thiệu, liên hệ | Render desktop/mobile và redirect | PASS smoke, BLOCKED QA nội dung và chính sách từng URL |
| Robots, sitemap, metadata | SEO unit và test sitemap | PASS test tự động, BLOCKED rà toàn bộ liên kết thực |
| Đăng ký, đăng nhập, tài khoản | Test chính sách và phân quyền | PASS unit, BLOCKED UI tài khoản và khôi phục |
| Admin sản phẩm | Đăng nhập admin giả, duyệt/ẩn, truy cập lại | PASS API smoke |
| Admin kho, đơn, đổi trả | PostgreSQL, chuyển trạng thái, trả trong hạn; kiểm tra hoàn tiền và tồn bằng integration | PASS integration, BLOCKED UI từng màn |
| Admin POS offline, POS365, Shopee, SePay, vận chuyển | Unit với mock và fixture | PASS các test được chạy, BLOCKED đối chiếu sandbox đầu cuối |
| Mobile và back/forward | Chưa chạy đầy đủ trình duyệt | BLOCKED |

## Lệnh và bằng chứng

- `npm run test` trong API — 166 PASS. `npm exec -- tsx --test src/commerce/catalog-visibility.spec.ts` — 3 PASS. Bộ test GMC chạy riêng.
- `npm exec -- tsc --noEmit` và `npm run build` API — PASS. Build Next và typecheck storefront/admin — PASS ở local với API loopback không có dữ liệu thật.
- `npm run test:integration` với PostgreSQL cô lập sau `prisma migrate deploy` — 23 PASS, không skip. Benchmark 11/11 ca đạt parity.
- `npm run test:e2e` với PostgreSQL riêng, Edge và Next production build — 2 PASS. Smoke bao gồm render các trang công khai desktop/mobile. Lần đầu thất bại do khởi động frontend trước API, đã đợi API sẵn sàng và chạy lại.
- Các app không khai báo script lint riêng. Đã chạy typecheck và build thay cho việc báo lint đạt.
- Storefront `test:seo`, `test:commerce`, `test:registration-policy`, CSP — PASS. Admin `test:social-proxy`, `test:product-mapper`, `test:order-payment-qr` — PASS.
- `pnpm audit --prod` ba app — PASS. `git diff --check` — PASS.
- `verify-production-release.mjs` — BLOCKED do manifest/lockfile chưa commit. Chưa chạy CI trên GitHub với diff này. Redis security integration cần Redis riêng, chưa xác minh tại local.
- Lighthouse mobile/desktop 3 lần cho home, danh mục, PDP, giỏ/checkout chưa đo. Không có LCP, CLS, TBT, INP, TTFB hoặc byte/requests đủ tin cậy để báo. Không suy ra Core Web Vitals từ curl.

## Tài liệu tham chiếu

- [Google CSP](https://developers.google.com/tag-platform/security/guides/csp)
- [BullMQ](https://www.npmjs.com/package/bullmq) và [advisory semver](https://github.com/advisories/GHSA-rfgr-cjwv-66j6)

## Checklist phát hành và hoàn tác

1. Duyệt diff theo nhóm, tách thay đổi có sẵn của người dùng. Xác minh hồ sơ duyệt NSSREM103.
2. Commit manifest, lockfile và các file mới đã duyệt. Chạy toàn bộ CI, gồm Redis, PostgreSQL và Playwright.
3. Hoàn thành QA desktop/mobile, bản đồ và COD/QR sandbox, kiểm tra tích hợp theo quyền đã cấp. Đo Lighthouse trên cùng profile trước/sau ít nhất 3 lần.
4. Kiểm tra bản đang chạy và phương án quay về image/revision trước đó. Sau khi các gate đạt, người phụ trách duyệt triển khai. Không chạy migration hay thay dữ liệu sản xuất trong bước kiểm tra này.
5. Theo dõi lỗi checkout, trạng thái xuất bản và thời gian danh mục sau triển khai. Nếu hồi quy, quay về image trước và giữ nguyên dữ liệu để kiểm tra.
