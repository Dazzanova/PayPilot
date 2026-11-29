# Self-Service Accounts & Live Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let HR create employee accounts from the Employee Directory so employees and managers can use attendance, leave, and payslips end to end, and replace the mock dashboard with a live role-aware one.

**Architecture:** Extend the existing employees module with a Keycloak admin provisioner and an invite endpoint that links `Employee.userId`. Add a `dashboard` feature that composes existing tenant-scoped tables into one role-aware payload. Add a new web page for the live dashboard so the protected `DashboardPage.tsx` is never edited, and add an invite dialog to the Employee Directory.

**Tech Stack:** TypeScript, Express, Prisma/PostgreSQL with RLS, Zod, node:test, React 18, React Router 6, Tailwind, Keycloak Admin REST API.

---

## Constraints

- Work on `feat/self-service-accounts`; never `main`.
- Never stage or commit `apps/web/src/pages/DashboardPage.tsx`, `DepartmentsPage.tsx`, or `SettingsPage.tsx`.
- Never edit `apps/web/src/pages/SettingsPage.tsx`. Its current working-tree version already renders live user/org data, which satisfies the read-only settings goal.
- Never log, store, or audit the temporary password.
- All new API queries use the tenant transaction (`tx`) so RLS applies.

## File Structure

**Create**
- `apps/api/src/lib/keycloakAdmin.ts` — Keycloak Admin REST client and `AccountProvisioner` interface.
- `apps/api/src/lib/keycloakAdmin.test.ts` — fake-fetch tests for token, create/reset, and existing-user reuse.
- `apps/api/src/routes/employees.invite.integration.test.ts` — invite and lifecycle integration tests with a fake provisioner.
- `apps/api/src/features/dashboard/dashboard.service.ts` — role-scoped dashboard aggregation.
- `apps/api/src/features/dashboard/dashboard.routes.ts` — `GET /api/dashboard`.
- `apps/api/src/features/dashboard/dashboard.integration.test.ts` — scope and payload integration tests.
- `apps/web/src/lib/dashboard.ts` — dashboard API client.
- `apps/web/src/components/employees/InviteAccountDialog.tsx` — role picker + one-time password result.
- `apps/web/src/pages/HomeDashboardPage.tsx` — live role-aware dashboard.
- `scripts/ensure-keycloak-admin-client.ts` — idempotent client + service-account role setup for existing realms.

**Modify**
- `apps/api/src/config/env.ts` — Keycloak admin client env vars.
- `apps/api/src/routes/employees.schema.ts` — invite schema.
- `apps/api/src/routes/employees.dto.ts` — account fields and user relation.
- `apps/api/src/routes/employees.service.ts` — invite, compensation, status sync.
- `apps/api/src/routes/employees.routes.ts` — `POST /:id/invite`.
- `apps/api/src/routes/index.ts` — mount dashboard router.
- `apps/web/src/types/index.ts` — employee account, invite, and dashboard types.
- `apps/web/src/lib/employees.ts` — invite client.
- `apps/web/src/pages/EmployeesPage.tsx` — invite row action and account badge.
- `apps/web/src/app/router.tsx` — index route points at `HomeDashboardPage`.
- `apps/web/src/components/layout/Sidebar.tsx` — remove mock badge/demo copy.
- `package.json` — `setup:keycloak-admin` script.
- `.env.example` — document Keycloak admin client vars.
- `docker/keycloak/realm/paypilot-realm.json` — add `paypilot-admin` client.
- `README.md` — account invite, dashboard, setup docs.

---

## Task 1: Keycloak admin provisioner

**Files:**
- Create: `apps/api/src/lib/keycloakAdmin.ts`
- Test: `apps/api/src/lib/keycloakAdmin.test.ts`
- Modify: `apps/api/src/config/env.ts`

- [ ] **Step 1: Add env vars**

Add to `envSchema` in `apps/api/src/config/env.ts`:

```ts
  KEYCLOAK_URL: z.string().url().default('http://localhost:8080'),
  KEYCLOAK_REALM: z.string().min(1).default('paypilot'),
  KEYCLOAK_ADMIN_CLIENT_ID: z.string().min(1).optional(),
  KEYCLOAK_ADMIN_CLIENT_SECRET: z.string().min(1).optional(),
```

Add the same fields to the `NODE_ENV === 'test'` fallback object.

- [ ] **Step 2: Write the failing test**

```ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createKeycloakAdminProvisioner } from './keycloakAdmin';

interface Call { url: string; init?: RequestInit }

function fakeFetch(handler: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = { url: String(input), init };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
  return { fetchImpl, calls };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('keycloakAdmin', () => {
  it('creates a user, sets a temporary password, and reuses an existing user', async () => {
    let created = false;
    const { fetchImpl, calls } = fakeFetch((call) => {
      if (call.url.endsWith('/protocol/openid-connect/token')) {
        return json({ access_token: 'token', expires_in: 300 });
      }
      if (call.url.includes('/users?') && !created) return json([]);
      if (call.url.endsWith('/users') && call.init?.method === 'POST') {
        created = true;
        return new Response(null, { status: 201 });
      }
      if (call.url.includes('/users?')) {
        return json([{ id: 'kc-1', username: 'new@example.com' }]);
      }
      if (call.url.endsWith('/users/kc-1/reset-password')) {
        return new Response(null, { status: 204 });
      }
      throw new Error(`unexpected ${call.init?.method} ${call.url}`);
    });

    const provisioner = createKeycloakAdminProvisioner({
      baseUrl: 'http://kc',
      realm: 'paypilot',
      clientId: 'paypilot-admin',
      clientSecret: 'secret',
      fetchImpl,
    });

    const result = await provisioner.provisionAccount({
      email: 'new@example.com',
      firstName: 'New',
      lastName: 'Hire',
    });

    assert.equal(result.subject, 'kc-1');
    assert.equal(result.created, true);
    assert.ok(result.temporaryPassword.length >= 12);

    const reset = calls.find((call) => call.url.endsWith('/reset-password'));
    assert.ok(reset);
    const body = JSON.parse(String(reset.init?.body));
    assert.equal(body.temporary, true);
    assert.equal(body.value, result.temporaryPassword);
    assert.equal(calls.filter((call) => call.url.endsWith('/token')).length, 1);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npm test --workspace=apps/api -- --test-name-pattern keycloakAdmin`
