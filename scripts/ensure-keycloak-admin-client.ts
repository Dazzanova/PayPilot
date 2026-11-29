#!/usr/bin/env tsx

import path from 'path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

/**
 * Ensures the PayPilot API's Keycloak service-account client exists and can
 * manage users in the PayPilot realm.
 *
 * The realm import only runs on a fresh Keycloak volume, so existing
 * environments need this script after Keycloak starts:
 *
 *   npm run setup:keycloak-admin
 *
 * It is idempotent: the client and role mappings are only created or updated
 * when they are missing or different.
 */

const CLIENT_ID = 'paypilot-admin';
const DEMO_CLIENT_ID = 'paypilot-demo';
const REALM_MANAGEMENT = 'realm-management';
const REQUIRED_ROLES = ['view-users', 'query-users', 'manage-users'] as const;

interface KeycloakClient {
  id: string;
  clientId: string;
  secret?: string;
}

interface KeycloakRole {
  id: string;
  name: string;
}

interface KeycloakUser {
  id: string;
  username: string;
}

interface KeycloakRealm {
  registrationAllowed?: boolean;
  verifyEmail?: boolean;
  [key: string]: unknown;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing required environment variable: ${name}`);
    console.error('Copy .env.example to .env and fill in the Keycloak values.');
    process.exit(1);
  }
  return value;
}

const keycloakUrl = (
  process.env.KEYCLOAK_URL ?? 'http://localhost:8080'
).replace(/\/$/, '');
const realm = process.env.KEYCLOAK_REALM ?? 'paypilot';
const adminUser = requireEnv('KEYCLOAK_ADMIN_USER');
const adminPassword = requireEnv('KEYCLOAK_ADMIN_PASSWORD');
const clientSecret = requireEnv('KEYCLOAK_ADMIN_CLIENT_SECRET');

let accessToken = '';

async function adminToken(): Promise<string> {
  const response = await fetch(
    `${keycloakUrl}/realms/master/protocol/openid-connect/token`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'password',
        client_id: 'admin-cli',
        username: adminUser,
        password: adminPassword,
      }),
    }
  );

  if (!response.ok) {
    throw new Error(
      `Could not obtain a Keycloak admin token (${response.status}). Check KEYCLOAK_ADMIN_USER and KEYCLOAK_ADMIN_PASSWORD.`
    );
  }

  const data = (await response.json()) as { access_token?: string };
  if (!data.access_token) {
    throw new Error('Keycloak admin token response did not include access_token');
  }
  return data.access_token;
}

async function request<T>(
  method: string,
  endpoint: string,
  body?: unknown
): Promise<T> {
  const response = await fetch(`${keycloakUrl}/admin/realms/${realm}${endpoint}`, {
    method,
    headers: {
      authorization: `Bearer ${accessToken}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(
      `Keycloak ${method} ${endpoint} failed with ${response.status}${
        text ? `: ${text}` : ''
      }`
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

async function findClient(clientId: string): Promise<KeycloakClient | null> {
  const clients = await request<KeycloakClient[]>(
    'GET',
    `/clients?clientId=${encodeURIComponent(clientId)}`
  );
  return clients.find((client) => client.clientId === clientId) ?? null;
}

async function ensureClient(): Promise<KeycloakClient> {
  const existing = await findClient(CLIENT_ID);
  const desired = {
    clientId: CLIENT_ID,
    name: 'PayPilot API Admin',
    description: 'Confidential service account used by the API to invite employees',
    enabled: true,
    protocol: 'openid-connect',
    publicClient: false,
    bearerOnly: false,
    standardFlowEnabled: false,
    implicitFlowEnabled: false,
    directAccessGrantsEnabled: false,
    serviceAccountsEnabled: true,
    secret: clientSecret,
  };

  if (!existing) {
    await request('POST', '/clients', desired);
    const created = await findClient(CLIENT_ID);
    if (!created) {
      throw new Error('Keycloak reported success but the client was not found');
    }
    console.log(`Created Keycloak client ${CLIENT_ID}`);
    return created;
  }

  await request('PUT', `/clients/${existing.id}`, { ...desired, id: existing.id });
  console.log(`Updated Keycloak client ${CLIENT_ID}`);
  return existing;
}

async function serviceAccountUserId(client: KeycloakClient): Promise<string> {
  const user = await request<KeycloakUser>(
    'GET',
    `/clients/${client.id}/service-account-user`
  );
  if (!user?.id) {
    throw new Error(
      `Client ${CLIENT_ID} has no service account. Ensure serviceAccountsEnabled is true.`
    );
  }
  return user.id;
}

async function ensureRoles(
  client: KeycloakClient,
  serviceAccountId: string
): Promise<void> {
  const realmManagement = await findClient(REALM_MANAGEMENT);
  if (!realmManagement) {
    throw new Error('The realm-management client was not found in this realm');
  }

  const available = await request<KeycloakRole[]>(
    'GET',
    `/clients/${realmManagement.id}/roles`
  );
  const roles = REQUIRED_ROLES.map((name) => {
    const role = available.find((candidate) => candidate.name === name);
    if (!role) {
      throw new Error(`realm-management role "${name}" was not found`);
    }
    return role;
  });

  const assigned = await request<KeycloakRole[]>(
    'GET',
    `/users/${serviceAccountId}/role-mappings/clients/${realmManagement.id}`
  );
  const assignedNames = new Set(assigned.map((role) => role.name));
  const missing = roles.filter((role) => !assignedNames.has(role.name));

  if (missing.length === 0) {
    console.log('Service account already has the required realm-management roles');
    return;
  }

  await request(
    'POST',
    `/users/${serviceAccountId}/role-mappings/clients/${realmManagement.id}`,
    missing
  );
  console.log(
    `Granted ${missing.map((role) => role.name).join(', ')} to ${CLIENT_ID}`
  );
}

async function ensureSelfRegistration(): Promise<void> {
  const current = await request<KeycloakRealm>('GET', '');
  const requireVerifiedEmail = process.env.NODE_ENV === 'production';
  const needsUpdate = !current.registrationAllowed || (requireVerifiedEmail && !current.verifyEmail);

  if (!needsUpdate) {
    console.log('Keycloak self-registration settings are already configured');
    return;
  }

  await request('PUT', '', {
    ...current,
    registrationAllowed: true,
    ...(requireVerifiedEmail ? { verifyEmail: true } : {}),
  });
  console.log('Enabled Keycloak self-registration for the PayPilot realm');
  if (requireVerifiedEmail) {
    console.log('Required verified email for production registration');
  }
}

async function ensureDemoClient(): Promise<void> {
  const existing = await findClient(DEMO_CLIENT_ID);
  const desired = {
    clientId: DEMO_CLIENT_ID,
    name: 'PayPilot Demo Traffic',
    description:
      'Dev-only public client used by scripts/demo-traffic.ts to obtain demo user tokens',
    enabled: true,
    protocol: 'openid-connect',
    publicClient: true,
    bearerOnly: false,
    standardFlowEnabled: false,
    implicitFlowEnabled: false,
    directAccessGrantsEnabled: true,
    serviceAccountsEnabled: false,
    protocolMappers: [
      {
        name: 'paypilot-api-audience',
        protocol: 'openid-connect',
        protocolMapper: 'oidc-audience-mapper',
        consentRequired: false,
        config: {
          'included.custom.audience': 'paypilot-api',
          'access.token.claim': 'true',
          'id.token.claim': 'false',
          'introspection.token.claim': 'true',
        },
      },
    ],
  };

  if (!existing) {
    await request('POST', '/clients', desired);
    console.log(`Created Keycloak client ${DEMO_CLIENT_ID}`);
    return;
  }

  await request('PUT', `/clients/${existing.id}`, {
    ...desired,
    id: existing.id,
  });
  console.log(`Updated Keycloak client ${DEMO_CLIENT_ID}`);
}

async function main(): Promise<void> {
  console.log(`Configuring ${CLIENT_ID} in realm "${realm}" at ${keycloakUrl}`);
  accessToken = await adminToken();
  const client = await ensureClient();
  const serviceAccountId = await serviceAccountUserId(client);
  await ensureRoles(client, serviceAccountId);
  await ensureDemoClient();
  await ensureSelfRegistration();

  console.log('\nDone. Add these to the API environment:');
  console.log(`  KEYCLOAK_ADMIN_CLIENT_ID=${CLIENT_ID}`);
  console.log(`  KEYCLOAK_ADMIN_CLIENT_SECRET=<the configured secret>`);
}

main().catch((error: unknown) => {
  console.error(
    `\nFailed to configure the Keycloak admin client: ${
      error instanceof Error ? error.message : String(error)
    }`
  );
  process.exit(1);
});
