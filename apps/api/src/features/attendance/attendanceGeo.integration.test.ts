import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express, { RequestHandler } from 'express';
import { EmployeeStatus, EmploymentType, PrismaClient, UserRole } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { errorHandler } from '../../middleware/errorHandler';
import { AuthenticatedRequest } from '../../types/auth';
import { createAttendanceRouter } from './attendance.routes';
import { formatDateTimeInTimeZone, todayInTimeZone } from '../../lib/timezone';

const dbIntegration = process.env.RUN_DB_INTEGRATION === '1';
const describeDb = dbIntegration ? describe : describe.skip;

// Dedicated fixtures. Existing suites own 1111/2222, 3333, 5555/6666/7777,
// 8888/9999, aaaa/bbbb, and cccc/dddd/eeee/ffff, so this suite uses a1b2/0001
// and a1b2/0002 and never shares mutable rows.
const orgC = 'a1b2c3d4-0001-4a1b-8c2d-000000000001';
const orgD = 'a1b2c3d4-0002-4a1b-8c2d-000000000002';

const userHrC = 'a1b2c3d4-0001-4a1b-8c2d-000000000011';
const userEmployeeC1 = 'a1b2c3d4-0001-4a1b-8c2d-000000000012';
const userEmployeeC2 = 'a1b2c3d4-0001-4a1b-8c2d-000000000013';
const userNoEmployeeC = 'a1b2c3d4-0001-4a1b-8c2d-000000000014';
const userHrD = 'a1b2c3d4-0002-4a1b-8c2d-000000000021';
const userEmployeeD1 = 'a1b2c3d4-0002-4a1b-8c2d-000000000022';

type JsonResponse = { status: number; body: any; text: string; headers: Headers };

let adminPrisma: PrismaClient;
let httpServer: http.Server;
let baseUrl: string;

let employeeC1: string;
let employeeC2: string;
let employeeD1: string;

const timezones = new Map<string, string>([
  [orgC, 'Asia/Kolkata'],
  [orgD, 'UTC'],
]);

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
      timezone: timezones.get(user.organizationId) ?? 'UTC',
    },
  };

  next();
};

