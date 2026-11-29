import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient, UserRole } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { withOrganizationContext } from '../lib/tenant';
import { HttpError } from '../lib/httpError';
import type { AccountProvisioner } from '../lib/keycloakAdmin';
import {
  changeEmployeeStatus,
  createEmployee,
  inviteEmployee,
} from './employees.service';

const dbIntegration = process.env.RUN_DB_INTEGRATION === '1';
const describeDb = dbIntegration ? describe : describe.skip;

const org = '12121212-1212-4212-8212-121212121212';
const otherOrg = '34343434-3434-4343-8343-343434343434';
const hrUser = '12121212-1212-4212-8212-121212121201';
const otherUser = '34343434-3434-4343-8343-343434343401';

let adminPrisma: PrismaClient;

const input = (overrides: Record<string, unknown> = {}) => ({
  firstName: 'Alex',
  lastName: 'Mercer',
  email: 'alex.mercer@example.com',
  phone: '+1 (555) 234-5678',
  jobTitle: 'VP of Engineering',
  employmentType: 'FULL_TIME' as const,
  joinedAt: '2026-01-15',
  baseSalary: '145000.00',
  state: null,
  pfApplicable: true,
  esiApplicable: true,
  departmentId: null,
  ...overrides,
});

function createFakeProvisioner() {
  const calls: Array<{
    action: 'provision' | 'delete' | 'enabled';
    subject: string;
    enabled?: boolean;
  }> = [];

  const provisioner: AccountProvisioner = {
    async provisionAccount({ email }) {
      const subject = `kc-${email}`;
      calls.push({ action: 'provision', subject });
      return {
        subject,
        temporaryPassword: 'TempPass123!',
        created: true,
      };
    },
    async deleteAccount(subject) {
      calls.push({ action: 'delete', subject });
    },
    async setEnabled(subject, enabled) {
      calls.push({ action: 'enabled', subject, enabled });
    },
  };

  return { provisioner, calls };
}

async function expectHttpError(
  promise: Promise<unknown>,
  status: number,
  code: string
) {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof HttpError);
    assert.equal(error.statusCode, status);
    assert.equal(error.code, code);
    return true;
  });
}

async function cleanTenants() {
  await adminPrisma.auditLog.deleteMany({
    where: { organizationId: { in: [org, otherOrg] } },
  });
  await adminPrisma.employee.deleteMany({
    where: { organizationId: { in: [org, otherOrg] } },
  });
  await adminPrisma.user.deleteMany({
    where: { organizationId: { in: [org, otherOrg] } },
  });
}

before(async () => {
  if (!dbIntegration) {
    return;
  }
  if (!process.env.DIRECT_URL) {
    throw new Error('DIRECT_URL is required for database integration tests');
  }

  adminPrisma = new PrismaClient({
    datasources: { db: { url: process.env.DIRECT_URL } },
  });

  for (const row of [
    { id: org, name: 'Invite Org', slug: 'invite-org' },
    { id: otherOrg, name: 'Other Invite Org', slug: 'other-invite-org' },
  ]) {
    await adminPrisma.organization.upsert({
      where: { id: row.id },
      update: {},
      create: { ...row, currency: 'USD', timezone: 'UTC' },
    });
  }

  await cleanTenants();

  await adminPrisma.user.create({
    data: {
      id: hrUser,
      organizationId: org,
      email: 'invite-hr@example.com',
      role: UserRole.HR_MANAGER,
      identityIssuer: 'test',
      identitySubject: `subject-${hrUser}`,
    },
  });
  await adminPrisma.user.create({
    data: {
      id: otherUser,
      organizationId: otherOrg,
      email: 'invite-other@example.com',
      role: UserRole.HR_MANAGER,
      identityIssuer: 'test',
      identitySubject: `subject-${otherUser}`,
    },
  });
});

after(async () => {
  if (!dbIntegration) {
    return;
  }

  await cleanTenants();
  await adminPrisma.organization.deleteMany({
    where: { id: { in: [org, otherOrg] } },
  });
  await adminPrisma.$disconnect();
  await prisma.$disconnect();
});

