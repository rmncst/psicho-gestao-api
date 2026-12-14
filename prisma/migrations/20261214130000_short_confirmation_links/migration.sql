-- RF10: confirmation links become short random codes (/c/<code>) looked up by value.
-- Existing values (UUID jti of legacy JWT links) are kept as text.
ALTER TABLE "appointments" ALTER COLUMN "confirmation_token_id" SET DATA TYPE TEXT;

CREATE UNIQUE INDEX "appointments_confirmation_token_id_key" ON "appointments"("confirmation_token_id");
