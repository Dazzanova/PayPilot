CREATE TYPE "PayrollReconciliationItemStatus" AS ENUM (
  'MATCHED',
  'MISMATCH',
  'MISSING_IMPORT',
  'MISSING_CALCULATION',
  'NOT_COMPARABLE'
);

CREATE TYPE "PayrollReconciliationReviewStatus" AS ENUM (
  'NOT_REQUIRED',
  'OPEN',
  'RESOLVED',
  'ACCEPTED_EXCEPTION'
);

ALTER TABLE public.payroll_runs
  ADD COLUMN "calculation_id" UUID,
  ADD COLUMN "calculation_evidence" JSONB;

ALTER TABLE public.payslips
  ADD COLUMN "calculation_evidence" JSONB;

ALTER TABLE public.payslip_line_items
  ADD COLUMN "calculation_evidence" JSONB;

CREATE UNIQUE INDEX "users_organization_id_id_key"
  ON public.users("organization_id", "id");
CREATE UNIQUE INDEX "employees_organization_id_id_key"
  ON public.employees("organization_id", "id");
CREATE UNIQUE INDEX "payroll_runs_organization_id_id_key"
  ON public.payroll_runs("organization_id", "id");
CREATE UNIQUE INDEX "payslips_organization_id_id_key"
  ON public.payslips("organization_id", "id");
CREATE UNIQUE INDEX "payroll_import_batches_organization_id_id_key"
  ON public.payroll_import_batches("organization_id", "id");
CREATE UNIQUE INDEX "imported_payroll_records_organization_id_id_key"
  ON public.imported_payroll_records("organization_id", "id");

