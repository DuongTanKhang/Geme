CREATE TYPE "warranty_case_status" AS ENUM (
  'RECEIVED',
  'IN_PROGRESS',
  'READY',
  'CUSTOMER_CONFIRMED',
  'CANCELLED'
);

CREATE TABLE "warranty_service_categories" (
  "id" UUID NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "price" DECIMAL(14,0) NOT NULL DEFAULT 0,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "warranty_service_categories_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "warranty_service_categories_price_nonnegative" CHECK ("price" >= 0)
);

CREATE TABLE "warranty_cases" (
  "id" UUID NOT NULL,
  "code" VARCHAR(32) NOT NULL,
  "status" "warranty_case_status" NOT NULL DEFAULT 'RECEIVED',
  "customer_id" UUID,
  "customer_name" VARCHAR(160) NOT NULL,
  "customer_phone" VARCHAR(32),
  "customer_email" VARCHAR(320),
  "product_id" UUID,
  "product_name" VARCHAR(180) NOT NULL,
  "product_sku" VARCHAR(64) NOT NULL,
  "category_name" VARCHAR(120) NOT NULL,
  "order_id" UUID,
  "order_item_id" UUID,
  "invoice_code" VARCHAR(40),
  "service_category_id" UUID,
  "service_category_name" VARCHAR(120),
  "service_fee" DECIMAL(14,0) NOT NULL DEFAULT 0,
  "note" TEXT,
  "received_at" TIMESTAMPTZ(3) NOT NULL,
  "expected_completion_at" TIMESTAMPTZ(3),
  "completed_at" TIMESTAMPTZ(3),
  "customer_confirmed_at" TIMESTAMPTZ(3),
  "created_by_admin_id" UUID,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "warranty_cases_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "warranty_cases_service_fee_nonnegative" CHECK ("service_fee" >= 0),
  CONSTRAINT "warranty_cases_expected_after_received" CHECK ("expected_completion_at" IS NULL OR "expected_completion_at" >= "received_at"),
  CONSTRAINT "warranty_cases_completed_after_received" CHECK ("completed_at" IS NULL OR "completed_at" >= "received_at"),
  CONSTRAINT "warranty_cases_confirmed_after_completed" CHECK ("customer_confirmed_at" IS NULL OR ("completed_at" IS NOT NULL AND "customer_confirmed_at" >= "completed_at")),
  CONSTRAINT "warranty_cases_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "warranty_cases_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "warranty_cases_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "warranty_cases_service_category_id_fkey" FOREIGN KEY ("service_category_id") REFERENCES "warranty_service_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "warranty_cases_created_by_admin_id_fkey" FOREIGN KEY ("created_by_admin_id") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "warranty_service_categories_name_key" ON "warranty_service_categories"("name");
CREATE INDEX "warranty_service_categories_is_active_sort_order_name_idx" ON "warranty_service_categories"("is_active", "sort_order", "name");
CREATE UNIQUE INDEX "warranty_cases_code_key" ON "warranty_cases"("code");
CREATE INDEX "warranty_cases_status_received_at_idx" ON "warranty_cases"("status", "received_at" DESC);
CREATE INDEX "warranty_cases_customer_id_received_at_idx" ON "warranty_cases"("customer_id", "received_at" DESC);
CREATE INDEX "warranty_cases_customer_phone_received_at_idx" ON "warranty_cases"("customer_phone", "received_at" DESC);
CREATE INDEX "warranty_cases_product_sku_received_at_idx" ON "warranty_cases"("product_sku", "received_at" DESC);
CREATE INDEX "warranty_cases_order_id_idx" ON "warranty_cases"("order_id");
