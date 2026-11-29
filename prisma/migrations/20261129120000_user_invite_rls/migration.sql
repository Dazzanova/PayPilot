-- HR can now create a PayPilot user when inviting an employee. The insert is
-- still constrained to the tenant set on the current transaction, so a request
-- can never create users in another organization.
CREATE POLICY users_app_insert ON public.users
  FOR INSERT TO paypilot_app
  WITH CHECK (organization_id = public.paypilot_current_organization_id());