Expected: FAIL because `./keycloakAdmin` does not exist.

- [ ] **Step 4: Implement the provisioner**

```ts
import { randomBytes } from 'node:crypto';
import { config } from '../config/env';
import { HttpError } from './httpError';

export interface ProvisionedAccount {
  subject: string;
  temporaryPassword: string;
  created: boolean;
}

export interface AccountProvisioner {
  provisionAccount(input: {
    email: string;
    firstName: string;
    lastName: string;
  }): Promise<ProvisionedAccount>;
  deleteAccount(subject: string): Promise<void>;
  setEnabled(subject: string, enabled: boolean): Promise<void>;
}

export interface KeycloakAdminOptions {
  baseUrl: string;
  realm: string;
  clientId: string;
  clientSecret: string;
  fetchImpl?: typeof fetch;
}

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
}

function temporaryPassword(): string {
  return `${randomBytes(12).toString('base64url')}aA1!`;
}

export function createKeycloakAdminProvisioner(
  options: KeycloakAdminOptions
): AccountProvisioner {
  const baseUrl = options.baseUrl.replace(/\/$/, '');
  const realm = encodeURIComponent(options.realm);
  const fetchImpl = options.fetchImpl ?? fetch;
  let cached: { token: string; expiresAt: number } | null = null;

  async function token(force = false): Promise<string> {
    if (!force && cached && cached.expiresAt > Date.now() + 30_000) {
      return cached.token;
    }
    const response = await fetchImpl(
      `${baseUrl}/realms/${realm}/protocol/openid-connect/token`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: options.clientId,
          client_secret: options.clientSecret,
        }),
      }
    );
    if (!response.ok) {
      throw new HttpError(503, 'ACCOUNT_PROVISIONING_UNAVAILABLE', 'Account provisioning is unavailable');
    }
    const data = (await response.json()) as TokenResponse;
    if (!data.access_token) {
      throw new HttpError(503, 'ACCOUNT_PROVISIONING_UNAVAILABLE', 'Account provisioning is unavailable');
    }
    cached = {
      token: data.access_token,
      expiresAt: Date.now() + Math.max(30, data.expires_in ?? 60) * 1000,
    };
    return data.access_token;
  }

  async function request(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set('authorization', `Bearer ${await token()}`);
    if (init.body) headers.set('content-type', 'application/json');
    const response = await fetchImpl(`${baseUrl}/admin/realms/${realm}${path}`, {
      ...init,
      headers,
    });
    if (response.status === 401 && retry) {
      cached = null;
      return request(path, init, false);
    }
    return response;
  }

  async function findUser(email: string): Promise<{ id: string } | null> {
    const response = await request(
      `/users?username=${encodeURIComponent(email)}&exact=true`
    );
    if (!response.ok) {
      throw new HttpError(503, 'ACCOUNT_PROVISIONING_UNAVAILABLE', 'Account provisioning is unavailable');
    }
    const users = (await response.json()) as Array<{ id: string; username: string }>;
    return users.find((user) => user.username.toLowerCase() === email.toLowerCase()) ?? null;
  }

  async function deleteAccount(subject: string): Promise<void> {
    const response = await request(`/users/${subject}`, { method: 'DELETE' });
    if (!response.ok && response.status !== 404) {
      throw new HttpError(503, 'ACCOUNT_PROVISIONING_UNAVAILABLE', 'Account provisioning is unavailable');
    }
  }

  return {
    async provisionAccount({ email, firstName, lastName }) {
      const username = email.toLowerCase();
      let user = await findUser(username);
      let created = false;

      if (!user) {
        const response = await request('/users', {
          method: 'POST',
          body: JSON.stringify({
            username,
            email: username,
            firstName,
            lastName,
            enabled: true,
            emailVerified: true,
          }),
        });
        if (!response.ok) {
          throw new HttpError(503, 'ACCOUNT_PROVISIONING_UNAVAILABLE', 'Account provisioning is unavailable');
        }
        created = true;
        user = await findUser(username);
        if (!user) {
          throw new HttpError(503, 'ACCOUNT_PROVISIONING_UNAVAILABLE', 'Account provisioning is unavailable');
        }
      }

      const password = temporaryPassword();
      const reset = await request(`/users/${user.id}/reset-password`, {
        method: 'PUT',
        body: JSON.stringify({ type: 'password', value: password, temporary: true }),
      });
      if (!reset.ok) {
        if (created) await deleteAccount(user.id).catch(() => undefined);
        throw new HttpError(503, 'ACCOUNT_PROVISIONING_UNAVAILABLE', 'Account provisioning is unavailable');
      }

      return { subject: user.id, temporaryPassword: password, created };
    },

    deleteAccount,

    async setEnabled(subject, enabled) {
      const response = await request(`/users/${subject}`, {
        method: 'PUT',
        body: JSON.stringify({ enabled }),
      });
      if (!response.ok && response.status !== 404) {
        throw new HttpError(503, 'ACCOUNT_PROVISIONING_UNAVAILABLE', 'Account provisioning is unavailable');
      }
    },
  };
}

export function getKeycloakAdmin(): AccountProvisioner | null {
  if (!config.KEYCLOAK_ADMIN_CLIENT_ID || !config.KEYCLOAK_ADMIN_CLIENT_SECRET) {
    return null;
  }
  return createKeycloakAdminProvisioner({
    baseUrl: config.KEYCLOAK_URL,
    realm: config.KEYCLOAK_REALM,
    clientId: config.KEYCLOAK_ADMIN_CLIENT_ID,
    clientSecret: config.KEYCLOAK_ADMIN_CLIENT_SECRET,
  });
}

export function requireKeycloakAdmin(): AccountProvisioner {
  const provisioner = getKeycloakAdmin();
  if (!provisioner) {
    throw new HttpError(
      503,
      'ACCOUNT_PROVISIONING_UNAVAILABLE',
      'Employee invitations are not configured. Set KEYCLOAK_ADMIN_CLIENT_ID and KEYCLOAK_ADMIN_CLIENT_SECRET.'
    );
  }
  return provisioner;
}
```

