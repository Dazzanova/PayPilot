import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  AttendanceStatus,
  LeaveApprovalStepStatus,
  LeaveApprovalTier,
  LeaveStatus,
  LeaveType,
  PayslipStatus,
  PrismaClient,
  UserRole,
} from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { withOrganizationContext } from '../../lib/tenant';
import { getDashboard } from './dashboard.service';

const dbIntegration = process.env.RUN_DB_INTEGRATION === '1';
const describeDb = dbIntegration ? describe : describe.skip;

const org = 'aaaaaaaa-1111-4111-8111-111111111111';
const hrUser = 'aaaaaaaa-1111-4111-8111-111111111101';
const managerUser = 'aaaaaaaa-1111-4111-8111-111111111102';
const workerUser = 'aaaaaaaa-1111-4111-8111-111111111103';
const unlinkedUser = 'aaaaaaaa-1111-4111-8111-111111111104';

let adminPrisma: PrismaClient;
let managerEmployeeId: string;
let workerEmployeeId: string;

const today = new Date().toISOString().slice(0, 10);
const todayDate = new Date(`${today}T00:00:00.000Z`);
const tomorrowDate = new Date(Date.now() + 86_400_000)
  .toISOString()
  .slice(0, 10);

async function clean() {
  await adminPrisma.attendanceRecord.deleteMany({ where: { organizationId: org } });
  await adminPrisma.leaveApprovalStep.deleteMany({ where: { organizationId: org } });
  await adminPrisma.leaveRequest.deleteMany({ where: { organizationId: org } });
  await adminPrisma.payslip.deleteMany({ where: { organizationId: org } });
  await adminPrisma.payrollRun.deleteMany({ where: { organizationId: org } });
  await adminPrisma.holiday.deleteMany({ where: { organizationId: org } });
  await adminPrisma.employee.deleteMany({ where: { organizationId: org } });
  await adminPrisma.auditLog.deleteMany({ where: { organizationId: org } });
  await adminPrisma.user.deleteMany({ where: { organizationId: org } });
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

  await adminPrisma.organization.upsert({
    where: { id: org },
    update: {},
    create: {
      id: org,
      name: 'Dashboard Org',
      slug: 'dashboard-org',
      currency: 'USD',
      timezone: 'UTC',
    },
  });

  await clean();

  for (const [id, email, role] of [
    [hrUser, 'dashboard-hr@example.com', UserRole.HR_MANAGER],
    [managerUser, 'dashboard-manager@example.com', UserRole.MANAGER],
    [workerUser, 'dashboard-worker@example.com', UserRole.EMPLOYEE],
    [unlinkedUser, 'dashboard-unlinked@example.com', UserRole.EMPLOYEE],
  ] as const) {
    await adminPrisma.user.create({
      data: {
        id,
        organizationId: org,
        email,
        role,
        identityIssuer: 'test',
        identitySubject: `subject-${id}`,
      },
    });
  }

  const manager = await adminPrisma.employee.create({
    data: {
      organizationId: org,
      userId: managerUser,
      employeeNumber: 'PP-9001',
      firstName: 'Mona',
      lastName: 'Manager',
      email: 'manager@example.com',
      jobTitle: 'Engineering Manager',
      joinedAt: new Date('2024-01-01T00:00:00.000Z'),
      baseSalary: '120000.00',
    },
  });
  managerEmployeeId = manager.id;

  const worker = await adminPrisma.employee.create({
    data: {
      organizationId: org,
      userId: workerUser,
      employeeNumber: 'PP-9002',
      firstName: 'Wally',
      lastName: 'Worker',
      email: 'worker@example.com',
      jobTitle: 'Engineer',
      joinedAt: new Date('2025-01-01T00:00:00.000Z'),
      baseSalary: '90000.00',
      managerId: manager.id,
    },
  });
  workerEmployeeId = worker.id;

  await adminPrisma.employee.create({
    data: {
      organizationId: org,
      employeeNumber: 'PP-9003',
      firstName: 'Una',
      lastName: 'Unlinked',
      email: 'unlinked@example.com',
      jobTitle: 'Analyst',
      joinedAt: new Date('2025-06-01T00:00:00.000Z'),
      baseSalary: '70000.00',
    },
  });

  for (const employeeId of [manager.id, worker.id]) {
    await adminPrisma.attendanceRecord.create({
      data: {
        organizationId: org,
        employeeId,
        workDate: todayDate,
        status: AttendanceStatus.PRESENT,
        checkInTime: new Date(`${today}T09:00:00.000Z`),
      },
    });
  }

  await adminPrisma.leaveRequest.create({
    data: {
      organizationId: org,
      employeeId: worker.id,
      leaveType: LeaveType.ANNUAL,
      startDate: new Date('2026-12-01T00:00:00.000Z'),
      endDate: new Date('2026-12-01T00:00:00.000Z'),
      totalDays: 1,
      reason: 'Family event',
      status: LeaveStatus.PENDING,
      approvalSteps: {
        create: {
          organizationId: org,
          tier: LeaveApprovalTier.MANAGER,
          sequence: 1,
          approverId: managerUser,
          status: LeaveApprovalStepStatus.PENDING,
        },
      },
    },
  });

  const run = await adminPrisma.payrollRun.create({
    data: {
      organizationId: org,
      periodStart: new Date('2026-11-01T00:00:00.000Z'),
      periodEnd: new Date('2026-11-30T00:00:00.000Z'),
      payDate: new Date('2026-11-30T00:00:00.000Z'),
      status: 'PAID',
      totalGross: '90000.00',
      totalDeductions: '9000.00',
      totalNet: '81000.00',
    },
  });

  await adminPrisma.payslip.create({
    data: {
      organizationId: org,
      payrollRunId: run.id,
      employeeId: worker.id,
      baseSalary: '90000.00',
      workingDays: 22,
      paidDays: 22,
      unpaidDays: 0,
      absentDays: 0,
      grossPay: '90000.00',
      totalDeductions: '9000.00',
      netPay: '81000.00',
      currency: 'USD',
      status: PayslipStatus.ISSUED,
    },
  });

  await adminPrisma.holiday.create({
    data: {
      organizationId: org,
      date: new Date(`${tomorrowDate}T00:00:00.000Z`),
      name: 'Founders Day',
    },
  });
});

