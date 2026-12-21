ALTER TABLE "products"
  ADD COLUMN "stock_carat" DECIMAL(14,3),
  ADD COLUMN "gemstone_cut_code" VARCHAR(8),
  ADD COLUMN "gemstone_size" VARCHAR(24),
  ADD COLUMN "gemstone_quality" VARCHAR(40);
ALTER TABLE "inventory_receipts" ADD COLUMN "total_quantity_carat" DECIMAL(14,3) NOT NULL DEFAULT 0;
ALTER TABLE "inventory_receipt_items" ADD COLUMN "quantity_carat" DECIMAL(14,3);
ALTER TABLE "inventory_movements"
  ADD COLUMN "quantity_carat" DECIMAL(14,3),
  ADD COLUMN "stock_before_carat" DECIMAL(14,3),
  ADD COLUMN "stock_after_carat" DECIMAL(14,3);
