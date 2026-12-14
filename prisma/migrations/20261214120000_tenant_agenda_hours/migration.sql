-- AlterTable
ALTER TABLE "tenants" ADD COLUMN     "agenda_start_hour" SMALLINT NOT NULL DEFAULT 7,
ADD COLUMN     "agenda_end_hour" SMALLINT NOT NULL DEFAULT 21;

-- Also enforced by the domain (INVALID_AGENDA_HOURS).
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_agenda_hours_check"
  CHECK ("agenda_start_hour" >= 0 AND "agenda_end_hour" <= 24 AND "agenda_start_hour" < "agenda_end_hour");