Note: `this.deleteAccount` inside the object literal is fragile under destructuring. Replace it with a local `deleteAccount` function declared before the returned object and call that.

- [ ] **Step 5: Run test to verify it passes**

Run: `npm test --workspace=apps/api -- --test-name-pattern keycloakAdmin`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/lib/keycloakAdmin.ts apps/api/src/lib/keycloakAdmin.test.ts apps/api/src/config/env.ts
git commit -m "feat(api): add Keycloak account provisioner"
```

---

## Task 2: Employee account fields, invite service, and route

**Files:**
- Modify: `apps/api/src/routes/employees.dto.ts`
- Modify: `apps/api/src/routes/employees.schema.ts`
- Modify: `apps/api/src/routes/employees.service.ts`
- Modify: `apps/api/src/routes/employees.routes.ts`
- Test: `apps/api/src/routes/employees.invite.integration.test.ts`

- [ ] **Step 1: Write the failing invite integration test**

Create `apps/api/src/routes/employees.invite.integration.test.ts` with dedicated org/user fixtures (`88888888-...` / `99999999-...`) so it does not race the existing employee test. Use `RUN_DB_INTEGRATION=1` gating and a fake provisioner:

```ts
const fakeProvisioner = {
  calls: [] as Array<{ action: string; subject: string; enabled?: boolean }>,
  async provisionAccount(input: { email: string }) {
    this.calls.push({ action: 'provision', subject: `kc-${input.email}` });
    return {
      subject: `kc-${input.email}`,
      temporaryPassword: 'TempPass123!',
      created: true,
    };
  },
  async deleteAccount(subject: string) {
    this.calls.push({ action: 'delete', subject });
  },
  async setEnabled(subject: string, enabled: boolean) {
    this.calls.push({ action: 'enabled', subject, enabled });
  },
};
```

Tests to write:

```ts
it('invites an employee, links the user, and never audits the password', async () => {
  const employee = await withOrganizationContext(org, (tx) =>
    createEmployee(tx, org, hrUser, input({ email: 'invite-hire@example.com' }))
  );

  const result = await withOrganizationContext(org, (tx) =>
    inviteEmployee(tx, org, hrUser, employee.id, UserRole.EMPLOYEE, fakeProvisioner)
  );

  assert.equal(result.employee.userId, result.account.userId);
  assert.equal(result.employee.accountRole, UserRole.EMPLOYEE);
  assert.equal(result.account.temporaryPassword, 'TempPass123!');

  const stored = await adminPrisma.employee.findUniqueOrThrow({ where: { id: employee.id } });
  assert.ok(stored.userId);
  const user = await adminPrisma.user.findUniqueOrThrow({ where: { id: stored.userId } });
  assert.equal(user.email, 'invite-hire@example.com');
  assert.equal(user.role, UserRole.EMPLOYEE);
  assert.equal(user.identitySubject, 'kc-invite-hire@example.com');

  const audit = await adminPrisma.auditLog.findFirstOrThrow({
    where: { organizationId: org, action: 'employee.account_invited' },
  });
  assert.equal(JSON.stringify(audit.metadata).includes('TempPass123!'), false);
});

it('rejects a second invite for a linked employee', async () => {
  const employee = await withOrganizationContext(org, (tx) =>
    createEmployee(tx, org, hrUser, input({ email: 'already-linked@example.com' }))
  );
  await withOrganizationContext(org, (tx) =>
    inviteEmployee(tx, org, hrUser, employee.id, UserRole.EMPLOYEE, fakeProvisioner)
  );
  await expectHttpError(
    withOrganizationContext(org, (tx) =>
      inviteEmployee(tx, org, hrUser, employee.id, UserRole.EMPLOYEE, fakeProvisioner)
    ),
    409,
    'EMPLOYEE_ALREADY_HAS_ACCOUNT'
  );
});

it('reuses an unlinked same-tenant user and rejects a cross-tenant user', async () => {
  await adminPrisma.user.create({
    data: { organizationId: org, email: 'preexisting@example.com', role: UserRole.EMPLOYEE },
  });
  const employee = await withOrganizationContext(org, (tx) =>
    createEmployee(tx, org, hrUser, input({ email: 'preexisting@example.com' }))
  );
  const result = await withOrganizationContext(org, (tx) =>
    inviteEmployee(tx, org, hrUser, employee.id, UserRole.MANAGER, fakeProvisioner)
  );
  assert.equal(result.employee.accountRole, UserRole.MANAGER);

  await adminPrisma.user.create({
    data: { organizationId: otherOrg, email: 'other-tenant@example.com' },
  });
  const other = await withOrganizationContext(org, (tx) =>
    createEmployee(tx, org, hrUser, input({ email: 'other-tenant@example.com' }))
  );
  await expectHttpError(
    withOrganizationContext(org, (tx) =>
      inviteEmployee(tx, org, hrUser, other.id, UserRole.EMPLOYEE, fakeProvisioner)
    ),
    409,
    'EMAIL_ALREADY_EXISTS'
  );
});

