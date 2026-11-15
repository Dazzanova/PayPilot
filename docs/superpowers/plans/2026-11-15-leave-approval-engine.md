# Leave Approval Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a two-tier manager→HR leave approval workflow with per-step history, employee cancellation, and an org-wide holiday calendar that drives leave and payroll working-day math.

**Architecture:** One `LeaveApprovalStep` row per tier per request, created transactionally at submit. A pure `leave.workflow.ts` module decides transitions; the service applies them with conditional updates. A shared `lib/workingDays.ts` replaces weekday-only helpers in leave and payroll. Holidays live in a tenant-scoped `holidays` table with RLS.

**Tech Stack:** TypeScript, Express, Prisma 5.22, PostgreSQL with RLS, Zod, React 18, Vite, node:test.

---

## File Structure

**Create**

- `apps/api/src/lib/workingDays.ts` — pure weekday/working-day helpers.
- `apps/api/src/lib/workingDays.test.ts`
- `apps/api/src/features/leave/leave.workflow.ts` — pure chain planning and transitions.
- `apps/api/src/features/leave/leave.workflow.test.ts`
- `apps/api/src/features/leave/holiday.service.ts`
- `apps/api/src/features/leave/holiday.routes.ts`
- `apps/api/src/features/leave/leaveApproval.integration.test.ts`
- `apps/web/src/components/leave/LeaveDetailModal.tsx`
- `apps/web/src/components/leave/HolidaysPanel.tsx`
- `prisma/migrations/20261115120000_leave_approval_holidays/migration.sql`

**Modify**

- `prisma/schema.prisma`
- `apps/api/src/features/leave/leave.schema.ts`, `leave.schema.test.ts`
- `apps/api/src/features/leave/leave.dto.ts`
- `apps/api/src/features/leave/leave.service.ts`
- `apps/api/src/features/leave/leave.routes.ts`
- `apps/api/src/features/payroll/payroll.calc.ts`, `payroll.calc.test.ts`, `payroll.service.ts`
- `apps/api/src/routes/employees.schema.ts`, `employees.service.ts`, `employees.dto.ts`
- `apps/api/src/routes/index.ts`
- `apps/api/src/lib/metrics.ts`
- `apps/api/src/middleware/rls.test.ts`
- `apps/api/src/features/attendance/attendanceLeave.integration.test.ts`
- `apps/web/src/types/index.ts`, `apps/web/src/lib/leave.ts`, `apps/web/src/lib/employees.ts`
- `apps/web/src/pages/LeavePage.tsx`, `apps/web/src/pages/EmployeesPage.tsx`
- `apps/web/src/components/employees/EmployeeFormModal.tsx`
- `README.md`

**Never touch:** `apps/web/src/pages/DashboardPage.tsx`, `apps/web/src/pages/DepartmentsPage.tsx`, `apps/web/src/pages/SettingsPage.tsx`.

---

## Task 1: Schema and migration

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20261115120000_leave_approval_holidays/migration.sql`

- [ ] **Step 1: Add the enums**

Insert after `enum LeaveStatus { ... }` in `prisma/schema.prisma`:

```prisma
enum LeaveApprovalTier {
  MANAGER
  HR
}

enum LeaveApprovalStepStatus {
  PENDING
  APPROVED
  REJECTED
  SKIPPED
}
```

- [ ] **Step 2: Add relations to `Organization` and `User`**

In `model Organization`, add to the relationships block:

```prisma
  leaveApprovalSteps            LeaveApprovalStep[]
  holidays                      Holiday[]
```

In `model User`, add:

```prisma
  cancelledLeaves     LeaveRequest[]      @relation("CancelledLeaves")
  leaveApprovalSteps  LeaveApprovalStep[] @relation("LeaveApprovalApprover")
```

- [ ] **Step 3: Add the reporting line to `Employee`**

Add the columns after `officeLocationId`:

```prisma
  managerId      String?        @map("manager_id")
```

Add to the relationships block:

```prisma
  manager              Employee?           @relation("EmployeeManager", fields: [managerId], references: [id], onDelete: SetNull)
  directReports        Employee[]          @relation("EmployeeManager")
```

Add the index next to the other indexes:

```prisma
  @@index([organizationId, managerId])
```

- [ ] **Step 4: Add cancellation fields to `LeaveRequest`**

Add after `reviewedAt`:

```prisma
  cancelledById  String?     @map("cancelled_by_id")
  cancelledAt    DateTime?   @map("cancelled_at")
```

Add to the relationships block:

```prisma
  cancelledBy  User?         @relation("CancelledLeaves", fields: [cancelledById], references: [id], onDelete: SetNull)
  approvalSteps LeaveApprovalStep[]
```

- [ ] **Step 5: Add the two new models**

Append after `model LeaveRequest { ... }`:

```prisma
model LeaveApprovalStep {
  id             String                 @id @default(uuid())
  organizationId String                 @map("organization_id")
  leaveRequestId String                 @map("leave_request_id")
  tier           LeaveApprovalTier
  sequence       Int
  approverId     String?                @map("approver_id")
  status         LeaveApprovalStepStatus @default(PENDING)
  comment        String?
  decidedAt      DateTime?              @map("decided_at")
  createdAt      DateTime               @default(now()) @map("created_at")

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  leaveRequest LeaveRequest @relation(fields: [leaveRequestId], references: [id], onDelete: Cascade)
  approver     User?        @relation("LeaveApprovalApprover", fields: [approverId], references: [id], onDelete: SetNull)

  @@unique([leaveRequestId, sequence])
  @@index([organizationId, approverId, status])
  @@index([leaveRequestId])
  @@map("leave_approval_steps")
}

model Holiday {
  id             String   @id @default(uuid())
  organizationId String   @map("organization_id")
  date           DateTime @db.Date
  name           String   @db.VarChar(120)
  createdAt      DateTime @default(now()) @map("created_at")
  updatedAt      DateTime @updatedAt @map("updated_at")

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  @@unique([organizationId, date])
  @@map("holidays")
}
```

- [ ] **Step 6: Write the migration SQL**

Create `prisma/migrations/20261115120000_leave_approval_holidays/migration.sql`:

```sql
-- CreateEnum
CREATE TYPE "LeaveApprovalTier" AS ENUM ('MANAGER', 'HR');
CREATE TYPE "LeaveApprovalStepStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'SKIPPED');

-- AlterTable
ALTER TABLE "employees" ADD COLUMN "manager_id" TEXT;
ALTER TABLE "leave_requests" ADD COLUMN "cancelled_by_id" TEXT,
ADD COLUMN "cancelled_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "holidays" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "holidays_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "leave_approval_steps" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "leave_request_id" TEXT NOT NULL,
    "tier" "LeaveApprovalTier" NOT NULL,
    "sequence" INTEGER NOT NULL,
    "approver_id" TEXT,
    "status" "LeaveApprovalStepStatus" NOT NULL DEFAULT 'PENDING',
    "comment" TEXT,
    "decided_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "leave_approval_steps_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "holidays_organization_id_date_key" ON "holidays"("organization_id", "date");
CREATE UNIQUE INDEX "leave_approval_steps_leave_request_id_sequence_key" ON "leave_approval_steps"("leave_request_id", "sequence");
CREATE INDEX "leave_approval_steps_organization_id_approver_id_status_idx" ON "leave_approval_steps"("organization_id", "approver_id", "status");
CREATE INDEX "leave_approval_steps_leave_request_id_idx" ON "leave_approval_steps"("leave_request_id");
CREATE INDEX "employees_organization_id_manager_id_idx" ON "employees"("organization_id", "manager_id");

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "holidays" ADD CONSTRAINT "holidays_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "leave_approval_steps" ADD CONSTRAINT "leave_approval_steps_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "leave_approval_steps" ADD CONSTRAINT "leave_approval_steps_leave_request_id_fkey" FOREIGN KEY ("leave_request_id") REFERENCES "leave_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "leave_approval_steps" ADD CONSTRAINT "leave_approval_steps_approver_id_fkey" FOREIGN KEY ("approver_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Row-level security
ALTER TABLE public.holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.holidays FORCE ROW LEVEL SECURITY;

CREATE POLICY holidays_app_select ON public.holidays
  FOR SELECT TO paypilot_app
  USING (organization_id = public.paypilot_current_organization_id());
CREATE POLICY holidays_app_insert ON public.holidays
  FOR INSERT TO paypilot_app
  WITH CHECK (organization_id = public.paypilot_current_organization_id());
CREATE POLICY holidays_app_update ON public.holidays
  FOR UPDATE TO paypilot_app
  USING (organization_id = public.paypilot_current_organization_id())
  WITH CHECK (organization_id = public.paypilot_current_organization_id());
CREATE POLICY holidays_app_delete ON public.holidays
  FOR DELETE TO paypilot_app
  USING (organization_id = public.paypilot_current_organization_id());
CREATE POLICY holidays_migrator_all ON public.holidays
  FOR ALL TO paypilot_migrator USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.holidays TO paypilot_app;

ALTER TABLE public.leave_approval_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_approval_steps FORCE ROW LEVEL SECURITY;

CREATE POLICY leave_approval_steps_app_select ON public.leave_approval_steps
  FOR SELECT TO paypilot_app
  USING (organization_id = public.paypilot_current_organization_id());
CREATE POLICY leave_approval_steps_app_insert ON public.leave_approval_steps
  FOR INSERT TO paypilot_app
  WITH CHECK (organization_id = public.paypilot_current_organization_id());
CREATE POLICY leave_approval_steps_app_update ON public.leave_approval_steps
  FOR UPDATE TO paypilot_app
  USING (organization_id = public.paypilot_current_organization_id())
  WITH CHECK (organization_id = public.paypilot_current_organization_id());
CREATE POLICY leave_approval_steps_app_delete ON public.leave_approval_steps
  FOR DELETE TO paypilot_app
  USING (organization_id = public.paypilot_current_organization_id());
CREATE POLICY leave_approval_steps_migrator_all ON public.leave_approval_steps
  FOR ALL TO paypilot_migrator USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.leave_approval_steps TO paypilot_app;

-- Backfill an HR step for pending requests created before this migration.
INSERT INTO leave_approval_steps
  (id, organization_id, leave_request_id, tier, sequence, status, created_at)
SELECT gen_random_uuid()::text, organization_id, id, 'HR', 1, 'PENDING', CURRENT_TIMESTAMP
FROM leave_requests
WHERE status = 'PENDING';
```

- [ ] **Step 7: Validate, generate, and apply**

```bash
npm run prisma:validate
npm run prisma:generate
npm run db:migrate
```

Expected: schema valid, client generated, migration applied without errors.

- [ ] **Step 8: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/20261115120000_leave_approval_holidays
git commit -m "feat(api): add leave approval steps, reporting lines, and holidays schema"
```

