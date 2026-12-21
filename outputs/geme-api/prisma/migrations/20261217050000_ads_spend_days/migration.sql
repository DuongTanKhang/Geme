CREATE TABLE "ads_spend_days" (
  "platform" VARCHAR(30) NOT NULL,
  "day" DATE NOT NULL,
  "currency" VARCHAR(3),
  "amount" DECIMAL(18,2),
  "impressions" BIGINT,
  "clicks" BIGINT,
  "campaigns" JSONB,
  "fetched_at" TIMESTAMPTZ(3),
  "attempted_at" TIMESTAMPTZ(3) NOT NULL,
  "error" VARCHAR(160),
  "lease_until" TIMESTAMPTZ(3),
  "lease_token" VARCHAR(36),
  CONSTRAINT "ads_spend_days_pkey" PRIMARY KEY ("platform", "day")
);