it('disables and re-enables the linked account with employee status', async () => {
  const employee = await withOrganizationContext(org, (tx) =>
    createEmployee(tx, org, hrUser, input({ email: 'lifecycle@example.com' }))
  );
  const invited = await withOrganizationContext(org, (tx) =>
    inviteEmployee(tx, org, hrUser, employee.id, UserRole.EMPLOYEE, fakeProvisioner)
  );
  await withOrganizationContext(org, (tx) =>
    changeEmployeeStatus(tx, org, hrUser, employee.id, 'TERMINATED', fakeProvisioner)
  );
  let user = await adminPrisma.user.findUniqueOrThrow({ where: { id: invited.account.userId } });
  assert.equal(user.isActive, false);
  assert.ok(fakeProvisioner.calls.some((call) => call.action === 'enabled' && call.enabled === false));

  await withOrganizationContext(org, (tx) =>
    changeEmployeeStatus(tx, org, hrUser, employee.id, 'ACTIVE', fakeProvisioner)
  );
  user = await adminPrisma.user.findUniqueOrThrow({ where: { id: invited.account.userId } });
  assert.equal(user.isActive, true);
});
```

Include `before`/`after` that upsert the org and HR user, clean employees/audit/users, create the HTTP-free fixtures, and disconnect. Use `withOrganizationContext` directly; no HTTP server is required for this test.

- [ ] **Step 2: Run test to verify it fails**

Run: `RUN_DB_INTEGRATION=1 DIRECT_URL="$(grep '^DIRECT_URL=' .env | cut -d= -f2- | tr -d '\"')" npm run test:integration --workspace=apps/api -- --test-name-pattern "invite"`
Expected: FAIL because `inviteEmployee` is not exported and account fields do not exist.

- [ ] **Step 3: Extend the DTO**

In `employees.dto.ts`:

```ts
import { EmployeeStatus, EmploymentType, Prisma, UserRole } from '@prisma/client';

export type EmployeeWithRelations = Prisma.EmployeeGetPayload<{
  include: {
    department: true;
    manager: { select: { firstName: true; lastName: true; employeeNumber: true } };
    user: { select: { id: true; email: true; role: true; isActive: true } };
  };
}>;
```

Add to `EmployeeDto` and `toEmployeeDto`:

```ts
  accountEmail: string | null;
  accountRole: UserRole | null;
  accountActive: boolean | null;
```

```ts
    accountEmail: employee.user?.email ?? null,
    accountRole: employee.user?.role ?? null,
    accountActive: employee.user?.isActive ?? null,
```

- [ ] **Step 4: Add the invite schema**

In `employees.schema.ts`:

```ts
export const employeeInviteSchema = z
  .object({ role: z.enum(['EMPLOYEE', 'MANAGER']) })
  .strict();

export type EmployeeInviteInput = z.infer<typeof employeeInviteSchema>;
```

- [ ] **Step 5: Implement the invite service**

In `employees.service.ts`, add imports:

```ts
import { UserRole } from '@prisma/client';
import type { AccountProvisioner } from '../lib/keycloakAdmin';
import type { EmployeeInviteInput } from './employees.schema';
import { logger } from '../lib/logger';
```

Extend `EMPLOYEE_INCLUDE`:

```ts
const EMPLOYEE_INCLUDE = {
  department: true,
  manager: { select: { firstName: true, lastName: true, employeeNumber: true } },
  user: { select: { id: true, email: true, role: true, isActive: true } },
} as const;
```

Add the invite service:

```ts
export interface InvitedAccount {
  userId: string;
  email: string;
  role: UserRole;
  temporaryPassword: string;
}

export async function inviteEmployee(
  tx: Tx,
  organizationId: string,
  actorId: string,
  employeeId: string,
  role: EmployeeInviteInput['role'],
  provisioner: AccountProvisioner
): Promise<{ employee: ReturnType<typeof toEmployeeDto>; account: InvitedAccount }> {
  const employee = await requireEmployee(tx, organizationId, employeeId);

  if (employee.userId) {
    throw new HttpError(409, 'EMPLOYEE_ALREADY_HAS_ACCOUNT', 'This employee already has an account');
  }

  const existingUser = await tx.user.findUnique({
    where: { email: employee.email },
  });

  if (existingUser) {
    if (existingUser.organizationId !== organizationId) {
      throw new HttpError(409, 'EMAIL_ALREADY_EXISTS', 'This email belongs to another organization');
    }
    const linked = await tx.employee.findUnique({ where: { userId: existingUser.id } });
    if (linked) {
      throw new HttpError(409, 'EMAIL_ALREADY_EXISTS', 'This account is already linked to another employee');
    }
  }

  const provisioned = await provisioner.provisionAccount({
    email: employee.email,
    firstName: employee.firstName,
    lastName: employee.lastName,
  });

  const rollback = async (error: unknown) => {
    if (provisioned.created) {
      await provisioner.deleteAccount(provisioned.subject).catch((cleanupError) => {
        logger.warn('Unable to roll back Keycloak user after invite failure', cleanupError);
      });
    }
    throw error;
  };

  try {
    const user = existingUser
      ? await tx.user.update({
          where: { id: existingUser.id },
          data: {
            identityIssuer: config.KEYCLOAK_ISSUER,
            identitySubject: provisioned.subject,
            role,
            isActive: true,
          },
        })
      : await tx.user.create({
          data: {
            organizationId,
            identityIssuer: config.KEYCLOAK_ISSUER,
            identitySubject: provisioned.subject,
            email: employee.email,
            role,
            isActive: true,
          },
        });

    const updated = await tx.employee.update({
      where: { id: employee.id, organizationId },
      data: { userId: user.id },
      include: EMPLOYEE_INCLUDE,
    });

    await writeAudit(tx, organizationId, actorId, 'employee.account_invited', employee.id, {
      userId: user.id,
      role,
      keycloakCreated: provisioned.created,
    });

    return {
      employee: toEmployeeDto(updated),
      account: {
        userId: user.id,
        email: user.email,
        role: user.role,
        temporaryPassword: provisioned.temporaryPassword,
      },
    };
  } catch (error) {
    await rollback(error);
    return undefined as never;
  }
}
```

The route already provides the transaction; no extra tenant wrapper is needed. `config` must be imported from `../config/env`.

Add status sync and extend `changeEmployeeStatus`:

```ts
async function syncAccountStatus(
  tx: Tx,
  employee: EmployeeWithRelations,
  status: EmployeeWithRelations['status'],
  provisioner?: AccountProvisioner
): Promise<void> {
  if (!employee.userId) return;
  const isActive = status !== 'TERMINATED';
  await tx.user.update({ where: { id: employee.userId }, data: { isActive } });
  if (!provisioner || !employee.user?.identitySubject) return;
  try {
    await provisioner.setEnabled(employee.user.identitySubject, isActive);
  } catch (error) {
    logger.warn('Unable to update Keycloak account status; API access is already enforced by the database', error);
  }
}
```

But `EmployeeWithRelations.user` select must include `identitySubject` for this. Update the include to `{ id, email, role, isActive, identitySubject }`, and add `identitySubject` is internal only (not in DTO). Fine.

Signature:

```ts
export async function changeEmployeeStatus(
  tx: Tx,
  organizationId: string,
  actorId: string,
  employeeId: string,
  status: EmployeeWithRelations['status'],
  provisioner?: AccountProvisioner
) {
```

After the employee update and before audit, call `await syncAccountStatus(tx, employee, status, provisioner);`.

- [ ] **Step 6: Add the route**

In `employees.routes.ts`:

```ts
import { employeeInviteSchema } from './employees.schema';
import { inviteEmployee } from './employees.service';
import { getKeycloakAdmin, requireKeycloakAdmin } from '../lib/keycloakAdmin';
```

Route:

```ts
  router.post(
    '/:id/invite',
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId } = actor(req);
      const id = parse(employeeIdSchema, req.params.id);
      const { role } = parse(employeeInviteSchema, req.body);
      const result = await inviteEmployee(
        tx,
        organizationId,
        userId,
        id,
        role,
        requireKeycloakAdmin()
      );
      return { status: 201, body: { success: true, data: result } };
    })
  );