---

## Task 2: Shared working-day module

**Files:**
- Create: `apps/api/src/lib/workingDays.ts`
- Test: `apps/api/src/lib/workingDays.test.ts`

- [ ] **Step 1: Write the failing test**

Create `apps/api/src/lib/workingDays.test.ts`:

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countWorkingDays,
  isWorkingDay,
  toHolidaySet,
  workingDates,
} from './workingDays';

test('counts weekdays in a full month', () => {
  assert.equal(countWorkingDays('2026-10-01', '2026-10-31'), 22);
});

test('returns zero for a weekend-only range', () => {
  assert.equal(countWorkingDays('2026-10-03', '2026-10-04'), 0);
});

test('excludes holidays inside the range', () => {
  const holidays = toHolidaySet(['2026-11-11']);
  assert.equal(countWorkingDays('2026-11-09', '2026-11-13', holidays), 4);
});

test('ignores holidays outside the range', () => {
  const holidays = toHolidaySet(['2026-12-25']);
  assert.equal(countWorkingDays('2026-11-09', '2026-11-13', holidays), 5);
});

test('treats a weekend holiday as a single exclusion', () => {
  const holidays = toHolidaySet(['2026-11-14']);
  assert.equal(countWorkingDays('2026-11-13', '2026-11-14', holidays), 1);
});

test('lists working dates in order', () => {
  const holidays = toHolidaySet(['2026-11-11']);
  assert.deepEqual(workingDates('2026-11-09', '2026-11-13', holidays), [
    '2026-11-09',
    '2026-11-10',
    '2026-11-12',
    '2026-11-13',
  ]);
});

test('isWorkingDay rejects weekends and holidays', () => {
  const holidays = toHolidaySet(['2026-11-11']);
  assert.equal(isWorkingDay('2026-11-11', holidays), false);
  assert.equal(isWorkingDay('2026-11-14', holidays), false);
  assert.equal(isWorkingDay('2026-11-13', holidays), true);
});
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
npm test --workspace=apps/api 2>&1 | grep -A 3 "workingDays"
```

Expected: FAIL because `./workingDays` does not exist.

- [ ] **Step 3: Implement the module**

Create `apps/api/src/lib/workingDays.ts`:

```ts
const DAY_MS = 86_400_000;

export function toUtcDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

export function toDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

export function isWeekday(date: Date): boolean {
  const day = date.getUTCDay();
  return day !== 0 && day !== 6;
}

export function toHolidaySet(dates: readonly string[]): ReadonlySet<string> {
  return new Set(dates);
}

export function isWorkingDay(
  date: string,
  holidays?: ReadonlySet<string>
): boolean {
  return isWeekday(toUtcDate(date)) && !(holidays?.has(date) ?? false);
}

export function workingDates(
  start: string,
  end: string,
  holidays?: ReadonlySet<string>
): string[] {
  const dates: string[] = [];
  const endDate = toUtcDate(end);
  for (
    let cursor = toUtcDate(start);
    cursor <= endDate;
    cursor = addDays(cursor, 1)
  ) {
    const key = toDateOnly(cursor);
    if (isWorkingDay(key, holidays)) dates.push(key);
  }
  return dates;
}

export function countWorkingDays(
  start: string,
  end: string,
  holidays?: ReadonlySet<string>
): number {
  return workingDates(start, end, holidays).length;
}
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
npm test --workspace=apps/api 2>&1 | grep -A 3 "workingDays"
```

Expected: PASS, 7 tests.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/lib/workingDays.ts apps/api/src/lib/workingDays.test.ts
git commit -m "feat(api): add shared working-day helpers"
```

---

## Task 3: Pure approval workflow module

**Files:**
- Create: `apps/api/src/features/leave/leave.workflow.ts`
- Test: `apps/api/src/features/leave/leave.workflow.test.ts`

- [ ] **Step 1: Write the failing test**

Create `apps/api/src/features/leave/leave.workflow.test.ts`:

```ts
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
    { tier: LeaveApprovalTier.MANAGER, sequence: 1, approverId: 'user-manager', status: LeaveApprovalStepStatus.PENDING },
    { tier: LeaveApprovalTier.HR, sequence: 2, approverId: null, status: LeaveApprovalStepStatus.PENDING },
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
      { tier: LeaveApprovalTier.HR, sequence: 1, approverId: null, status: LeaveApprovalStepStatus.PENDING },
    ]);
  }
});

test('selects the lowest-sequence pending step', () => {
  const steps = [
    step({ id: 'hr', sequence: 2, tier: LeaveApprovalTier.HR }),
    step({ id: 'manager', sequence: 1, tier: LeaveApprovalTier.MANAGER, approverId: 'user-manager' }),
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
  const steps = [step({ id: 'manager', sequence: 1, tier: LeaveApprovalTier.MANAGER, approverId: 'user-manager' })];
  assert.equal(
    canDecide({ steps, actorUserId: 'user-manager', actorRole: 'MANAGER', requesterUserId: 'user-employee' }),
    true
  );
  assert.equal(
    canDecide({ steps, actorUserId: 'user-other', actorRole: 'MANAGER', requesterUserId: 'user-employee' }),
    false
  );
});

test('never allows self-approval, even for HR', () => {
  const steps = [step({ id: 'hr', sequence: 1, tier: LeaveApprovalTier.HR })];
  assert.equal(
    canDecide({ steps, actorUserId: 'user-hr', actorRole: 'HR_MANAGER', requesterUserId: 'user-hr' }),
    false
  );
});

test('manager approval advances to HR', () => {
  const steps = [
    step({ id: 'manager', sequence: 1, tier: LeaveApprovalTier.MANAGER, approverId: 'user-manager' }),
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
    step({ id: 'manager', sequence: 1, tier: LeaveApprovalTier.MANAGER, approverId: 'user-manager' }),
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
    step({ id: 'manager', sequence: 1, tier: LeaveApprovalTier.MANAGER, approverId: 'user-manager' }),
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
    step({ id: 'manager', sequence: 1, tier: LeaveApprovalTier.MANAGER, approverId: 'user-manager', status: LeaveApprovalStepStatus.APPROVED }),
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
    planDecision({ steps, actorUserId: 'user-employee', actorRole: 'EMPLOYEE', action: 'approve' }),
    { allowed: false }
  );
});
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
npm test --workspace=apps/api 2>&1 | grep -A 3 "leave.workflow"
```

Expected: FAIL because `./leave.workflow` does not exist.

- [ ] **Step 3: Implement the module**

Create `apps/api/src/features/leave/leave.workflow.ts`:

```ts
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
  return (
    input.actorRole === 'MANAGER' && step.approverId === input.actorUserId
  );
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
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
npm test --workspace=apps/api 2>&1 | grep -A 3 "leave.workflow"
```

Expected: PASS, 10 tests.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/features/leave/leave.workflow.ts apps/api/src/features/leave/leave.workflow.test.ts
git commit -m "feat(api): add pure leave approval workflow module"
```

---

## Task 4: Leave and holiday validation schemas

**Files:**
- Modify: `apps/api/src/features/leave/leave.schema.ts`
- Modify: `apps/api/src/features/leave/leave.schema.test.ts`

- [ ] **Step 1: Update the failing tests**

Replace `apps/api/src/features/leave/leave.schema.test.ts` with:

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  holidayCreateSchema,
  holidayListQuerySchema,
  holidayUpdateSchema,
  leaveCreateSchema,
  leaveDecisionSchema,
  leaveListQuerySchema,
} from './leave.schema';

test('leaveCreateSchema accepts valid request', () => {
  const result = leaveCreateSchema.safeParse({
    leaveType: 'ANNUAL',
    startDate: '2026-11-10',
    endDate: '2026-11-12',
    reason: 'Family trip',
  });
  assert.equal(result.success, true);
});

test('leaveCreateSchema rejects end before start', () => {
  const result = leaveCreateSchema.safeParse({
    leaveType: 'SICK',
    startDate: '2026-11-12',
    endDate: '2026-11-10',
    reason: 'Sick',
  });
  assert.equal(result.success, false);
});

test('leaveCreateSchema rejects impossible calendar dates', () => {
  const result = leaveCreateSchema.safeParse({
    leaveType: 'ANNUAL',
    startDate: '2026-02-30',
    endDate: '2026-03-02',
    reason: 'Family trip',
  });
  assert.equal(result.success, false);
});

test('leaveDecisionSchema accepts approve and reject with optional comment', () => {
  assert.equal(leaveDecisionSchema.safeParse({ action: 'approve' }).success, true);
  assert.equal(
    leaveDecisionSchema.safeParse({ action: 'reject', comment: 'Coverage gap' }).success,
    true
  );
  assert.equal(leaveDecisionSchema.safeParse({ action: 'cancel' }).success, false);
  assert.equal(
    leaveDecisionSchema.safeParse({ action: 'approve', comment: 'x'.repeat(1001) }).success,
    false
  );
});

test('leaveListQuerySchema accepts leaveType and awaiting filters', () => {
  const result = leaveListQuerySchema.parse({
    leaveType: 'SICK',
    awaiting: 'me',
  });
  assert.equal(result.leaveType, 'SICK');
  assert.equal(result.awaiting, 'me');
  assert.equal(
    leaveListQuerySchema.safeParse({ awaiting: 'someone' }).success,
    false
  );
});

test('holidayCreateSchema validates date and name', () => {
  assert.equal(
    holidayCreateSchema.safeParse({ date: '2026-12-25', name: 'Christmas' }).success,
    true
  );
  assert.equal(
    holidayCreateSchema.safeParse({ date: '2026-02-30', name: 'Impossible' }).success,
    false
  );
  assert.equal(
    holidayCreateSchema.safeParse({ date: '2026-12-25', name: '   ' }).success,
    false
  );
  assert.equal(
    holidayCreateSchema.safeParse({ date: '2026-12-25', name: 'x'.repeat(121) }).success,
    false
  );
});

test('holidayUpdateSchema requires at least one field', () => {
  assert.equal(holidayUpdateSchema.safeParse({}).success, false);
  assert.equal(holidayUpdateSchema.safeParse({ name: 'Diwali' }).success, true);
});

test('holidayListQuerySchema coerces year', () => {
  assert.equal(holidayListQuerySchema.parse({ year: '2026' }).year, 2026);
  assert.equal(holidayListQuerySchema.safeParse({ year: '1200' }).success, false);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

```bash
npm test --workspace=apps/api 2>&1 | grep -A 3 "leave.schema"
```

Expected: FAIL because `leaveDecisionSchema`, `holidayCreateSchema`, `holidayUpdateSchema`, and `holidayListQuerySchema` are not exported.

- [ ] **Step 3: Implement the schemas**

Replace the contents of `apps/api/src/features/leave/leave.schema.ts` with:

```ts
import { LeaveStatus, LeaveType } from '@prisma/client';
import { z } from 'zod';
import { isDateOnly } from '../../lib/dateOnly';

