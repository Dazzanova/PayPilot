-- CreateEnum
CREATE TYPE "LeaveApprovalTier" AS ENUM ('MANAGER', 'HR');
CREATE TYPE "LeaveApprovalStepStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'SKIPPED');

-- AlterTable
ALTER TABLE "employees" ADD COLUMN "manager_id" TEXT;
ALTER TABLE "leave_requests" ADD COLUMN "cancelled_by_id" TEXT,
ADD COLUMN "cancelled_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "holidays" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "holidays_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "leave_approval_steps" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "leave_request_id" TEXT NOT NULL,
    "tier" "LeaveApprovalTier" NOT NULL,
    "sequence" INTEGER NOT NULL,
    "approver_id" TEXT,
    "status" "LeaveApprovalStepStatus" NOT NULL DEFAULT 'PENDING',
    "comment" TEXT,
    "decided_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "leave_approval_steps_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "holidays_organization_id_date_key" ON "holidays"("organization_id", "date");
CREATE UNIQUE INDEX "leave_approval_steps_leave_request_id_sequence_key" ON "leave_approval_steps"("leave_request_id", "sequence");
CREATE INDEX "leave_approval_steps_organization_id_approver_id_status_idx" ON "leave_approval_steps"("organization_id", "approver_id", "status");
CREATE INDEX "leave_approval_steps_leave_request_id_idx" ON "leave_approval_steps"("leave_request_id");
CREATE INDEX "employees_organization_id_manager_id_idx" ON "employees"("organization_id", "manager_id");

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "holidays" ADD CONSTRAINT "holidays_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "leave_approval_steps" ADD CONSTRAINT "leave_approval_steps_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "leave_approval_steps" ADD CONSTRAINT "leave_approval_steps_leave_request_id_fkey" FOREIGN KEY ("leave_request_id") REFERENCES "leave_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "leave_approval_steps" ADD CONSTRAINT "leave_approval_steps_approver_id_fkey" FOREIGN KEY ("approver_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Row-level security
ALTER TABLE public.holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.holidays FORCE ROW LEVEL SECURITY;

CREATE POLICY holidays_app_select ON public.holidays
  FOR SELECT TO paypilot_app
  USING (organization_id = public.paypilot_current_organization_id());
CREATE POLICY holidays_app_insert ON public.holidays
  FOR INSERT TO paypilot_app
  WITH CHECK (organization_id = public.paypilot_current_organization_id());
CREATE POLICY holidays_app_update ON public.holidays
  FOR UPDATE TO paypilot_app
  USING (organization_id = public.paypilot_current_organization_id())
  WITH CHECK (organization_id = public.paypilot_current_organization_id());
CREATE POLICY holidays_app_delete ON public.holidays
  FOR DELETE TO paypilot_app
  USING (organization_id = public.paypilot_current_organization_id());
CREATE POLICY holidays_migrator_all ON public.holidays
  FOR ALL TO paypilot_migrator USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.holidays TO paypilot_app;

ALTER TABLE public.leave_approval_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_approval_steps FORCE ROW LEVEL SECURITY;

CREATE POLICY leave_approval_steps_app_select ON public.leave_approval_steps
  FOR SELECT TO paypilot_app
  USING (organization_id = public.paypilot_current_organization_id());
CREATE POLICY leave_approval_steps_app_insert ON public.leave_approval_steps
  FOR INSERT TO paypilot_app
  WITH CHECK (organization_id = public.paypilot_current_organization_id());
CREATE POLICY leave_approval_steps_app_update ON public.leave_approval_steps
  FOR UPDATE TO paypilot_app
  USING (organization_id = public.paypilot_current_organization_id())
  WITH CHECK (organization_id = public.paypilot_current_organization_id());
CREATE POLICY leave_approval_steps_app_delete ON public.leave_approval_steps
  FOR DELETE TO paypilot_app
  USING (organization_id = public.paypilot_current_organization_id());
CREATE POLICY leave_approval_steps_migrator_all ON public.leave_approval_steps
  FOR ALL TO paypilot_migrator USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.leave_approval_steps TO paypilot_app;

-- Backfill an HR step for pending requests created before this migration.
INSERT INTO leave_approval_steps
  (id, organization_id, leave_request_id, tier, sequence, status, created_at)
SELECT gen_random_uuid()::text, organization_id, id, 'HR', 1, 'PENDING', CURRENT_TIMESTAMP
FROM leave_requests
WHERE status = 'PENDING';
