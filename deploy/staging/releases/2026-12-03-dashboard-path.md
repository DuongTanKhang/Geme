# GEME Admin at `/dashboard` — 03/12/2026

- Built a second Admin service with Next.js base path `/dashboard` and routed `geme.vn/dashboard` to it through Caddy.
- Corrected Next.js' base-path redirect so opening `/dashboard` sends the browser to `/dashboard/login` (not a doubled path).
- Kept `testadmin.geme.vn` on the existing Admin service. Both Admin services use the same `api:4000` service and staging databases; no product, inventory, customer, or order data was copied or changed.
- Scoped the new Admin session cookie and offline POS service worker to `/dashboard`. Updated the manifest and browser API routes for the path prefix.
- Reset the single active Super Admin password at the owner’s request. The old password hash is preserved in the restricted host backup; the reset was audit-logged and existing sessions were revoked. The new credentials were verified through the login API.
- No schema migration was run. No data changed except the Admin credential, login counters, and audit entry.
- Backup and rollback: `/opt/geme-staging/backups/dashboard-path-20261203/`; run `bash /opt/geme-staging/backups/dashboard-path-20261203/rollback.sh` to restore the previous Admin route and Caddy configuration.
- Previous root Admin image tag: `geme-staging-admin:rollback-dashboard-path-20261203`. Existing rollback backups were retained.
- Verification: Admin build and TypeScript passed; container health is healthy; `/dashboard/login`, `/dashboard/manifest.webmanifest`, `testadmin.geme.vn/login`, storefront `/` and `/san-pham` returned HTTP 200. `/dashboard` redirects to login. Unauthenticated Admin API returned HTTP 401 as expected.