const dateString = z.string().refine(isDateOnly, 'Expected a real YYYY-MM-DD date');
const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const leaveListQuerySchema = paginationSchema.extend({
  status: z.nativeEnum(LeaveStatus).optional(),
  leaveType: z.nativeEnum(LeaveType).optional(),
  employeeId: z.string().uuid().optional(),
  awaiting: z.literal('me').optional(),
});

export const leaveCreateSchema = z
  .object({
    leaveType: z.nativeEnum(LeaveType),
    startDate: dateString,
    endDate: dateString,
    reason: z.string().trim().min(3).max(1000),
  })
  .superRefine((value, ctx) => {
    if (value.endDate < value.startDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endDate'],
        message: 'End date must be on or after start date',
      });
    }
  });

export const leaveDecisionSchema = z
  .object({
    action: z.enum(['approve', 'reject']),
    comment: z.string().trim().max(1000).optional(),
  })
  .strict();

export const holidayCreateSchema = z
  .object({
    date: dateString,
    name: z.string().trim().min(1).max(120),
  })
  .strict();

export const holidayUpdateSchema = z
  .object({
    date: dateString.optional(),
    name: z.string().trim().min(1).max(120).optional(),
  })
  .strict()
  .refine(
    (value) => value.date !== undefined || value.name !== undefined,
    'At least one field is required'
  );

export const holidayListQuerySchema = z.object({
  year: z.coerce.number().int().min(1900).max(2200).optional(),
});

export type LeaveListQuery = z.infer<typeof leaveListQuerySchema>;
export type LeaveCreateInput = z.infer<typeof leaveCreateSchema>;
export type LeaveDecisionInput = z.infer<typeof leaveDecisionSchema>;
export type HolidayCreateInput = z.infer<typeof holidayCreateSchema>;
export type HolidayUpdateInput = z.infer<typeof holidayUpdateSchema>;
export type HolidayListQuery = z.infer<typeof holidayListQuerySchema>;
```

- [ ] **Step 4: Run the tests to verify they pass**

```bash
npm test --workspace=apps/api 2>&1 | grep -A 3 "leave.schema"
```

Expected: PASS, 7 tests.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/features/leave/leave.schema.ts apps/api/src/features/leave/leave.schema.test.ts
git commit -m "feat(api): add leave decision and holiday validation schemas"
```

---

## Task 5: Leave DTO with stage, approvals, and canDecide

**Files:**
- Modify: `apps/api/src/features/leave/leave.dto.ts`

- [ ] **Step 1: Replace the DTO module**

Replace the contents of `apps/api/src/features/leave/leave.dto.ts` with:

```ts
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
```

`totalDays` is retained temporarily so `leave.service.ts` keeps compiling until Task 8 replaces its call site.

- [ ] **Step 2: Typecheck**

```bash
npm run typecheck --workspace=apps/api
```

Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add apps/api/src/features/leave/leave.dto.ts
git commit -m "feat(api): extend leave DTO with approval timeline"
```

---

## Task 6: Employee reporting line

**Files:**
- Modify: `apps/api/src/routes/employees.schema.ts`
- Modify: `apps/api/src/routes/employees.dto.ts`
- Modify: `apps/api/src/routes/employees.service.ts`
- Modify: `apps/api/src/routes/employees.schema.test.ts`

- [ ] **Step 1: Add failing schema tests**

Append to `apps/api/src/routes/employees.schema.test.ts`:

```ts
test('employee schemas accept an optional managerId', () => {
  const parsed = employeeCreateSchema.parse({
    firstName: 'Ada',
    lastName: 'Lovelace',
    email: 'ada@example.com',
    jobTitle: 'Engineer',
    employmentType: 'FULL_TIME',
    joinedAt: '2024-01-15',
    baseSalary: '5000.00',
    managerId: '3f0b1a2c-4d5e-4f60-8a9b-0c1d2e3f4a5b',
  });
  assert.equal(parsed.managerId, '3f0b1a2c-4d5e-4f60-8a9b-0c1d2e3f4a5b');
  assert.equal(
    employeeUpdateSchema.safeParse({ managerId: null }).success,
    true
  );
  assert.equal(
    employeeUpdateSchema.safeParse({ managerId: 'not-a-uuid' }).success,
    false
  );
});
```

Ensure the file imports `employeeCreateSchema` and `employeeUpdateSchema`; add them to the existing import if missing.

- [ ] **Step 2: Run the test to verify it fails**

```bash
npm test --workspace=apps/api 2>&1 | grep -A 3 "optional managerId"
```

Expected: FAIL because `managerId` is stripped by `.strict()`.

- [ ] **Step 3: Add the field**

In `apps/api/src/routes/employees.schema.ts`, add to `employeeFields`:

```ts
  managerId: z.string().uuid().nullable().optional(),
```

- [ ] **Step 4: Update the DTO**

In `apps/api/src/routes/employees.dto.ts`, change the payload type and include:

```ts
export type EmployeeWithRelations = Prisma.EmployeeGetPayload<{
  include: {
    department: true;
    manager: { select: { firstName: true; lastName: true; employeeNumber: true } };
  };
}>;
```

Add to `EmployeeDto`:

```ts
  managerId: string | null;
  managerName: string | null;
```

Rename `toEmployeeDto(employee: EmployeeWithDepartment)` to `toEmployeeDto(employee: EmployeeWithRelations)` and add to the returned object:

```ts
    managerId: employee.managerId,
    managerName: employee.manager
      ? `${employee.manager.firstName} ${employee.manager.lastName}`
      : null,
```

- [ ] **Step 5: Update the service**

In `apps/api/src/routes/employees.service.ts`:

1. Replace the import of `EmployeeWithDepartment` with `EmployeeWithRelations`.
2. Replace `const DEPARTMENT_INCLUDE = { department: true } as const;` with:

```ts
const EMPLOYEE_INCLUDE = {
  department: true,
  manager: { select: { firstName: true, lastName: true, employeeNumber: true } },
} as const;
```

3. Replace every `DEPARTMENT_INCLUDE` with `EMPLOYEE_INCLUDE`.
4. Replace every `EmployeeWithDepartment` type annotation with `EmployeeWithRelations`.
5. Add this helper after `assertDepartment`:

```ts
async function assertManager(
  tx: Tx,
  organizationId: string,
  employeeId: string | null,
  managerId: string | null | undefined
): Promise<void> {
  if (managerId === undefined || managerId === null) {
    return;
  }

  if (employeeId && managerId === employeeId) {
    throw new HttpError(400, 'INVALID_MANAGER', 'An employee cannot manage themselves');
  }

  const manager = await tx.employee.findFirst({
    where: { id: managerId, organizationId },
    select: { id: true, managerId: true },
  });

  if (!manager) {
    throw new HttpError(400, 'INVALID_MANAGER', 'Manager does not exist in this organization');
  }

  if (employeeId && manager.managerId === employeeId) {
    throw new HttpError(400, 'INVALID_MANAGER', 'Reporting lines cannot form a cycle');
  }
}
```

6. In `createEmployee`, call `await assertManager(tx, organizationId, null, input.managerId);` next to `assertDepartment`, and add `managerId: input.managerId ?? null,` to the create data.

7. In `updateEmployee`, after the department check add:

```ts
  if (input.managerId !== undefined) {
    await assertManager(tx, organizationId, employeeId, input.managerId);
  }
```

and inside the changed-field block add:

```ts
  if (input.managerId !== undefined && input.managerId !== existing.managerId) {
    data.manager = input.managerId
      ? { connect: { id: input.managerId } }
      : { disconnect: true };
    changedFields.push('managerId');
  }
```

- [ ] **Step 6: Run tests and typecheck**

```bash
npm test --workspace=apps/api 2>&1 | grep -E "^ℹ (tests|pass|fail)"
npm run typecheck --workspace=apps/api
```

Expected: all unit tests pass and typecheck is clean.

- [ ] **Step 7: Commit**

```bash
git add apps/api/src/routes/employees.schema.ts apps/api/src/routes/employees.dto.ts apps/api/src/routes/employees.service.ts apps/api/src/routes/employees.schema.test.ts
git commit -m "feat(api): add employee reporting lines"
```

---

## Task 7: Holiday service, routes, and integration harness

**Files:**
- Create: `apps/api/src/features/leave/holiday.service.ts`
- Create: `apps/api/src/features/leave/holiday.routes.ts`
- Create: `apps/api/src/features/leave/leaveApproval.integration.test.ts`
- Modify: `apps/api/src/routes/index.ts`

- [ ] **Step 1: Write the failing integration test**

Create `apps/api/src/features/leave/leaveApproval.integration.test.ts`. This file is extended in Task 9, so write the full harness now:

```ts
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
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
RUN_DB_INTEGRATION=1 DIRECT_URL="$(grep '^DIRECT_URL=' .env | cut -d= -f2- | tr -d '\"')" npm run test:integration --workspace=apps/api 2>&1 | grep -A 5 "Holiday calendar"
```

Expected: FAIL because `./holiday.routes` does not exist.

- [ ] **Step 3: Implement the holiday service**

Create `apps/api/src/features/leave/holiday.service.ts`:

```ts
import { Holiday, Prisma } from '@prisma/client';
import { HttpError } from '../../lib/httpError';
import { todayInTimeZone } from '../../lib/timezone';
import type { HolidayCreateInput, HolidayUpdateInput } from './leave.schema';

type Tx = Prisma.TransactionClient;

