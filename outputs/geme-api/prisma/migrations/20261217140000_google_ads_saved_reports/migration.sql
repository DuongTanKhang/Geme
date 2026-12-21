CREATE TABLE "google_ads_saved_reports" (
 "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(), "owner_id" UUID NOT NULL,
 "customer_id" VARCHAR(10) NOT NULL, "name" VARCHAR(120) NOT NULL,
 "report_type" VARCHAR(24) NOT NULL, "metric" VARCHAR(20), "threshold" DOUBLE PRECISION,
 "interval_minutes" INTEGER NOT NULL, "enabled" BOOLEAN NOT NULL DEFAULT true,
 "next_run_at" TIMESTAMPTZ(3) NOT NULL DEFAULT now(), "lease_until" TIMESTAMPTZ(3),
 "lease_token" VARCHAR(36), "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX "google_ads_saved_reports_enabled_next_run_at_idx" ON "google_ads_saved_reports"("enabled","next_run_at");
CREATE TABLE "google_ads_report_runs" (
 "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(), "report_id" UUID NOT NULL REFERENCES "google_ads_saved_reports"("id") ON DELETE CASCADE,
 "status" VARCHAR(20) NOT NULL, "result" JSONB, "error" VARCHAR(300),
 "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX "google_ads_report_runs_report_id_created_at_idx" ON "google_ads_report_runs"("report_id","created_at");
