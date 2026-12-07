# Storefront media-cache release — 2026-12-04

## Changes

- Storefront product images now carry the `media-delivery=v3` cache version so the Cloudflare media Worker applies a 10-minute cache lifetime and revalidation.
- Storefront catalog API responses are cached for 10 minutes; the existing live catalog event stream invalidates the shared cache when catalog data changes.
- After the initial page and priority images load, the storefront warms the first 12 primary product images in order, one request at a time. It pauses on hidden tabs and skips data-saver/2G connections; later images remain lazy-loaded as the customer scrolls.
- The product-page cache lifecycle expires an idle product-page session after 10 minutes, then reloads the page when the customer returns.
- Cloudflare Worker `geme-public-media` was deployed separately from Docker, with R2 binding `GEME_MEDIA` → `geme-media`.

## Deployment

- Target: GEME staging VPS, `test.geme.vn`.
- Storefront container image: `sha256:4064e0e380d3f15a81cd9ca121fe21e7f95a034b40f5a9cfd3c9df4675c01a3d`.
- Cloudflare Worker version: `6ca03f6f-35f2-4199-9ea0-7fee52808f08`.
- Storefront rollback backup: `/opt/geme-staging/backups/storefront-prefetch-20261204T025442Z`.
- Earlier rollback release `/opt/geme-staging/backups/storefront-cache-20261204T0235Z` was preserved.

## Verification

- Storefront container: healthy.
- `https://test.geme.vn/san-pham?danh-muc=vat-pham`: HTTP 200; product page includes the v3 media query.
- Optimized image response: HTTP 200, `Cache-Control: public, must-revalidate, max-age=600`; repeated request returned `X-Nextjs-Cache: HIT`.
- Cloudflare Worker media URL: HTTP 200 with the v3 10-minute cache policy.
- No R2 objects were uploaded, modified, or deleted.
- Worker is a Cloudflare service, not a Docker Compose container on the VPS.

## Build note

The VPS storefront build completed successfully. Docker reported that BuildKit/buildx is unavailable and used its fallback builder; it also reported an existing Aegis Dockerfile secret-in-ARG/ENV warning. Neither warning prevented the storefront build or deployment.
