CREATE TYPE "collection_status" AS ENUM ('DRAFT', 'PUBLISHED', 'HIDDEN');
CREATE TABLE "collections" (
  "id" UUID NOT NULL, "slug" VARCHAR(160) NOT NULL, "draft" JSONB NOT NULL,
  "status" "collection_status" NOT NULL DEFAULT 'DRAFT',
  "draft_version" INTEGER NOT NULL DEFAULT 1, "published_version" INTEGER,
  "published_at" TIMESTAMPTZ(3), "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL, CONSTRAINT "collections_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "collections_slug_key" ON "collections"("slug");
CREATE INDEX "collections_status_updated_at_idx" ON "collections"("status", "updated_at");
CREATE TABLE "collection_products" (
  "collection_id" UUID NOT NULL, "product_id" UUID NOT NULL, "sort_order" INTEGER NOT NULL,
  CONSTRAINT "collection_products_pkey" PRIMARY KEY ("collection_id","product_id"),
  CONSTRAINT "collection_products_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "collections"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "collection_products_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "collection_products_product_id_idx" ON "collection_products"("product_id");
CREATE TABLE "collection_revisions" (
  "collection_id" UUID NOT NULL, "version" INTEGER NOT NULL, "snapshot" JSONB NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "collection_revisions_pkey" PRIMARY KEY ("collection_id","version"),
  CONSTRAINT "collection_revisions_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "collections"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE "collection_landings" (
  "key" VARCHAR(40) NOT NULL, "draft" JSONB NOT NULL, "draft_version" INTEGER NOT NULL DEFAULT 1,
  "published_version" INTEGER, CONSTRAINT "collection_landings_pkey" PRIMARY KEY ("key")
);
CREATE TABLE "collection_landing_revisions" (
  "key" VARCHAR(40) NOT NULL, "version" INTEGER NOT NULL, "snapshot" JSONB NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "collection_landing_revisions_pkey" PRIMARY KEY ("key","version"),
  CONSTRAINT "collection_landing_revisions_key_fkey" FOREIGN KEY ("key") REFERENCES "collection_landings"("key") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE "collection_previews" (
  "token_hash" VARCHAR(64) NOT NULL, "scope" VARCHAR(180) NOT NULL, "snapshot" JSONB NOT NULL,
  "expires_at" TIMESTAMPTZ(3) NOT NULL, CONSTRAINT "collection_previews_pkey" PRIMARY KEY ("token_hash")
);
CREATE INDEX "collection_previews_expires_at_idx" ON "collection_previews"("expires_at");
INSERT INTO "collection_landings" ("key","draft") VALUES ('collections',
  '{"name":"Collections","slug":"collections","summary":"","coverUrl":"","desktopBannerUrl":"","mobileBannerUrl":"","seoTitle":"","seoDescription":"","featured":false,"sortOrder":0,"membership":{"mode":"manual","productIds":[],"rules":{}},"includeSoldOut":true,"layout":{"schemaVersion":1,"blocks":[]}}'::jsonb
);
