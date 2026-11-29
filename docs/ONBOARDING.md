# PayPilot workspace onboarding

The public entry flow uses the existing `paypilot-web` Authorization Code + PKCE client. Keycloak owns registration and credentials; PayPilot accepts only organization name and slug from the browser. The API takes issuer, subject, email, and email-verification state from the verified access token.

## Local setup

1. Apply the PostgreSQL bootstrap update and migrations. New databases create `paypilot_provisioner` as a `NOLOGIN`, `NOBYPASSRLS` role. If a local PostgreSQL volume predates that role, an administrator must create it and grant it to the migration role before deploying the onboarding migration:

   ```sql
   CREATE ROLE paypilot_provisioner NOLOGIN
     NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
   GRANT paypilot_provisioner TO paypilot_migrator;
   ```

   Then run the normal migration deploy command. Do not grant this role to the API runtime login. The migration grants it only the user/org privileges required by the function, installs restrictive RLS policies, and assigns ownership of `paypilot_provision_workspace` to it. The function is executable by `paypilot_app` but not `PUBLIC`.

2. Start Keycloak and run `npm run setup:keycloak-admin`. This idempotently enables self-registration in an existing development realm as well as ensuring the existing API admin and demo clients. The realm export also has `registrationAllowed: true` for a clean local import.

3. Open the PayPilot web app. **Create workspace** redirects to Keycloak registration. After Keycloak returns an authenticated session, `/onboarding` provisions the first organization and its `ADMIN` user, then loads the trusted `/api/auth/me` profile before entering the app.

The development realm has `verifyEmail: false` because this repository does not configure local SMTP. That is a local-development convenience, not a production recommendation.

## Production requirements

- Configure Keycloak email delivery and set the PayPilot realm's `verifyEmail` option to `true`. The API independently refuses workspace provisioning in `NODE_ENV=production` unless the verified token contains `email_verified: true`.
- Use a production issuer, TLS, and the normal OIDC client allowlists. Do not enable password/direct-access grants on `paypilot-web`.
- Provision `paypilot_provisioner` through a database administrator/bootstrap process. It must remain `NOLOGIN`, `NOBYPASSRLS`, and must not own tenant tables. Never use `DIRECT_URL`, the migration role, or Keycloak admin credentials in the onboarding request path.
- The provisioning function serializes requests per verified issuer/subject, returns an existing identity without changing its organization, rejects emails already used by another identity rather than linking by email, and lets PostgreSQL enforce unique workspace slugs. It creates organization and initial `ADMIN` atomically. It does not accept a role, user id, or organization id from the client.
- Existing invitation membership remains separate; public registration cannot select an existing organization.

A local registration-to-dashboard run still depends on reachable Keycloak, PostgreSQL, applied migrations, and an email claim in the Keycloak access token. Local email-verification delivery is not exercised without SMTP.
