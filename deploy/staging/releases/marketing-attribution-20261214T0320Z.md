# Marketing source attribution — 2026-12-14

## What changed

- Storefront records UTM source/medium/campaign, external referring host, and common advertising click IDs such as Google `gclid`/`gbraid`/`wbraid`, Microsoft `msclkid`, Meta `fbclid`, TikTok `ttclid`, X `twclid`, and Pinterest `epik`.
- API classifies Google Search as `Google / organic`, Google Ads click IDs as `Google / cpc`, and Google utilities such as Tag Assistant as `Google tools / referral`.
- A later page view can repair a session initially recorded without a source. Reports also use a stored referrer host when an older session has no source label, and aggregate the detected medium under each channel.
- Admin's Marketing and Reports views explain how sources are recognized and show the medium (organic, cpc, referral, etc.).
- No database migration or data rewrite was made. Click-ID tokens, full referring URLs, arbitrary query strings, and IP addresses are not stored; attribution fields retain only source, medium, campaign text, and referring hostname.

## Deployment

- VPS: `103.252.123.8`; routes checked: `geme.vn`, `test.geme.vn`, `geme.vn/dashboard`, and `testadmin.geme.vn`.
- Production Docker builds completed for API, Storefront, Admin, and Admin Dashboard. All four containers are healthy after recreation.
- Smoke checks through Caddy returned HTTP 200 for both storefronts, both Admin login routes, and API readiness. The Admin Marketing overview returned HTTP 401 without a login, as expected for the protected route.
- Confirmed the running Storefront bundle contains Google click-ID tracking, both Admin bundles contain the updated source explanation, and the API bundle contains Google-tools referrer correction.
- No unit-test suite was run for this change.

## Data limits and rollback

- The last 30 days currently include 1,060 sessions with no stored source, medium, or referrer. Those visits cannot be assigned to Google or another channel reliably after the fact. The report now labels them as “Không nhận diện được nguồn.”
- Existing stored Google referrers are categorized as 93 Google organic sessions and 1 Google tools/referral session for the current 30-day window; other captured referrers retain their own channel labels.
- Verified rollback snapshot: `/opt/geme-staging/backups/marketing-attribution-20261214T0320Z/` (checksums passed; prior Compose files, source files, and `.env` snapshot are held on the VPS with restricted permissions).
- Rollback command: `bash /opt/geme-staging/releases/marketing-attribution-20261214T0320Z/rollback.sh`.
- No database dump was needed because the release changes no schema or stored business data. Existing rollback snapshots were preserved.
