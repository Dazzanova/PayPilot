#!/usr/bin/env tsx

import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

/**
 * Presentation preflight. Run this right before the demo:
 *   npm run demo:check
 *
 * It never changes state. Every failed check prints the command that fixes it.
 */

const results: Array<{ ok: boolean; label: string; detail: string }> = [];

function record(ok: boolean, label: string, detail: string): void {
  results.push({ ok, label, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`);
}

async function checkFetch(url: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(4_000),
  });
  return response;
}

async function main(): Promise<void> {
  const apiBase = `http://localhost:${process.env.PORT ?? '4000'}`;
  const webUrl = process.env.DEMO_WEB_URL ?? 'http://localhost:5173';
  const keycloakUrl = (process.env.KEYCLOAK_URL ?? 'http://localhost:8080').replace(/\/$/, '');
  const realm = process.env.KEYCLOAK_REALM ?? 'paypilot';
  const prometheusUrl = `http://localhost:${process.env.PROMETHEUS_PORT ?? '9090'}`;
  const grafanaUrl = `http://localhost:${process.env.GRAFANA_PORT ?? '3000'}`;

  // Environment
  const missing = [
    'DATABASE_URL',
    'DIRECT_URL',
    'KEYCLOAK_ADMIN_CLIENT_ID',
    'KEYCLOAK_ADMIN_CLIENT_SECRET',
    'KEYCLOAK_DEV_USER_PASSWORD',
  ].filter((name) => !process.env[name]);
  record(
    missing.length === 0,
    'Environment variables',
    missing.length ? `missing ${missing.join(', ')}` : 'required values present'
  );

  // Database and demo data
  if (process.env.DIRECT_URL) {
    try {
      const prisma = new PrismaClient({
        datasources: { db: { url: process.env.DIRECT_URL } },
      });
      const org = await prisma.organization.findUnique({
        where: { slug: process.env.SEED_ORGANIZATION_SLUG ?? 'paypilot-demo' },
      });
      if (!org) {
        record(false, 'Demo organization', 'not found — run npm run seed:demo');
      } else {
        const [employees, attendance, leave, runs, payslips, linked, candidate] =
          await Promise.all([
            prisma.employee.count({ where: { organizationId: org.id } }),
            prisma.attendanceRecord.count({ where: { organizationId: org.id } }),
            prisma.leaveRequest.count({ where: { organizationId: org.id } }),
            prisma.payrollRun.count({ where: { organizationId: org.id } }),
            prisma.payslip.count({ where: { organizationId: org.id } }),
            prisma.employee.count({
              where: { organizationId: org.id, userId: { not: null } },
            }),
            prisma.employee.findFirst({
              where: { organizationId: org.id, email: 'jordan.blake@paypilot.local' },
              select: { userId: true },
            }),
          ]);
        const ready =
          employees >= 8 && attendance > 0 && leave >= 4 && runs >= 1 && payslips > 0 && linked >= 3;
        record(
          ready,
          'Demo dataset',
          `${employees} employees, ${attendance} attendance, ${leave} leave, ${runs} runs, ${payslips} payslips, ${linked} linked accounts`
        );
        record(
          Boolean(candidate && candidate.userId === null),
          'Invite candidate',
          candidate?.userId === null
            ? 'jordan.blake@paypilot.local is unlinked'
            : 'not unlinked — rerun npm run seed:demo'
        );
      }
      await prisma.$disconnect();
    } catch (error) {
      record(
        false,
        'Database',
        error instanceof Error ? error.message : String(error)
      );
    }
  } else {
    record(false, 'Database', 'DIRECT_URL is not set');
  }

  // Keycloak admin client
  try {
    const tokenResponse = await checkFetch(
      `${keycloakUrl}/realms/master/protocol/openid-connect/token`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'password',
          client_id: 'admin-cli',
          username: process.env.KEYCLOAK_ADMIN_USER ?? 'admin',
          password: process.env.KEYCLOAK_ADMIN_PASSWORD ?? '',
        }),
      }
    );
    if (!tokenResponse.ok) {
      record(false, 'Keycloak admin token', `HTTP ${tokenResponse.status}`);
    } else {
      const token = (await tokenResponse.json()) as { access_token?: string };
      const clients = await checkFetch(
        `${keycloakUrl}/admin/realms/${realm}/clients?clientId=paypilot-admin`,
        { headers: { authorization: `Bearer ${token.access_token}` } }
      );
      const list = (await clients.json()) as Array<{ clientId: string }>;
      record(
        clients.ok && list.some((client) => client.clientId === 'paypilot-admin'),
        'Keycloak admin client',
        list.some((client) => client.clientId === 'paypilot-admin')
          ? 'paypilot-admin exists'
          : 'missing — run npm run setup:keycloak-admin'
      );
      const demo = await checkFetch(
        `${keycloakUrl}/admin/realms/${realm}/clients?clientId=paypilot-demo`,
        { headers: { authorization: `Bearer ${token.access_token}` } }
      );
      const demoList = (await demo.json()) as Array<{ clientId: string }>;
      record(
        demo.ok && demoList.some((client) => client.clientId === 'paypilot-demo'),
        'Keycloak demo client',
        demoList.some((client) => client.clientId === 'paypilot-demo')
          ? 'paypilot-demo exists'
          : 'missing — run npm run setup:keycloak-admin'
      );
    }
  } catch (error) {
    record(false, 'Keycloak', error instanceof Error ? error.message : String(error));
  }

  // API
  try {
    const health = await checkFetch(`${apiBase}/api/health`);
    record(health.ok, 'API health', `${apiBase}/api/health -> HTTP ${health.status}`);
  } catch {
    record(false, 'API health', `not reachable — run npm run dev:api`);
  }

  const metricsFile = process.env.METRICS_TOKEN_FILE ?? './.secrets/paypilot_metrics_token';
  const tokenPath = path.resolve(process.cwd(), metricsFile);
  let metricsToken = '';
  try {
    metricsToken = fs.readFileSync(tokenPath, 'utf8').trim();
  } catch {
    metricsToken = '';
  }
  if (!metricsToken) {
    record(false, 'Metrics token', `missing ${metricsFile} — see README §10.1`);
  } else {
    try {
      const metrics = await checkFetch(`${apiBase}/metrics`, {
        headers: { authorization: `Bearer ${metricsToken}` },
      });
      const body = metrics.ok ? await metrics.text() : '';
      record(
        metrics.ok && body.includes('paypilot_http_requests_total'),
        'API metrics',
        metrics.ok ? 'token accepted, PayPilot metrics present' : `HTTP ${metrics.status}`
      );
    } catch {
      record(false, 'API metrics', 'not reachable — is the API running?');
    }
  }

  // Prometheus
  try {
    const targets = await checkFetch(`${prometheusUrl}/api/v1/targets`);
    const data = (await targets.json()) as {
      data?: { activeTargets?: Array<{ labels?: { job?: string }; health?: string }> };
    };
    const target = data.data?.activeTargets?.find(
      (item) => item.labels?.job === 'paypilot-api'
    );
    record(
      Boolean(target && target.health === 'up'),
      'Prometheus target',
      target ? `paypilot-api is ${target.health}` : 'paypilot-api target not found'
    );
  } catch {
    record(false, 'Prometheus', 'not reachable — docker compose up -d prometheus');
  }

  // Grafana
  try {
    const grafana = await checkFetch(`${grafanaUrl}/api/health`);
    record(grafana.ok, 'Grafana', `HTTP ${grafana.status}`);
  } catch {
    record(false, 'Grafana', 'not reachable — docker compose up -d grafana');
  }

  // Web
  try {
    const web = await checkFetch(webUrl);
    record(web.ok, 'Web app', `${webUrl} -> HTTP ${web.status}`);
  } catch {
    record(false, 'Web app', 'not reachable — run npm run dev:web');
  }

  const failed = results.filter((result) => !result.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
  if (failed.length > 0) {
    console.log('\nFix the FAIL lines above before presenting.');
    process.exit(1);
  }
  console.log('Ready to present.');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
