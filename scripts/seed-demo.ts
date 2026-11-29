#!/usr/bin/env tsx

import 'dotenv/config';
import { Prisma, PrismaClient, UserRole } from '@prisma/client';
import { createEmployee } from '../apps/api/src/routes/employees.service';
import { upsertAttendance } from '../apps/api/src/features/attendance/attendance.service';
import {
  createLeaveRequest,
  decideLeaveRequest,
} from '../apps/api/src/features/leave/leave.service';
import {
  approvePayrollRun,
  calculatePayrollRun,
  createPayrollRun,
  payPayrollRun,
} from '../apps/api/src/features/payroll/payroll.service';

/**
 * Idempotent demo seed for the existing "paypilot-demo" organization.
 *
 * Run after `provision:user` and `db:migrate`:
 *   npm run seed:demo
 *
 * Re-running finds rows by stable keys (email, department code, work date,
 * period) and does not duplicate them. It also unlinks the invite-demo
 * candidate so the invite flow can be demonstrated again.
 */

const SLUG = process.env.SEED_ORGANIZATION_SLUG ?? 'paypilot-demo';
const DEMO_EMAILS = {
  hr: 'admin@paypilot.local',
  manager: 'manager@paypilot.local',
  employee: 'employee@paypilot.local',
};

const DEPARTMENTS = [
  { name: 'Engineering', code: 'ENG', description: 'Software development, cloud infrastructure, and QA' },
  { name: 'Product & Design', code: 'PROD', description: 'Product strategy, UX/UI design, and user research' },
  { name: 'Sales & Marketing', code: 'S&M', description: 'Enterprise sales, demand generation, and marketing' },
  { name: 'Human Resources', code: 'HR', description: 'Talent acquisition, employee relations, and compliance' },
  { name: 'Operations & Finance', code: 'OPS', description: 'Financial management, payroll, accounting, and legal' },
  { name: 'Customer Success', code: 'CS', description: 'Client onboarding, technical support, and retention' },
];

interface EmployeeSeed {
  email: string;
  firstName: string;
  lastName: string;
  jobTitle: string;
  departmentCode: string;
  baseSalary: string;
  joinedAt: string;
  managerEmail?: string;
  linkedUserEmail?: string;
}

const EMPLOYEES: EmployeeSeed[] = [
  {
    email: 'priya.sharma@paypilot.local',
    firstName: 'Priya',
    lastName: 'Sharma',
    jobTitle: 'People Operations Lead',
    departmentCode: 'HR',
    baseSalary: '120000.00',
    joinedAt: '2023-01-09',
    linkedUserEmail: DEMO_EMAILS.hr,
  },
  {
    email: 'marcus.lee@paypilot.local',
    firstName: 'Marcus',
    lastName: 'Lee',
    jobTitle: 'Engineering Manager',
    departmentCode: 'ENG',
    baseSalary: '145000.00',
    joinedAt: '2022-06-01',
    linkedUserEmail: DEMO_EMAILS.manager,
  },
  {
    email: 'elena.garcia@paypilot.local',
    firstName: 'Elena',
    lastName: 'Garcia',
    jobTitle: 'Senior Software Engineer',
    departmentCode: 'ENG',
    baseSalary: '98000.00',
    joinedAt: '2024-02-12',
    managerEmail: 'marcus.lee@paypilot.local',
    linkedUserEmail: DEMO_EMAILS.employee,
  },
  {
    email: 'aisha.khan@paypilot.local',
    firstName: 'Aisha',
    lastName: 'Khan',
    jobTitle: 'Product Designer',
    departmentCode: 'PROD',
    baseSalary: '92000.00',
    joinedAt: '2024-05-20',
    managerEmail: 'marcus.lee@paypilot.local',
  },
  {
    email: 'daniel.okafor@paypilot.local',
    firstName: 'Daniel',
    lastName: 'Okafor',
    jobTitle: 'Account Executive',
    departmentCode: 'S&M',
    baseSalary: '85000.00',
    joinedAt: '2023-09-04',
    managerEmail: 'marcus.lee@paypilot.local',
  },
  {
    email: 'sofia.rossi@paypilot.local',
    firstName: 'Sofia',
    lastName: 'Rossi',
    jobTitle: 'Payroll Analyst',
    departmentCode: 'OPS',
    baseSalary: '88000.00',
    joinedAt: '2023-03-13',
  },
  {
    email: 'noah.chen@paypilot.local',
    firstName: 'Noah',
    lastName: 'Chen',
    jobTitle: 'Support Specialist',
    departmentCode: 'CS',
    baseSalary: '72000.00',
    joinedAt: '2025-01-06',
    managerEmail: 'marcus.lee@paypilot.local',
  },
  {
    email: 'jordan.blake@paypilot.local',
    firstName: 'Jordan',
    lastName: 'Blake',
    jobTitle: 'Marketing Associate',
    departmentCode: 'S&M',
    baseSalary: '68000.00',
    joinedAt: '2025-08-11',
  },
];

function dateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

function isWeekend(date: Date): boolean {
  const day = date.getUTCDay();
  return day === 0 || day === 6;
}

function upcomingWeekdays(count: number): Date[] {
  const days: Date[] = [];
  let cursor = addDays(new Date(), 1);
  while (days.length < count) {
    if (!isWeekend(cursor)) days.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return days;
}

function recentWeekdays(count: number): Date[] {
  const days: Date[] = [];
  let cursor = new Date();
  while (days.length < count) {
    if (!isWeekend(cursor)) days.push(cursor);
    cursor = addDays(cursor, -1);
  }
  return days;
}

function atTime(date: Date, hour: number, minute = 0): string {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), hour, minute)
  ).toISOString();
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('The demo seed is disabled when NODE_ENV=production');
  }

  const directUrl = process.env.DIRECT_URL;
  if (!directUrl) {
    throw new Error('DIRECT_URL is required to seed demo data');
  }

  const prisma = new PrismaClient({ datasources: { db: { url: directUrl } } });

  try {
    const organization = await prisma.organization.findUnique({ where: { slug: SLUG } });
    if (!organization) {
      throw new Error(
        `Organization "${SLUG}" not found. Run "npm run provision:user -- --email admin@paypilot.local --org-name \"PayPilot Demo\" --role ADMIN" first.`
      );
    }

    const orgId = organization.id;
    const users = await prisma.user.findMany({
      where: { organizationId: orgId, email: { in: Object.values(DEMO_EMAILS) } },
      select: { id: true, email: true, role: true },
    });
    const hrUser = users.find((user) => user.email === DEMO_EMAILS.hr);
    const managerUser = users.find((user) => user.email === DEMO_EMAILS.manager);
    const employeeUser = users.find((user) => user.email === DEMO_EMAILS.employee);
    if (!hrUser || !managerUser || !employeeUser) {
      throw new Error(
        `Demo users are missing. Expected ${Object.values(DEMO_EMAILS).join(', ')} in ${SLUG}.`
      );
    }
    for (const [label, user] of [
      ['admin', hrUser],
      ['manager', managerUser],
      ['employee', employeeUser],
    ] as const) {
      if (user.role !== (label === 'manager' ? UserRole.MANAGER : label === 'employee' ? UserRole.EMPLOYEE : UserRole.ADMIN)) {
        console.warn(`Note: ${user.email} has role ${user.role}; expected a demo role.`);
      }
    }

    await prisma.$transaction(
      async (tx) => {
        // Departments
        const departmentIds = new Map<string, string>();
        for (const department of DEPARTMENTS) {
          const row = await tx.department.upsert({
            where: { organizationId_code: { organizationId: orgId, code: department.code } },
            update: { name: department.name, description: department.description },
            create: { organizationId: orgId, ...department },
          });
          departmentIds.set(department.code, row.id);
        }

        // Employees
        const employeeIds = new Map<string, string>();
        for (const seed of EMPLOYEES) {
          const existing = await tx.employee.findFirst({
            where: { organizationId: orgId, email: seed.email },
            select: { id: true },
          });
          if (existing) {
            employeeIds.set(seed.email, existing.id);
            continue;
          }
          const created = await createEmployee(tx, orgId, hrUser.id, {
            firstName: seed.firstName,
            lastName: seed.lastName,
            email: seed.email,
            phone: null,
            jobTitle: seed.jobTitle,
            departmentId: departmentIds.get(seed.departmentCode) ?? null,
            managerId: seed.managerEmail ? employeeIds.get(seed.managerEmail) ?? null : null,
            employmentType: 'FULL_TIME',
            joinedAt: seed.joinedAt,
            baseSalary: seed.baseSalary,
            state: null,
            pfApplicable: true,
            esiApplicable: true,
          });
          employeeIds.set(seed.email, created.id);
        }

        // Reporting lines (idempotent, and safe if the manager row already existed)
        for (const seed of EMPLOYEES) {
          const employeeId = employeeIds.get(seed.email);
          const managerId = seed.managerEmail ? employeeIds.get(seed.managerEmail) : null;
          if (employeeId && managerId) {
            await tx.employee.update({ where: { id: employeeId }, data: { managerId } });
          }
        }

        // Link the three demo sign-in accounts to employee profiles.
        const linkedAccounts: Array<[string, string]> = [
          [DEMO_EMAILS.hr, hrUser.id],
          [DEMO_EMAILS.manager, managerUser.id],
          [DEMO_EMAILS.employee, employeeUser.id],
        ];
        for (const [email, userId] of linkedAccounts) {
          const employeeId = employeeIds.get(
            EMPLOYEES.find((candidate) => candidate.linkedUserEmail === email)?.email ??
              ''
          );
          if (!employeeId) continue;
          const alreadyLinked = await tx.employee.findFirst({
            where: { organizationId: orgId, userId, NOT: { id: employeeId } },
            select: { id: true },
          });
          if (alreadyLinked) {
            throw new Error(`Keycloak user ${email} is already linked to another employee`);
          }
          await tx.employee.update({ where: { id: employeeId }, data: { userId } });
        }

        // Keep the invite candidate available for live demos.
        const candidateEmail = 'jordan.blake@paypilot.local';
        const candidateId = employeeIds.get(candidateEmail);
        if (candidateId) {
          await tx.employee.update({ where: { id: candidateId }, data: { userId: null } });
        }

        // Holidays
        const year = new Date().getUTCFullYear();
        for (const holiday of [
          { date: `${year + 1}-01-01`, name: "New Year's Day" },
          { date: `${year}-12-25`, name: 'Christmas Day' },
          { date: `${year}-11-27`, name: 'Thanksgiving' },
        ]) {
          await tx.holiday.upsert({
            where: { organizationId_date: { organizationId: orgId, date: new Date(`${holiday.date}T00:00:00.000Z`) } },
            update: { name: holiday.name },
            create: {
              organizationId: orgId,
              date: new Date(`${holiday.date}T00:00:00.000Z`),
              name: holiday.name,
            },
          });
        }

        // Attendance for the last five weekdays, with mixed statuses for today.
        const activeEmployees = EMPLOYEES.filter((seed) => seed.email !== candidateEmail);
        const days = recentWeekdays(5);
        for (const [dayIndex, day] of days.entries()) {
          for (const [employeeIndex, seed] of activeEmployees.entries()) {
            const employeeId = employeeIds.get(seed.email);
            if (!employeeId) continue;
            const pattern = (employeeIndex + dayIndex) % 8;
            const status =
              dayIndex === 0
                ? [ 'PRESENT', 'REMOTE', 'PRESENT', 'HALF_DAY', 'PRESENT', 'ON_LEAVE', 'ABSENT', 'PRESENT' ][pattern]
                : pattern === 6
                  ? 'ABSENT'
                  : pattern === 3
                    ? 'HALF_DAY'
                    : pattern === 1
                      ? 'REMOTE'
                      : 'PRESENT';
            await upsertAttendance(tx, orgId, hrUser.id, {
              employeeId,
              workDate: dateOnly(day),
              status: status as 'PRESENT' | 'REMOTE' | 'HALF_DAY' | 'ON_LEAVE' | 'ABSENT',
              checkInTime:
                status === 'ON_LEAVE' || status === 'ABSENT' ? null : atTime(day, 9),
              checkOutTime:
                status === 'ON_LEAVE' || status === 'ABSENT'
                  ? null
                  : atTime(day, status === 'HALF_DAY' ? 13 : 17, 30),
              notes: null,
            });
          }
        }

        // Leave requests. Only the three linked demo accounts can request leave
        // through the service, so use them for the workflow examples.
        const next = upcomingWeekdays(6);
        const past = recentWeekdays(9);
        const ensureLeave = async (
          employeeEmail: string,
          viewer: { id: string; role: UserRole },
          leaveType: 'ANNUAL' | 'SICK' | 'CASUAL',
          start: Date,
          end: Date,
          reason: string
        ): Promise<string | null> => {
          const employeeId = employeeIds.get(employeeEmail);
          if (!employeeId) return null;
          const existing = await tx.leaveRequest.findFirst({
            where: {
              organizationId: orgId,
              employeeId,
              startDate: new Date(`${dateOnly(start)}T00:00:00.000Z`),
            },
            select: { id: true },
          });
          if (existing) return existing.id;
          const request = await createLeaveRequest(
            tx,
            orgId,
            { userId: viewer.id, role: viewer.role },
            {
              leaveType,
              startDate: dateOnly(start),
              endDate: dateOnly(end),
              reason,
            }
          );
          return request.id;
        };

        // Pending at the manager, so the manager can approve live.
        await ensureLeave(
          'elena.garcia@paypilot.local',
          { id: employeeUser.id, role: UserRole.EMPLOYEE },
          'ANNUAL',
          next[0],
          next[1],
          'Family trip'
        );

        // Approved two-tier request.
        const approvedId = await ensureLeave(
          'elena.garcia@paypilot.local',
          { id: employeeUser.id, role: UserRole.EMPLOYEE },
          'SICK',
          past[6],
          past[5],
          'Recovery after a minor procedure'
        );
        if (approvedId) {
          const current = await tx.leaveRequest.findUnique({
            where: { id: approvedId },
            select: { status: true },
          });
          if (current?.status === 'PENDING') {
            await decideLeaveRequest(
              tx,
              orgId,
              { userId: managerUser.id, role: UserRole.MANAGER },
              approvedId,
              { action: 'approve', comment: 'Get well soon.' }
            );
            const afterManager = await tx.leaveRequest.findUnique({
              where: { id: approvedId },
              select: { status: true },
            });
            if (afterManager?.status === 'PENDING') {
              await decideLeaveRequest(
                tx,
                orgId,
                { userId: hrUser.id, role: UserRole.ADMIN },
                approvedId,
                { action: 'approve', comment: 'Approved.' }
              );
            }
          }
        }

        // Rejected request.
        const rejectedId = await ensureLeave(
          'elena.garcia@paypilot.local',
          { id: employeeUser.id, role: UserRole.EMPLOYEE },
          'CASUAL',
          next[5],
          next[5],
          'Personal errand'
        );
        if (rejectedId) {
          const current = await tx.leaveRequest.findUnique({
            where: { id: rejectedId },
            select: { status: true },
          });
          if (current?.status === 'PENDING') {
            await decideLeaveRequest(
              tx,
              orgId,
              { userId: managerUser.id, role: UserRole.MANAGER },
              rejectedId,
              { action: 'reject', comment: 'Coverage is too thin that day.' }
            );
          }
        }

        // Manager's own request goes straight to HR.
        await ensureLeave(
          'marcus.lee@paypilot.local',
          { id: managerUser.id, role: UserRole.MANAGER },
          'ANNUAL',
          next[2],
          next[3],
          'Long weekend with family'
        );

        // Payroll: last month paid, this month calculated for the live demo.
        const now = new Date();
        const lastMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
        const lastMonthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
        const lastPeriod = `${dateOnly(lastMonthStart)}|${dateOnly(lastMonthEnd)}`;
        const existingPaidRun = await tx.payrollRun.findFirst({
          where: { organizationId: orgId, periodStart: lastMonthStart },
          select: { id: true, status: true },
        });
        if (!existingPaidRun) {
          const run = await createPayrollRun(tx, orgId, hrUser.id, {
            periodStart: dateOnly(lastMonthStart),
            periodEnd: dateOnly(lastMonthEnd),
            payDate: dateOnly(lastMonthEnd),
          });
          await calculatePayrollRun(tx, orgId, hrUser.id, run.id);
          await approvePayrollRun(tx, orgId, hrUser.id, run.id);
          await payPayrollRun(tx, orgId, hrUser.id, run.id);
          console.log(`Created and paid payroll run ${lastPeriod}`);
        } else if (existingPaidRun.status === 'DRAFT' || existingPaidRun.status === 'CALCULATED') {
          if (existingPaidRun.status === 'DRAFT') {
            await calculatePayrollRun(tx, orgId, hrUser.id, existingPaidRun.id);
          }
          await approvePayrollRun(tx, orgId, hrUser.id, existingPaidRun.id);
          await payPayrollRun(tx, orgId, hrUser.id, existingPaidRun.id);
          console.log(`Completed payroll run ${lastPeriod}`);
        }

        const thisMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
        const thisMonthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0));
        const currentRun = await tx.payrollRun.findFirst({
          where: { organizationId: orgId, periodStart: thisMonthStart },
          select: { id: true, status: true },
        });
        if (!currentRun) {
          const run = await createPayrollRun(tx, orgId, hrUser.id, {
            periodStart: dateOnly(thisMonthStart),
            periodEnd: dateOnly(thisMonthEnd),
            payDate: dateOnly(thisMonthEnd),
          });
          await calculatePayrollRun(tx, orgId, hrUser.id, run.id);
          console.log(`Created calculated payroll run ${dateOnly(thisMonthStart)}`);
        }
      },
      { timeout: 180_000 }
    );

    const [employeeCount, attendanceCount, leaveCount, runCount, payslipCount] =
      await Promise.all([
        prisma.employee.count({ where: { organizationId: orgId } }),
        prisma.attendanceRecord.count({ where: { organizationId: orgId } }),
        prisma.leaveRequest.count({ where: { organizationId: orgId } }),
        prisma.payrollRun.count({ where: { organizationId: orgId } }),
        prisma.payslip.count({ where: { organizationId: orgId } }),
      ]);

    console.log('\nDemo data ready:');
    console.log(`  Organization: ${organization.name} (${organization.slug})`);
    console.log(`  Employees:    ${employeeCount}`);
    console.log(`  Attendance:   ${attendanceCount}`);
    console.log(`  Leave:        ${leaveCount}`);
    console.log(`  Payroll runs: ${runCount}`);
    console.log(`  Payslips:     ${payslipCount}`);
    console.log('\nSign in:');
    console.log(`  HR:       ${DEMO_EMAILS.hr}`);
    console.log(`  Manager:  ${DEMO_EMAILS.manager}`);
    console.log(`  Employee: ${DEMO_EMAILS.employee}`);
    console.log(`  Password: KEYCLOAK_DEV_USER_PASSWORD in .env`);
    console.log('\nInvite demo candidate: jordan.blake@paypilot.local (unlinked).');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(
    `\nDemo seed failed: ${error instanceof Error ? error.message : String(error)}`
  );
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    console.error(`Prisma code: ${error.code}`);
  }
  process.exit(1);
});
