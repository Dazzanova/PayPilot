import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express, { RequestHandler } from 'express';
import {
  EmployeeStatus,
  EmploymentType,
  PrismaClient,
  UserRole,
} from '@prisma/client';
import { errorHandler } from '../../middleware/errorHandler';
import { AuthenticatedRequest } from '../../types/auth';
import { createLeaveRouter } from './leave.routes';
import { createHolidayRouter } from './holiday.routes';

const dbIntegration = process.env.RUN_DB_INTEGRATION === '1';
const describeDb = dbIntegration ? describe : describe.skip;

// This suite owns b2c3d4e5-0001/0002. Other suites own aaaa/bbbb,
// a1b2c3d4-0001/0002, and cccc/dddd/eeee/ffff.
const orgA = 'b2c3d4e5-0001-4000-8000-000000000001';
const orgB = 'b2c3d4e5-0002-4000-8000-000000000002';

const userHrA = 'b2c3d4e5-0001-4000-8000-000000000011';
const userManagerA = 'b2c3d4e5-0001-4000-8000-000000000012';
const userEmployeeA1 = 'b2c3d4e5-0001-4000-8000-000000000013';
const userEmployeeA2 = 'b2c3d4e5-0001-4000-8000-000000000014';
const userHrB = 'b2c3d4e5-0002-4000-8000-000000000011';
const userEmployeeB1 = 'b2c3d4e5-0002-4000-8000-000000000012';

type JsonResponse = { status: number; body: any; text: string };

let adminPrisma: PrismaClient;
let httpServer: http.Server;
let baseUrl: string;

let employeeManagerA: string;
let employeeA1: string;
let employeeA2: string;
let employeeB1: string;

const users = new Map<
  string,
  { id: string; organizationId: string; role: UserRole; email: string }
>();

const fakeAuth: RequestHandler = (req, res, next) => {
  const userId = req.header('x-test-user') ?? '';
  const user = users.get(userId);

  if (!user) {
    res.status(401).json({
      success: false,
      error: { code: 'NO_TOKEN', message: 'Test auth requires a known x-test-user' },
    });
    return;
  }

  (req as AuthenticatedRequest).auth = {
    user: {
      id: user.id,
      identityIssuer: 'test',
      identitySubject: `subject-${user.id}`,
      email: user.email,
      role: user.role,
      isActive: true,
      organizationId: user.organizationId,
    },
    organization: {
      id: user.organizationId,
      name: `Test Org ${user.organizationId.slice(0, 4)}`,
      slug: `test-org-${user.organizationId.slice(0, 4)}`,
      currency: 'USD',
      timezone: 'UTC',
    },
  };

  next();
};

