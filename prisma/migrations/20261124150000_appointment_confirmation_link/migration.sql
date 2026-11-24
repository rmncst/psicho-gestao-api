-- RF10/RF11: single-use, superseding confirmation links.
ALTER TABLE "appointments" ADD COLUMN "confirmation_token_id" UUID,
ADD COLUMN "confirmation_responded_at" TIMESTAMPTZ(3);