export interface HolidayDto {
  id: string;
  date: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

function toDto(row: Holiday): HolidayDto {
  return {
    id: row.id,
    date: row.date.toISOString().slice(0, 10),
    name: row.name,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function dateValue(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

export async function listHolidays(
  tx: Tx,
  organizationId: string,
  year: number | undefined,
  timezone: string
) {
  const selected = year ?? Number(todayInTimeZone(timezone).slice(0, 4));
  const holidays = await tx.holiday.findMany({
    where: {
      organizationId,
      date: {
        gte: dateValue(`${selected}-01-01`),
        lte: dateValue(`${selected}-12-31`),
      },
    },
    orderBy: { date: 'asc' },
  });
  return { year: selected, holidays: holidays.map(toDto) };
}

async function assertDateAvailable(
  tx: Tx,
  organizationId: string,
  date: string,
  excludeId?: string
): Promise<void> {
  const duplicate = await tx.holiday.findFirst({
    where: {
      organizationId,
      date: dateValue(date),
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: { id: true },
  });
  if (duplicate) {
    throw new HttpError(409, 'HOLIDAY_EXISTS', 'A holiday already exists on that date');
  }
}

export async function createHoliday(
  tx: Tx,
  organizationId: string,
  actorId: string,
  input: HolidayCreateInput
): Promise<HolidayDto> {
  await assertDateAvailable(tx, organizationId, input.date);

  const holiday = await tx.holiday.create({
    data: {
      organizationId,
      date: dateValue(input.date),
      name: input.name,
    },
  });

  await tx.auditLog.create({
    data: {
      organizationId,
      actorId,
      action: 'holiday.created',
      entityType: 'Holiday',
      entityId: holiday.id,
      metadata: { date: input.date, name: input.name },
    },
  });

  return toDto(holiday);
}

export async function updateHoliday(
  tx: Tx,
  organizationId: string,
  actorId: string,
  holidayId: string,
  input: HolidayUpdateInput
): Promise<HolidayDto> {
  const existing = await tx.holiday.findFirst({
    where: { id: holidayId, organizationId },
  });
  if (!existing) {
    throw new HttpError(404, 'HOLIDAY_NOT_FOUND', 'Holiday not found');
  }

  if (input.date !== undefined) {
    await assertDateAvailable(tx, organizationId, input.date, holidayId);
  }

  const holiday = await tx.holiday.update({
    where: { id: holidayId },
    data: {
      ...(input.date !== undefined ? { date: dateValue(input.date) } : {}),
      ...(input.name !== undefined ? { name: input.name } : {}),
    },
  });

  await tx.auditLog.create({
    data: {
      organizationId,
      actorId,
      action: 'holiday.updated',
      entityType: 'Holiday',
      entityId: holiday.id,
      metadata: { changedFields: Object.keys(input) },
    },
  });

  return toDto(holiday);
}

export async function deleteHoliday(
  tx: Tx,
  organizationId: string,
  actorId: string,
  holidayId: string
): Promise<void> {
  const existing = await tx.holiday.findFirst({
    where: { id: holidayId, organizationId },
  });
  if (!existing) {
    throw new HttpError(404, 'HOLIDAY_NOT_FOUND', 'Holiday not found');
  }

  await tx.holiday.delete({ where: { id: holidayId } });

  await tx.auditLog.create({
    data: {
      organizationId,
      actorId,
      action: 'holiday.deleted',
      entityType: 'Holiday',
      entityId: holidayId,
      metadata: { date: existing.date.toISOString().slice(0, 10), name: existing.name },
    },
  });
}
```

- [ ] **Step 4: Implement the holiday routes**

Create `apps/api/src/features/leave/holiday.routes.ts`:

```ts
import { RequestHandler, Router } from 'express';
import { UserRole } from '@prisma/client';
import { ZodTypeAny, z } from 'zod';
import { requireAuth, requireRole, tenantRouteHandler } from '../../middleware/auth';
import { HttpError } from '../../lib/httpError';
import { AuthenticatedRequest } from '../../types/auth';
import {
  holidayCreateSchema,
  holidayListQuerySchema,
  holidayUpdateSchema,
} from './leave.schema';
import {
  createHoliday,
  deleteHoliday,
  listHolidays,
  updateHoliday,
} from './holiday.service';

const HR_ROLES = [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.HR_MANAGER] as const;
const ALL_ROLES = [
  UserRole.SUPER_ADMIN,
  UserRole.ADMIN,
  UserRole.HR_MANAGER,
  UserRole.MANAGER,
  UserRole.EMPLOYEE,
] as const;

function parse<T extends ZodTypeAny>(schema: T, value: unknown): ReturnType<T['parse']> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new HttpError(
      400,
      'VALIDATION_ERROR',
      'Invalid request',
      result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }))
    );
  }
  return result.data;
}

function actor(req: AuthenticatedRequest) {
  if (!req.auth) {
    throw new HttpError(401, 'NOT_AUTHENTICATED', 'Authentication required');
  }
  return {
    organizationId: req.auth.organization.id,
    timezone: req.auth.organization.timezone,
    userId: req.auth.user.id,
  };
}

export function createHolidayRouter(authMiddleware: RequestHandler = requireAuth): Router {
  const router = Router();
  router.use(authMiddleware);

  router.get(
    '/',
    requireRole(...ALL_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, timezone } = actor(req);
      const query = parse(holidayListQuerySchema, req.query);
      const result = await listHolidays(tx, organizationId, query.year, timezone);
      return { body: { success: true, data: result } };
    })
  );

  router.post(
    '/',
    requireRole(...HR_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId } = actor(req);
      const input = parse(holidayCreateSchema, req.body);
      const holiday = await createHoliday(tx, organizationId, userId, input);
      return { status: 201, body: { success: true, data: { holiday } } };
    })
  );

  router.patch(
    '/:id',
    requireRole(...HR_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId } = actor(req);
      const id = parse(z.string().uuid(), req.params.id);
      const input = parse(holidayUpdateSchema, req.body);
      const holiday = await updateHoliday(tx, organizationId, userId, id, input);
      return { body: { success: true, data: { holiday } } };
    })
  );

  router.delete(
    '/:id',
    requireRole(...HR_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId } = actor(req);
      const id = parse(z.string().uuid(), req.params.id);
      await deleteHoliday(tx, organizationId, userId, id);
      return { body: { success: true, data: { deleted: true } } };
    })
  );

  return router;
}

export const holidayRouter = createHolidayRouter();
```

- [ ] **Step 5: Mount the router**

In `apps/api/src/routes/index.ts`, import and mount:

```ts
import { holidayRouter } from '../features/leave/holiday.routes';
```

```ts
apiRouter.use('/holidays', holidayRouter);
```

- [ ] **Step 6: Run the integration tests to verify they pass**

```bash
RUN_DB_INTEGRATION=1 DIRECT_URL="$(grep '^DIRECT_URL=' .env | cut -d= -f2- | tr -d '\"')" npm run test:integration --workspace=apps/api 2>&1 | grep -A 5 "Holiday calendar"
```

Expected: PASS, 4 tests.

- [ ] **Step 7: Commit**

```bash
git add apps/api/src/features/leave/holiday.service.ts apps/api/src/features/leave/holiday.routes.ts apps/api/src/features/leave/leaveApproval.integration.test.ts apps/api/src/routes/index.ts
git commit -m "feat(api): add holiday calendar service and routes"
```

---

## Task 8: Leave workflow service and routes

**Files:**
- Modify: `apps/api/src/features/leave/leave.service.ts`
- Modify: `apps/api/src/features/leave/leave.routes.ts`
- Modify: `apps/api/src/features/leave/leave.dto.ts`
- Modify: `apps/api/src/lib/metrics.ts`
- Modify: `apps/api/src/features/leave/leaveApproval.integration.test.ts`
- Modify: `apps/api/src/features/attendance/attendanceLeave.integration.test.ts`

- [ ] **Step 1: Add the failing integration tests**

In `apps/api/src/features/leave/leaveApproval.integration.test.ts`, create an HR-linked employee in the `before` block after `employeeManagerA`:

```ts
  await createEmployee(orgA, 'LA-HR-A', 'Hiring', userHrA);
```

Then append at the end of the file:

```ts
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

    const other = await submitLeave(userEmployeeA1, '2026-12-10', '2026-12-11');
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
```

- [ ] **Step 2: Run the tests to verify they fail**

```bash
RUN_DB_INTEGRATION=1 DIRECT_URL="$(grep '^DIRECT_URL=' .env | cut -d= -f2- | tr -d '\"')" npm run test:integration --workspace=apps/api 2>&1 | grep -A 5 "Leave approval workflow"
```

Expected: FAIL because `/decision`, `/cancel`, and the new list filters are not implemented.

- [ ] **Step 3: Replace the leave service**

Replace `apps/api/src/features/leave/leave.service.ts` with:

```ts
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

const INCLUDE = {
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

function awaitingFilter(viewer: LeaveViewer): Prisma.LeaveRequestWhereInput {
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
      include: INCLUDE,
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
      approvalSteps: { create: chain },
    },
    include: INCLUDE,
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
    include: INCLUDE,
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

  if (
    !isHrRole(viewer.role) &&
    existing.employee.userId !== viewer.userId
  ) {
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
    include: INCLUDE,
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
```

- [ ] **Step 4: Remove the temporary `totalDays` helper**

In `apps/api/src/features/leave/leave.dto.ts`, delete the `export function totalDays(...)` block at the end of the file.

- [ ] **Step 5: Replace the leave routes**

Replace `apps/api/src/features/leave/leave.routes.ts` with:

```ts
import { RequestHandler, Router } from 'express';
import { UserRole } from '@prisma/client';
import { ZodTypeAny, z } from 'zod';
import { requireAuth, requireRole, tenantRouteHandler } from '../../middleware/auth';
import { HttpError } from '../../lib/httpError';
import {
  leaveCancellationsTotal,
  leaveRequestsCreatedTotal,
  leaveReviewsTotal,
  onRequestSuccess,
} from '../../lib/metrics';
import { AuthenticatedRequest } from '../../types/auth';
import {
  leaveCreateSchema,
  leaveDecisionSchema,
  leaveListQuerySchema,
} from './leave.schema';
import {
  cancelLeaveRequest,
  createLeaveRequest,
  decideLeaveRequest,
  listLeaveRequests,
} from './leave.service';

const ALL_ROLES = [
  UserRole.SUPER_ADMIN,
  UserRole.ADMIN,
  UserRole.HR_MANAGER,
  UserRole.MANAGER,
  UserRole.EMPLOYEE,
] as const;

function parse<T extends ZodTypeAny>(schema: T, value: unknown): ReturnType<T['parse']> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new HttpError(
      400,
      'VALIDATION_ERROR',
      'Invalid request',
      result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }))
    );
  }
  return result.data;
}

function actor(req: AuthenticatedRequest) {
  if (!req.auth) {
    throw new HttpError(401, 'NOT_AUTHENTICATED', 'Authentication required');
  }
  return {
    organizationId: req.auth.organization.id,
    userId: req.auth.user.id,
    role: req.auth.user.role,
  };
}