async function api(
  pathName: string,
  options: { method?: string; user?: string; body?: unknown } = {}
): Promise<JsonResponse> {
  const { method = 'GET', user = userHrA, body } = options;
  const response = await fetch(`${baseUrl}${pathName}`, {
    method,
    headers: {
      ...(user ? { 'x-test-user': user } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, text };
}

async function createEmployee(
  organizationId: string,
  employeeNumber: string,
  firstName: string,
  userId?: string
) {
  return adminPrisma.employee.create({
    data: {
      organizationId,
      userId,
      employeeNumber,
      firstName,
      lastName: 'Test',
      email: `${employeeNumber.toLowerCase()}@example.com`,
      jobTitle: 'Integration Test',
      employmentType: EmploymentType.FULL_TIME,
      status: EmployeeStatus.ACTIVE,
      joinedAt: new Date('2020-01-01T00:00:00.000Z'),
      baseSalary: '50000.00',
    },
  });
}

before(async () => {
  if (!dbIntegration) return;
  if (!process.env.DIRECT_URL) {
    throw new Error('DIRECT_URL is required for database integration tests');
  }

  adminPrisma = new PrismaClient({
    datasources: { db: { url: process.env.DIRECT_URL } },
  });

  for (const org of [
    { id: orgA, name: 'Leave Approval Org A', slug: 'leave-approval-org-a' },
    { id: orgB, name: 'Leave Approval Org B', slug: 'leave-approval-org-b' },
  ]) {
    await adminPrisma.organization.upsert({
      where: { id: org.id },
      update: {},
      create: { ...org, currency: 'USD', timezone: 'UTC' },
    });
  }

  const tenantIds = [orgA, orgB];
  await adminPrisma.leaveApprovalStep.deleteMany({
    where: { organizationId: { in: tenantIds } },
  });
  await adminPrisma.leaveRequest.deleteMany({ where: { organizationId: { in: tenantIds } } });
  await adminPrisma.holiday.deleteMany({ where: { organizationId: { in: tenantIds } } });
  await adminPrisma.auditLog.deleteMany({ where: { organizationId: { in: tenantIds } } });
  await adminPrisma.employee.deleteMany({ where: { organizationId: { in: tenantIds } } });
  await adminPrisma.user.deleteMany({ where: { organizationId: { in: tenantIds } } });

  const userFixtures = [
    { id: userHrA, organizationId: orgA, role: UserRole.HR_MANAGER, email: 'la-hr-a@example.com' },
    { id: userManagerA, organizationId: orgA, role: UserRole.MANAGER, email: 'la-manager-a@example.com' },
    { id: userEmployeeA1, organizationId: orgA, role: UserRole.EMPLOYEE, email: 'la-employee-a1@example.com' },
    { id: userEmployeeA2, organizationId: orgA, role: UserRole.EMPLOYEE, email: 'la-employee-a2@example.com' },
    { id: userHrB, organizationId: orgB, role: UserRole.HR_MANAGER, email: 'la-hr-b@example.com' },
    { id: userEmployeeB1, organizationId: orgB, role: UserRole.EMPLOYEE, email: 'la-employee-b1@example.com' },
  ];

  for (const fixture of userFixtures) {
    await adminPrisma.user.create({
      data: {
        id: fixture.id,
        organizationId: fixture.organizationId,
        email: fixture.email,
        role: fixture.role,
        identityIssuer: 'test',
        identitySubject: `subject-${fixture.id}`,
      },
    });
    users.set(fixture.id, fixture);
  }

  employeeManagerA = (await createEmployee(orgA, 'LA-MGR-A', 'Manager', userManagerA)).id;
  employeeA1 = (await createEmployee(orgA, 'LA-EMP-A1', 'Employee', userEmployeeA1)).id;
  employeeA2 = (await createEmployee(orgA, 'LA-EMP-A2', 'Second', userEmployeeA2)).id;
  employeeB1 = (await createEmployee(orgB, 'LA-EMP-B1', 'Other', userEmployeeB1)).id;

  await adminPrisma.employee.update({
    where: { id: employeeA1 },
    data: { managerId: employeeManagerA },
  });

  const app = express();
  app.use(express.json());
  app.use('/api/leave-requests', createLeaveRouter(fakeAuth));
  app.use('/api/holidays', createHolidayRouter(fakeAuth));
  app.use(errorHandler);

  httpServer = app.listen(0);
  await new Promise<void>((resolve) => httpServer.once('listening', resolve));
  const address = httpServer.address();
  if (!address || typeof address === 'string') throw new Error('No server address');
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  if (!dbIntegration) return;
  await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  await adminPrisma.$disconnect();
});

describeDb('Holiday calendar', () => {
  it('creates, lists, updates, and deletes holidays for the year', async () => {
    const created = await api('/api/holidays', {
      method: 'POST',
      body: { date: '2026-01-26', name: 'Republic Day' },
    });
    assert.equal(created.status, 201, created.text);
    assert.equal(created.body.data.holiday.date, '2026-01-26');

    const listed = await api('/api/holidays?year=2026');
    assert.equal(listed.status, 200, listed.text);
    assert.equal(listed.body.data.holidays.length, 1);

    const updated = await api(`/api/holidays/${created.body.data.holiday.id}`, {
      method: 'PATCH',
      body: { name: 'Republic Day (national)' },
    });
    assert.equal(updated.status, 200, updated.text);
    assert.equal(updated.body.data.holiday.name, 'Republic Day (national)');

    const removed = await api(`/api/holidays/${created.body.data.holiday.id}`, {
      method: 'DELETE',
    });
    assert.equal(removed.status, 200, removed.text);

    const afterDelete = await api('/api/holidays?year=2026');
    assert.equal(afterDelete.body.data.holidays.length, 0);
  });

  it('rejects duplicate dates and invalid payloads', async () => {
    await api('/api/holidays', {
      method: 'POST',
      body: { date: '2026-08-15', name: 'Independence Day' },
    });
    const duplicate = await api('/api/holidays', {
      method: 'POST',
      body: { date: '2026-08-15', name: 'Duplicate' },
    });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.body.error.code, 'HOLIDAY_EXISTS');

    const invalid = await api('/api/holidays', {
      method: 'POST',
      body: { date: '2026-02-30', name: 'Impossible' },
    });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.error.code, 'VALIDATION_ERROR');
  });

  it('lets employees read holidays but not write them', async () => {
    const read = await api('/api/holidays?year=2026', { user: userEmployeeA1 });
    assert.equal(read.status, 200, read.text);

    const write = await api('/api/holidays', {
      method: 'POST',
      user: userEmployeeA1,
      body: { date: '2026-10-02', name: 'Gandhi Jayanti' },
    });
    assert.equal(write.status, 403);
  });

  it('isolates holidays by tenant', async () => {
    await api('/api/holidays', {
      method: 'POST',
      body: { date: '2026-03-04', name: 'Org A Day' },
    });

    const orgBList = await api('/api/holidays?year=2026', { user: userHrB });
    assert.equal(orgBList.status, 200, orgBList.text);
    assert.ok(
      orgBList.body.data.holidays.every((holiday: any) => holiday.name !== 'Org A Day')
    );

    const crossTenant = await api(`/api/holidays/${orgBList.body.data.holidays[0]?.id ?? 'missing'}`, {
      method: 'DELETE',
      user: userHrB,
    });
    assert.ok(crossTenant.status === 404 || crossTenant.status === 400);
  });
});
