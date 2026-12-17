CREATE TABLE "admin_integration_secrets" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "provider" VARCHAR(60) NOT NULL,
  "credential_key" VARCHAR(100) NOT NULL,
  "encrypted_value" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "admin_integration_secrets_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "admin_integration_secrets_provider_credential_key_key"
ON "admin_integration_secrets"("provider", "credential_key");