```

In the status route, pass `getKeycloakAdmin() ?? undefined` as the sixth argument.

- [ ] **Step 7: Run tests**

```bash
npm run typecheck --workspace=apps/api
RUN_DB_INTEGRATION=1 DIRECT_URL="$(grep '^DIRECT_URL=' .env | cut -d= -f2- | tr -d '\"')" npm run test:integration --workspace=apps/api -- --test-name-pattern "invite|Employee directory"
```

Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add apps/api/src/routes/employees.dto.ts apps/api/src/routes/employees.schema.ts apps/api/src/routes/employees.service.ts apps/api/src/routes/employees.routes.ts apps/api/src/routes/employees.invite.integration.test.ts
git commit -m "feat(api): invite employees and link their accounts"
```

---

## Task 3: Role-aware dashboard API

**Files:**
- Create: `apps/api/src/features/dashboard/dashboard.service.ts`
- Create: `apps/api/src/features/dashboard/dashboard.routes.ts`
- Create: `apps/api/src/features/dashboard/dashboard.integration.test.ts`
- Modify: `apps/api/src/features/leave/leave.service.ts` (export include + awaiting filter)
- Modify: `apps/api/src/routes/index.ts`

- [ ] **Step 1: Export leave helpers**

In `leave.service.ts` rename `const INCLUDE =` to `export const LEAVE_INCLUDE =` and update all references. Rename `function awaitingFilter` to `export function awaitingFilter`.

- [ ] **Step 2: Write the failing dashboard integration test**

Create a dedicated fixture tenant with one HR user, one manager employee/user, one worker employee/user, and one unlinked employee. Insert:

- attendance today for manager and worker (PRESENT)
- pending leave for worker with an HR approval step
- one payroll run and one issued payslip for worker
- one holiday tomorrow

Assert:

```ts
const hr = await withOrganizationContext(org, (tx) =>
  getDashboard(tx, org, { userId: hrUser, role: UserRole.HR_MANAGER, timezone: 'UTC' })
);
assert.equal(hr.scope, 'ORGANIZATION');
assert.equal(hr.headcount?.total, 3);
assert.equal(hr.attendance.present, 2);
assert.equal(hr.leave.pending, 1);
assert.ok(hr.payroll?.latestRun);

const manager = await withOrganizationContext(org, (tx) =>
  getDashboard(tx, org, { userId: managerUser, role: UserRole.MANAGER, timezone: 'UTC' })
);
assert.equal(manager.scope, 'TEAM');
assert.equal(manager.attendance.totalEmployees, 1);
assert.equal(manager.leave.pending, 1);
assert.equal(manager.payroll, null);

const employee = await withOrganizationContext(org, (tx) =>
  getDashboard(tx, org, { userId: workerUser, role: UserRole.EMPLOYEE, timezone: 'UTC' })
);
assert.equal(employee.scope, 'SELF');
assert.equal(employee.me?.employeeId, worker.id);
assert.equal(employee.me?.attendanceToday?.status, 'PRESENT');
assert.ok(employee.me?.latestPayslip);
assert.equal(employee.payroll, null);
```

Also assert an unlinked user gets `scope: 'SELF'`, `me: null`, and zeroed attendance/leave.

- [ ] **Step 3: Run test to verify it fails**

Run: `RUN_DB_INTEGRATION=1 DIRECT_URL="$(grep '^DIRECT_URL=' .env | cut -d= -f2- | tr -d '\"')" npm run test:integration --workspace=apps/api -- --test-name-pattern dashboard`
Expected: FAIL because the module does not exist.

- [ ] **Step 4: Implement the service**

`dashboard.service.ts` exports:

```ts
export interface DashboardViewer {
  userId: string;
  role: UserRole;
  timezone: string;
}

export interface DashboardResponse {
  scope: 'ORGANIZATION' | 'TEAM' | 'SELF';
  today: string;
  headcount: {
    total: number;
    active: number;
    onLeave: number;
    suspended: number;
    terminated: number;
  } | null;
  attendance: {
    totalEmployees: number;
    recorded: number;
    present: number;
    remote: number;
    halfDay: number;
    onLeave: number;
    absent: number;
    attendanceRate: number;
  };
  leave: {
    pending: number;
    approved: number;
    rejected: number;
    cancelled: number;
    awaitingMe: number;
    recent: LeaveRequestDto[];
  };
  payroll: { latestRun: PayrollRunSummaryDto | null } | null;
  me: {
    employeeId: string;
    employeeName: string;
    employeeNumber: string;
    attendanceToday: {
      status: AttendanceStatus;
      checkInTime: string | null;
      checkOutTime: string | null;
    } | null;
    pendingLeave: number;
    latestPayslip: PayslipDto | null;
  } | null;
  upcomingHolidays: Array<{ id: string; date: string; name: string }>;
}

export async function getDashboard(
  tx: Prisma.TransactionClient,
  organizationId: string,
  viewer: DashboardViewer
): Promise<DashboardResponse>
```

