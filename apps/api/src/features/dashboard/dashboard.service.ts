import { AttendanceStatus, LeaveStatus, Prisma, UserRole } from '@prisma/client';
import { todayInTimeZone } from '../../lib/timezone';
import {
  LEAVE_INCLUDE,
  awaitingFilter,
} from '../leave/leave.service';
import { toLeaveDto, type LeaveRequestDto } from '../leave/leave.dto';
import {
  PAYSLIP_INCLUDE,
  toPayslipDto,
  toRunSummaryDto,
  type PayslipDto,
  type PayrollRunSummaryDto,
} from '../payroll/payroll.dto';

type Tx = Prisma.TransactionClient;

const HR_ROLES: UserRole[] = [
  UserRole.SUPER_ADMIN,
  UserRole.ADMIN,
  UserRole.HR_MANAGER,
];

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

function countByStatus(
  groups: Array<{ status: string; _count: { _all: number } }>
): Map<string, number> {
  return new Map(groups.map((row) => [row.status, row._count._all]));
}

export async function getDashboard(
  tx: Tx,
  organizationId: string,
  viewer: DashboardViewer
): Promise<DashboardResponse> {
  const today = todayInTimeZone(viewer.timezone);
  const todayDate = new Date(`${today}T00:00:00.000Z`);
  const isHr = HR_ROLES.includes(viewer.role);

  const own = await tx.employee.findFirst({
    where: { organizationId, userId: viewer.userId },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      employeeNumber: true,
    },
  });

  const scope: DashboardResponse['scope'] = isHr
    ? 'ORGANIZATION'
    : viewer.role === UserRole.MANAGER && own
      ? 'TEAM'
      : 'SELF';

  let scopedIds: string[] | null = null;
  if (scope === 'TEAM' && own) {
    const reports = await tx.employee.findMany({
      where: {
        organizationId,
        managerId: own.id,
        status: { not: 'TERMINATED' },
      },
      select: { id: true },
    });
    scopedIds = reports.map((row) => row.id);
  } else if (scope === 'SELF') {
    scopedIds = own ? [own.id] : [];
  }

  const employeeFilter =
    scopedIds === null ? {} : { employeeId: { in: scopedIds } };
  const employeeIdFilter =
    scopedIds === null ? {} : { id: { in: scopedIds } };

  const attendanceWhere: Prisma.AttendanceRecordWhereInput = {
    organizationId,
    workDate: todayDate,
    ...employeeFilter,
  };
  const leaveWhere: Prisma.LeaveRequestWhereInput = {
    organizationId,
    ...employeeFilter,
  };

  const [
    attendanceGroups,
    leaveGroups,
    totalEmployees,
    headcountGroups,
    awaitingMe,
    recent,
    latestRun,
    holidays,
    ownAttendance,
    ownPendingLeave,
    ownPayslip,
  ] = await Promise.all([
    tx.attendanceRecord.groupBy({
      by: ['status'],
      where: attendanceWhere,
      _count: { _all: true },
    }),
    tx.leaveRequest.groupBy({
      by: ['status'],
      where: leaveWhere,
      _count: { _all: true },
    }),
    tx.employee.count({
      where: {
        organizationId,
        ...employeeIdFilter,
        status: { in: ['ACTIVE', 'ON_LEAVE'] },
      },
    }),
    isHr
      ? tx.employee.groupBy({
          by: ['status'],
          where: { organizationId },
          _count: { _all: true },
        })
      : Promise.resolve([]),
    tx.leaveRequest.count({
      where: {
        organizationId,
        AND: [awaitingFilter({ userId: viewer.userId, role: viewer.role })],
      },
    }),
    tx.leaveRequest.findMany({
      where: leaveWhere,
      include: LEAVE_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 5,
    }),
    isHr
      ? tx.payrollRun.findFirst({
          where: { organizationId },
          include: { _count: { select: { payslips: true } } },
          orderBy: [{ periodStart: 'desc' }, { id: 'desc' }],
        })
      : Promise.resolve(null),
    tx.holiday.findMany({
      where: { organizationId, date: { gte: todayDate } },
      orderBy: { date: 'asc' },
      take: 5,
    }),
    own
      ? tx.attendanceRecord.findUnique({
          where: {
            employeeId_workDate: {
              employeeId: own.id,
              workDate: todayDate,
            },
          },
          select: {
            status: true,
            checkInTime: true,
            checkOutTime: true,
          },
        })
      : Promise.resolve(null),
    own
      ? tx.leaveRequest.count({
          where: {
            organizationId,
            employeeId: own.id,
            status: LeaveStatus.PENDING,
          },
        })
      : Promise.resolve(0),
    own
      ? tx.payslip.findFirst({
          where: { organizationId, employeeId: own.id },
          include: PAYSLIP_INCLUDE,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        })
      : Promise.resolve(null),
  ]);

  const attendanceCounts = countByStatus(attendanceGroups);
  const leaveCounts = countByStatus(leaveGroups);
  const headcountCounts = countByStatus(headcountGroups);

  const present = attendanceCounts.get(AttendanceStatus.PRESENT) ?? 0;
  const remote = attendanceCounts.get(AttendanceStatus.REMOTE) ?? 0;
  const halfDay = attendanceCounts.get(AttendanceStatus.HALF_DAY) ?? 0;
  const onLeave = attendanceCounts.get(AttendanceStatus.ON_LEAVE) ?? 0;
  const absent = attendanceCounts.get(AttendanceStatus.ABSENT) ?? 0;
  const recorded = present + remote + halfDay + onLeave + absent;
  const attendanceRate =
    totalEmployees === 0
      ? 0
      : Math.round(((present + remote + halfDay * 0.5) / totalEmployees) * 1000) /
        10;

  return {
    scope,
    today,
    headcount: isHr
      ? {
          total: Array.from(headcountCounts.values()).reduce(
            (sum, value) => sum + value,
            0
          ),
          active: headcountCounts.get('ACTIVE') ?? 0,
          onLeave: headcountCounts.get('ON_LEAVE') ?? 0,
          suspended: headcountCounts.get('SUSPENDED') ?? 0,
          terminated: headcountCounts.get('TERMINATED') ?? 0,
        }
      : null,
    attendance: {
      totalEmployees,
      recorded,
      present,
      remote,
      halfDay,
      onLeave,
      absent,
      attendanceRate,
    },
    leave: {
      pending: leaveCounts.get(LeaveStatus.PENDING) ?? 0,
      approved: leaveCounts.get(LeaveStatus.APPROVED) ?? 0,
      rejected: leaveCounts.get(LeaveStatus.REJECTED) ?? 0,
      cancelled: leaveCounts.get(LeaveStatus.CANCELLED) ?? 0,
      awaitingMe,
      recent: recent.map((row) =>
        toLeaveDto(row, { userId: viewer.userId, role: viewer.role })
      ),
    },
    payroll: isHr
      ? {
          latestRun: latestRun ? toRunSummaryDto(latestRun) : null,
        }
      : null,
    me: own
      ? {
          employeeId: own.id,
          employeeName: `${own.firstName} ${own.lastName}`,
          employeeNumber: own.employeeNumber,
          attendanceToday: ownAttendance
            ? {
                status: ownAttendance.status,
                checkInTime: ownAttendance.checkInTime?.toISOString() ?? null,
                checkOutTime: ownAttendance.checkOutTime?.toISOString() ?? null,
              }
            : null,
          pendingLeave: ownPendingLeave,
          latestPayslip: ownPayslip ? toPayslipDto(ownPayslip) : null,
        }
      : null,
    upcomingHolidays: holidays.map((holiday) => ({
      id: holiday.id,
      date: holiday.date.toISOString().slice(0, 10),
      name: holiday.name,
    })),
  };
}
