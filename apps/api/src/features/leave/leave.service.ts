import {
  LeaveApprovalStepStatus,
  LeaveStatus,
  Prisma,
} from '@prisma/client';
import { HttpError } from '../../lib/httpError';
import {
  countWorkingDays,
  toDateOnly,
  toHolidaySet,
} from '../../lib/workingDays';
import { toLeaveDto, type LeaveViewer } from './leave.dto';
import {
  currentStep,
  isHrRole,
  planApprovalChain,
  planDecision,
} from './leave.workflow';
import type {
  LeaveCreateInput,
  LeaveDecisionInput,
  LeaveListQuery,
} from './leave.schema';

type Tx = Prisma.TransactionClient;

export const LEAVE_INCLUDE = {
  employee: {
    select: {
      firstName: true,
      lastName: true,
      employeeNumber: true,
      userId: true,
      department: { select: { name: true } },
    },
  },
  reviewedBy: { select: { email: true } },
  cancelledBy: { select: { email: true } },
  approvalSteps: {
    orderBy: { sequence: 'asc' as const },
    include: { approver: { select: { email: true } } },
  },
} as const;

function dateValue(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function pagination(page: number, pageSize: number, total: number) {
  return {
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

function emptyResult(query: LeaveListQuery) {
  return {
    requests: [],
    pagination: pagination(query.page, query.pageSize, 0),
    summary: { pending: 0, approved: 0, rejected: 0, cancelled: 0 },
  };
}

export async function requireOwnEmployee(
  tx: Tx,
  organizationId: string,
  userId: string
) {
  const employee = await tx.employee.findFirst({
    where: { organizationId, userId },
    select: { id: true },
  });
  if (!employee) {
    throw new HttpError(
      404,
      'EMPLOYEE_PROFILE_NOT_FOUND',
      'No employee profile is linked to this account'
    );
  }
  return employee;
}

export function awaitingFilter(viewer: LeaveViewer): Prisma.LeaveRequestWhereInput {
  if (isHrRole(viewer.role)) {
    return {
      status: LeaveStatus.PENDING,
      OR: [
        {
          approvalSteps: {
            some: {
              status: LeaveApprovalStepStatus.PENDING,
              approverId: viewer.userId,
            },
          },
        },
        {
          approvalSteps: {
            none: {
              tier: 'MANAGER',
              status: LeaveApprovalStepStatus.PENDING,
            },
          },
        },
      ],
    };
  }

  return {
    status: LeaveStatus.PENDING,
    approvalSteps: {
      some: {
        status: LeaveApprovalStepStatus.PENDING,
        approverId: viewer.userId,
      },
    },
  };
}

export async function listLeaveRequests(
  tx: Tx,
  organizationId: string,
  query: LeaveListQuery,
  viewer: LeaveViewer
) {
  const filters: Prisma.LeaveRequestWhereInput[] = [];

  if (isHrRole(viewer.role)) {
    if (query.employeeId) filters.push({ employeeId: query.employeeId });
  } else {
    const employee = await tx.employee.findFirst({
      where: { organizationId, userId: viewer.userId },
      select: { id: true },
    });
    if (!employee) return emptyResult(query);

    if (viewer.role === 'MANAGER') {
      filters.push({
        OR: [
          { employeeId: employee.id },
          { employee: { managerId: employee.id } },
        ],
      });
    } else {
      filters.push({ employeeId: employee.id });
    }
  }

  if (query.leaveType) filters.push({ leaveType: query.leaveType });
  if (query.awaiting === 'me') filters.push(awaitingFilter(viewer));

  const baseWhere: Prisma.LeaveRequestWhereInput = {
    organizationId,
    AND: filters,
  };
  const where: Prisma.LeaveRequestWhereInput = query.status
    ? { organizationId, AND: [...filters, { status: query.status }] }
    : baseWhere;

  const [total, requests, grouped] = await Promise.all([
    tx.leaveRequest.count({ where }),
    tx.leaveRequest.findMany({
      where,
      include: LEAVE_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    tx.leaveRequest.groupBy({
      by: ['status'],
      where: baseWhere,
      _count: { _all: true },
    }),
  ]);

  const counts = new Map(grouped.map((row) => [row.status, row._count._all]));
  return {
    requests: requests.map((row) => toLeaveDto(row, viewer)),
    pagination: pagination(query.page, query.pageSize, total),
    summary: {
      pending: counts.get(LeaveStatus.PENDING) ?? 0,
      approved: counts.get(LeaveStatus.APPROVED) ?? 0,
      rejected: counts.get(LeaveStatus.REJECTED) ?? 0,
      cancelled: counts.get(LeaveStatus.CANCELLED) ?? 0,
    },
  };
}

export async function createLeaveRequest(
  tx: Tx,
  organizationId: string,
  viewer: LeaveViewer,
  input: LeaveCreateInput
) {
  const employee = await tx.employee.findFirst({
    where: { organizationId, userId: viewer.userId },
    select: {
      id: true,
      manager: {
        select: {
          userId: true,
          status: true,
          user: { select: { isActive: true } },
        },
      },
    },
  });
  if (!employee) {
    throw new HttpError(
      404,
      'EMPLOYEE_PROFILE_NOT_FOUND',
      'No employee profile is linked to this account'
    );
  }

  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`leave-overlap:${organizationId}:${employee.id}`}))`;

  const holidays = await tx.holiday.findMany({
    where: {
      organizationId,
      date: {
        gte: dateValue(input.startDate),
        lte: dateValue(input.endDate),
      },
    },
    select: { date: true },
  });
  const totalDays = countWorkingDays(
    input.startDate,
    input.endDate,
    toHolidaySet(holidays.map((holiday) => toDateOnly(holiday.date)))
  );
  if (totalDays === 0) {
    throw new HttpError(
      400,
      'LEAVE_NO_WORKING_DAYS',
      'The selected range contains no working days'
    );
  }

  const overlap = await tx.leaveRequest.findFirst({
    where: {
      organizationId,
      employeeId: employee.id,
      status: { in: [LeaveStatus.PENDING, LeaveStatus.APPROVED] },
      startDate: { lte: dateValue(input.endDate) },
      endDate: { gte: dateValue(input.startDate) },
    },
    select: { id: true },
  });
  if (overlap) {
    throw new HttpError(
      409,
      'LEAVE_OVERLAP',
      'You already have a pending or approved leave request overlapping these dates'
    );
  }

  const chain = planApprovalChain({
    requesterUserId: viewer.userId,
    manager: employee.manager
      ? {
          userId: employee.manager.userId,
          employeeStatus: employee.manager.status,
          userActive: employee.manager.user?.isActive ?? false,
        }
      : null,
  });

  const request = await tx.leaveRequest.create({
    data: {
      organizationId,
      employeeId: employee.id,
      leaveType: input.leaveType,
      startDate: dateValue(input.startDate),
      endDate: dateValue(input.endDate),
      totalDays: totalDays.toFixed(1),
      reason: input.reason,
      status: LeaveStatus.PENDING,
      approvalSteps: {
        create: chain.map((step) => ({ ...step, organizationId })),
      },
    },
    include: LEAVE_INCLUDE,
  });

  await tx.auditLog.create({
    data: {
      organizationId,
      actorId: viewer.userId,
      action: 'leave.created',
      entityType: 'LeaveRequest',
      entityId: request.id,
      metadata: {
        employeeId: employee.id,
        startDate: input.startDate,
        endDate: input.endDate,
        leaveType: input.leaveType,
        totalDays,
      },
    },
  });

  return toLeaveDto(request, viewer);
}

export async function decideLeaveRequest(
  tx: Tx,
  organizationId: string,
  viewer: LeaveViewer,
  requestId: string,
  input: LeaveDecisionInput
) {
  const existing = await tx.leaveRequest.findFirst({
    where: { id: requestId, organizationId },
    select: {
      id: true,
      employeeId: true,
      status: true,
      employee: { select: { userId: true } },
      approvalSteps: {
        orderBy: { sequence: 'asc' },
        select: {
          id: true,
          tier: true,
          sequence: true,
          status: true,
          approverId: true,
        },
      },
    },
  });
  if (!existing) {
    throw new HttpError(404, 'LEAVE_NOT_FOUND', 'Leave request not found');
  }
  if (existing.status !== LeaveStatus.PENDING) {
    throw new HttpError(
      409,
      'LEAVE_NOT_PENDING',
      'Only pending leave requests can be reviewed'
    );
  }
  if (existing.employee.userId === viewer.userId) {
    throw new HttpError(
      403,
      'LEAVE_SELF_APPROVAL',
      'You cannot decide your own leave request'
    );
  }

  const plan = planDecision({
    steps: existing.approvalSteps,
    actorUserId: viewer.userId,
    actorRole: viewer.role,
    action: input.action,
  });
  if (!plan.allowed) {
    throw new HttpError(
      403,
      'LEAVE_DECISION_FORBIDDEN',
      'You are not allowed to decide this leave request'
    );
  }

  const current = currentStep(existing.approvalSteps);
  if (!current) {
    throw new HttpError(409, 'LEAVE_NOT_PENDING', 'This request has no pending step');
  }

  const primary = plan.stepUpdates.find((update) => update.id === current.id);
  if (!primary) {
    throw new HttpError(409, 'LEAVE_NOT_PENDING', 'This request has no pending step');
  }

  const decidedAt = new Date();
  const stepUpdate = await tx.leaveApprovalStep.updateMany({
    where: {
      id: current.id,
      organizationId,
      status: LeaveApprovalStepStatus.PENDING,
    },
    data: {
      status: primary.status,
      comment: input.comment ?? null,
      decidedAt,
    },
  });
  if (stepUpdate.count === 0) {
    throw new HttpError(
      409,
      'LEAVE_STEP_NOT_PENDING',
      'This approval step has already been decided'
    );
  }

  const skippedIds = plan.stepUpdates
    .filter((update) => update.id !== current.id)
    .map((update) => update.id);
  if (skippedIds.length > 0) {
    await tx.leaveApprovalStep.updateMany({
      where: {
        id: { in: skippedIds },
        organizationId,
        status: LeaveApprovalStepStatus.PENDING,
      },
      data: { status: LeaveApprovalStepStatus.SKIPPED, decidedAt },
    });
  }

  if (plan.finalStatus) {
    const requestUpdate = await tx.leaveRequest.updateMany({
      where: { id: requestId, organizationId, status: LeaveStatus.PENDING },
      data: {
        status: plan.finalStatus,
        reviewedById: viewer.userId,
        reviewedAt: decidedAt,
      },
    });
    if (requestUpdate.count === 0) {
      throw new HttpError(
        409,
        'LEAVE_NOT_PENDING',
        'This leave request has already been reviewed'
      );
    }
  }

  const request = await tx.leaveRequest.findFirstOrThrow({
    where: { id: requestId, organizationId },
    include: LEAVE_INCLUDE,
  });

  await tx.auditLog.create({
    data: {
      organizationId,
      actorId: viewer.userId,
      action:
        plan.finalStatus === LeaveStatus.REJECTED
          ? 'leave.rejected'
          : 'leave.approved',
      entityType: 'LeaveRequest',
      entityId: request.id,
      metadata: {
        employeeId: existing.employeeId,
        tier: current.tier,
        final: plan.finalStatus !== null,
        status: plan.finalStatus,
      },
    },
  });

  return toLeaveDto(request, viewer);
}

export async function cancelLeaveRequest(
  tx: Tx,
  organizationId: string,
  viewer: LeaveViewer,
  requestId: string
) {
  const existing = await tx.leaveRequest.findFirst({
    where: { id: requestId, organizationId },
    select: {
      id: true,
      status: true,
      employee: { select: { userId: true } },
    },
  });
  if (!existing) {
    throw new HttpError(404, 'LEAVE_NOT_FOUND', 'Leave request not found');
  }

  if (!isHrRole(viewer.role) && existing.employee.userId !== viewer.userId) {
    throw new HttpError(
      403,
      'LEAVE_CANCEL_FORBIDDEN',
      'You can only cancel your own leave requests'
    );
  }

  if (
    existing.status !== LeaveStatus.PENDING &&
    existing.status !== LeaveStatus.APPROVED
  ) {
    throw new HttpError(
      409,
      'LEAVE_NOT_CANCELLABLE',
      'Only pending or approved leave requests can be cancelled'
    );
  }

  const cancelledAt = new Date();
  const requestUpdate = await tx.leaveRequest.updateMany({
    where: {
      id: requestId,
      organizationId,
      status: { in: [LeaveStatus.PENDING, LeaveStatus.APPROVED] },
    },
    data: {
      status: LeaveStatus.CANCELLED,
      cancelledById: viewer.userId,
      cancelledAt,
    },
  });
  if (requestUpdate.count === 0) {
    throw new HttpError(
      409,
      'LEAVE_NOT_CANCELLABLE',
      'Only pending or approved leave requests can be cancelled'
    );
  }

  await tx.leaveApprovalStep.updateMany({
    where: {
      leaveRequestId: requestId,
      organizationId,
      status: LeaveApprovalStepStatus.PENDING,
    },
    data: { status: LeaveApprovalStepStatus.SKIPPED, decidedAt: cancelledAt },
  });

  const request = await tx.leaveRequest.findFirstOrThrow({
    where: { id: requestId, organizationId },
    include: LEAVE_INCLUDE,
  });

  await tx.auditLog.create({
    data: {
      organizationId,
      actorId: viewer.userId,
      action: 'leave.cancelled',
      entityType: 'LeaveRequest',
      entityId: request.id,
      metadata: { employeeId: request.employeeId, previousStatus: existing.status },
    },
  });

  return toLeaveDto(request, viewer);
}
