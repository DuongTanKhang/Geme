# GEME Admin: Google Ads reporting and management

Google Ads and Merchant Center workspaces read reports, list resources, and expose the official API methods for advanced use. Meta and ChatGPT advertising workspaces remain reporting-only. Provider credentials stay in the API process environment and are never returned to the browser.

## Environment variables

Copy the relevant entries from `.env.example` to the API's private `.env` (or the VPS secret environment). Do not put credentials in `NEXT_PUBLIC_*`, Admin settings, source code, Git, or screenshots.

### Google Ads

- `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`: Google OAuth web client used by the backend.
- `GOOGLE_ADS_REFRESH_TOKEN`: refresh token authorized with `https://www.googleapis.com/auth/adwords`.
- `GOOGLE_ADS_CUSTOMER_ID`: target Ads customer ID, digits only; do not use the MCC ID here.
- `GOOGLE_ADS_LOGIN_CUSTOMER_ID`: optional manager account (MCC) ID, digits only.
- `GOOGLE_ADS_ALLOWED_CUSTOMER_IDS`: optional comma-separated list of additional customer IDs the Admin can access; the primary customer ID remains allowed.
- `GOOGLE_ADS_MUTATIONS_ENABLED`: keep `false` until GEME explicitly authorizes live changes. It defaults to disabled in local and deployment templates.
- `GOOGLE_ADS_SENSITIVE_DATA_ENABLED`: keep `false` to block customer-match and user-list API methods unless GEME has reviewed the privacy basis and enabled the separate `googleAds.sensitive.manage` Admin permission.
- `GOOGLE_ADS_BILLING_OPERATIONS_ENABLED`: keep `false` to block billing/payment methods unless finance has reviewed the use and enabled the separate `googleAds.billing.manage` Admin permission.
- `GOOGLE_ADS_API_VERSION`: API version; template currently uses `v26`.

Google Ads API access level is managed per Google Cloud project. Enabling the API grants Test access; the `gemeads` project has an Explorer request under review. New projects no longer need a developer token. Google Ads uses the same OAuth scope for read and write; the account's Google Ads role limits what the token can do. Use a **Read-only** Ads user for reporting-only access. Management calls require the local Admin permission `googleAds.manage` and `GOOGLE_ADS_MUTATIONS_ENABLED=true`. Google may restrict some methods by account eligibility or API access level.

The advanced API explorer reads Google's versioned Discovery document, so its method list follows the configured API version instead of a hand-maintained subset. It includes methods exposed in that Google Ads API version, but a method can still be unavailable for a specific account or access level. Mutating methods use `validateOnly` when the method supports it; an actual send requires the exact confirmation phrase shown in Admin and is recorded in the Admin audit log. Methods without `validateOnly` show a local preview before the same explicit confirmation step. User-data/audience and billing/payment API groups remain locked separately and are shown in the catalog.

### Google Merchant Center

The local Merchant Center page contains product, data-source, shipping, returns, account-issue, inventory, promotion, conversion, review, loyalty, order-tracking, notification, local-feed, Product Studio, YouTube, quota and report sections. Standard screens cover common list/get calls; all published REST methods are available in the advanced API forms with their schema descriptions. This does not imply that every feature of Google's hosted UI has a matching API or that restricted programs are enabled for GEME.

The backend merges the public Merchant API Discovery directory with the stable and alpha module versions linked by Google's REST reference (snapshot 2026-12-14). Empty but successfully loaded documents are reported with zero methods. Failed module loads are explicitly shown; the catalog does not silently claim complete coverage. Version labels preserve stable/alpha variants. No arbitrary provider URL can be supplied by a browser caller.

The Cloud project must be registered once with the merchant account (`accounts/v1/accounts/{id}/developerRegistration:registerGcp`). Project `gemeads` (27566421379) was registered to account 5924765387 on 2026-12-14. A Desktop OAuth client named GEME Marketing Local was created for the one-time local setup; use a separate Web client and callback for an interactive hosted authorization flow.

- `GMC_MERCHANT_ID`: Merchant Center account ID (the GEME account previously shown was `5924765387`).
- `GMC_REFRESH_TOKEN`: Google OAuth refresh token with `https://www.googleapis.com/auth/content` and Merchant Center `PERFORMANCE_REPORTING` or `ADMIN` access.
- `GMC_MUTATIONS_ENABLED=false`: writes remain disabled until GEME explicitly enables live operations. Writes require `gmc.manage`, confirmation, and a successful pre-request audit record. The UI additionally requires a preview of the exact payload before enabling send.
- `GMC_SENSITIVE_OPERATIONS_ENABLED=false`: additional lock for customer data, account permissions, registration and agreements, with `gmc.sensitive.manage` permission.
- The token may use the same OAuth client as Google Ads, but a separate refresh token is recommended because the required scopes differ.

