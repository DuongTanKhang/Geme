ALTER TABLE "products"
  ADD COLUMN "chain_parent_sku" VARCHAR(32),
  ADD COLUMN "chain_size_mm" VARCHAR(24),
  ADD COLUMN "chain_quality" VARCHAR(16),
  ADD COLUMN "chain_bead_shape" VARCHAR(32);
