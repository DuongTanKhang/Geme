ALTER TABLE "orders" ADD COLUMN "delivered_at" TIMESTAMPTZ(3);
UPDATE "orders"
SET "delivered_at" = COALESCE(
  CASE WHEN "carrier_shipment_status" = 'DELIVERED' THEN "carrier_status_at" END,
  "updated_at"
)
WHERE "status"::text = 'DELIVERED' OR "carrier_shipment_status" = 'DELIVERED';
CREATE INDEX "orders_delivered_at_idx" ON "orders"("delivered_at" DESC);

ALTER TABLE "order_returns"
  ADD COLUMN "request_type" VARCHAR(20) NOT NULL DEFAULT 'RETURN',
  ADD COLUMN "attachments" JSONB;
ALTER TABLE "order_returns"
  ADD CONSTRAINT "order_returns_request_type_check" CHECK ("request_type" IN ('RETURN', 'EXCHANGE'));

ALTER TABLE "order_return_items" ADD COLUMN "sphere_item_id" UUID;
ALTER TABLE "order_return_items"
  ADD CONSTRAINT "order_return_items_sphere_item_id_fkey"
  FOREIGN KEY ("sphere_item_id") REFERENCES "product_sphere_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "order_return_items_sphere_item_id_idx" ON "order_return_items"("sphere_item_id");

CREATE TABLE "order_return_exchanges" (
  "id" UUID NOT NULL,
  "return_id" UUID NOT NULL,
  "code" VARCHAR(48) NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'RESERVED',
  "payment_status" VARCHAR(20) NOT NULL DEFAULT 'NONE',
  "replacement_product_id" UUID NOT NULL,
  "replacement_variant_id" UUID,
  "replacement_sphere_item_id" UUID,
  "replacement_name" VARCHAR(180) NOT NULL,
  "replacement_sku" VARCHAR(64) NOT NULL,
  "replacement_price" DECIMAL(14,0) NOT NULL,
  "return_value" DECIMAL(14,0) NOT NULL,
  "difference_amount" DECIMAL(14,0) NOT NULL DEFAULT 0,
  "qr_started_at" TIMESTAMPTZ(3),
  "qr_expires_at" TIMESTAMPTZ(3),
  "paid_at" TIMESTAMPTZ(3),
  "sepay_transaction_id" VARCHAR(80),
  "reserved_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completed_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "order_return_exchanges_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "order_return_exchanges_status_check" CHECK ("status" IN ('RESERVED', 'WAITING_PAYMENT', 'READY', 'COMPLETED', 'CANCELLED', 'EXPIRED')),
  CONSTRAINT "order_return_exchanges_payment_status_check" CHECK ("payment_status" IN ('NONE', 'PENDING', 'PAID')),
  CONSTRAINT "order_return_exchanges_return_id_fkey" FOREIGN KEY ("return_id") REFERENCES "order_returns"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "order_return_exchanges_replacement_product_id_fkey" FOREIGN KEY ("replacement_product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "order_return_exchanges_replacement_variant_id_fkey" FOREIGN KEY ("replacement_variant_id") REFERENCES "product_price_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "order_return_exchanges_replacement_sphere_item_id_fkey" FOREIGN KEY ("replacement_sphere_item_id") REFERENCES "product_sphere_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "order_return_exchanges_return_id_key" ON "order_return_exchanges"("return_id");
CREATE UNIQUE INDEX "order_return_exchanges_code_key" ON "order_return_exchanges"("code");
CREATE UNIQUE INDEX "order_return_exchanges_sepay_transaction_id_key" ON "order_return_exchanges"("sepay_transaction_id");
CREATE INDEX "order_return_exchanges_status_payment_status_qr_expires_at_idx" ON "order_return_exchanges"("status", "payment_status", "qr_expires_at");
CREATE INDEX "order_return_exchanges_replacement_product_id_created_at_idx" ON "order_return_exchanges"("replacement_product_id", "created_at" DESC);

ALTER TABLE "sepay_webhook_events" ADD COLUMN "return_exchange_id" UUID;
ALTER TABLE "sepay_webhook_events"
  ADD CONSTRAINT "sepay_webhook_events_return_exchange_id_fkey"
  FOREIGN KEY ("return_exchange_id") REFERENCES "order_return_exchanges"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "sepay_webhook_events_return_exchange_id_created_at_idx" ON "sepay_webhook_events"("return_exchange_id", "created_at" DESC);