CREATE TABLE public.payroll_reconciliations (
  "id" TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,
  "payroll_run_id" TEXT NOT NULL,
  "import_batch_id" TEXT NOT NULL,
  "payroll_calculation_key" VARCHAR(80) NOT NULL,
  "calculation_id" UUID,
  "calculated_at" TIMESTAMP(3) NOT NULL,
  "calculation_version" TEXT NOT NULL,
  "algorithm_version" TEXT NOT NULL,
  "period_start" DATE NOT NULL,
  "period_end" DATE NOT NULL,
  "currency" TEXT NOT NULL,
  "total_employees_compared" INTEGER NOT NULL DEFAULT 0,
  "exact_match_count" INTEGER NOT NULL DEFAULT 0,
  "mismatch_count" INTEGER NOT NULL DEFAULT 0,
  "missing_import_count" INTEGER NOT NULL DEFAULT 0,
  "missing_calculation_count" INTEGER NOT NULL DEFAULT 0,
  "not_comparable_count" INTEGER NOT NULL DEFAULT 0,
  "gross_variance" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "deductions_variance" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "net_variance" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "created_by_organization_id" TEXT,
  "created_by_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payroll_reconciliations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payroll_reconciliations_counts_nonnegative_check" CHECK (
    "total_employees_compared" >= 0 AND "exact_match_count" >= 0 AND
    "mismatch_count" >= 0 AND "missing_import_count" >= 0 AND
    "missing_calculation_count" >= 0 AND "not_comparable_count" >= 0
  ),
  CONSTRAINT "payroll_reconciliations_org_fkey" FOREIGN KEY ("organization_id")
    REFERENCES public.organizations("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "payroll_reconciliations_run_org_fkey" FOREIGN KEY ("organization_id", "payroll_run_id")
    REFERENCES public.payroll_runs("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "payroll_reconciliations_batch_org_fkey" FOREIGN KEY ("organization_id", "import_batch_id")
    REFERENCES public.payroll_import_batches("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "payroll_reconciliations_creator_org_fkey" FOREIGN KEY ("created_by_organization_id", "created_by_id")
    REFERENCES public.users("organization_id", "id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "payroll_reconciliations_organization_id_id_key"
  ON public.payroll_reconciliations("organization_id", "id");
CREATE UNIQUE INDEX "payroll_reconciliations_idempotency_key"
  ON public.payroll_reconciliations(
    "organization_id", "payroll_run_id", "import_batch_id", "payroll_calculation_key"
  );
CREATE INDEX "payroll_reconciliations_organization_id_created_at_idx"
  ON public.payroll_reconciliations("organization_id", "created_at");
CREATE INDEX "payroll_reconciliations_organization_id_run_batch_idx"
  ON public.payroll_reconciliations("organization_id", "payroll_run_id", "import_batch_id");

CREATE TABLE public.payroll_reconciliation_items (
  "id" TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,
  "reconciliation_id" TEXT NOT NULL,
  "employee_organization_id" TEXT,
  "employee_id" TEXT,
  "employee_number" TEXT,
  "employee_name" TEXT,
  "imported_record_organization_id" TEXT,
  "imported_record_id" TEXT,
  "payslip_id" TEXT,
  "row_number" INTEGER,
  "status" "PayrollReconciliationItemStatus" NOT NULL,
  "reason_code" TEXT,
  "findings" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "calculated_gross" DECIMAL(14,2),
  "imported_gross" DECIMAL(14,2),
  "gross_variance" DECIMAL(14,2),
  "calculated_deductions" DECIMAL(14,2),
  "imported_deductions" DECIMAL(14,2),
  "deductions_variance" DECIMAL(14,2),
  "calculated_net" DECIMAL(14,2),
  "imported_net" DECIMAL(14,2),
  "net_variance" DECIMAL(14,2),
  "calculation_evidence" JSONB,
  "review_status" "PayrollReconciliationReviewStatus" NOT NULL DEFAULT 'OPEN',
  "review_note" VARCHAR(1000),
  "reviewed_by_organization_id" TEXT,
  "reviewed_by_id" TEXT,
  "reviewed_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payroll_reconciliation_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payroll_reconciliation_items_org_fkey" FOREIGN KEY ("organization_id")
    REFERENCES public.organizations("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "payroll_reconciliation_items_header_org_fkey" FOREIGN KEY ("organization_id", "reconciliation_id")
    REFERENCES public.payroll_reconciliations("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "payroll_reconciliation_items_employee_org_fkey" FOREIGN KEY ("employee_organization_id", "employee_id")
    REFERENCES public.employees("organization_id", "id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "payroll_reconciliation_items_import_org_fkey" FOREIGN KEY ("imported_record_organization_id", "imported_record_id")
    REFERENCES public.imported_payroll_records("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "payroll_reconciliation_items_reviewer_org_fkey" FOREIGN KEY ("reviewed_by_organization_id", "reviewed_by_id")
    REFERENCES public.users("organization_id", "id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "payroll_reconciliation_items_gross_variance_check" CHECK (
    "gross_variance" IS NULL OR "gross_variance" = "imported_gross" - "calculated_gross"
  ),
  CONSTRAINT "payroll_reconciliation_items_deductions_variance_check" CHECK (
    "deductions_variance" IS NULL OR "deductions_variance" = "imported_deductions" - "calculated_deductions"
  ),
  CONSTRAINT "payroll_reconciliation_items_net_variance_check" CHECK (
    "net_variance" IS NULL OR "net_variance" = "imported_net" - "calculated_net"
  )
);

CREATE UNIQUE INDEX "payroll_recon_item_import_unique"
  ON public.payroll_reconciliation_items("organization_id", "reconciliation_id", "imported_record_id");
CREATE UNIQUE INDEX "payroll_recon_item_payslip_unique"
  ON public.payroll_reconciliation_items("organization_id", "reconciliation_id", "payslip_id");
CREATE INDEX "payroll_reconciliation_items_org_recon_status_idx"
  ON public.payroll_reconciliation_items("organization_id", "reconciliation_id", "status");
CREATE INDEX "payroll_reconciliation_items_org_employee_idx"
  ON public.payroll_reconciliation_items("organization_id", "employee_id");

ALTER TABLE public.payroll_reconciliations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_reconciliations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_reconciliation_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_reconciliation_items FORCE ROW LEVEL SECURITY;

CREATE POLICY payroll_reconciliations_app_select ON public.payroll_reconciliations
  FOR SELECT TO paypilot_app
  USING ("organization_id" = public.paypilot_current_organization_id());
CREATE POLICY payroll_reconciliations_app_insert ON public.payroll_reconciliations
  FOR INSERT TO paypilot_app
  WITH CHECK ("organization_id" = public.paypilot_current_organization_id());
CREATE POLICY payroll_reconciliations_migrator_all ON public.payroll_reconciliations
  FOR ALL TO paypilot_migrator USING (true) WITH CHECK (true);

CREATE POLICY payroll_reconciliation_items_app_select ON public.payroll_reconciliation_items
  FOR SELECT TO paypilot_app
  USING ("organization_id" = public.paypilot_current_organization_id());
CREATE POLICY payroll_reconciliation_items_app_insert ON public.payroll_reconciliation_items
  FOR INSERT TO paypilot_app
  WITH CHECK ("organization_id" = public.paypilot_current_organization_id());
CREATE POLICY payroll_reconciliation_items_app_update ON public.payroll_reconciliation_items
  FOR UPDATE TO paypilot_app
  USING ("organization_id" = public.paypilot_current_organization_id())
  WITH CHECK ("organization_id" = public.paypilot_current_organization_id());
CREATE POLICY payroll_reconciliation_items_migrator_all ON public.payroll_reconciliation_items
  FOR ALL TO paypilot_migrator USING (true) WITH CHECK (true);

REVOKE UPDATE, DELETE ON public.payroll_reconciliations FROM paypilot_app;
REVOKE UPDATE, DELETE ON public.payroll_reconciliation_items FROM paypilot_app;
GRANT SELECT, INSERT ON public.payroll_reconciliations TO paypilot_app;
GRANT SELECT, INSERT ON public.payroll_reconciliation_items TO paypilot_app;
GRANT UPDATE (
  "review_status", "review_note", "reviewed_by_organization_id", "reviewed_by_id", "reviewed_at"
) ON public.payroll_reconciliation_items TO paypilot_app;
GRANT ALL ON public.payroll_reconciliations TO paypilot_migrator;
GRANT ALL ON public.payroll_reconciliation_items TO paypilot_migrator;

CREATE OR REPLACE FUNCTION public.paypilot_guard_finalized_calculation_evidence()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF (OLD.status::text IN ('APPROVED', 'PAID', 'VOID') OR NEW.status::text IN ('APPROVED', 'PAID', 'VOID'))
     AND (OLD.calculation_id IS DISTINCT FROM NEW.calculation_id
       OR OLD.calculation_evidence IS DISTINCT FROM NEW.calculation_evidence
       OR OLD.calculated_at IS DISTINCT FROM NEW.calculated_at
       OR OLD.total_gross IS DISTINCT FROM NEW.total_gross
       OR OLD.total_deductions IS DISTINCT FROM NEW.total_deductions
       OR OLD.total_net IS DISTINCT FROM NEW.total_net) THEN
    RAISE EXCEPTION 'Finalized payroll calculation evidence is immutable'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER payroll_runs_finalized_evidence_immutable
BEFORE UPDATE OF "calculation_id", "calculation_evidence", "calculated_at", "total_gross", "total_deductions", "total_net" ON public.payroll_runs
FOR EACH ROW EXECUTE FUNCTION public.paypilot_guard_finalized_calculation_evidence();

CREATE OR REPLACE FUNCTION public.paypilot_guard_finalized_payslip_evidence()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  parent_status TEXT;
BEGIN
  IF OLD.calculation_evidence IS DISTINCT FROM NEW.calculation_evidence
     OR OLD.base_salary IS DISTINCT FROM NEW.base_salary
     OR OLD.working_days IS DISTINCT FROM NEW.working_days
     OR OLD.paid_days IS DISTINCT FROM NEW.paid_days
     OR OLD.unpaid_days IS DISTINCT FROM NEW.unpaid_days
     OR OLD.absent_days IS DISTINCT FROM NEW.absent_days
     OR OLD.gross_pay IS DISTINCT FROM NEW.gross_pay
     OR OLD.total_deductions IS DISTINCT FROM NEW.total_deductions
     OR OLD.net_pay IS DISTINCT FROM NEW.net_pay
     OR OLD.currency IS DISTINCT FROM NEW.currency
     OR OLD.employee_id IS DISTINCT FROM NEW.employee_id
     OR OLD.payroll_run_id IS DISTINCT FROM NEW.payroll_run_id THEN
    SELECT status::text INTO parent_status
    FROM public.payroll_runs
    WHERE id = OLD.payroll_run_id AND organization_id = OLD.organization_id;
    IF parent_status IN ('APPROVED', 'PAID', 'VOID') THEN
      RAISE EXCEPTION 'Finalized payslip calculation evidence is immutable'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER payslips_finalized_evidence_immutable
BEFORE UPDATE OF "calculation_evidence", "base_salary", "working_days", "paid_days", "unpaid_days", "absent_days", "gross_pay", "total_deductions", "net_pay", "currency", "employee_id", "payroll_run_id" ON public.payslips
FOR EACH ROW EXECUTE FUNCTION public.paypilot_guard_finalized_payslip_evidence();

CREATE OR REPLACE FUNCTION public.paypilot_guard_finalized_payslip_evidence_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  parent_status TEXT;
BEGIN
  SELECT status::text INTO parent_status
  FROM public.payroll_runs
  WHERE id = OLD.payroll_run_id AND organization_id = OLD.organization_id;
  IF parent_status IN ('APPROVED', 'PAID', 'VOID') THEN
    RAISE EXCEPTION 'Finalized payslip calculation evidence cannot be deleted'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER payslips_finalized_evidence_delete_immutable
BEFORE DELETE ON public.payslips
FOR EACH ROW EXECUTE FUNCTION public.paypilot_guard_finalized_payslip_evidence_delete();

CREATE OR REPLACE FUNCTION public.paypilot_guard_finalized_line_evidence()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  parent_status TEXT;
BEGIN
  IF OLD.calculation_evidence IS DISTINCT FROM NEW.calculation_evidence
     OR OLD.kind IS DISTINCT FROM NEW.kind
     OR OLD.label IS DISTINCT FROM NEW.label
     OR OLD.amount IS DISTINCT FROM NEW.amount
     OR OLD.sort_order IS DISTINCT FROM NEW.sort_order
     OR OLD.payslip_id IS DISTINCT FROM NEW.payslip_id THEN
    SELECT r.status::text INTO parent_status
    FROM public.payroll_runs r
    JOIN public.payslips p ON p.payroll_run_id = r.id AND p.organization_id = r.organization_id
    WHERE p.id = OLD.payslip_id AND p.organization_id = OLD.organization_id;
    IF parent_status IN ('APPROVED', 'PAID', 'VOID') THEN
      RAISE EXCEPTION 'Finalized payslip line calculation evidence is immutable'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER payslip_line_items_finalized_evidence_immutable
BEFORE UPDATE OF "calculation_evidence", "kind", "label", "amount", "sort_order", "payslip_id" ON public.payslip_line_items
FOR EACH ROW EXECUTE FUNCTION public.paypilot_guard_finalized_line_evidence();

CREATE OR REPLACE FUNCTION public.paypilot_guard_finalized_line_evidence_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  parent_status TEXT;
BEGIN
  SELECT r.status::text INTO parent_status
  FROM public.payroll_runs r
  JOIN public.payslips p ON p.payroll_run_id = r.id AND p.organization_id = r.organization_id
  WHERE p.id = OLD.payslip_id AND p.organization_id = OLD.organization_id;
  IF parent_status IN ('APPROVED', 'PAID', 'VOID') THEN
    RAISE EXCEPTION 'Finalized payslip line calculation evidence cannot be deleted'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER payslip_line_items_finalized_evidence_delete_immutable
BEFORE DELETE ON public.payslip_line_items
FOR EACH ROW EXECUTE FUNCTION public.paypilot_guard_finalized_line_evidence_delete();
