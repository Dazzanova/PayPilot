-- CreateEnum
CREATE TYPE "GeofenceStatus" AS ENUM ('NOT_APPLICABLE', 'INSIDE', 'OUTSIDE');

-- AlterTable
ALTER TABLE "organizations"
ADD COLUMN "geofence_enabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "office_locations" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "latitude" DECIMAL(9,6) NOT NULL,
    "longitude" DECIMAL(9,6) NOT NULL,
    "radius_meters" INTEGER NOT NULL DEFAULT 150,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "office_locations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "office_locations_organization_id_name_key"
ON "office_locations"("organization_id", "name");

-- CreateIndex
CREATE INDEX "office_locations_organization_id_is_active_idx"
ON "office_locations"("organization_id", "is_active");

-- AddForeignKey
ALTER TABLE "office_locations"
ADD CONSTRAINT "office_locations_organization_id_fkey"
FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "employees"
ADD COLUMN "office_location_id" TEXT;

-- CreateIndex
CREATE INDEX "employees_organization_id_office_location_id_idx"
ON "employees"("organization_id", "office_location_id");

-- AddForeignKey
ALTER TABLE "employees"
ADD CONSTRAINT "employees_office_location_id_fkey"
FOREIGN KEY ("office_location_id") REFERENCES "office_locations"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "attendance_records"
ADD COLUMN "check_in_latitude" DECIMAL(9,6),
ADD COLUMN "check_in_longitude" DECIMAL(9,6),
ADD COLUMN "check_in_accuracy_meters" DECIMAL(8,2),
ADD COLUMN "check_in_office_id" TEXT,
ADD COLUMN "check_out_latitude" DECIMAL(9,6),
ADD COLUMN "check_out_longitude" DECIMAL(9,6),
ADD COLUMN "check_out_accuracy_meters" DECIMAL(8,2),
ADD COLUMN "check_out_office_id" TEXT,
ADD COLUMN "geofence_status" "GeofenceStatus" NOT NULL DEFAULT 'NOT_APPLICABLE',
ADD COLUMN "check_out_geofence_status" "GeofenceStatus" NOT NULL DEFAULT 'NOT_APPLICABLE',
ADD COLUMN "device_id" VARCHAR(128),
ADD COLUMN "device_label" VARCHAR(120),
ADD COLUMN "device_user_agent_hash" VARCHAR(64),
ADD COLUMN "is_new_device" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "attendance_records_organization_id_is_new_device_idx"
ON "attendance_records"("organization_id", "is_new_device");

-- CreateIndex
CREATE INDEX "attendance_records_organization_id_geofence_status_idx"
ON "attendance_records"("organization_id", "geofence_status");

-- AddForeignKey
ALTER TABLE "attendance_records"
ADD CONSTRAINT "attendance_records_check_in_office_id_fkey"
FOREIGN KEY ("check_in_office_id") REFERENCES "office_locations"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_records"
ADD CONSTRAINT "attendance_records_check_out_office_id_fkey"
FOREIGN KEY ("check_out_office_id") REFERENCES "office_locations"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

-- Row-level security for office_locations
ALTER TABLE public.office_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.office_locations FORCE ROW LEVEL SECURITY;

CREATE POLICY office_locations_app_select ON public.office_locations
  FOR SELECT TO paypilot_app
  USING (organization_id = public.paypilot_current_organization_id());
CREATE POLICY office_locations_app_insert ON public.office_locations
  FOR INSERT TO paypilot_app
  WITH CHECK (organization_id = public.paypilot_current_organization_id());
CREATE POLICY office_locations_app_update ON public.office_locations
  FOR UPDATE TO paypilot_app
  USING (organization_id = public.paypilot_current_organization_id())
  WITH CHECK (organization_id = public.paypilot_current_organization_id());
CREATE POLICY office_locations_app_delete ON public.office_locations
  FOR DELETE TO paypilot_app
  USING (organization_id = public.paypilot_current_organization_id());

CREATE POLICY office_locations_migrator_all ON public.office_locations
  FOR ALL TO paypilot_migrator USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.office_locations TO paypilot_app;

-- Organizations are read-only for the runtime role except for the geofence
-- flag. Column-level grants keep the existing "tenants cannot edit their
-- organization record" guarantee while allowing the settings endpoint.
REVOKE UPDATE ON public.organizations FROM paypilot_app;
GRANT UPDATE (geofence_enabled, updated_at) ON public.organizations TO paypilot_app;

CREATE POLICY organizations_app_update_geofence ON public.organizations
  FOR UPDATE TO paypilot_app
  USING (id = public.paypilot_current_organization_id())
  WITH CHECK (id = public.paypilot_current_organization_id());