after(async () => {
  if (!dbIntegration) {
    return;
  }

  await clean();
  await adminPrisma.organization.deleteMany({ where: { id: org } });
  await adminPrisma.$disconnect();
  await prisma.$disconnect();
});

describeDb('Dashboard', () => {
  it('returns organization-wide data for HR', async () => {
    const dashboard = await withOrganizationContext(org, (tx) =>
      getDashboard(tx, org, {
        userId: hrUser,
        role: UserRole.HR_MANAGER,
        timezone: 'UTC',
      })
    );

    assert.equal(dashboard.scope, 'ORGANIZATION');
    assert.equal(dashboard.headcount?.total, 3);
    assert.equal(dashboard.attendance.totalEmployees, 3);
    assert.equal(dashboard.attendance.present, 2);
    assert.equal(dashboard.leave.pending, 1);
    assert.ok(dashboard.payroll?.latestRun);
    assert.equal(dashboard.payroll?.latestRun?.totalNet, '81000.00');
    assert.equal(dashboard.upcomingHolidays[0]?.name, 'Founders Day');
  });

  it('returns direct-report data and approvals for managers', async () => {
    const dashboard = await withOrganizationContext(org, (tx) =>
      getDashboard(tx, org, {
        userId: managerUser,
        role: UserRole.MANAGER,
        timezone: 'UTC',
      })
    );

    assert.equal(dashboard.scope, 'TEAM');
    assert.equal(dashboard.headcount, null);
    assert.equal(dashboard.attendance.totalEmployees, 1);
    assert.equal(dashboard.attendance.present, 1);
    assert.equal(dashboard.leave.pending, 1);
    assert.equal(dashboard.leave.awaitingMe, 1);
    assert.equal(dashboard.payroll, null);
    assert.equal(dashboard.me?.employeeId, managerEmployeeId);
  });

  it('returns self-service data for employees', async () => {
    const dashboard = await withOrganizationContext(org, (tx) =>
      getDashboard(tx, org, {
        userId: workerUser,
        role: UserRole.EMPLOYEE,
        timezone: 'UTC',
      })
    );

    assert.equal(dashboard.scope, 'SELF');
    assert.equal(dashboard.attendance.totalEmployees, 1);
    assert.equal(dashboard.me?.employeeId, workerEmployeeId);
    assert.equal(dashboard.me?.attendanceToday?.status, 'PRESENT');
    assert.equal(dashboard.me?.pendingLeave, 1);
    assert.ok(dashboard.me?.latestPayslip);
    assert.equal(dashboard.payroll, null);
  });

  it('handles users with no linked employee profile', async () => {
    const dashboard = await withOrganizationContext(org, (tx) =>
      getDashboard(tx, org, {
        userId: unlinkedUser,
        role: UserRole.EMPLOYEE,
        timezone: 'UTC',
      })
    );

    assert.equal(dashboard.scope, 'SELF');
    assert.equal(dashboard.me, null);
    assert.equal(dashboard.attendance.totalEmployees, 0);
    assert.equal(dashboard.leave.pending, 0);
  });
});