Implementation rules:

```ts
const today = todayInTimeZone(viewer.timezone);
const todayDate = new Date(`${today}T00:00:00.000Z`);
const isHr = viewer.role === 'SUPER_ADMIN' || viewer.role === 'ADMIN' || viewer.role === 'HR_MANAGER';

const own = await tx.employee.findFirst({
  where: { organizationId, userId: viewer.userId },
  select: { id: true, firstName: true, lastName: true, employeeNumber: true },
});

const scope = isHr ? 'ORGANIZATION' : viewer.role === 'MANAGER' && own ? 'TEAM' : 'SELF';

let scopedIds: string[] | null = null;
if (scope === 'TEAM' && own) {
  const reports = await tx.employee.findMany({
    where: { organizationId, managerId: own.id, status: { not: 'TERMINATED' } },
    select: { id: true },
  });
  scopedIds = reports.map((row) => row.id);
} else if (scope === 'SELF') {
  scopedIds = own ? [own.id] : [];
}

const employeeFilter = scopedIds ? { employeeId: { in: scopedIds } } : {};
const employeeIdFilter = scopedIds ? { id: { in: scopedIds } } : {};
```

Run these queries with `Promise.all`:

```ts
const attendanceWhere = { organizationId, workDate: todayDate, ...employeeFilter } as Prisma.AttendanceRecordWhereInput;
const leaveWhere = { organizationId, ...employeeFilter } as Prisma.LeaveRequestWhereInput;

const [attendanceGroups, leaveGroups, totalEmployees, headcountGroups, awaitingMe, recent, latestRun, holidays, ownAttendance, ownPendingLeave, ownPayslip] = await Promise.all([...]);
```

- `attendanceGroups`: `tx.attendanceRecord.groupBy({ by: ['status'], where: attendanceWhere, _count: { _all: true } })`
- `leaveGroups`: `tx.leaveRequest.groupBy({ by: ['status'], where: leaveWhere, _count: { _all: true } })`
- `totalEmployees`: `tx.employee.count({ where: { organizationId, ...employeeIdFilter, status: { in: ['ACTIVE', 'ON_LEAVE'] } } })` — when `scopedIds` is `[]`, this is 0.
- `headcountGroups`: only when `isHr`, else `[]`. `tx.employee.groupBy({ by: ['status'], where: { organizationId }, _count: { _all: true } })`
- `awaitingMe`: `tx.leaveRequest.count({ where: { organizationId, AND: [awaitingFilter({ userId: viewer.userId, role: viewer.role })] } })`
- `recent`: `tx.leaveRequest.findMany({ where: leaveWhere, include: LEAVE_INCLUDE, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 5 })`
- `latestRun`: `isHr ? tx.payrollRun.findFirst({ where: { organizationId }, include: { _count: { select: { payslips: true } } }, orderBy: [{ periodStart: 'desc' }, { id: 'desc' }] }) : null`
- `holidays`: `tx.holiday.findMany({ where: { organizationId, date: { gte: todayDate } }, orderBy: { date: 'asc' }, take: 5 })`
- `ownAttendance`: own ? `tx.attendanceRecord.findUnique({ where: { employeeId_workDate: { employeeId: own.id, workDate: todayDate } }, select: { status, checkInTime, checkOutTime, workDate } })` : null
- `ownPendingLeave`: own ? `tx.leaveRequest.count({ where: { organizationId, employeeId: own.id, status: 'PENDING' } })` : 0
- `ownPayslip`: own ? `tx.payslip.findFirst({ where: { organizationId, employeeId: own.id }, include: PAYSLIP_INCLUDE, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] })` : null

Compute:

```ts
const present = counts.PRESENT ?? 0;
const remote = counts.REMOTE ?? 0;
const halfDay = counts.HALF_DAY ?? 0;
const recorded = present + remote + halfDay + (counts.ON_LEAVE ?? 0) + (counts.ABSENT ?? 0);
const attendanceRate = totalEmployees === 0
  ? 0
  : Math.round(((present + remote + halfDay * 0.5) / totalEmployees) * 1000) / 10;
```

Return `headcount` only when `isHr`, `payroll` only when `isHr`, `me` when `own`, and map `recent` with `toLeaveDto(row, { userId: viewer.userId, role: viewer.role })`.

- [ ] **Step 5: Implement the route and mount it**

```ts
router.get('/', requireRole(...ALL_ROLES), tenantRouteHandler(async (req, tx) => {
  const dashboard = await getDashboard(tx, req.auth!.organization.id, {
    userId: req.auth!.user.id,
    role: req.auth!.user.role,
    timezone: req.auth!.organization.timezone,
  });
  return { body: { success: true, data: { dashboard } } };
}));
```

Mount in `routes/index.ts`:

```ts
import { dashboardRouter } from '../features/dashboard/dashboard.routes';
apiRouter.use('/dashboard', dashboardRouter);
```

- [ ] **Step 6: Run tests**

