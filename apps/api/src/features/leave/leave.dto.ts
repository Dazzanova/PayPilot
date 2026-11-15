import {
  LeaveApprovalStepStatus,
  LeaveApprovalTier,
  Prisma,
} from '@prisma/client';
import { canDecide, type StepLike } from './leave.workflow';

export type LeaveWithRelations = Prisma.LeaveRequestGetPayload<{
  include: {
    employee: {
      select: {
        firstName: true;
        lastName: true;
        employeeNumber: true;
        userId: true;
        department: { select: { name: true } };
      };
    };
    reviewedBy: { select: { email: true } };
    cancelledBy: { select: { email: true } };
    approvalSteps: {
      include: { approver: { select: { email: true } } };
    };
  };
}>;

export interface LeaveApprovalDto {
  tier: LeaveApprovalTier;
  sequence: number;
  status: LeaveApprovalStepStatus;
  approverEmail: string | null;
  comment: string | null;
  decidedAt: string | null;
}

export interface LeaveRequestDto {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeNumber: string;
  departmentName: string | null;
  leaveType: string;
  startDate: string;
  endDate: string;
  totalDays: string;
  reason: string;
  status: string;
  currentStage: LeaveApprovalTier | null;
  canDecide: boolean;
  approvals: LeaveApprovalDto[];
  reviewedByEmail: string | null;
  reviewedAt: string | null;
  cancelledByEmail: string | null;
  cancelledAt: string | null;
  createdAt: string;
}

export interface LeaveViewer {
  userId: string;
  role: string;
}

export function toLeaveDto(
  row: LeaveWithRelations,
  viewer?: LeaveViewer
): LeaveRequestDto {
  const ordered = [...row.approvalSteps].sort((a, b) => a.sequence - b.sequence);
  const pending = ordered.filter(
    (step) => step.status === LeaveApprovalStepStatus.PENDING
  );
  const current =
    pending.find((step) => step.tier === LeaveApprovalTier.MANAGER) ??
    pending.find((step) => step.tier === LeaveApprovalTier.HR) ??
    null;

  const steps: StepLike[] = ordered.map((step) => ({
    id: step.id,
    tier: step.tier,
    sequence: step.sequence,
    status: step.status,
    approverId: step.approverId,
  }));

  return {
    id: row.id,
    employeeId: row.employeeId,
    employeeName: `${row.employee.firstName} ${row.employee.lastName}`,
    employeeNumber: row.employee.employeeNumber,
    departmentName: row.employee.department?.name ?? null,
    leaveType: row.leaveType,
    startDate: row.startDate.toISOString().slice(0, 10),
    endDate: row.endDate.toISOString().slice(0, 10),
    totalDays: row.totalDays.toFixed(1),
    reason: row.reason,
    status: row.status,
    currentStage: current?.tier ?? null,
    canDecide: viewer
      ? row.status === 'PENDING' &&
        canDecide({
          steps,
          actorUserId: viewer.userId,
          actorRole: viewer.role,
          requesterUserId: row.employee.userId,
        })
      : false,
    approvals: ordered.map((step) => ({
      tier: step.tier,
      sequence: step.sequence,
      status: step.status,
      approverEmail: step.approver?.email ?? null,
      comment: step.comment,
      decidedAt: step.decidedAt?.toISOString() ?? null,
    })),
    reviewedByEmail: row.reviewedBy?.email ?? null,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    cancelledByEmail: row.cancelledBy?.email ?? null,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function totalDays(start: string, end: string): string {
  const ms =
    new Date(`${end}T00:00:00Z`).getTime() -
    new Date(`${start}T00:00:00Z`).getTime();
  return (Math.floor(ms / 86400000) + 1).toFixed(1);
}
