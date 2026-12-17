ALTER TABLE "marketing_sessions"
  ADD COLUMN "openai_ads_consent_at" TIMESTAMPTZ(3),
  ADD COLUMN "openai_oppref" VARCHAR(512);

CREATE TABLE "chatgpt_conversion_deliveries" (
  "order_id" UUID NOT NULL PRIMARY KEY REFERENCES "orders"("id") ON DELETE CASCADE,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "next_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lease_until" TIMESTAMPTZ(3),
  "sent_at" TIMESTAMPTZ(3),
  "stopped_at" TIMESTAMPTZ(3),
  "last_error" VARCHAR(120)
);
CREATE INDEX "chatgpt_conversion_deliveries_due_idx"
  ON "chatgpt_conversion_deliveries"("sent_at", "stopped_at", "next_attempt_at");