```bash
npm run typecheck --workspace=apps/api
RUN_DB_INTEGRATION=1 DIRECT_URL="$(grep '^DIRECT_URL=' .env | cut -d= -f2- | tr -d '\"')" npm run test:integration --workspace=apps/api -- --test-name-pattern "dashboard|leave|Employee directory"
```

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add apps/api/src/features/dashboard apps/api/src/features/leave/leave.service.ts apps/api/src/routes/index.ts
git commit -m "feat(api): add role-aware dashboard endpoint"
```

---

## Task 4: Web types, API clients, and invite dialog

**Files:**
- Modify: `apps/web/src/types/index.ts`
- Modify: `apps/web/src/lib/employees.ts`
- Create: `apps/web/src/lib/dashboard.ts`
- Create: `apps/web/src/components/employees/InviteAccountDialog.tsx`
- Modify: `apps/web/src/pages/EmployeesPage.tsx`

- [ ] **Step 1: Add web types**

In `types/index.ts` add to `EmployeeDto`:

```ts
  accountEmail: string | null;
  accountRole: UserRole | null;
  accountActive: boolean | null;
```

Add:

```ts
export interface EmployeeInviteInput {
  role: 'EMPLOYEE' | 'MANAGER';
}

export interface EmployeeInviteResult {
  employee: EmployeeDto;
  account: {
    userId: string;
    email: string;
    role: UserRole;
    temporaryPassword: string;
  };
}

export interface DashboardDto {
  scope: 'ORGANIZATION' | 'TEAM' | 'SELF';
  today: string;
  headcount: {
    total: number;
    active: number;
    onLeave: number;
    suspended: number;
    terminated: number;
  } | null;
  attendance: {
    totalEmployees: number;
    recorded: number;
    present: number;
    remote: number;
    halfDay: number;
    onLeave: number;
    absent: number;
    attendanceRate: number;
  };
  leave: {
    pending: number;
    approved: number;
    rejected: number;
    cancelled: number;
    awaitingMe: number;
    recent: LeaveRequestDto[];
  };
  payroll: { latestRun: PayrollRunSummaryDto | null } | null;
  me: {
    employeeId: string;
    employeeName: string;
    employeeNumber: string;
    attendanceToday: {
      status: AttendanceStatus;
      checkInTime: string | null;
      checkOutTime: string | null;
    } | null;
    pendingLeave: number;
    latestPayslip: PayslipDto | null;
  } | null;
  upcomingHolidays: Array<{ id: string; date: string; name: string }>;
}
```

- [ ] **Step 2: Add clients**

`lib/employees.ts`:

```ts
export function inviteEmployee(
  id: string,
  input: EmployeeInviteInput
): Promise<EmployeeInviteResult> {
  return api.post<EmployeeInviteResult>(`/employees/${id}/invite`, input);
}
```

`lib/dashboard.ts`:

```ts
import { api } from './api';
import type { DashboardDto } from '../types';

export function getDashboard(): Promise<{ dashboard: DashboardDto }> {
  return api.get<{ dashboard: DashboardDto }>('/dashboard');
}
```

- [ ] **Step 3: Build the invite dialog**

`InviteAccountDialog.tsx` props: `employee: EmployeeDto | null`, `onClose`, `onInvited`. Use `Modal`, `Button`, `ApiError`, `inviteEmployee`. State: `role` default `EMPLOYEE`, `saving`, `error`, `result: EmployeeInviteResult | null`. Render role select and a warning that the password is shown once. On success render the temp password in a monospace box with a Copy button; do not call `onInvited` until the dialog closes so the list refresh does not unmount the password.

- [ ] **Step 4: Wire the directory**

In `EmployeesPage.tsx`:

- import `UserPlus`, `InviteAccountDialog`, and `inviteEmployee` (client).
- add `const [inviteTarget, setInviteTarget] = useState<EmployeeDto | null>(null);`
- under the employee email, render:

```tsx
{employee.accountRole ? (
  <Badge variant={employee.accountActive ? 'success' : 'neutral'} size="sm">
    {employee.accountRole === 'MANAGER' ? 'Manager account' : 'Employee account'}
  </Badge>
) : (
  <span className="text-[10px] text-slate-400">No account</span>
)}
```

- add a row action button:

```tsx
{!employee.userId && employee.status !== 'TERMINATED' && (
  <button
    type="button"
    onClick={() => setInviteTarget(employee)}
    className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
    aria-label={`Invite ${employee.firstName} ${employee.lastName}`}
  >
    <UserPlus className="w-3.5 h-3.5" />
  </button>
)}
```

- render the dialog:

```tsx
<InviteAccountDialog
  key={inviteTarget?.id ?? 'none'}
  employee={inviteTarget}
  onClose={() => setInviteTarget(null)}
  onInvited={() => void load()}
/>
```

- [ ] **Step 5: Verify**

Run: `npm run typecheck --workspace=apps/web`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/types/index.ts apps/web/src/lib/employees.ts apps/web/src/lib/dashboard.ts apps/web/src/components/employees/InviteAccountDialog.tsx apps/web/src/pages/EmployeesPage.tsx
git commit -m "feat(web): invite employee accounts from the directory"
```

---

## Task 5: Live dashboard page and navigation cleanup

**Files:**
- Create: `apps/web/src/pages/HomeDashboardPage.tsx`
- Modify: `apps/web/src/app/router.tsx`
- Modify: `apps/web/src/components/layout/Sidebar.tsx`
- Do not touch: `apps/web/src/pages/DashboardPage.tsx`

- [ ] **Step 1: Build the page**

`HomeDashboardPage.tsx` uses `useAuth`, `getDashboard`, `ApiError`, `Link`, and `Badge`. It must:

- show loading and error states with a Retry button;
- show four summary cards chosen by `dashboard.scope`:
  - ORG: Headcount (`headcount.total`), Present today, Pending leave, Latest payroll net;
  - TEAM: Team size (`attendance.totalEmployees`), Present today, Awaiting my approval, Upcoming holidays;
  - SELF: My attendance today, My pending leave, My latest payslip net, Upcoming holidays.
- render an attendance breakdown row (present / remote / half day / absent / on leave) and the attendance rate;
- render `leave.recent` as a list with employee name, type, dates, status, and a `Link to="/leave"`;
- render `me` as a "My day" card with attendance status and latest payslip, or a "No employee profile linked" callout when `me` is null;
- render `payroll.latestRun` with period, status, gross/net when present;
- render upcoming holidays;
- never use `mockData`.

