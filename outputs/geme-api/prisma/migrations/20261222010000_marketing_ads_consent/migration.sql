CREATE TABLE "marketing_ads_consents" (
  "visitor_hash" VARCHAR(64) NOT NULL,
  "granted" BOOLEAN NOT NULL,
  "decision_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "marketing_ads_consents_pkey" PRIMARY KEY ("visitor_hash")
);
