-- Public workspace provisioning is intentionally isolated behind a non-login
-- role. docker/postgres/init/01-init.sh creates the role and grants membership
-- to the migration role so this migration can transfer function ownership.
DO $role_check$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = 'paypilot_provisioner'
  ) THEN
    RAISE EXCEPTION 'paypilot_provisioner role is missing; apply the PostgreSQL bootstrap update first';
  END IF;
END
$role_check$;

GRANT CREATE ON SCHEMA public TO paypilot_provisioner;
GRANT USAGE ON SCHEMA public TO paypilot_provisioner;
GRANT SELECT, INSERT ON TABLE public.users TO paypilot_provisioner;
GRANT INSERT ON TABLE public.organizations TO paypilot_provisioner;
GRANT USAGE ON TYPE public."UserRole" TO paypilot_provisioner;

CREATE POLICY users_provisioner_select ON public.users
  FOR SELECT TO paypilot_provisioner USING (true);
CREATE POLICY users_provisioner_insert ON public.users
  FOR INSERT TO paypilot_provisioner WITH CHECK (true);
CREATE POLICY organizations_provisioner_insert ON public.organizations
  FOR INSERT TO paypilot_provisioner WITH CHECK (true);

SET ROLE paypilot_provisioner;

CREATE FUNCTION public.paypilot_provision_workspace(
  p_issuer text,
  p_subject text,
  p_email text,
  p_organization_name text,
  p_organization_slug text
)
RETURNS TABLE (outcome text, organization_id text, user_id text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  existing_user_id text;
  existing_organization_id text;
  new_organization_id text;
  new_user_id text;
  normalized_email text := pg_catalog.lower(pg_catalog.btrim(p_email));
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_issuer || ':' || p_subject, 0)
  );

  SELECT u.id, u.organization_id
    INTO existing_user_id, existing_organization_id
    FROM public.users AS u
   WHERE u.identity_issuer = p_issuer
     AND u.identity_subject = p_subject;

  IF FOUND THEN
    RETURN QUERY SELECT 'identity_exists', existing_organization_id, existing_user_id;
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM public.users AS u WHERE u.email = normalized_email) THEN
    RETURN QUERY SELECT 'email_exists', NULL::text, NULL::text;
    RETURN;
  END IF;

  new_organization_id := pg_catalog.gen_random_uuid()::text;
  new_user_id := pg_catalog.gen_random_uuid()::text;

  BEGIN
    INSERT INTO public.organizations (
      id, name, slug, currency, timezone, created_at, updated_at
    ) VALUES (
      new_organization_id,
      pg_catalog.btrim(p_organization_name),
      pg_catalog.lower(pg_catalog.btrim(p_organization_slug)),
      'USD',
      'UTC',
      pg_catalog.now(),
      pg_catalog.now()
    );

    INSERT INTO public.users (
      id, organization_id, identity_issuer, identity_subject, email,
      role, is_active, created_at, updated_at
    ) VALUES (
      new_user_id,
      new_organization_id,
      p_issuer,
      p_subject,
      normalized_email,
      'ADMIN'::public."UserRole",
      true,
      pg_catalog.now(),
      pg_catalog.now()
    );
  EXCEPTION WHEN unique_violation THEN
    -- A concurrent request may have provisioned the identity or claimed either
    -- unique value. The exception block rolls back its partial organization row.
    SELECT u.id, u.organization_id
      INTO existing_user_id, existing_organization_id
      FROM public.users AS u
     WHERE u.identity_issuer = p_issuer
       AND u.identity_subject = p_subject;

    IF FOUND THEN
      RETURN QUERY SELECT 'identity_exists', existing_organization_id, existing_user_id;
      RETURN;
    END IF;

    IF EXISTS (SELECT 1 FROM public.users AS u WHERE u.email = normalized_email) THEN
      RETURN QUERY SELECT 'email_exists', NULL::text, NULL::text;
      RETURN;
    END IF;

    RETURN QUERY SELECT 'slug_exists', NULL::text, NULL::text;
    RETURN;
  END;

  RETURN QUERY SELECT 'created', new_organization_id, new_user_id;
END
$function$;

REVOKE ALL ON FUNCTION public.paypilot_provision_workspace(text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.paypilot_provision_workspace(text, text, text, text, text) TO paypilot_app;

RESET ROLE;
REVOKE CREATE ON SCHEMA public FROM paypilot_provisioner;
