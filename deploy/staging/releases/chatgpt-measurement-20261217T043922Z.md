# ChatGPT Ads measurement release

Host https://geme.vn and https://geme.vn/dashboard

- Deployed browser Pixel, consent controls, product view, cart and checkout events.
- Enabled server-side paid-order conversion worker with a new web Pixel and encrypted CAPI credential.
- Created event definitions for product view, cart, checkout and paid order.
- Added attributed journey summary and recent delivery status in Admin.
- CAPI validate_only returned HTTP 200. No synthetic purchase was recorded.
- Storefront, API and both Admin containers healthy. Public home and readiness returned HTTP 200.
- Backup /opt/geme-staging/backups/chatgpt-measurement-20261217T043922Z contains source/config, PostgreSQL dump, image tags and rollback.sh.
- A first CAPI key named GEME Website CAPI was created before a database insert failed. A replacement named GEME Website CAPI active was stored successfully. Revoke the unused first key in Ads Manager.
- OpenAI web Pixel automatically enables advanced matching. Consent copy describes cookies and potential hashing of contact information.
- Real customer conversion attribution and browser event delivery remain to be observed.