Use small local helper components inside the file; no new shared UI primitives are required.

- [ ] **Step 2: Route the index to the new page**

In `router.tsx`:

```ts
const HomeDashboardPage = lazy(() =>
  import('../pages/HomeDashboardPage').then((m) => ({ default: m.HomeDashboardPage }))
);
```

Replace the index route's `<DashboardPage />` with `<HomeDashboardPage />`. Remove the now-unused `DashboardPage` lazy import.

- [ ] **Step 3: Clean the sidebar**

In `Sidebar.tsx`:

- remove `badge: '3'` from Leave Management;
- delete the bottom "Sandbox Mode" block and replace it with the signed-in role:

```tsx
<div className="p-3 m-3 rounded-lg bg-slate-800/80 border border-slate-700/60 text-xs text-slate-400">
  <div className="flex items-center gap-2 text-slate-200 font-semibold mb-1">
    <ShieldAlert className="w-4 h-4" />
    <span>{user?.role.replace(/_/g, ' ') ?? 'No role'}</span>
  </div>
  <p className="text-[11px] leading-relaxed text-slate-400">{user?.email ?? 'Not signed in'}</p>
</div>
```

- [ ] **Step 4: Verify**

```bash
npm run typecheck --workspace=apps/web
npm run build --workspace=apps/web
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/pages/HomeDashboardPage.tsx apps/web/src/app/router.tsx apps/web/src/components/layout/Sidebar.tsx
git commit -m "feat(web): add live role-aware dashboard"
```

---

## Task 6: Keycloak setup script, realm client, environment, and docs

**Files:**
- Create: `scripts/ensure-keycloak-admin-client.ts`
- Modify: `package.json`
- Modify: `.env.example`
- Modify: `docker/keycloak/realm/paypilot-realm.json`
- Modify: `README.md`

- [ ] **Step 1: Add the realm client**

Add to `clients` in `paypilot-realm.json`:

```json
{
  "clientId": "paypilot-admin",
  "name": "PayPilot API Admin",
  "description": "Confidential service account used by the API to invite employees",
  "enabled": true,
  "protocol": "openid-connect",
  "publicClient": false,
  "bearerOnly": false,
  "standardFlowEnabled": false,
  "implicitFlowEnabled": false,
  "directAccessGrantsEnabled": false,
  "serviceAccountsEnabled": true,
  "secret": "dev-only-paypilot-admin-secret"
}
```

- [ ] **Step 2: Add the setup script**

`scripts/ensure-keycloak-admin-client.ts` must:

1. read `KEYCLOAK_URL`, `KEYCLOAK_REALM`, `KEYCLOAK_ADMIN_USER`, `KEYCLOAK_ADMIN_PASSWORD`, and `KEYCLOAK_ADMIN_CLIENT_SECRET`;
2. obtain a master-realm admin token (`admin-cli`, password grant);
3. find or create the `paypilot-admin` client with the secret, `publicClient: false`, `serviceAccountsEnabled: true`, `standardFlowEnabled: false`;
4. read the client's service-account user;
5. find the `realm-management` client and its `view-users`, `query-users`, `manage-users` roles;
6. assign those roles to the service account;
7. print a short success summary and exit non-zero on any failure.

Add to root `package.json`:

```json
"setup:keycloak-admin": "tsx scripts/ensure-keycloak-admin-client.ts"
```

- [ ] **Step 3: Document env**

Add to `.env.example` under Keycloak:

```
# Confidential service-account client used by the API to create employee
# accounts. Run "npm run setup:keycloak-admin" once after Keycloak starts.
KEYCLOAK_ADMIN_CLIENT_ID=paypilot-admin
KEYCLOAK_ADMIN_CLIENT_SECRET=dev-only-paypilot-admin-secret
```

- [ ] **Step 4: Update README**

Add a section covering:

- how HR invites an employee from the Employee Directory and shows the one-time password;
- that the password is temporary and Keycloak forces a reset at first login;
- `npm run setup:keycloak-admin` for existing Keycloak volumes;
- the Keycloak admin client env vars;
- the live role-aware dashboard and what each role sees;
- that `/settings` is read-only for the signed-in user.

Update the roadmap to mark self-service accounts and the live dashboard complete.

- [ ] **Step 5: Verify**

```bash
npm run typecheck
npm run test --workspace=apps/api
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add scripts/ensure-keycloak-admin-client.ts package.json .env.example docker/keycloak/realm/paypilot-realm.json README.md
git commit -m "chore: document and configure employee account provisioning"
```

---

## Task 7: Full verification

- [ ] **Step 1: Schema and typecheck**

```bash
npm run prisma:validate
npm run typecheck
```

Expected: PASS.

- [ ] **Step 2: Unit tests**

```bash
npm test --workspace=apps/api
```

Expected: PASS.

- [ ] **Step 3: Integration tests**

```bash
RUN_DB_INTEGRATION=1 DIRECT_URL="$(grep '^DIRECT_URL=' .env | cut -d= -f2- | tr -d '\"')" npm run test:integration --workspace=apps/api
```

Expected: PASS.

- [ ] **Step 4: Builds**

```bash
npm run build --workspace=apps/api
npm run build --workspace=apps/web
```

Expected: PASS.

- [ ] **Step 5: Protect the working tree**

```bash
git status --short
```

Expected: the only remaining modified files are the three protected pages, and none is staged.

---

## Self-Review Notes

- **Spec coverage:** invite/link, one-time temp password, role choice, DB + Keycloak disable on termination, live role-aware dashboard, read-only settings (already present in the protected working-tree file), docs, and tests are all covered.
- **Deviations:** the live dashboard is a new `HomeDashboardPage.tsx` routed at `/` so `DashboardPage.tsx` is never edited or staged. `SettingsPage.tsx` is untouched by design.
- **Type consistency:** `accountRole`/`accountActive`/`accountEmail` are used consistently in API and web DTOs; `DashboardDto` mirrors the API response.
