ALTER TABLE public.users
  ADD COLUMN "display_name" VARCHAR(80),
  ADD COLUMN "username" VARCHAR(32),
  ADD COLUMN "avatar_key" VARCHAR(32),
  ADD CONSTRAINT "users_username_format_check" CHECK (
    "username" IS NULL OR (
      char_length("username") BETWEEN 3 AND 32 AND
      "username" ~ '^[a-z0-9][a-z0-9._-]{1,30}[a-z0-9]$'
    )
  ),
  ADD CONSTRAINT "users_avatar_key_check" CHECK (
    "avatar_key" IS NULL OR "avatar_key" IN (
      'avatar-01', 'avatar-02', 'avatar-03', 'avatar-04',
      'avatar-05', 'avatar-06', 'avatar-07', 'avatar-08'
    )
  );

CREATE UNIQUE INDEX "users_organization_id_username_key"
  ON public.users("organization_id", "username");

CREATE POLICY organizations_app_update ON public.organizations
  FOR UPDATE TO paypilot_app
  USING ("id" = public.paypilot_current_organization_id())
  WITH CHECK ("id" = public.paypilot_current_organization_id());

CREATE OR REPLACE FUNCTION public.paypilot_guard_historical_currency_change()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.currency IS DISTINCT FROM NEW.currency AND (
    EXISTS (SELECT 1 FROM public.payroll_runs WHERE organization_id = OLD.id) OR
    EXISTS (SELECT 1 FROM public.payslips WHERE organization_id = OLD.id) OR
    EXISTS (SELECT 1 FROM public.payroll_import_batches WHERE organization_id = OLD.id)
  ) THEN
    RAISE EXCEPTION 'Organization currency cannot change after payroll history exists'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER organizations_currency_history_guard
BEFORE UPDATE OF "currency" ON public.organizations
FOR EACH ROW EXECUTE FUNCTION public.paypilot_guard_historical_currency_change();
