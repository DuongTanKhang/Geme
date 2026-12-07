# Chính sách GEME — cập nhật phản hồi tức thời — 2026-12-04

## Phạm vi

- Storefront only: policy pages and registration privacy-consent read the current API response without the 10-minute catalog data cache.
- This fixes stale published policy text remaining visible after Admin changed the saved policy to `DRAFT`.
- No API, Admin, database, customer/order data, or R2 objects were changed.

## Triển khai

- Host: staging VPS `gemetest` (`103.252.123.8`), serving `geme.vn` and `test.geme.vn`.
- Service rebuilt and recreated: `storefront` only.
- Built image: `sha256:c459926f9f65f455a95dc41a74419a49bc2807d15a9ddc3b86621a39a8b8908c`.
- SSH ED25519 fingerprint verified in VMon Console: `SHA256:RwIGZd6tjslvgA0l6g/JuzOOnurkN9SrO6bfbEKgOJM`.

## Kiểm tra sau triển khai

- Storefront container healthy; API, Admin, Aegis, PostgreSQL, Redis, SQL Server and Caddy remained running and healthy.
- `https://geme.vn/chinh-sach/doi-tra` and `https://test.geme.vn/chinh-sach/doi-tra` returned HTTP 200 and showed the saved draft notice; the old policy body was absent.
- Public API returned `status: DRAFT`, empty public content, and `Cache-Control: no-store`.
- Next.js build and TypeScript passed; `/chinh-sach/[slug]` is rendered dynamically on requests.
- No database migration, data copy, or image-storage operation was run.

## Build note

Docker used its fallback builder because Buildx is not installed. The existing Dockerfile emitted a non-blocking `SecretsUsedInArgOrEnv` warning for `AEGIS_AUTH_API_URL`; storefront build and deployment completed successfully.