describeDb('Employee account invitations', () => {
  it('invites an employee, links the user, and never audits the password', async () => {
    const { provisioner } = createFakeProvisioner();
    const employee = await withOrganizationContext(org, (tx) =>
      createEmployee(tx, org, hrUser, input({ email: 'invite-hire@example.com' }))
    );

    const result = await withOrganizationContext(org, (tx) =>
      inviteEmployee(tx, org, hrUser, employee.id, 'EMPLOYEE', provisioner)
    );

    assert.equal(result.employee.userId, result.account.userId);
    assert.equal(result.employee.accountRole, UserRole.EMPLOYEE);
    assert.equal(result.employee.accountEmail, 'invite-hire@example.com');
    assert.equal(result.account.temporaryPassword, 'TempPass123!');

    const stored = await adminPrisma.employee.findUniqueOrThrow({
      where: { id: employee.id },
    });
    assert.ok(stored.userId);

    const user = await adminPrisma.user.findUniqueOrThrow({
      where: { id: stored.userId },
    });
    assert.equal(user.email, 'invite-hire@example.com');
    assert.equal(user.role, UserRole.EMPLOYEE);
    assert.equal(user.identitySubject, 'kc-invite-hire@example.com');

    const audit = await adminPrisma.auditLog.findFirstOrThrow({
      where: { organizationId: org, action: 'employee.account_invited' },
    });
    assert.equal(JSON.stringify(audit.metadata).includes('TempPass123!'), false);
  });

  it('rejects a second invite for a linked employee', async () => {
    const { provisioner } = createFakeProvisioner();
    const employee = await withOrganizationContext(org, (tx) =>
      createEmployee(tx, org, hrUser, input({ email: 'already-linked@example.com' }))
    );

    await withOrganizationContext(org, (tx) =>
      inviteEmployee(tx, org, hrUser, employee.id, 'EMPLOYEE', provisioner)
    );

    await expectHttpError(
      withOrganizationContext(org, (tx) =>
        inviteEmployee(tx, org, hrUser, employee.id, 'EMPLOYEE', provisioner)
      ),
      409,
      'EMPLOYEE_ALREADY_HAS_ACCOUNT'
    );
  });

  it('reuses an unlinked same-tenant user and rejects a cross-tenant user', async () => {
    const { provisioner } = createFakeProvisioner();

    await adminPrisma.user.create({
      data: {
        organizationId: org,
        email: 'preexisting@example.com',
        role: UserRole.EMPLOYEE,
      },
    });
    const employee = await withOrganizationContext(org, (tx) =>
      createEmployee(tx, org, hrUser, input({ email: 'preexisting@example.com' }))
    );

    const result = await withOrganizationContext(org, (tx) =>
      inviteEmployee(tx, org, hrUser, employee.id, 'MANAGER', provisioner)
    );
    assert.equal(result.employee.accountRole, UserRole.MANAGER);

    await adminPrisma.user.create({
      data: {
        organizationId: otherOrg,
        email: 'other-tenant@example.com',
        role: UserRole.EMPLOYEE,
      },
    });
    const other = await withOrganizationContext(org, (tx) =>
      createEmployee(tx, org, hrUser, input({ email: 'other-tenant@example.com' }))
    );

    await expectHttpError(
      withOrganizationContext(org, (tx) =>
        inviteEmployee(tx, org, hrUser, other.id, 'EMPLOYEE', provisioner)
      ),
      409,
      'EMAIL_ALREADY_EXISTS'
    );
  });

  it('links a Keycloak identity only when the stored subject already matches', async () => {
    const email = 'matching-identity@example.com';
    await adminPrisma.user.create({
      data: {
        organizationId: org,
        email,
        role: UserRole.EMPLOYEE,
        identityIssuer: 'test',
        identitySubject: 'existing-keycloak-subject',
      },
    });
    const employee = await withOrganizationContext(org, (tx) =>
      createEmployee(tx, org, hrUser, input({ email }))
    );
    const provisioner: AccountProvisioner = {
      async provisionAccount() {
        return {
          subject: 'existing-keycloak-subject',
          temporaryPassword: null,
          created: false,
        };
      },
      async deleteAccount() {},
      async setEnabled() {},
    };

    const result = await withOrganizationContext(org, (tx) =>
      inviteEmployee(tx, org, hrUser, employee.id, 'EMPLOYEE', provisioner)
    );
    assert.equal(result.account.temporaryPassword, null);
    assert.equal(result.employee.userId, result.account.userId);
  });

  it('rejects an existing identity that is not safely linked to the PayPilot user', async () => {
    const email = 'existing-identity@example.com';
    await adminPrisma.user.create({
      data: { organizationId: org, email, role: UserRole.EMPLOYEE },
    });
    const employee = await withOrganizationContext(org, (tx) =>
      createEmployee(tx, org, hrUser, input({ email }))
    );
    const provisioner: AccountProvisioner = {
      async provisionAccount() {
        return {
          subject: 'existing-keycloak-subject',
          temporaryPassword: null,
          created: false,
        };
      },
      async deleteAccount() {},
      async setEnabled() {},
    };

    await expectHttpError(
      withOrganizationContext(org, (tx) =>
        inviteEmployee(tx, org, hrUser, employee.id, 'EMPLOYEE', provisioner)
      ),
      409,
      'KEYCLOAK_ACCOUNT_ALREADY_EXISTS'
    );

    const unchangedUser = await adminPrisma.user.findUniqueOrThrow({
      where: { email },
    });
    assert.equal(unchangedUser.identitySubject, null);
    const unchangedEmployee = await adminPrisma.employee.findUniqueOrThrow({
      where: { id: employee.id },
    });
    assert.equal(unchangedEmployee.userId, null);
  });

  it('disables and re-enables the linked account with employee status', async () => {
    const { provisioner, calls } = createFakeProvisioner();
    const employee = await withOrganizationContext(org, (tx) =>
      createEmployee(tx, org, hrUser, input({ email: 'lifecycle@example.com' }))
    );

    const invited = await withOrganizationContext(org, (tx) =>
      inviteEmployee(tx, org, hrUser, employee.id, 'EMPLOYEE', provisioner)
    );

    await withOrganizationContext(org, (tx) =>
      changeEmployeeStatus(
        tx,
        org,
        hrUser,
        employee.id,
        'TERMINATED',
        provisioner
      )
    );

    let user = await adminPrisma.user.findUniqueOrThrow({
      where: { id: invited.account.userId },
    });
    assert.equal(user.isActive, false);
    assert.ok(
      calls.some(
        (call) => call.action === 'enabled' && call.enabled === false
      )
    );

    await withOrganizationContext(org, (tx) =>
      changeEmployeeStatus(tx, org, hrUser, employee.id, 'ACTIVE', provisioner)
    );

    user = await adminPrisma.user.findUniqueOrThrow({
      where: { id: invited.account.userId },
    });
    assert.equal(user.isActive, true);
  });
});
