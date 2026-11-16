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
  await createEmployee(orgA, 'LA-HR-A', 'Hiring', userHrA);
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

async function submitLeave(
  user: string,
  startDate: string,
  endDate: string,
  leaveType = 'ANNUAL'
): Promise<JsonResponse> {
  return api('/api/leave-requests', {
    method: 'POST',
    user,
    body: { leaveType, startDate, endDate, reason: 'Integration leave' },
  });
}

describeDb('Leave approval workflow', () => {
  it('creates a manager then HR chain and computes working days', async () => {
    const created = await submitLeave(userEmployeeA1, '2026-11-16', '2026-11-20');
    assert.equal(created.status, 201, created.text);

    const request = created.body.data.request;
    assert.equal(request.totalDays, '5.0');
    assert.equal(request.status, 'PENDING');
    assert.equal(request.currentStage, 'MANAGER');
    assert.equal(request.canDecide, false);
    assert.equal(request.approvals.length, 2);
    assert.equal(request.approvals[0].tier, 'MANAGER');
    assert.equal(request.approvals[0].approverEmail, 'la-manager-a@example.com');
    assert.equal(request.approvals[1].tier, 'HR');
  });

  it('scopes managers to their direct reports and their approval queue', async () => {
    await submitLeave(userEmployeeA1, '2026-11-23', '2026-11-24');
    await submitLeave(userEmployeeA2, '2026-11-25', '2026-11-26');

    const visible = await api('/api/leave-requests?pageSize=100', { user: userManagerA });
    assert.equal(visible.status, 200, visible.text);
    assert.ok(visible.body.data.requests.some((r: any) => r.employeeId === employeeA1));
    assert.ok(!visible.body.data.requests.some((r: any) => r.employeeId === employeeA2));

    const queue = await api('/api/leave-requests?awaiting=me', { user: userManagerA });
    assert.equal(queue.status, 200, queue.text);
    assert.ok(queue.body.data.requests.length >= 1);
    assert.ok(
      queue.body.data.requests.every(
        (r: any) => r.employeeId === employeeA1 && r.currentStage === 'MANAGER'
      )
    );

    const ignored = await api(`/api/leave-requests?employeeId=${employeeA2}`, {
      user: userManagerA,
    });
    assert.ok(!ignored.body.data.requests.some((r: any) => r.employeeId === employeeA2));
  });

  it('advances to HR after manager approval and finalizes on HR approval', async () => {
    const created = await submitLeave(userEmployeeA1, '2026-11-30', '2026-12-01');
    const id = created.body.data.request.id;

    const manager = await api(`/api/leave-requests/${id}/decision`, {
      method: 'PATCH',
      user: userManagerA,
      body: { action: 'approve', comment: 'Approved by manager' },
    });
    assert.equal(manager.status, 200, manager.text);
    assert.equal(manager.body.data.request.status, 'PENDING');
    assert.equal(manager.body.data.request.currentStage, 'HR');
    assert.equal(manager.body.data.request.approvals[0].status, 'APPROVED');
    assert.equal(manager.body.data.request.approvals[0].comment, 'Approved by manager');

    const hrQueue = await api('/api/leave-requests?awaiting=me', { user: userHrA });
    assert.ok(hrQueue.body.data.requests.some((r: any) => r.id === id));

    const hr = await api(`/api/leave-requests/${id}/decision`, {
      method: 'PATCH',
      user: userHrA,
      body: { action: 'approve' },
    });
    assert.equal(hr.status, 200, hr.text);
    assert.equal(hr.body.data.request.status, 'APPROVED');
    assert.equal(hr.body.data.request.currentStage, null);
  });

  it('lets HR override the manager tier', async () => {
    const created = await submitLeave(userEmployeeA1, '2026-12-02', '2026-12-03');
    const id = created.body.data.request.id;

    const override = await api(`/api/leave-requests/${id}/decision`, {
      method: 'PATCH',
      user: userHrA,
      body: { action: 'approve', comment: 'HR override' },
    });
    assert.equal(override.status, 200, override.text);
    assert.equal(override.body.data.request.status, 'APPROVED');
    assert.equal(override.body.data.request.approvals[0].status, 'APPROVED');
    assert.equal(override.body.data.request.approvals[1].status, 'SKIPPED');
  });

  it('routes requests without a manager straight to HR', async () => {
    const created = await submitLeave(userEmployeeA2, '2026-12-04', '2026-12-07');
    assert.equal(created.status, 201, created.text);
    assert.equal(created.body.data.request.approvals.length, 1);
    assert.equal(created.body.data.request.approvals[0].tier, 'HR');
    assert.equal(created.body.data.request.currentStage, 'HR');
  });

  it('rejects self-approval and unauthorized decisions', async () => {
    const own = await submitLeave(userHrA, '2026-12-08', '2026-12-09');
    const selfDecision = await api(`/api/leave-requests/${own.body.data.request.id}/decision`, {
      method: 'PATCH',
      user: userHrA,
      body: { action: 'approve' },
    });
    assert.equal(selfDecision.status, 403);
    assert.equal(selfDecision.body.error.code, 'LEAVE_SELF_APPROVAL');

    const other = await submitLeave(userEmployeeA2, '2026-12-10', '2026-12-11');
    const employeeDecision = await api(`/api/leave-requests/${other.body.data.request.id}/decision`, {
      method: 'PATCH',
      user: userEmployeeA1,
      body: { action: 'approve' },
    });
    assert.equal(employeeDecision.status, 403);
    assert.equal(employeeDecision.body.error.code, 'LEAVE_DECISION_FORBIDDEN');

    const crossTenant = await api(`/api/leave-requests/${other.body.data.request.id}/decision`, {
      method: 'PATCH',
      user: userHrB,
      body: { action: 'approve' },
    });
    assert.equal(crossTenant.status, 404);
  });

  it('cancels pending and approved requests but not rejected ones', async () => {
    const pending = await submitLeave(userEmployeeA1, '2026-12-14', '2026-12-15');
    const cancelled = await api(`/api/leave-requests/${pending.body.data.request.id}/cancel`, {
      method: 'POST',
      user: userEmployeeA1,
    });
    assert.equal(cancelled.status, 200, cancelled.text);
    assert.equal(cancelled.body.data.request.status, 'CANCELLED');
    assert.ok(cancelled.body.data.request.approvals.every((a: any) => a.status === 'SKIPPED'));

    const again = await api(`/api/leave-requests/${pending.body.data.request.id}/cancel`, {
      method: 'POST',
      user: userEmployeeA1,
    });
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, 'LEAVE_NOT_CANCELLABLE');

    const rejected = await submitLeave(userEmployeeA1, '2026-12-16', '2026-12-17');
    await api(`/api/leave-requests/${rejected.body.data.request.id}/decision`, {
      method: 'PATCH',
      user: userManagerA,
      body: { action: 'reject' },
    });
    const rejectedCancel = await api(`/api/leave-requests/${rejected.body.data.request.id}/cancel`, {
      method: 'POST',
      user: userEmployeeA1,
    });
    assert.equal(rejectedCancel.status, 409);
  });

  it('excludes holidays from leave working days', async () => {
    const holiday = await api('/api/holidays', {
      method: 'POST',
      body: { date: '2026-12-25', name: 'Christmas' },
    });
    assert.equal(holiday.status, 201, holiday.text);

    const created = await submitLeave(userEmployeeA1, '2026-12-21', '2026-12-25');
    assert.equal(created.status, 201, created.text);
    assert.equal(created.body.data.request.totalDays, '4.0');

    const empty = await submitLeave(userEmployeeA1, '2026-12-26', '2026-12-27');
    assert.equal(empty.status, 400);
    assert.equal(empty.body.error.code, 'LEAVE_NO_WORKING_DAYS');
  });
});