OAuth consent is currently in Testing mode. Google normally expires refresh tokens issued to external test apps using the content scope after seven days. Complete branding and Google's publishing/verification requirements before relying on this connection for production. Do not publish or expand access automatically.

`scripts/connect-gmc-local.mjs CLIENT_JSON PRIVATE_ENV AUTH_LINK_FILE` performs a one-time Desktop OAuth flow with PKCE, a single-use state and a loopback listener that expires after 15 minutes. It saves credentials only to the supplied ignored environment file and never prints tokens. It does not modify products.

GMC rows are separated by `marketing_method` (for example `ADS` and `ORGANIC`). GMC reports clicks and impressions, but this integration does not treat organic traffic as paid ad spend. Use the Google Ads page for Google paid-ad cost.

### Meta Ads

- `META_ADS_ACCESS_TOKEN`: server-side token for an app with `ads_read` and access to the selected ad account. The current social publishing token is not assumed to have this permission.
- `META_AD_ACCOUNT_ID`: Meta ad account ID, with or without the `act_` prefix.
- `META_ADS_GRAPH_API_VERSION`: Graph API version; template currently uses `v27.0`.

Meta may require App Review/Advanced Access for `ads_read`, depending on the app and account. Grant only the read permission needed for Insights.

### ChatGPT Ads

#### Automatic paid-order conversions

The worker is disabled by default. Apply the Prisma migration before enabling it.
Create a web Pixel and a Conversions API key in the same Ads account. Store the key
through the authorized GEME conversion-key setup, using
`OPENAI_ADS_CREDENTIAL_ENCRYPTION_KEY` for encrypted storage. Never put keys in
public frontend variables.

Set these server variables only after confirming the measurement purpose and consent flow:

- `OPENAI_ADS_AUTOMATION_ENABLED=true`
- `OPENAI_ADS_CONVERSION_PIXEL_ID`: Pixel ID for the account.
- `OPENAI_ADS_CONVERSION_SOURCE_URL=https://geme.vn/`: public HTTPS URL without query parameters.
- `OPENAI_ADS_AUTOMATION_START_AT`: ISO 8601 timestamp with timezone. Orders placed before it are excluded.
- `NEXT_PUBLIC_CHATGPT_ADS_CONSENT_ENABLED=true`: rebuild the storefront to show the separate, optional choice. Customers can change it under the privacy policy page.

The worker sends `order_created` only for fully paid, non-cancelled website orders
with consent recorded before checkout. It sends the order amount and an optional
unaltered `oppref`, without customer names, email or phone. Retries reuse the
same event ID. Events older than seven days are not sent. Review pending, sent
and stopped counts in ChatGPT Ads → Chuyển đổi. Provider acceptance and ad
attribution are verified in Ads Manager.

Official reference: https://developers.openai.com/ads/conversions-api

- `OPENAI_ADS_API_KEY`: advertiser API key scoped to the relevant OpenAI Ads account. Create it from the Ads Manager account settings only when the account exposes API access. This repo does not create the key or an ad campaign.
- `ADS_REPORT_TIMEZONE`: report timezone, default `Asia/Ho_Chi_Minh`.

## Admin pages

The Google Ads workspace uses `marketing.read` for account data and API discovery, `googleAds.manage` for ordinary write operations, and separate `googleAds.sensitive.manage` / `googleAds.billing.manage` permissions for user-data and billing methods. Other advertising pages use `marketing.read`. The interface shows missing environment-variable names only; it never displays credential values.

API paths:

- `GET /api/v1/admin/marketing/ads/google-ads/status` and `/report?from=YYYY-MM-DD&to=YYYY-MM-DD`
- `GET /api/v1/admin/marketing/google-ads/status`, `/accounts`, `/api-catalog`
- `POST /api/v1/admin/marketing/google-ads/query`, `/api-preview`, `/api-execute`
- `GET /api/v1/admin/marketing/ads/gmc/status` and `/report?from=YYYY-MM-DD&to=YYYY-MM-DD`
- `GET /api/v1/admin/marketing/gmc/status`, `/api-catalog`
- `POST /api/v1/admin/marketing/gmc/api-preview`, `/api-execute`
- `GET /api/v1/admin/marketing/ads/meta-ads/status` and `/report?from=YYYY-MM-DD&to=YYYY-MM-DD`
- `GET /api/v1/admin/marketing/ads/chatgpt-ads/status` and `/report?from=YYYY-MM-DD&to=YYYY-MM-DD`

Google Ads writes are denied unless `GOOGLE_ADS_MUTATIONS_ENABLED=true`, the admin has `googleAds.manage`, and the exact confirmation phrase is submitted. Sensitive user-data and billing methods require their own environment flag and Admin permission in addition. Customer IDs referenced by the path or request body are checked against the configured allowlist. The Google Ads preview route uses `validateOnly` where supported. The other report endpoints are read-only; their HTTP POST calls are only provider query/report methods.
