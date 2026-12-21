# Google Ads video and Customer Match

- Host https://geme.vn and https://geme.vn/dashboard, plus https://testadmin.geme.vn.
- Deployed API, storefront and both Admin services. Applied `20261217120000_google_customer_match` without resetting data.
- All four services healthy. Homepage, both Admin login pages and API readiness returned HTTP 200. Protected new API endpoints returned HTTP 401 without authentication.
- Verified backup `/opt/geme-staging/backups/customer-match-20261217T074000Z` contains source/config, application images, PostgreSQL, SQL Server, Redis and Caddy data. Previous two backups and their rollback tags were removed after verification.
- Rollback with `bash /opt/geme-staging/backups/customer-match-20261217T074000Z/rollback.sh`. Database restoration is a separate operation. The migration is additive.
- Customer Match OAuth refresh token is not configured. Customer Match, Google Ads mutations and sensitive operations remain disabled. No customer identifiers or videos were sent to Google during deployment.
