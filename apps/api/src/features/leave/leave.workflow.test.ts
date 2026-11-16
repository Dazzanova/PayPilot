import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LeaveApprovalStepStatus,
  LeaveApprovalTier,
  LeaveStatus,
} from '@prisma/client';
import {
  canDecide,
  currentStep,
  isHrRole,
  planApprovalChain,
  planDecision,
  type StepLike,
} from './leave.workflow';

const step = (
  overrides: Partial<StepLike> & Pick<StepLike, 'id' | 'sequence' | 'tier'>
): StepLike => ({
  status: LeaveApprovalStepStatus.PENDING,
  approverId: null,
  ...overrides,
});

test('plans manager then HR when the manager has an active user', () => {
  const chain = planApprovalChain({
    requesterUserId: 'user-employee',
    manager: { userId: 'user-manager', employeeStatus: 'ACTIVE', userActive: true },
  });
  assert.deepEqual(chain, [
    {
      tier: LeaveApprovalTier.MANAGER,
      sequence: 1,
      approverId: 'user-manager',
      status: LeaveApprovalStepStatus.PENDING,
    },
    {
      tier: LeaveApprovalTier.HR,
      sequence: 2,
      approverId: null,
      status: LeaveApprovalStepStatus.PENDING,
    },
  ]);
});

test('plans HR only when there is no usable manager', () => {
  for (const manager of [
    null,
    { userId: null, employeeStatus: 'ACTIVE', userActive: true },
    { userId: 'user-manager', employeeStatus: 'TERMINATED', userActive: true },
    { userId: 'user-manager', employeeStatus: 'ACTIVE', userActive: false },
    { userId: 'user-employee', employeeStatus: 'ACTIVE', userActive: true },
  ]) {
    const chain = planApprovalChain({ requesterUserId: 'user-employee', manager });
    assert.deepEqual(chain, [
      {
        tier: LeaveApprovalTier.HR,
        sequence: 1,
        approverId: null,
        status: LeaveApprovalStepStatus.PENDING,
      },
    ]);
  }
});

test('selects the lowest-sequence pending step', () => {
  const steps = [
    step({ id: 'hr', sequence: 2, tier: LeaveApprovalTier.HR }),
    step({
      id: 'manager',
      sequence: 1,
      tier: LeaveApprovalTier.MANAGER,
      approverId: 'user-manager',
    }),
  ];
  assert.equal(currentStep(steps)?.id, 'manager');
});

test('recognizes HR roles', () => {
  assert.equal(isHrRole('SUPER_ADMIN'), true);
  assert.equal(isHrRole('ADMIN'), true);
  assert.equal(isHrRole('HR_MANAGER'), true);
  assert.equal(isHrRole('MANAGER'), false);
  assert.equal(isHrRole('EMPLOYEE'), false);
});

test('allows the assigned manager but not other managers', () => {
  const steps = [
    step({
      id: 'manager',
      sequence: 1,
      tier: LeaveApprovalTier.MANAGER,
      approverId: 'user-manager',
    }),
  ];
  assert.equal(
    canDecide({
      steps,
      actorUserId: 'user-manager',
      actorRole: 'MANAGER',
      requesterUserId: 'user-employee',
    }),
    true
  );
  assert.equal(
    canDecide({
      steps,
      actorUserId: 'user-other',
      actorRole: 'MANAGER',
      requesterUserId: 'user-employee',
    }),
    false
  );
});

test('never allows self-approval, even for HR', () => {
  const steps = [step({ id: 'hr', sequence: 1, tier: LeaveApprovalTier.HR })];
  assert.equal(
    canDecide({
      steps,
      actorUserId: 'user-hr',
      actorRole: 'HR_MANAGER',
      requesterUserId: 'user-hr',
    }),
    false
  );
});

test('manager approval advances to HR', () => {
  const steps = [
    step({
      id: 'manager',
      sequence: 1,
      tier: LeaveApprovalTier.MANAGER,
      approverId: 'user-manager',
    }),
    step({ id: 'hr', sequence: 2, tier: LeaveApprovalTier.HR }),
  ];
  const plan = planDecision({
    steps,
    actorUserId: 'user-manager',
    actorRole: 'MANAGER',
    action: 'approve',
  });
  assert.deepEqual(plan, {
    allowed: true,
    finalStatus: null,
    stepUpdates: [{ id: 'manager', status: LeaveApprovalStepStatus.APPROVED }],
  });
});

test('manager rejection finalizes and skips HR', () => {
  const steps = [
    step({
      id: 'manager',
      sequence: 1,
      tier: LeaveApprovalTier.MANAGER,
      approverId: 'user-manager',
    }),
    step({ id: 'hr', sequence: 2, tier: LeaveApprovalTier.HR }),
  ];
  const plan = planDecision({
    steps,
    actorUserId: 'user-manager',
    actorRole: 'MANAGER',
    action: 'reject',
  });
  assert.deepEqual(plan, {
    allowed: true,
    finalStatus: LeaveStatus.REJECTED,
    stepUpdates: [
      { id: 'manager', status: LeaveApprovalStepStatus.REJECTED },
      { id: 'hr', status: LeaveApprovalStepStatus.SKIPPED },
    ],
  });
});

test('HR approval overrides the manager tier and finalizes', () => {
  const steps = [
    step({
      id: 'manager',
      sequence: 1,
      tier: LeaveApprovalTier.MANAGER,
      approverId: 'user-manager',
    }),
    step({ id: 'hr', sequence: 2, tier: LeaveApprovalTier.HR }),
  ];
  const plan = planDecision({
    steps,
    actorUserId: 'user-hr',
    actorRole: 'HR_MANAGER',
    action: 'approve',
  });
  assert.deepEqual(plan, {
    allowed: true,
    finalStatus: LeaveStatus.APPROVED,
    stepUpdates: [
      { id: 'manager', status: LeaveApprovalStepStatus.APPROVED },
      { id: 'hr', status: LeaveApprovalStepStatus.SKIPPED },
    ],
  });
});

test('HR rejection at the HR stage finalizes', () => {
  const steps = [
    step({
      id: 'manager',
      sequence: 1,
      tier: LeaveApprovalTier.MANAGER,
      approverId: 'user-manager',
      status: LeaveApprovalStepStatus.APPROVED,
    }),
    step({ id: 'hr', sequence: 2, tier: LeaveApprovalTier.HR }),
  ];
  const plan = planDecision({
    steps,
    actorUserId: 'user-hr',
    actorRole: 'HR_MANAGER',
    action: 'reject',
  });
  assert.deepEqual(plan, {
    allowed: true,
    finalStatus: LeaveStatus.REJECTED,
    stepUpdates: [{ id: 'hr', status: LeaveApprovalStepStatus.REJECTED }],
  });
});

test('denies an unassigned employee', () => {
  const steps = [step({ id: 'hr', sequence: 1, tier: LeaveApprovalTier.HR })];
  assert.deepEqual(
    planDecision({
      steps,
      actorUserId: 'user-employee',
      actorRole: 'EMPLOYEE',
      action: 'approve',
    }),
    { allowed: false }
  );
});
