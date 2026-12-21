ALTER TABLE "customers" ADD COLUMN "google_ads_consent_at" TIMESTAMPTZ(3),
  ADD COLUMN "google_ads_consent_revoked_at" TIMESTAMPTZ(3);

CREATE TABLE "google_customer_match_members" (
  "id" UUID NOT NULL,
  "customer_id" UUID NOT NULL,
  "account_id" VARCHAR(20) NOT NULL,
  "audience_id" VARCHAR(30) NOT NULL,
  "email_hash" CHAR(64) NOT NULL,
  "state" VARCHAR(24) NOT NULL,
  "claim_id" UUID,
  "request_id" VARCHAR(200),
  "message" VARCHAR(300),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "google_customer_match_members_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "google_customer_match_members_account_id_audience_id_email_hash_key"
  ON "google_customer_match_members"("account_id", "audience_id", "email_hash");
CREATE INDEX "google_customer_match_members_state_updated_at_idx" ON "google_customer_match_members"("state", "updated_at");
CREATE INDEX "google_customer_match_members_account_id_audience_id_idx" ON "google_customer_match_members"("account_id", "audience_id");
