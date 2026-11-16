import {
  LeaveApprovalStepStatus,
  LeaveApprovalTier,
  LeaveStatus,
} from '@prisma/client';

export interface PlannedStep {
  tier: LeaveApprovalTier;
  sequence: number;
  approverId: string | null;
  status: LeaveApprovalStepStatus;
}

export interface ManagerCandidate {
  userId: string | null;
  employeeStatus: string;
  userActive: boolean;
}

const HR_ROLES = new Set(['SUPER_ADMIN', 'ADMIN', 'HR_MANAGER']);

export function isHrRole(role: string): boolean {
  return HR_ROLES.has(role);
}

export function planApprovalChain(input: {
  requesterUserId: string;
  manager: ManagerCandidate | null;
}): PlannedStep[] {
  const steps: PlannedStep[] = [];
  const manager = input.manager;

  if (
    manager &&
    manager.userId &&
    manager.userId !== input.requesterUserId &&
    manager.employeeStatus === 'ACTIVE' &&
    manager.userActive
  ) {
    steps.push({
      tier: LeaveApprovalTier.MANAGER,
      sequence: 1,
      approverId: manager.userId,
      status: LeaveApprovalStepStatus.PENDING,
    });
  }

  steps.push({
    tier: LeaveApprovalTier.HR,
    sequence: steps.length + 1,
    approverId: null,
    status: LeaveApprovalStepStatus.PENDING,
  });

  return steps;
}

export interface StepLike {
  id: string;
  tier: LeaveApprovalTier;
  sequence: number;
  status: LeaveApprovalStepStatus;
  approverId: string | null;
}

export function currentStep<T extends StepLike>(steps: T[]): T | null {
  const pending = steps
    .filter((step) => step.status === LeaveApprovalStepStatus.PENDING)
    .sort((a, b) => a.sequence - b.sequence);
  return pending[0] ?? null;
}

export function canDecide(input: {
  steps: StepLike[];
  actorUserId: string;
  actorRole: string;
  requesterUserId: string | null;
}): boolean {
  if (input.requesterUserId === input.actorUserId) return false;
  const step = currentStep(input.steps);
  if (!step) return false;
  if (isHrRole(input.actorRole)) return true;
  return input.actorRole === 'MANAGER' && step.approverId === input.actorUserId;
}

export type DecisionPlan =
  | { allowed: false }
  | {
      allowed: true;
      finalStatus: LeaveStatus | null;
      stepUpdates: Array<{ id: string; status: LeaveApprovalStepStatus }>;
    };

export function planDecision(input: {
  steps: StepLike[];
  actorUserId: string;
  actorRole: string;
  action: 'approve' | 'reject';
}): DecisionPlan {
  const step = currentStep(input.steps);
  if (!step) return { allowed: false };

  const decisionStatus =
    input.action === 'approve'
      ? LeaveApprovalStepStatus.APPROVED
      : LeaveApprovalStepStatus.REJECTED;

  const updates: Array<{ id: string; status: LeaveApprovalStepStatus }> = [];
  const hr = isHrRole(input.actorRole);

  if (!hr) {
    if (input.actorRole !== 'MANAGER' || step.approverId !== input.actorUserId) {
      return { allowed: false };
    }
    updates.push({ id: step.id, status: decisionStatus });

    if (input.action === 'reject') {
      for (const later of input.steps) {
        if (
          later.sequence > step.sequence &&
          later.status === LeaveApprovalStepStatus.PENDING
        ) {
          updates.push({ id: later.id, status: LeaveApprovalStepStatus.SKIPPED });
        }
      }
      return { allowed: true, finalStatus: LeaveStatus.REJECTED, stepUpdates: updates };
    }

    const hasNext = input.steps.some(
      (later) =>
        later.sequence > step.sequence &&
        later.status === LeaveApprovalStepStatus.PENDING
    );
    return {
      allowed: true,
      finalStatus: hasNext ? null : LeaveStatus.APPROVED,
      stepUpdates: updates,
    };
  }

  // HR override: close earlier steps, decide the current one, skip the rest.
  for (const earlier of input.steps) {
    if (
      earlier.sequence < step.sequence &&
      earlier.status === LeaveApprovalStepStatus.PENDING
    ) {
      updates.push({ id: earlier.id, status: LeaveApprovalStepStatus.SKIPPED });
    }
  }
  updates.push({ id: step.id, status: decisionStatus });
  for (const later of input.steps) {
    if (
      later.sequence > step.sequence &&
      later.status === LeaveApprovalStepStatus.PENDING
    ) {
      updates.push({ id: later.id, status: LeaveApprovalStepStatus.SKIPPED });
    }
  }

  return {
    allowed: true,
    finalStatus:
      input.action === 'approve' ? LeaveStatus.APPROVED : LeaveStatus.REJECTED,
    stepUpdates: updates,
  };
}