export function createLeaveRouter(authMiddleware: RequestHandler = requireAuth): Router {
  const router = Router();
  router.use(authMiddleware);

  router.get(
    '/',
    requireRole(...ALL_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId, role } = actor(req);
      const query = parse(leaveListQuerySchema, req.query);
      const result = await listLeaveRequests(tx, organizationId, query, {
        userId,
        role,
      });
      return { body: { success: true, data: result } };
    })
  );

  router.post(
    '/',
    requireRole(...ALL_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId, role } = actor(req);
      const input = parse(leaveCreateSchema, req.body);
      const request = await createLeaveRequest(
        tx,
        organizationId,
        { userId, role },
        input
      );
      onRequestSuccess(req, () =>
        leaveRequestsCreatedTotal.inc({ leave_type: input.leaveType })
      );
      return { status: 201, body: { success: true, data: { request } } };
    })
  );

  router.patch(
    '/:id/decision',
    requireRole(...ALL_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId, role } = actor(req);
      const idResult = z.string().uuid().safeParse(req.params.id);
      if (!idResult.success) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid leave request id');
      }
      const input = parse(leaveDecisionSchema, req.body);
      const request = await decideLeaveRequest(
        tx,
        organizationId,
        { userId, role },
        idResult.data,
        input
      );
      onRequestSuccess(req, () =>
        leaveReviewsTotal.inc({ decision: input.action })
      );
      return { body: { success: true, data: { request } } };
    })
  );

  router.post(
    '/:id/cancel',
    requireRole(...ALL_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId, role } = actor(req);
      const idResult = z.string().uuid().safeParse(req.params.id);
      if (!idResult.success) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid leave request id');
      }
      const request = await cancelLeaveRequest(
        tx,
        organizationId,
        { userId, role },
        idResult.data
      );
      onRequestSuccess(req, () => leaveCancellationsTotal.inc());
      return { body: { success: true, data: { request } } };
    })
  );

  return router;
}

export const leaveRouter = createLeaveRouter();
```

`HR_ROLES` is intentionally absent from this file; every route is open to all roles and the service enforces decision rights.

- [ ] **Step 6: Add the cancellation metric**

In `apps/api/src/lib/metrics.ts`, add after `leaveReviewsTotal`:

```ts
export const leaveCancellationsTotal = new Counter({
  name: 'paypilot_leave_cancellations_total',
  help: 'Committed leave cancellations.',
  registers: [register],
});
```

In `initializeBusinessMetricSeries`, add:

```ts
  leaveCancellationsTotal.inc(0);
```

In `apps/api/src/lib/metrics.test.ts`, add `'paypilot_leave_cancellations_total'` to the registered-metric name list.

- [ ] **Step 7: Update the existing leave assertions**

In `apps/api/src/features/attendance/attendanceLeave.integration.test.ts`:

1. The adjacent request `2026-11-13` to `2026-11-14` now contains one working day. Change:

```ts
    assert.equal(adjacent.body.data.request.totalDays, '2.0');
```

to:

```ts
    assert.equal(adjacent.body.data.request.totalDays, '1.0');
