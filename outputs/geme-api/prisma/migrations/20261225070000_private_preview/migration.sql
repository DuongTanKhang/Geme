CREATE TABLE "storefront_preview_grants" (
  "token_hash" VARCHAR(64) PRIMARY KEY,
  "admin_id" UUID NOT NULL REFERENCES "admin_users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "auth_version" INTEGER NOT NULL,
  "feature" VARCHAR(80) NOT NULL,
  "kind" VARCHAR(16) NOT NULL CHECK ("kind" IN ('handoff','session')),
  "expires_at" TIMESTAMPTZ(3) NOT NULL
);
CREATE INDEX "storefront_preview_grants_expires_at_idx" ON "storefront_preview_grants"("expires_at");
CREATE INDEX "storefront_preview_grants_admin_id_idx" ON "storefront_preview_grants"("admin_id");
CREATE UNIQUE INDEX "storefront_preview_one_session_per_feature" ON "storefront_preview_grants"("admin_id", "feature") WHERE "kind" = 'session';
