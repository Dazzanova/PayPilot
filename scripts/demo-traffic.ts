#!/usr/bin/env tsx

import 'dotenv/config';

/**
 * Generates read-only authenticated traffic so Grafana panels move while you
 * talk. Run in a second terminal during the demo:
 *
 *   npm run demo:traffic
 *   npm run demo:traffic -- --duration=60
 *
 * It uses the dev-only paypilot-demo client (password grant) and never writes
 * data, so it is safe to leave running.
 */

const durationArg = process.argv.find((arg) => arg.startsWith('--duration='));
const durationSeconds = Math.max(
  5,
  Number(durationArg?.split('=')[1] ?? process.env.DEMO_TRAFFIC_SECONDS ?? '30')
);
const intervalMs = Number(process.env.DEMO_TRAFFIC_INTERVAL_MS ?? '700');
const apiBase = `http://localhost:${process.env.PORT ?? '4000'}/api`;
const keycloakUrl = (process.env.KEYCLOAK_URL ?? 'http://localhost:8080').replace(/\/$/, '');
const realm = process.env.KEYCLOAK_REALM ?? 'paypilot';
const clientId = process.env.DEMO_CLIENT_ID ?? 'paypilot-demo';
const password = process.env.DEMO_PASSWORD ?? process.env.KEYCLOAK_DEV_USER_PASSWORD;
const demoPassword: string =
  password ?? (() => {
    throw new Error('DEMO_PASSWORD or KEYCLOAK_DEV_USER_PASSWORD must be set in .env');
  })();

interface DemoUser {
  email: string;
  label: string;
  paths: string[];
  token: string;
  expiresAt: number;
}

const users: DemoUser[] = [
  {
    email: 'admin@paypilot.local',
    label: 'HR',
    paths: [
      '/auth/me',
      '/dashboard',
      '/employees?pageSize=5',
      '/leave-requests?status=PENDING',
      '/payroll-runs',
      '/holidays',
    ],
    token: '',
    expiresAt: 0,
  },
  {
    email: 'manager@paypilot.local',
    label: 'Manager',
    paths: [
      '/auth/me',
      '/dashboard',
      '/leave-requests?awaiting=me',
      '/attendance',
      '/employees?pageSize=5',
    ],
    token: '',
    expiresAt: 0,
  },
  {
    email: 'employee@paypilot.local',
    label: 'Employee',
    paths: ['/auth/me', '/dashboard', '/leave-requests', '/payslips/me', '/attendance'],
    token: '',
    expiresAt: 0,
  },
];

async function login(user: DemoUser, force = false): Promise<void> {
  if (!force && user.token && user.expiresAt > Date.now() + 20_000) return;

  const response = await fetch(
    `${keycloakUrl}/realms/${realm}/protocol/openid-connect/token`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'password',
        client_id: clientId,
        username: user.email,
        password: demoPassword,
      }),
      signal: AbortSignal.timeout(5_000),
    }
  );

  if (!response.ok) {
    throw new Error(
      `Login failed for ${user.email} (HTTP ${response.status}). Run npm run setup:keycloak-admin and check KEYCLOAK_DEV_USER_PASSWORD.`
    );
  }

  const data = (await response.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) throw new Error(`No access token for ${user.email}`);
  user.token = data.access_token;
  user.expiresAt = Date.now() + Math.max(30, data.expires_in ?? 60) * 1000;
}

async function call(user: DemoUser, path: string): Promise<number> {
  const doFetch = () =>
    fetch(`${apiBase}${path}`, {
      headers: { authorization: `Bearer ${user.token}` },
      signal: AbortSignal.timeout(4_000),
    });

  let response = await doFetch();
  if (response.status === 401) {
    await login(user, true);
    response = await doFetch();
  }
  return response.status;
}

async function main(): Promise<void> {
  console.log(`Traffic for ${durationSeconds}s via ${clientId}`);
  for (const user of users) {
    await login(user);
    console.log(`  signed in ${user.label} (${user.email})`);
  }

  const counts = { total: 0, ok: 0, errors: 0 };
  const endsAt = Date.now() + durationSeconds * 1000;
  let index = 0;
  let lastReport = Date.now();

  while (Date.now() < endsAt) {
    const user = users[index % users.length];
    const path = user.paths[Math.floor(index / users.length) % user.paths.length];
    index++;

    try {
      const status = await call(user, path);
      counts.total++;
      if (status >= 200 && status < 400) counts.ok++;
      else counts.errors++;
    } catch {
      counts.total++;
      counts.errors++;
    }

    if (Date.now() - lastReport >= 5_000) {
      console.log(
        `  ${counts.total} requests, ${counts.ok} ok, ${counts.errors} errors`
      );
      lastReport = Date.now();
    }

    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }

  console.log(
    `\nDone: ${counts.total} requests, ${counts.ok} ok, ${counts.errors} errors.`
  );
  console.log('Open http://localhost:3000 and show PayPilot API Overview.');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
