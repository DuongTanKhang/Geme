# Collections visibility and private preview

In Admin, open **Sản phẩm → Collection Studio → Cài đặt hiển thị Collections**.
Save one of the following modes.

- **Công khai** shows published collections to visitors and includes them in the menu and sitemap.
- **Riêng tư** hides Collections from visitors and the sitemap. Authorized owners can open a browser session using **Mở xem trước riêng tư → Mở trang**.
- **Ẩn toàn bộ** blocks the public routes and private preview sessions. The collection records remain in Admin.

Changing the mode revokes existing preview grants and records the change in the audit log. Publishing or hiding an individual collection remains independent of the global mode.

## Configuration

The API reads the saved `storefront.visibility.collections` setting first. Before a setting is saved, `GEME_PRIVATE_PREVIEW_FEATURES=collections` selects private mode; an empty value selects public mode.

Set `GEME_PRIVATE_PREVIEW_OWNER_IDS` to the comma-separated UUIDs of authorized Admin or Super Admin accounts. Preview issuance also requires `settings.manage`. Configure `GEME_PRIVATE_PREVIEW_STOREFRONT_ORIGIN` and `GEME_PRIVATE_PREVIEW_ADMIN_ORIGINS` with the exact HTTPS origins. Set the Admin build's `NEXT_PUBLIC_GEME_STOREFRONT_URL` to the storefront origin.

Apply the `20261225070000_private_preview` Prisma migration before deploying the API. Back up the database first. Rebuild and restart API, Storefront and Admin when changing their environment or build configuration.

## Session security

The handoff is a single-use, 60-second POST code. The storefront sets a Secure, HttpOnly, SameSite=Strict host-only cookie for up to eight hours. The API checks the hashed session, feature, expiry, active account, authorization version and owner allowlist. Revoking a session or changing the visibility mode invalidates access. Private content is excluded from the sitemap and is served with no-store and noindex headers.

The session is scoped to a browser, not a physical PC. The existing draft preview remains available in public mode. In private mode it requires an authorized preview session, and in hidden mode its storefront access is blocked.