```

2. Replace every `PATCH .../review` path with `.../decision` (six occurrences). Use:

```bash
grep -n "/review" apps/api/src/features/attendance/attendanceLeave.integration.test.ts
```

3. In the test `restricts leave review to HR and guards double review`, the two
   random-UUID calls now reach the service, which returns `404` for an unknown
   request before any role check. Rename the test and change both assertions:

```ts
  it('guards unknown requests and double review', async () => {
    const employeeReview = await api('/api/leave-requests/00000000-0000-4000-8000-000000000000/decision', {
      method: 'PATCH',
      user: userEmployeeA1,
      body: { action: 'approve' },
    });
    assert.equal(employeeReview.status, 404);
    assert.equal(employeeReview.body.error.code, 'LEAVE_NOT_FOUND');

    const managerReview = await api('/api/leave-requests/00000000-0000-4000-8000-000000000000/decision', {
      method: 'PATCH',
      user: userManagerA,
      body: { action: 'approve' },
    });
    assert.equal(managerReview.status, 404);
    assert.equal(managerReview.body.error.code, 'LEAVE_NOT_FOUND');
```

Leave the rest of that test body unchanged apart from the `/decision` paths.

- [ ] **Step 8: Run unit, typecheck, and integration tests**

```bash
npm run typecheck --workspace=apps/api
npm test --workspace=apps/api 2>&1 | grep -E "^ℹ (tests|pass|fail)"
RUN_DB_INTEGRATION=1 DIRECT_URL="$(grep '^DIRECT_URL=' .env | cut -d= -f2- | tr -d '\"')" npm run test:integration --workspace=apps/api 2>&1 | grep -E "^ℹ (tests|pass|fail)"
```

Expected: typecheck clean, unit tests pass, integration tests pass (including the new workflow tests).

- [ ] **Step 9: Commit**

```bash
git add apps/api/src/features/leave apps/api/src/lib/metrics.ts apps/api/src/lib/metrics.test.ts apps/api/src/features/attendance/attendanceLeave.integration.test.ts
git commit -m "feat(api): implement tiered leave approval and cancellation"
```

---

## Task 9: Holiday-aware payroll proration

**Files:**
- Modify: `apps/api/src/features/payroll/payroll.calc.ts`
- Modify: `apps/api/src/features/payroll/payroll.calc.test.ts`
- Modify: `apps/api/src/features/payroll/payroll.service.ts`

- [ ] **Step 1: Add the failing tests**

In `apps/api/src/features/payroll/payroll.calc.test.ts`, inside `describe('workingDaysIn', ...)` add:

```ts
  it('excludes holidays when supplied', () => {
    assert.equal(workingDaysIn('2026-10-01', '2026-10-31', ['2026-10-02']), 21);
  });
```

Inside `describe('calculatePayroll', ...)` add:

```ts
  it('keeps full-month gross unchanged when a holiday is present', () => {
    const result = calculatePayroll({
      ...input([employee()]),
      holidays: ['2026-10-02'],
    });
    assert.equal(result.payslips[0].workingDays, 21);
    assert.equal(result.payslips[0].grossCents, 5_000_000);
  });

  it('does not dock unpaid leave on a holiday', () => {
    const result = calculatePayroll({
      ...input([
        employee({
          approvedLeave: [
            {
              leaveType: LeaveType.UNPAID,
              startDate: '2026-10-01',
              endDate: '2026-10-02',
            },
          ],
        }),
      ]),
      holidays: ['2026-10-02'],
    });
    assert.equal(result.payslips[0].unpaidDays, 1);
  });
```

- [ ] **Step 2: Run the tests to verify they fail**

```bash
npm test --workspace=apps/api 2>&1 | grep -A 3 "holidays when supplied"
```

Expected: FAIL because `workingDaysIn` ignores the third argument and `CalcInput` has no `holidays`.

- [ ] **Step 3: Update the calculator**

In `apps/api/src/features/payroll/payroll.calc.ts`:

1. Add this import after the statutory import:

```ts
import {
  countWorkingDays,
  isWeekday,
  isWorkingDay,
  toDateOnly,
  toHolidaySet,
  toUtcDate,
  addDays,
} from '../../lib/workingDays';
```

2. Delete the local `DAY_MS` constant and the local definitions of `toUtcDate`, `toDateOnly`, `addDays`, `isWeekday`, and the old `workingDaysIn`.

3. Add these re-exports where the old helpers were:

```ts
export { isWeekday };

export function workingDaysIn(
  start: string,
  end: string,
  holidays: readonly string[] = []
): number {
  return countWorkingDays(start, end, toHolidaySet(holidays));
}
```

4. Add `holidays` to `CalcInput`:

```ts
  /** Organization holiday dates (YYYY-MM-DD) inside the pay period. */
  holidays?: string[];
```

5. Change `unpaidFractions` to accept holidays and skip them:

```ts
function unpaidFractions(
  employee: CalcEmployee,
  start: string,
  end: string,
  holidays: ReadonlySet<string>
): Map<string, number> {
```

Inside the approved-leave loop, replace the weekday check with:

```ts
      if (isWorkingDay(toDateOnly(cursor), holidays)) setMax(toDateOnly(cursor), 1);
```

Inside the attendance loop, replace the weekday check with:

```ts
    if (!isWorkingDay(record.workDate, holidays)) continue;
```

6. In `calculatePayroll`, add at the top:

```ts
  const holidays = toHolidaySet(input.holidays ?? []);
  const fullWorkingDays = workingDaysIn(
    input.periodStart,
    input.periodEnd,
    input.holidays ?? []
  );
```

and change the error message to:

```ts
      'The pay period contains no working days'
```

7. Change the eligible-days and fractions calls:

```ts
    const eligibleWorkingDays = workingDaysIn(
      eligibleStart,
      input.periodEnd,
      input.holidays ?? []
    );
    if (eligibleWorkingDays === 0) continue;

    const fractions = unpaidFractions(
      employee,
      eligibleStart,
      input.periodEnd,
      holidays
    );
```

8. Change the absent-day filter to:

```ts
        isWorkingDay(record.workDate, holidays)
```

- [ ] **Step 4: Load holidays in the payroll service**

In `apps/api/src/features/payroll/payroll.service.ts`, change:

```ts
  const [attendance, leave] = await Promise.all([
```

to:

```ts
  const [attendance, leave, holidays] = await Promise.all([
```

and add this query after the `leave` query:

```ts
    tx.holiday.findMany({
      where: {
        organizationId,
        date: { gte: run.periodStart, lte: run.periodEnd },
      },
      select: { date: true },
    }),
```

Then add to the `calculatePayroll({ ... })` input, after `statutory,`:

```ts
      holidays: holidays.map((holiday) => dateOnly(holiday.date)),
```

- [ ] **Step 5: Run tests and typecheck**

```bash
npm run typecheck --workspace=apps/api
npm test --workspace=apps/api 2>&1 | grep -E "^ℹ (tests|pass|fail)"
```

Expected: typecheck clean and all unit tests pass.

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/features/payroll/payroll.calc.ts apps/api/src/features/payroll/payroll.calc.test.ts apps/api/src/features/payroll/payroll.service.ts
git commit -m "feat(api): make payroll proration holiday-aware"
```

---

## Task 10: RLS coverage for the new tables

**Files:**
- Modify: `apps/api/src/middleware/rls.test.ts`

- [ ] **Step 1: Add the failing tests**

In `apps/api/src/middleware/rls.test.ts`, add cleanup in the `before` hook next to the existing `officeLocation.deleteMany`:

```ts
  await adminPrisma.leaveApprovalStep.deleteMany({
    where: { organizationId: { in: [orgA, orgB] } },
  });
  await adminPrisma.holiday.deleteMany({
    where: { organizationId: { in: [orgA, orgB] } },
  });
```

Append at the end of the file:

```ts
describeDb('New leave tables isolate tenants', () => {
  it('scopes holidays to the current organization', async () => {
    const holidayB = await adminPrisma.holiday.create({
      data: {
        organizationId: orgB,
        date: new Date('2026-12-25T00:00:00.000Z'),
        name: 'Org B Holiday',
      },
    });

    const visible = await withOrganizationContext(orgA, (tx) =>
      tx.holiday.findMany({ where: { organizationId: orgB } })
    );
    assert.equal(visible.length, 0);

    await assert.rejects(() =>
      withOrganizationContext(orgA, (tx) =>
        tx.holiday.create({
          data: {
            organizationId: orgB,
            date: new Date('2026-12-26T00:00:00.000Z'),
            name: 'Cross Tenant Holiday',
          },
        })
      )
    );

    await assert.rejects(() =>
      withOrganizationContext(orgA, (tx) =>
        tx.holiday.delete({ where: { id: holidayB.id } })
      )
    );
  });

  it('scopes approval steps to the current organization', async () => {
    const employeeB = await adminPrisma.employee.create({
      data: {
        organizationId: orgB,
        employeeNumber: 'RLS-LA-B',
        firstName: 'RLS',
        lastName: 'Leave',
        email: 'rls-la-b@example.com',
        jobTitle: 'Tester',
        joinedAt: new Date('2020-01-01T00:00:00.000Z'),
        baseSalary: '1000.00',
      },
    });
    const requestB = await adminPrisma.leaveRequest.create({
      data: {
        organizationId: orgB,
        employeeId: employeeB.id,
        leaveType: 'ANNUAL',
        startDate: new Date('2026-12-01T00:00:00.000Z'),
        endDate: new Date('2026-12-02T00:00:00.000Z'),
        totalDays: '2.0',
        reason: 'RLS test',
      },
    });
    const stepB = await adminPrisma.leaveApprovalStep.create({
      data: {
        organizationId: orgB,
        leaveRequestId: requestB.id,
        tier: 'HR',
        sequence: 1,
      },
    });

    const visible = await withOrganizationContext(orgA, (tx) =>
      tx.leaveApprovalStep.findMany({ where: { organizationId: orgB } })
    );
    assert.equal(visible.length, 0);

    await assert.rejects(() =>
      withOrganizationContext(orgA, (tx) =>
        tx.leaveApprovalStep.update({
          where: { id: stepB.id },
          data: { status: 'APPROVED' },
        })
      )
    );

    const ownRead = await withOrganizationContext(orgB, (tx) =>
      tx.leaveApprovalStep.findMany({ where: { leaveRequestId: requestB.id } })
    );
    assert.equal(ownRead.length, 1);
  });
});
```

- [ ] **Step 2: Run the RLS tests**

```bash
RUN_DB_INTEGRATION=1 DIRECT_URL="$(grep '^DIRECT_URL=' .env | cut -d= -f2- | tr -d '\"')" npm run test:integration --workspace=apps/api 2>&1 | grep -A 5 "New leave tables"
```

Expected: PASS, 2 tests.

- [ ] **Step 3: Commit**

```bash
git add apps/api/src/middleware/rls.test.ts
git commit -m "test(api): cover leave approval and holiday RLS"
```

---

## Task 11: Web types and API clients

**Files:**
- Modify: `apps/web/src/types/index.ts`
- Modify: `apps/web/src/lib/leave.ts`

- [ ] **Step 1: Extend the shared types**

In `apps/web/src/types/index.ts`, add `managerId`/`managerName` to `EmployeeDto`:

```ts
  managerId: string | null;
  managerName: string | null;
```

Add `managerId` to `EmployeeCreateInput`:

```ts
  managerId?: string | null;
```

Replace the `LeaveRequestDto` and `LeaveListResult` interfaces with:

```ts
export type LeaveApprovalTier = 'MANAGER' | 'HR';
export type LeaveApprovalStepStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'SKIPPED';

export interface LeaveApprovalStep {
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
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  totalDays: string;
  reason: string;
  status: LeaveStatus;
  currentStage: LeaveApprovalTier | null;
  canDecide: boolean;
  approvals: LeaveApprovalStep[];
  reviewedByEmail: string | null;
  reviewedAt: string | null;
  cancelledByEmail: string | null;
  cancelledAt: string | null;
  createdAt: string;
}

export interface LeaveListResult {
  requests: LeaveRequestDto[];
  pagination: Pagination;
  summary: { pending: number; approved: number; rejected: number; cancelled: number };
}

export interface Holiday {
  id: string;
  date: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}
```

- [ ] **Step 2: Replace the leave client**

Replace `apps/web/src/lib/leave.ts` with:

```ts
import { api } from './api';
import type {
  Holiday,
  LeaveListResult,
  LeaveRequestDto,
  LeaveType,
} from '../types';

function query(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value));
  }
  const value = search.toString();
  return value ? `?${value}` : '';
}

export function listLeaveRequests(params: {
  page?: number;
  pageSize?: number;
  status?: string;
  leaveType?: string;
  awaiting?: 'me';
}): Promise<LeaveListResult> {
  return api.get<LeaveListResult>(`/leave-requests${query(params)}`);
}

export function createLeaveRequest(input: {
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  reason: string;
}): Promise<{ request: LeaveRequestDto }> {
  return api.post<{ request: LeaveRequestDto }>('/leave-requests', input);
}

export function decideLeaveRequest(
  id: string,
  action: 'approve' | 'reject',
  comment?: string
): Promise<{ request: LeaveRequestDto }> {
  return api.patch<{ request: LeaveRequestDto }>(`/leave-requests/${id}/decision`, {
    action,
    ...(comment ? { comment } : {}),
  });
}

export function cancelLeaveRequest(id: string): Promise<{ request: LeaveRequestDto }> {
  return api.post<{ request: LeaveRequestDto }>(`/leave-requests/${id}/cancel`, {});
}

export function listHolidays(year?: number): Promise<{ year: number; holidays: Holiday[] }> {
  return api.get<{ year: number; holidays: Holiday[] }>(`/holidays${query({ year })}`);
}

export function createHoliday(input: {
  date: string;
  name: string;
}): Promise<{ holiday: Holiday }> {
  return api.post<{ holiday: Holiday }>('/holidays', input);
}

export function updateHoliday(
  id: string,
  input: { date?: string; name?: string }
): Promise<{ holiday: Holiday }> {
  return api.patch<{ holiday: Holiday }>(`/holidays/${id}`, input);
}

export function deleteHoliday(id: string): Promise<{ deleted: boolean }> {
  return api.delete<{ deleted: boolean }>(`/holidays/${id}`);
}
```

- [ ] **Step 3: Verify the client compiles**

```bash
npm run typecheck --workspace=apps/web
```

Expected: FAIL only in `LeavePage.tsx` because it still calls the removed `reviewLeaveRequest`. That file is replaced in Task 12.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/types/index.ts apps/web/src/lib/leave.ts
git commit -m "feat(web): add leave approval and holiday client types"
```

---

## Task 12: Leave page, detail modal, and holidays panel

**Files:**
- Create: `apps/web/src/components/leave/LeaveDetailModal.tsx`
- Create: `apps/web/src/components/leave/HolidaysPanel.tsx`
- Modify: `apps/web/src/pages/LeavePage.tsx`

- [ ] **Step 1: Create the detail modal**

Create `apps/web/src/components/leave/LeaveDetailModal.tsx`:

```tsx
import React, { useEffect, useState } from 'react';
import { CheckCircle, Loader2, XCircle } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { ApiError } from '../../lib/api';
import { cancelLeaveRequest, decideLeaveRequest } from '../../lib/leave';
import { formatDate } from '../../lib/utils';
import type { LeaveApprovalStep, LeaveRequestDto } from '../../types';

interface LeaveDetailModalProps {
  request: LeaveRequestDto | null;
  onClose: () => void;
  onChanged: () => void;
}

function stepVariant(status: LeaveApprovalStep['status']) {
  if (status === 'APPROVED') return 'success' as const;
  if (status === 'REJECTED') return 'danger' as const;
  if (status === 'PENDING') return 'warning' as const;
  return 'neutral' as const;
}

export const LeaveDetailModal: React.FC<LeaveDetailModalProps> = ({
  request,
  onClose,
  onChanged,
}) => {
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setComment('');
    setError(null);
  }, [request?.id]);

  if (!request) return null;

  const decide = async (action: 'approve' | 'reject') => {
    setBusy(action);
    setError(null);
    try {
      await decideLeaveRequest(request.id, action, comment.trim() || undefined);
      setComment('');
      onChanged();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Decision failed.');
    } finally {
      setBusy(null);
    }
  };

  const cancel = async () => {
    setBusy('cancel');
    setError(null);
    try {
      await cancelLeaveRequest(request.id);
      onChanged();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Cancellation failed.');
    } finally {
      setBusy(null);
    }
  };

  const canCancel = request.status === 'PENDING' || request.status === 'APPROVED';

  return (
    <Modal
      open
      onClose={busy ? () => undefined : onClose}
      title={`${request.employeeName} · ${request.leaveType}`}
      description={`${formatDate(request.startDate)} – ${formatDate(request.endDate)} · ${request.totalDays} working days`}
      footer={
        canCancel ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void cancel()}
            disabled={!!busy}
          >
            {busy === 'cancel' ? 'Cancelling…' : 'Cancel request'}
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-4">
        {error && (
          <div className="px-3 py-2 rounded-lg text-xs border bg-rose-50 border-rose-200 text-rose-700">
            {error}
          </div>
        )}

        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Reason
          </p>
          <p className="text-sm text-slate-700 mt-1">{request.reason}</p>
        </div>

        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Approval timeline
          </p>
          {request.approvals.length === 0 ? (
            <p className="text-xs text-slate-500 mt-2">No approval history recorded.</p>
          ) : (
            <ol className="mt-2 space-y-2">
              {request.approvals.map((step) => (
                <li
                  key={step.sequence}
                  className="rounded-lg border border-slate-200 px-3 py-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700">
                      {step.tier === 'MANAGER' ? 'Manager' : 'HR'}
                    </span>
                    <Badge variant={stepVariant(step.status)} size="sm">
                      {step.status}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {step.approverEmail ?? 'Unassigned HR queue'}
                  </p>
                  {step.comment && (
                    <p className="text-xs text-slate-600 mt-1">{step.comment}</p>
                  )}
                  {step.decidedAt && (
                    <p className="text-[10px] text-slate-400 mt-1">
                      {formatDate(step.decidedAt)}
                    </p>
                  )}
                </li>
              ))}
            </ol>
          )}
        </div>

        {request.status === 'PENDING' && request.canDecide && (
          <div className="space-y-2 border-t border-slate-100 pt-3">
            <label
              className="block text-xs font-medium text-slate-700"
              htmlFor="leave-comment"
            >
              Comment (optional)
            </label>
            <textarea
              id="leave-comment"
              value={comment}
              maxLength={1000}
              rows={2}
              onChange={(event) => setComment(event.target.value)}
              className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2"
            />
            <div className="flex gap-2">
              <Button
                size="sm"
                onClick={() => void decide('approve')}
                disabled={!!busy}
                icon={
                  busy === 'approve' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle className="w-4 h-4" />
                  )
                }
              >
                Approve
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void decide('reject')}
                disabled={!!busy}
                icon={
                  busy === 'reject' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <XCircle className="w-4 h-4" />
                  )
                }
              >
                Reject
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
```

- [ ] **Step 2: Create the holidays panel**

Create `apps/web/src/components/leave/HolidaysPanel.tsx`:

```tsx
import React, { useCallback, useEffect, useState } from 'react';
import { CalendarDays, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { ApiError } from '../../lib/api';
import {
  createHoliday,
  deleteHoliday,
  listHolidays,
  updateHoliday,
} from '../../lib/leave';
import { formatDate } from '../../lib/utils';
import type { Holiday } from '../../types';

interface HolidaysPanelProps {
  open: boolean;
  onClose: () => void;
}

interface HolidayFormState {
  id: string | null;
  date: string;
  name: string;
}

const EMPTY_FORM: HolidayFormState = { id: null, date: '', name: '' };

export const HolidaysPanel: React.FC<HolidaysPanelProps> = ({ open, onClose }) => {
  const [year, setYear] = useState(new Date().getUTCFullYear());
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [form, setForm] = useState<HolidayFormState>(EMPTY_FORM);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (selected: number) => {
    setLoading(true);
    setError(null);
    try {
      const result = await listHolidays(selected);
      setHolidays(result.holidays);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not load holidays.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setForm(EMPTY_FORM);
      setError(null);
      void load(year);
    }
  }, [open, year, load]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (form.id) {
        await updateHoliday(form.id, { date: form.date, name: form.name.trim() });
      } else {
        await createHoliday({ date: form.date, name: form.name.trim() });
      }
      setForm(EMPTY_FORM);
      await load(year);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not save the holiday.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (holiday: Holiday) => {
    setSaving(true);
    setError(null);
    try {
      await deleteHoliday(holiday.id);
      await load(year);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not delete the holiday.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={saving ? () => undefined : onClose}
      title="Holiday calendar"
      description="Holidays are excluded from leave day counts and payroll proration."
    >
      <div className="space-y-4">
        {error && (
          <div className="px-3 py-2 rounded-lg text-xs border bg-rose-50 border-rose-200 text-rose-700">
            {error}
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-slate-600">
            <CalendarDays className="w-4 h-4" />
            <span className="text-xs font-semibold">Holidays</span>
          </div>
          <input
            type="number"
            min={1900}
            max={2200}
            value={year}
            onChange={(event) => setYear(Number(event.target.value) || year)}
            className="w-24 text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700"
          />
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading holidays…
          </div>
        ) : holidays.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            No holidays configured for {year}.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {holidays.map((holiday) => (
              <li
                key={holiday.id}
                className="flex items-center justify-between gap-3 px-3 py-2"
              >
                <div>
                  <p className="text-xs font-semibold text-slate-800">{holiday.name}</p>
                  <p className="text-[10px] text-slate-400">{formatDate(holiday.date)}</p>
                </div>
                <div className="flex gap-1.5">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setForm({ id: holiday.id, date: holiday.date, name: holiday.name })
                    }
                    disabled={saving}
                    icon={<Pencil className="w-3.5 h-3.5" />}
                  >
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void remove(holiday)}
                    disabled={saving}
                    icon={<Trash2 className="w-3.5 h-3.5" />}
                  >
                    Delete
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}

        <form onSubmit={submit} className="space-y-3 border-t border-slate-100 pt-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                className="block text-xs font-medium text-slate-700 mb-1"
                htmlFor="holiday-date"
              >
                Date
              </label>
              <input
                id="holiday-date"
                type="date"
                required
                value={form.date}
                onChange={(event) => setForm({ ...form, date: event.target.value })}
                className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2"
              />
            </div>
            <div>
              <label
                className="block text-xs font-medium text-slate-700 mb-1"
                htmlFor="holiday-name"
              >
                Name
              </label>
              <input
                id="holiday-name"
                required
                maxLength={120}
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            {form.id && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setForm(EMPTY_FORM)}
                disabled={saving}
              >
                Clear
              </Button>
            )}
            <Button
              type="submit"
              size="sm"
              disabled={saving}
              icon={
                saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )
              }
            >
              {form.id ? 'Save holiday' : 'Add holiday'}
            </Button>
          </div>
        </form>
      </div>
    </Modal>
  );
};
```

- [ ] **Step 3: Replace the leave page**

Replace `apps/web/src/pages/LeavePage.tsx` with:

```tsx
import React, { useCallback, useEffect, useState } from 'react';
import {
  Calendar,
  CalendarDays,
  CheckCircle,
  Clock,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { Card, CardContent } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '../components/ui/Table';
import { EmptyState } from '../components/ui/EmptyState';
import { Modal } from '../components/ui/Modal';
import { LeaveDetailModal } from '../components/leave/LeaveDetailModal';
import { HolidaysPanel } from '../components/leave/HolidaysPanel';
import { ApiError } from '../lib/api';
import { createLeaveRequest, listLeaveRequests } from '../lib/leave';
import { useAuth } from '../contexts/AuthContext';
import { formatDate } from '../lib/utils';
import type { LeaveListResult, LeaveStatus, LeaveType } from '../types';

const LEAVE_TYPES: LeaveType[] = [
  'ANNUAL',
  'SICK',
  'CASUAL',
  'MATERNITY',
  'PATERNITY',
  'UNPAID',
  'BEREAVEMENT',
];

export const LeavePage: React.FC = () => {
  const { user } = useAuth();
  const isHr =
    user?.role === 'SUPER_ADMIN' ||
    user?.role === 'ADMIN' ||
    user?.role === 'HR_MANAGER';
  const canApprove = isHr || user?.role === 'MANAGER';

  const [statusFilter, setStatusFilter] = useState<'ALL' | LeaveStatus>('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | LeaveType>('ALL');
  const [awaitingOnly, setAwaitingOnly] = useState(false);
  const [data, setData] = useState<LeaveListResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [holidaysOpen, setHolidaysOpen] = useState(false);
  const [form, setForm] = useState({
    leaveType: 'ANNUAL' as LeaveType,
    startDate: '',
    endDate: '',
    reason: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setForbidden(false);
    try {
      const result = await listLeaveRequests({
        page: 1,
        pageSize: 100,
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        leaveType: typeFilter === 'ALL' ? undefined : typeFilter,
        awaiting: awaitingOnly ? 'me' : undefined,
      });
      setData(result);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 403) setForbidden(true);
      else
        setError(
          caught instanceof ApiError
            ? caught.message
            : 'Could not load leave requests.'
        );
    } finally {
      setLoading(false);
    }
  }, [statusFilter, typeFilter, awaitingOnly]);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await createLeaveRequest(form);
      setOpen(false);
      setForm({ leaveType: 'ANNUAL', startDate: '', endDate: '', reason: '' });
      await load();
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : 'Could not submit leave request.'
      );
    } finally {
      setSaving(false);
    }
  };

  const getStatusBadge = (status: LeaveStatus) => {
    switch (status) {
      case 'APPROVED':
        return <Badge variant="success" dot size="sm">Approved</Badge>;
      case 'PENDING':
        return <Badge variant="warning" dot size="sm">Pending</Badge>;
      case 'REJECTED':
        return <Badge variant="danger" dot size="sm">Rejected</Badge>;
      case 'CANCELLED':
        return <Badge variant="neutral" size="sm">Cancelled</Badge>;
      default:
        return <Badge variant="neutral" size="sm">{status}</Badge>;
    }
  };

  if (forbidden) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <div className="p-3 bg-rose-50 text-rose-500 rounded-full mb-3">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h2 className="text-sm font-semibold text-slate-800">Access restricted</h2>
        <p className="text-xs text-slate-500 mt-1">
          You don’t have access to leave requests.
        </p>
      </div>
    );
  }

  const detail = data?.requests.find((request) => request.id === detailId) ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Leave Requests</h2>
          <p className="text-xs text-slate-500 mt-1">
            Submit time-off requests, follow approvals, and manage the holiday
            calendar.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {isHr && (
            <Button
              variant="outline"
              icon={<CalendarDays className="w-4 h-4" />}
              onClick={() => setHolidaysOpen(true)}
            >
              Holidays
            </Button>
          )}
          <Button
            variant="outline"
            icon={<RefreshCw className="w-4 h-4" />}
            onClick={() => void load()}
            disabled={loading}
          >
            Refresh
          </Button>
          <Button icon={<Plus className="w-4 h-4" />} onClick={() => setOpen(true)}>
            New Leave Request
          </Button>
        </div>
      </div>

      {error && (
        <div className="px-3 py-2 rounded-lg text-xs border bg-rose-50 border-rose-200 text-rose-700">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="p-4">
          <div className="flex items-center gap-2 text-amber-600">
            <Clock className="w-4 h-4" />
            <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Pending
            </span>
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2">
            {data?.summary.pending ?? 0}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 text-emerald-600">
            <CheckCircle className="w-4 h-4" />
            <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Approved
            </span>
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2">
            {data?.summary.approved ?? 0}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 text-rose-600">
            <XCircle className="w-4 h-4" />
            <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Rejected
            </span>
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2">
            {data?.summary.rejected ?? 0}
          </p>
        </Card>
      </div>

      <Card>
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50">
          <div className="flex items-center gap-2 text-slate-600">
            <Calendar className="w-4 h-4" />
            <span className="text-xs font-semibold">Leave requests</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canApprove && (
              <label className="flex items-center gap-1.5 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={awaitingOnly}
                  onChange={(event) => setAwaitingOnly(event.target.checked)}
                />
                Awaiting my approval
              </label>
            )}
            <select
              value={typeFilter}
              onChange={(event) =>
                setTypeFilter(event.target.value as 'ALL' | LeaveType)
              }
              className="text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700"
            >
              <option value="ALL">All Types</option>
              {LEAVE_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(event.target.value as 'ALL' | LeaveStatus)
              }
              className="text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700"
            >
              <option value="ALL">All Statuses</option>
              <option value="PENDING">Pending</option>
              <option value="APPROVED">Approved</option>
              <option value="REJECTED">Rejected</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          </div>
        </div>
        <CardContent className="p-0">
          {loading && !data ? (
            <div className="flex items-center justify-center gap-2 py-16 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading leave requests…
            </div>
          ) : !data || data.requests.length === 0 ? (
            <EmptyState
              icon={<Calendar className="w-6 h-6" />}
              title="No leave requests"
              description="No requests match the current filter."
              className="m-4"
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Employee</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Dates</TableHead>
                  <TableHead>Days</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.requests.map((request) => (
                  <TableRow key={request.id}>
                    <TableCell>
                      <div>
                        <p className="text-xs font-semibold text-slate-800">
                          {request.employeeName}
                        </p>
                        <p className="text-[10px] text-slate-400">
                          {request.employeeNumber}
                        </p>
                      </div>
                    </TableCell>
                    <TableCell className="text-xs text-slate-600">
                      {request.leaveType}
                    </TableCell>
                    <TableCell className="text-xs text-slate-600">
                      {formatDate(request.startDate)} – {formatDate(request.endDate)}
                    </TableCell>
                    <TableCell className="text-xs text-slate-600">
                      {request.totalDays}
                    </TableCell>
                    <TableCell>
                      {getStatusBadge(request.status)}
                      {request.status === 'PENDING' && request.currentStage && (
                        <p className="text-[10px] text-slate-400 mt-1">
                          Awaiting{' '}
                          {request.currentStage === 'MANAGER' ? 'manager' : 'HR'}
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant={request.canDecide ? 'outline' : 'ghost'}
                        onClick={() => setDetailId(request.id)}
                      >
                        {request.canDecide ? 'Review' : 'View'}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="New Leave Request"
      >
        <form onSubmit={submit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Leave Type
            </label>
            <select
              value={form.leaveType}
              onChange={(event) =>
                setForm({ ...form, leaveType: event.target.value as LeaveType })
              }
              className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2"
            >
              {LEAVE_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Start Date
              </label>
              <input
                required
                type="date"
                value={form.startDate}
                onChange={(event) =>
                  setForm({ ...form, startDate: event.target.value })
                }
                className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                End Date
              </label>
              <input
                required
                type="date"
                value={form.endDate}
                onChange={(event) =>
                  setForm({ ...form, endDate: event.target.value })
                }
                className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Reason
            </label>
            <textarea
              required
              minLength={3}
              value={form.reason}
              onChange={(event) => setForm({ ...form, reason: event.target.value })}
              className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2"
              rows={3}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Submitting…' : 'Submit Request'}
            </Button>
          </div>
        </form>
      </Modal>

      <LeaveDetailModal
        request={detail}
        onClose={() => setDetailId(null)}
        onChanged={() => void load()}
      />

      <HolidaysPanel open={holidaysOpen} onClose={() => setHolidaysOpen(false)} />
    </div>
  );
};
```

- [ ] **Step 4: Typecheck and build**

```bash
npm run typecheck --workspace=apps/web
npm run build --workspace=apps/web
```

Expected: typecheck clean and the Vite build succeeds.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/components/leave apps/web/src/pages/LeavePage.tsx
git commit -m "feat(web): add leave approval timeline and holiday admin"
```

---

## Task 13: Manager select in the employee form

**Files:**
- Modify: `apps/web/src/components/employees/EmployeeFormModal.tsx`
- Modify: `apps/web/src/pages/EmployeesPage.tsx`

- [ ] **Step 1: Extend the form state**

In `apps/web/src/components/employees/EmployeeFormModal.tsx`:

1. Add `managerId` to the props interface:

```ts
  managerOptions: EmployeeDto[];
```

and destructure it in the component signature, replacing:

```tsx
export const EmployeeFormModal: React.FC<EmployeeFormModalProps> = ({
  open,
  employee,
  departments,
  onClose,
  onSaved,
}) => {
```

with:

```tsx
export const EmployeeFormModal: React.FC<EmployeeFormModalProps> = ({
  open,
  employee,
  departments,
  managerOptions,
  onClose,
  onSaved,
}) => {
```

2. Add `managerId: string;` to `FormState`.

3. Add `managerId: ''` to the empty form in `toFormState`, and `managerId: employee.managerId ?? ''` to the populated branch.

4. Add `managerId: form.managerId === '' ? null : form.managerId,` to the `payload` object.

- [ ] **Step 2: Add the select control**

In the form grid, immediately after the Department block, insert:

```tsx
        <div>
          <label className={labelClass} htmlFor="managerId">
            Manager
          </label>
          <select
            id="managerId"
            className={fieldClass}
            value={form.managerId}
            onChange={(event) => update('managerId', event.target.value)}
          >
            <option value="">No manager</option>
            {managerOptions
              .filter((option) => option.id !== employee?.id)
              .map((option) => (
                <option key={option.id} value={option.id}>
                  {option.firstName} {option.lastName} ({option.employeeNumber})
                </option>
              ))}
          </select>
          {errors.managerId && <p className={errorClass}>{errors.managerId}</p>}
        </div>
```

- [ ] **Step 3: Load and pass the manager options**

In `apps/web/src/pages/EmployeesPage.tsx`:

1. Add state next to `departments`:

```tsx
  const [managerOptions, setManagerOptions] = useState<EmployeeDto[]>([]);
```

2. Add an effect after the departments effect:

```tsx
  useEffect(() => {
    if (!formOpen) {
      return;
    }
    listEmployees({ page: 1, pageSize: 100, status: 'ACTIVE' })
      .then((result) => setManagerOptions(result.employees))
      .catch(() => setManagerOptions([]));
  }, [formOpen]);
```

3. Pass the prop to the modal:

```tsx
          managerOptions={managerOptions}
```

- [ ] **Step 4: Typecheck and build**

```bash
npm run typecheck --workspace=apps/web
npm run build --workspace=apps/web
```

Expected: both succeed.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/components/employees/EmployeeFormModal.tsx apps/web/src/pages/EmployeesPage.tsx
git commit -m "feat(web): assign employee managers from the directory form"
```

---

## Task 14: Documentation and final verification

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Add the leave section**

In `README.md`, insert before `## 13. API Endpoints`:

```markdown
## 13. Leave Approval Engine

Leave requests follow a two-tier approval chain and use an organization holiday
calendar for working-day math.

- **Reporting lines:** HR assigns an optional manager in the Employee Directory.
  The API rejects cross-tenant managers, self-management, and two-person cycles.
- **Approval chain:** A request goes to the direct manager first, then HR. HR can
  act at any tier as an override. Employees without an active manager account go
  straight to the HR queue.
- **Approval history:** Each tier is a `leave_approval_steps` row with approver,
  status, comment, and decision time. The request detail modal shows the
  timeline, and managers get an "Awaiting my approval" filter.
- **Decisions:** Nobody can decide their own request, including HR. A concurrent
  second decision returns `409`. Rejections close the remaining steps as skipped.
- **Cancellation:** Employees can cancel their own pending or approved requests;
  HR can cancel any request. Cancelling approved leave does not rewrite a payroll
  run that was already calculated, approved, or paid.
- **Holiday calendar:** HR maintains an org-wide list. Weekends and holidays are
  excluded from leave `totalDays` and from payroll working-day proration. A range
  with no working days is rejected with `LEAVE_NO_WORKING_DAYS`.
- **Visibility:** HR sees the whole organization, managers see their own and
  their direct reports' requests, and employees see only their own.

The old `PATCH /leave-requests/:id/review` endpoint is replaced by
`PATCH /leave-requests/:id/decision`.

```

- [ ] **Step 2: Renumber the following sections**

Change:

```markdown
## 13. API Endpoints
```

to:

```markdown
## 14. API Endpoints
```

and:

```markdown
## 14. Next Implementation Milestones
```

to:

```markdown
## 15. Next Implementation Milestones
```

- [ ] **Step 3: Update the roadmap and overview**

Change the milestone line:

```markdown
5. **Leave Approval Engine:** Tiered manager approval workflows and holiday calendar calculations.
```

to:

```markdown
5. ~~**Leave Approval Engine:**~~ Complete — manager→HR approval chain with per-step history, employee cancellation, and an org-wide holiday calendar that drives leave and payroll working days.
```

Change the overview bullet:

```markdown
- **Leave Request Management:** Time-off workflows with manager reviews and category balances.
```

to:

```markdown
- **Leave Request Management:** Tiered manager→HR approvals, per-step history, cancellation, and an org-wide holiday calendar.
```

- [ ] **Step 4: Run the full verification suite**

```bash
npm run prisma:validate
npm run typecheck
npm test
RUN_DB_INTEGRATION=1 DIRECT_URL="$(grep '^DIRECT_URL=' .env | cut -d= -f2- | tr -d '\"')" npm run test:integration --workspace=apps/api
npm run build
```

Expected: schema valid, typecheck clean, 250+ unit tests pass, 410+ integration tests pass, API and web builds succeed.

- [ ] **Step 5: Confirm protected files are untouched**

```bash
git status --short
```

Expected: only `README.md` is staged/modified by this task. `DashboardPage.tsx`, `DepartmentsPage.tsx`, and `SettingsPage.tsx` may still show as modified from before this milestone and must not be staged.

- [ ] **Step 6: Commit**

```bash
git add README.md
git commit -m "docs: document leave approvals and the holiday calendar"
```

---

## Self-review notes

- Spec sections 6–9 are covered by Tasks 1–9; section 10 by Tasks 11–13;
  section 11 by Tasks 1, 6, 8, and 10; section 13 by the test steps in Tasks
  2–4 and 7–10.
- `totalDays` is removed from `leave.dto.ts` in Task 8 after its last caller
  moves to `countWorkingDays`.
- The `awaiting=me` filter relies on the two-tier invariant: the HR step is the
  current step exactly when no manager step is still pending.
- No task edits `DashboardPage.tsx`, `DepartmentsPage.tsx`, or
  `SettingsPage.tsx`.