async function api(
  pathName: string,
  options: { method?: string; user?: string; body?: unknown } = {}
): Promise<JsonResponse> {
  const { method = 'GET', user = userHrC, body } = options;
  const response = await fetch(`${baseUrl}${pathName}`, {
    method,
    headers: {
      ...(user ? { 'x-test-user': user } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text && response.headers.get('content-type')?.includes('application/json') ? JSON.parse(text) : null,
    text,
    headers: response.headers,
  };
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

  adminPrisma = new PrismaClient({ datasources: { db: { url: process.env.DIRECT_URL } } });

  for (const org of [
    { id: orgC, name: 'Attendance Geo Org C', slug: 'attendance-geo-org-c' },
    { id: orgD, name: 'Attendance Geo Org D', slug: 'attendance-geo-org-d' },
  ]) {
    await adminPrisma.organization.upsert({
      where: { id: org.id },
      update: {
        geofenceEnabled: false,
        timezone: timezones.get(org.id) ?? 'UTC',
      },
      create: { ...org, currency: 'USD', timezone: timezones.get(org.id) ?? 'UTC' },
    });
  }

  const tenantIds = [orgC, orgD];
  await adminPrisma.attendanceRecord.deleteMany({ where: { organizationId: { in: tenantIds } } });
  await adminPrisma.auditLog.deleteMany({ where: { organizationId: { in: tenantIds } } });
  await adminPrisma.employee.deleteMany({ where: { organizationId: { in: tenantIds } } });
  await adminPrisma.officeLocation.deleteMany({ where: { organizationId: { in: tenantIds } } });
  await adminPrisma.user.deleteMany({ where: { organizationId: { in: tenantIds } } });

  const userFixtures = [
    { id: userHrC, organizationId: orgC, role: UserRole.HR_MANAGER, email: 'geo-hr-c@example.com' },
    { id: userEmployeeC1, organizationId: orgC, role: UserRole.EMPLOYEE, email: 'geo-employee-c1@example.com' },
    { id: userEmployeeC2, organizationId: orgC, role: UserRole.EMPLOYEE, email: 'geo-employee-c2@example.com' },
    { id: userNoEmployeeC, organizationId: orgC, role: UserRole.EMPLOYEE, email: 'geo-no-employee-c@example.com' },
    { id: userHrD, organizationId: orgD, role: UserRole.HR_MANAGER, email: 'geo-hr-d@example.com' },
    { id: userEmployeeD1, organizationId: orgD, role: UserRole.EMPLOYEE, email: 'geo-employee-d1@example.com' },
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

  employeeC1 = (await createEmployee(orgC, 'GEO-1001', 'Alice', userEmployeeC1)).id;
  employeeC2 = (await createEmployee(orgC, 'GEO-1002', 'Bob', userEmployeeC2)).id;
  employeeD1 = (await createEmployee(orgD, 'GEO-2001', 'Cara', userEmployeeD1)).id;

  const app = express();
  app.use(express.json());
  app.use('/api/attendance', createAttendanceRouter(fakeAuth));
  app.use((req, res) => {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: `Cannot ${req.method} ${req.originalUrl}` },
    });
  });
  app.use(errorHandler);

  await new Promise<void>((resolve) => {
    httpServer = app.listen(0, () => {
      const address = httpServer.address();
      if (address && typeof address === 'object') {
        baseUrl = `http://localhost:${address.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  if (!dbIntegration) return;

  if (httpServer) {
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  }

  const tenantIds = [orgC, orgD];
  await adminPrisma.attendanceRecord.deleteMany({ where: { organizationId: { in: tenantIds } } });
  await adminPrisma.auditLog.deleteMany({ where: { organizationId: { in: tenantIds } } });
  await adminPrisma.employee.deleteMany({ where: { organizationId: { in: tenantIds } } });
  await adminPrisma.officeLocation.deleteMany({ where: { organizationId: { in: tenantIds } } });
  await adminPrisma.user.deleteMany({ where: { organizationId: { in: tenantIds } } });
  await adminPrisma.organization.deleteMany({ where: { id: { in: tenantIds } } });

  await adminPrisma.$disconnect();
  await prisma.$disconnect();
});

describeDb('Attendance geofence, device, and timesheet integration', () => {
  let mumbaiOfficeId: string;

  it('creates, lists, and updates offices for HR only', async () => {
    const forbidden = await api('/api/attendance/offices', {
      method: 'POST',
      user: userEmployeeC1,
      body: { name: 'Forbidden', latitude: 19.07609, longitude: 72.877426 },
    });
    assert.equal(forbidden.status, 403);

    const created = await api('/api/attendance/offices', {
      method: 'POST',
      user: userHrC,
      body: { name: 'Mumbai HQ', latitude: 19.07609, longitude: 72.877426, radiusMeters: 200 },
    });
    assert.equal(created.status, 201, created.text);
    mumbaiOfficeId = created.body.data.office.id;
    assert.equal(created.body.data.office.name, 'Mumbai HQ');
    assert.equal(created.body.data.office.assignedEmployees, 0);

    const duplicate = await api('/api/attendance/offices', {
      method: 'POST',
      user: userHrC,
      body: { name: 'Mumbai HQ', latitude: 19.07609, longitude: 72.877426 },
    });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.body.error.code, 'OFFICE_NAME_TAKEN');

    const employeeList = await api('/api/attendance/offices', { user: userEmployeeC1 });
    assert.equal(employeeList.status, 200, employeeList.text);
    assert.equal(employeeList.body.data.offices.length, 1);

    const updated = await api(`/api/attendance/offices/${mumbaiOfficeId}`, {
      method: 'PATCH',
      user: userHrC,
      body: { radiusMeters: 250 },
    });
    assert.equal(updated.status, 200, updated.text);
    assert.equal(updated.body.data.office.radiusMeters, 250);

    const crossTenant = await api(`/api/attendance/offices/${mumbaiOfficeId}`, {
      method: 'PATCH',
      user: userHrD,
      body: { radiusMeters: 300 },
    });
    assert.equal(crossTenant.status, 404);
    assert.equal(crossTenant.body.error.code, 'OFFICE_NOT_FOUND');

    const orgDOffices = await api('/api/attendance/offices', { user: userHrD });
    assert.equal(orgDOffices.body.data.offices.length, 0);
  });

  it('reads and updates the geofence setting for HR only', async () => {
    const initial = await api('/api/attendance/settings', { user: userHrC });
    assert.equal(initial.status, 200, initial.text);
    assert.equal(initial.body.data.geofenceEnabled, false);
    assert.equal(initial.body.data.timezone, 'Asia/Kolkata');

    const forbidden = await api('/api/attendance/settings', { user: userEmployeeC1 });
    assert.equal(forbidden.status, 403);

    const updated = await api('/api/attendance/settings', {
      method: 'PATCH',
      user: userHrC,
      body: { geofenceEnabled: true },
    });
    assert.equal(updated.status, 200, updated.text);
    assert.equal(updated.body.data.geofenceEnabled, true);
  });

  it('assigns employees to offices and rejects cross-tenant assignments', async () => {
    const assigned = await api(`/api/attendance/employees/${employeeC1}/office`, {
      method: 'PATCH',
      user: userHrC,
      body: { officeLocationId: mumbaiOfficeId },
    });
    assert.equal(assigned.status, 200, assigned.text);
    assert.equal(assigned.body.data.officeLocationId, mumbaiOfficeId);

    const crossTenant = await api(`/api/attendance/employees/${employeeC1}/office`, {
      method: 'PATCH',
      user: userHrD,
      body: { officeLocationId: mumbaiOfficeId },
    });
    assert.equal(crossTenant.status, 404);
    assert.equal(crossTenant.body.error.code, 'EMPLOYEE_NOT_FOUND');
  });

  it('records an inside punch with device metadata and flags a new device', async () => {
    await api('/api/attendance/settings', {
      method: 'PATCH',
      user: userHrC,
      body: { geofenceEnabled: true },
    });

    const clockIn = await api('/api/attendance/punch', {
      method: 'POST',
      user: userEmployeeC1,
      body: {
        action: 'in',
        workDate: '2026-11-02',
        location: { latitude: 19.07609, longitude: 72.877426, accuracyMeters: 10 },
        device: { id: 'device-c1-0001', label: 'Linux · Desktop' },
      },
    });
    assert.equal(clockIn.status, 200, clockIn.text);
    assert.equal(clockIn.body.data.record.geofenceStatus, 'INSIDE');
    assert.equal(clockIn.body.data.record.officeName, 'Mumbai HQ');
    assert.equal(clockIn.body.data.record.isNewDevice, true);
    assert.equal(clockIn.body.data.record.deviceLabel, 'Linux · Desktop');

    const clockOut = await api('/api/attendance/punch', {
      method: 'POST',
      user: userEmployeeC1,
      body: {
        action: 'out',
        workDate: '2026-11-02',
        location: { latitude: 19.07609, longitude: 72.877426, accuracyMeters: 12 },
        device: { id: 'device-c1-0001', label: 'Linux · Desktop' },
      },
    });
    assert.equal(clockOut.status, 200, clockOut.text);
    assert.equal(clockOut.body.data.record.checkOutGeofenceStatus, 'INSIDE');
    assert.equal(clockOut.body.data.record.isNewDevice, true);
  });

  it('rejects outside, missing, and inaccurate locations when enforcement is on', async () => {
    await api('/api/attendance/settings', {
      method: 'PATCH',
      user: userHrC,
      body: { geofenceEnabled: true },
    });

    const outside = await api('/api/attendance/punch', {
      method: 'POST',
      user: userEmployeeC2,
      body: {
        action: 'in',
        workDate: '2026-11-03',
        location: { latitude: 0, longitude: 0, accuracyMeters: 10 },
        device: { id: 'device-c2-0001' },
      },
    });
    assert.equal(outside.status, 422);
    assert.equal(outside.body.error.code, 'OUTSIDE_GEOFENCE');
    assert.match(outside.body.error.message, /Mumbai HQ/);

    const missing = await api('/api/attendance/punch', {
      method: 'POST',
      user: userEmployeeC1,
      body: { action: 'in', workDate: '2026-11-04' },
    });
    assert.equal(missing.status, 422);
    assert.equal(missing.body.error.code, 'LOCATION_REQUIRED');

    const inaccurate = await api('/api/attendance/punch', {
      method: 'POST',
      user: userEmployeeC1,
      body: {
        action: 'in',
        workDate: '2026-11-04',
        location: { latitude: 19.07609, longitude: 72.877426, accuracyMeters: 500 },
      },
    });
    assert.equal(inaccurate.status, 422);
    assert.equal(inaccurate.body.error.code, 'LOCATION_ACCURACY_TOO_LOW');
  });

  it('accepts an outside punch and records it when enforcement is off', async () => {
    await api('/api/attendance/settings', {
      method: 'PATCH',
      user: userHrC,
      body: { geofenceEnabled: false },
    });

    const accepted = await api('/api/attendance/punch', {
      method: 'POST',
      user: userEmployeeC2,
      body: {
        action: 'in',
        workDate: '2026-11-03',
        location: { latitude: 0, longitude: 0, accuracyMeters: 10 },
        device: { id: 'device-c2-0001' },
      },
    });
    assert.equal(accepted.status, 200, accepted.text);
    assert.equal(accepted.body.data.record.geofenceStatus, 'OUTSIDE');
    assert.equal(accepted.body.data.record.isNewDevice, true);
  });

  it('does not flag a device the employee has already used', async () => {
    await api('/api/attendance/settings', {
      method: 'PATCH',
      user: userHrC,
      body: { geofenceEnabled: true },
    });

    const recognized = await api('/api/attendance/punch', {
      method: 'POST',
      user: userEmployeeC1,
      body: {
        action: 'in',
        workDate: '2026-11-05',
        location: { latitude: 19.07609, longitude: 72.877426, accuracyMeters: 10 },
        device: { id: 'device-c1-0001', label: 'Linux · Desktop' },
      },
    });
    assert.equal(recognized.status, 200, recognized.text);
    assert.equal(recognized.body.data.record.isNewDevice, false);
  });

  it('defaults the work date to today in the organization timezone', async () => {
    const before = todayInTimeZone('Asia/Kolkata');
    const punch = await api('/api/attendance/punch', {
      method: 'POST',
      user: userEmployeeC1,
      body: {
        action: 'in',
        location: { latitude: 19.07609, longitude: 72.877426, accuracyMeters: 10 },
        device: { id: 'device-c1-0001' },
      },
    });
    const after = todayInTimeZone('Asia/Kolkata');

    assert.equal(punch.status, 200, punch.text);
    assert.ok(
      punch.body.data.record.workDate === before || punch.body.data.record.workDate === after,
      `unexpected work date ${punch.body.data.record.workDate}`
    );
  });

  it('filters flagged attendance records', async () => {
    const flagged = await api('/api/attendance?flaggedOnly=true', { user: userHrC });
    assert.equal(flagged.status, 200, flagged.text);
    assert.ok(flagged.body.data.records.some((record: any) => record.isNewDevice === true));
    assert.ok(
      flagged.body.data.records.some((record: any) => record.geofenceStatus === 'OUTSIDE')
    );
  });

  it('exports a timesheet CSV for HR with organization-timezone times', async () => {
    const exported = await api('/api/attendance/timesheet?from=2026-11-01&to=2026-11-30', {
      user: userHrC,
    });
    assert.equal(exported.status, 200, exported.text);
    assert.match(exported.headers.get('content-type') ?? '', /text\/csv/);
    assert.match(
      exported.headers.get('content-disposition') ?? '',
      /timesheet-2026-11-01-2026-11-30\.csv/
    );

    const lines = exported.text.trimEnd().split('\r\n');
    assert.equal(
      lines[0],
      '"employee_number","employee_name","department","work_date","status","check_in","check_out","hours_worked","office","geofence_status","new_device","device_label","notes"'
    );
    assert.ok(exported.text.includes('"GEO-1001"'));
    assert.ok(exported.text.includes('"Mumbai HQ"'));

    const records = await api('/api/attendance?workDate=2026-11-02', { user: userHrC });
    const record = records.body.data.records.find(
      (candidate: any) => candidate.employeeNumber === 'GEO-1001'
    );
    assert.ok(record?.checkInTime, 'expected a clock-in time for GEO-1001');
    const expected = formatDateTimeInTimeZone(
      new Date(record.checkInTime),
      'Asia/Kolkata'
    );
    assert.ok(exported.text.includes(`"${expected}"`));
  });

  it('scopes timesheet exports to the caller for non-HR users', async () => {
    const employeeExport = await api(
      `/api/attendance/timesheet?from=2026-11-01&to=2026-11-30&employeeId=${employeeC2}`,
      { user: userEmployeeC1 }
    );
    assert.equal(employeeExport.status, 200, employeeExport.text);
    assert.ok(employeeExport.text.includes('"GEO-1001"'));
    assert.ok(!employeeExport.text.includes('"GEO-1002"'));

    const noEmployee = await api('/api/attendance/timesheet?from=2026-11-01&to=2026-11-30', {
      user: userNoEmployeeC,
    });
    assert.equal(noEmployee.status, 200, noEmployee.text);
    assert.equal(noEmployee.text.trimEnd().split('\r\n').length, 1);
  });

  it('isolates timesheet exports by tenant and rejects oversized ranges', async () => {
    const orgDExport = await api('/api/attendance/timesheet?from=2026-11-01&to=2026-11-30', {
      user: userHrD,
    });
    assert.equal(orgDExport.status, 200, orgDExport.text);
    assert.equal(orgDExport.text.trimEnd().split('\r\n').length, 1);

    const tooWide = await api('/api/attendance/timesheet?from=2026-01-01&to=2026-06-01', {
      user: userHrC,
    });
    assert.equal(tooWide.status, 400);
    assert.equal(tooWide.body.error.code, 'VALIDATION_ERROR');
  });
});
