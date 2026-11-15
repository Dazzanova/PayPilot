# Leave Approval Engine — Design

**Date:** 2026-11-15
**Status:** Approved for planning
**Scope:** Milestone 5 — tiered manager approval and holiday calendar calculations

## 1. Summary

Extend the existing leave feature from a single HR review step into a two-tier
approval workflow, and add an organization holiday calendar that drives
working-day math in both leave and payroll.

- Every employee can have one direct manager, assigned by HR in the Employee
  Directory.
- A leave request is submitted with an ordered approval chain: the direct
  manager first, then HR. HR can act at any tier as an override.
- Every decision is recorded as its own row with approver, comment, and
  timestamp, so the request has a real timeline and the approval queue is a
  queryable set.
- Employees can cancel their own pending or approved requests.
- HR maintains an org-wide holiday calendar. Weekends and holidays are excluded
  from leave `totalDays` and from payroll working-day proration.

The existing leave list, creation endpoint, overlap guard, audit logging, and
tenant scoping remain. Requests created before this milestone are backfilled
with an HR approval step so they stay actionable.

Out of scope: leave balances and accrual, half-day leave, leave types per
policy, multi-level reporting chains, email or push notifications, delegation
when a manager is unavailable, and attendance rows being auto-created from
approved leave.

## 2. Goals and non-goals

**Goals**

- Model a direct reporting line per employee with tenant and cycle validation.
- Run a two-tier approval chain with per-step history, comments, and a
  role-scoped queue.
- Let HR override either tier and give the final decision.
- Prevent self-approval and cross-tenant approval.
- Let employees cancel pending or approved requests with an audit trail.
- Maintain an org-wide holiday calendar and use it in leave and payroll.
- Keep tenant isolation through RLS and tenant-scoped service queries.

**Non-goals**

- Leave entitlement balances, accrual, carry-over, or encashment.
- Half-day or hourly leave; the request model stays whole-day ranges.
- Configurable approval policies, parallel approvals, or more than two tiers.
- Notifications of any kind (email, in-app, Slack).
- Auto-generating `AttendanceRecord` rows for approved leave.
- Recalculating payroll runs that were already calculated or paid.
- Per-office or per-department holiday calendars.

## 3. Current state

`apps/api/src/features/leave/` provides:

- `GET /api/leave-requests` with `status`, `employeeId`, pagination, and a
  status summary. HR sees the organization; everyone else is forced to their
  own employee record.
- `POST /api/leave-requests` for self-service submission with an overlap guard
  serialized by a Postgres advisory lock.
- `PATCH /api/leave-requests/:id/review` for HR-only `approve`/`reject`.

`LeaveRequest` stores `leaveType`, `startDate`, `endDate`, `totalDays`,
`reason`, `status`, and the final `reviewedById`/`reviewedAt`. `totalDays` is an
inclusive calendar-day count with one decimal. There is no approval history,
comment, cancellation, manager, or holiday model.

`Employee` has no reporting line. Payroll reads `APPROVED` leave, but only
`UNPAID` leave affects pay, and its working-day math counts weekdays only via
`workingDaysIn` in `payroll.calc.ts`.

`apps/web/src/pages/LeavePage.tsx` lists requests, submits a new one, and shows
HR review buttons. `apps/web/src/lib/leave.ts` wraps the three endpoints.

## 4. Decisions

| Decision | Choice |
|---|---|
| Milestone scope | Approval workflow plus holiday calendar; leave balances are a later milestone. |
| Approval chain | Direct manager then HR; HR may act at any tier as an override; no-manager requests go straight to HR. |
| Approval storage | One `LeaveApprovalStep` row per tier per request. |
| Holiday scope | Org-wide list; affects both leave working days and payroll proration. |
| Cancellation | Employees may cancel their own `PENDING` or `APPROVED` requests; HR may cancel any request in the organization. |
| Manager visibility | Managers see their own requests and their direct reports'; HR sees the whole organization. |
| Manager assignment | Manager select in the Employee Directory, HR-only. |
| Web surface | One `/leave` page: approval filter, detail modal with timeline, and an HR holidays panel. |

## 5. Architecture

```
POST /leave-requests
  ├─ resolve own employee + manager
  ├─ countWorkingDays(start, end, org holidays)      (pure lib)
  ├─ overlap guard (advisory lock, unchanged)
  └─ create LeaveRequest + LeaveApprovalStep[] + audit log

PATCH /leave-requests/:id/decision
  ├─ load request + ordered steps
  ├─ authorize: current approver, or HR override, never self
  ├─ conditional updateMany on the step status
  ├─ close earlier/later steps as SKIPPED
  └─ finalize request + audit log

GET /leave-requests
  ├─ role scope (HR / manager / employee)
  ├─ awaiting=me filter over pending steps
  └─ DTO with currentStage, approvals[], canDecide
```

New pure modules:

- `apps/api/src/lib/workingDays.ts` — weekday, working-day, and working-date
  helpers with an injected holiday set. Used by leave, payroll, and holiday
  validation.
- `apps/api/src/features/leave/leave.workflow.ts` — pure step-planning and
  transition helpers: build the initial chain, select the current step, and
  compute the next status given a decision.

Keeping the workflow transitions pure mirrors the payroll and attendance
patterns and lets the state machine be unit-tested without a database.

## 6. Data model

### 6.1 Enums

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

`LeaveStatus` is unchanged: `PENDING`, `APPROVED`, `REJECTED`, `CANCELLED`.
The pending stage is derived from the steps rather than stored in a second
status column, so there is one source of truth.

### 6.2 Employee reporting line

```prisma
model Employee {
  managerId     String?    @map("manager_id")
  manager       Employee?  @relation("EmployeeManager", fields: [managerId], references: [id], onDelete: SetNull)
  directReports Employee[] @relation("EmployeeManager")

  @@index([organizationId, managerId])
}
```

Rules enforced in the employee service:

- `managerId` must reference an employee in the same organization.
- An employee cannot be their own manager.
- A manager cannot be one of the employee's direct reports (blocks A→B→A).
- `managerId` may be null; the employee is then a top-level employee.

`ON DELETE SET NULL` keeps the org chart consistent if an employee is removed.

### 6.3 LeaveApprovalStep

Table `leave_approval_steps`.

| Column | Type | Notes |
|---|---|---|
| `id` | `String @id` | uuid |
| `organizationId` | `String` | Tenant |
| `leaveRequestId` | `String` | Cascade delete with the request |
| `tier` | `LeaveApprovalTier` | `MANAGER` or `HR` |
| `sequence` | `Int` | 1-based position in the chain |
| `approverId` | `String?` | → `users.id`, `ON DELETE SET NULL` |
| `status` | `LeaveApprovalStepStatus` | Default `PENDING` |
| `comment` | `String?` | Decision note, max 1000 chars |
| `decidedAt` | `DateTime?` | Null until decided |
| `createdAt` | `DateTime` | Default now |

Constraints:

- `@@unique([leaveRequestId, sequence])`.
- `@@index([organizationId, approverId, status])` for the approval queue.
- `@@index([leaveRequestId])`.
- FK `organizationId → organizations.id ON DELETE CASCADE`.
- FK `leaveRequestId → leave_requests.id ON DELETE CASCADE`.

`approverId` is null for an HR step: the HR tier is an unassigned queue that any
HR role may claim by deciding it. Manager steps snapshot the manager's user at
submit time, so later org-chart edits do not reassign in-flight requests.

### 6.4 Holiday

Table `holidays`.

| Column | Type | Notes |
|---|---|---|
| `id` | `String @id` | uuid |
| `organizationId` | `String` | Tenant |
| `date` | `DateTime @db.Date` | Calendar date |
| `name` | `String @db.VarChar(120)` | Display name |
| `createdAt`, `updatedAt` | `DateTime` | Timestamps |

Constraints:

- `@@unique([organizationId, date])` — one holiday per day per organization.
- FK `organizationId → organizations.id ON DELETE CASCADE`.

Holidays are org-wide and apply to every employee, including employees with an
office assignment.

### 6.5 LeaveRequest additions

```prisma
cancelledById String?   @map("cancelled_by_id")
cancelledAt   DateTime? @map("cancelled_at")
cancelledBy   User?     @relation("CancelledLeaves", fields: [cancelledById], references: [id], onDelete: SetNull)
```

`User` gains the matching back-relation
`cancelledLeaves LeaveRequest[] @relation("CancelledLeaves")`.

`reviewedById`/`reviewedAt` keep their meaning as "who made the final
decision"; they are set only when a request becomes `APPROVED` or `REJECTED`.
Cancellation uses the new columns.

### 6.6 RLS and grants

`leave_approval_steps` and `holidays` follow the `office_locations` pattern:

```sql
ALTER TABLE public.leave_approval_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_approval_steps FORCE ROW LEVEL SECURITY;

CREATE POLICY leave_approval_steps_app_select ON public.leave_approval_steps
  FOR SELECT TO paypilot_app
  USING (organization_id = public.paypilot_current_organization_id());
-- matching _insert, _update, _delete policies
CREATE POLICY leave_approval_steps_migrator_all ON public.leave_approval_steps
  FOR ALL TO paypilot_migrator USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.leave_approval_steps TO paypilot_app;
```

The same block is repeated for `holidays`. No new grants are needed on
`employees` or `leave_requests` because table-level grants already cover new
columns.

### 6.7 Backfill

The migration inserts one `HR` step (`sequence = 1`, `status = PENDING`) for
every existing `PENDING` leave request that has no steps, so pre-existing
requests remain actionable:

```sql
INSERT INTO leave_approval_steps
  (id, organization_id, leave_request_id, tier, sequence, status, created_at)
SELECT gen_random_uuid(), organization_id, id, 'HR', 1, 'PENDING', now()
FROM leave_requests
WHERE status = 'PENDING';
```

Historical `APPROVED`/`REJECTED`/`CANCELLED` rows are left untouched; their DTO
`approvals` array is empty and the UI shows no timeline for them.

## 7. Approval workflow

### 7.1 Chain construction

On submit, inside the same transaction as the request:

1. Load the requester's employee row and its manager.
2. If the manager exists, has `Employee.status = ACTIVE`, has a linked `User`
   with `isActive = true`, and that user is not the requester, create a
   `MANAGER` step assigned to the manager's user.
3. Always create an `HR` step with no approver.
4. Compress sequences to `1..n`.

| Situation | Chain |
|---|---|
| Manager with an active linked user account | `[MANAGER(user), HR]` |
| No manager, manager without a user, inactive manager or user, or self-manager | `[HR]` |

### 7.2 State transitions

Let `current` be the lowest-sequence step still `PENDING`.

| Actor | Action | Step effect | Request effect |
|---|---|---|---|
| Current manager approver | approve | `current → APPROVED` | Next step pending → stays `PENDING` at HR; no next step → `APPROVED` |
| Current manager approver | reject | `current → REJECTED`, later pending steps → `SKIPPED` | `REJECTED` |
| HR role (any tier) | approve | Earlier pending steps → `SKIPPED`, `current → APPROVED`, later pending steps → `SKIPPED` | `APPROVED` |
| HR role (any tier) | reject | Earlier pending steps → `SKIPPED`, `current → REJECTED`, later pending steps → `SKIPPED` | `REJECTED` |
| Owner or HR | cancel | All `PENDING` steps → `SKIPPED` | `CANCELLED` |

Authorization:

- The actor must belong to the request's organization.
- An actor may never decide their own request, including HR. Another HR user
  must handle it.
- A non-HR actor may only decide when they are the current step's approver and
  hold `MANAGER`.
- HR roles (`SUPER_ADMIN`, `ADMIN`, `HR_MANAGER`) may decide at any stage.
- Employees without a decision role get `403 LEAVE_DECISION_FORBIDDEN`.

Concurrency:

- The step decision is a conditional `updateMany` where `id` and
  `status = PENDING`. A zero count yields `409 LEAVE_STEP_NOT_PENDING`.
- The request update is likewise conditional on `status = PENDING`. A zero
  count yields `409 LEAVE_NOT_PENDING`.
- Both happen in one transaction, so two simultaneous decisions cannot both
  win.

### 7.3 Cancellation

- Owner may cancel their own `PENDING` or `APPROVED` request.
- HR roles may cancel any request in the organization.
- `REJECTED` and `CANCELLED` requests return `409 LEAVE_NOT_CANCELLABLE`.
- Cancelling sets `status = CANCELLED`, `cancelledById`, `cancelledAt`, closes
  pending steps as `SKIPPED`, and writes `leave.cancelled`.
- Cancelling approved leave never rewrites a payroll run that has already been
  calculated, approved, or paid. The docs state this explicitly.

## 8. API

All routes live under `/api` and require authentication and tenant context.

### 8.1 List requests

`GET /api/leave-requests`

Query parameters:

| Parameter | Type | Notes |
|---|---|---|
| `status` | `LeaveStatus` | Optional |
| `leaveType` | `LeaveType` | Optional |
| `employeeId` | uuid | Honored for HR only; ignored for other roles |
| `awaiting` | `me` | Only requests where the caller can act now |
| `page`, `pageSize` | int | `pageSize` max 100, default 25 |

Role scope:

- HR roles: all requests in the organization.
- Managers: requests whose employee is the caller, plus employees whose
  `managerId` is the caller's employee.
- Employees: their own requests only.

`awaiting=me` selects requests whose current step is `PENDING` and either
`approverId = caller` or (`tier = HR` and the caller holds an HR role).

Response additions per request:

```json
{
  "currentStage": "MANAGER",
  "canDecide": true,
  "approvals": [
    {
      "tier": "MANAGER",
      "sequence": 1,
      "status": "PENDING",
      "approverEmail": "manager@example.com",
      "comment": null,
      "decidedAt": null
    }
  ],
  "cancelledAt": null,
  "cancelledByEmail": null
}
```

`currentStage` is `MANAGER`, `HR`, or `null` for terminal requests.
`canDecide` is false for the request's own employee, false when the request is
terminal, and true only when the caller is the current step's approver or holds
an HR role. The summary counts keep respecting the same role scope.

### 8.2 Submit request

`POST /api/leave-requests` keeps its body:

```json
{ "leaveType": "ANNUAL", "startDate": "2026-11-16", "endDate": "2026-11-20", "reason": "Family trip" }
```

New validation:

- `totalDays` is the working-day count excluding weekends and org holidays.
- A range with zero working days returns
  `400 LEAVE_NO_WORKING_DAYS`.
- The overlap guard is unchanged and still serialized by the advisory lock.

### 8.3 Decide request

`PATCH /api/leave-requests/:id/decision`

```json
{ "action": "approve", "comment": "Approved, enjoy" }
```

- `comment` is optional, trimmed, max 1000 characters.
- Success returns the updated request DTO.
- Errors: `403 LEAVE_DECISION_FORBIDDEN`, `403 LEAVE_SELF_APPROVAL`,
  `404 LEAVE_NOT_FOUND`, `409 LEAVE_NOT_PENDING`,
  `409 LEAVE_STEP_NOT_PENDING`.

`PATCH /api/leave-requests/:id/review` is removed. The web client, integration
tests, and README are updated in the same milestone.

### 8.4 Cancel request

`POST /api/leave-requests/:id/cancel` with no body.

- Errors: `403 LEAVE_CANCEL_FORBIDDEN`, `404 LEAVE_NOT_FOUND`,
  `409 LEAVE_NOT_CANCELLABLE`.

### 8.5 Holidays

| Method | Path | Roles | Behavior |
|---|---|---|---|
| `GET` | `/api/holidays?year=2026` | All | Sorted by date; `year` optional, defaults to the current year in the org timezone |
| `POST` | `/api/holidays` | HR | `{ date, name }`; `409 HOLIDAY_EXISTS` on a duplicate date |
| `PATCH` | `/api/holidays/:id` | HR | `{ date?, name? }`; duplicate date returns `409 HOLIDAY_EXISTS` |
| `DELETE` | `/api/holidays/:id` | HR | Hard delete; `404 HOLIDAY_NOT_FOUND` |

Holiday validation:

- `date` is a real `YYYY-MM-DD` via the existing `isDateOnly` helper.
- `name` is trimmed, 1–120 characters.
- Any role may read holidays; only HR may write.

### 8.6 Employee API

`POST` and `PATCH /api/employees` accept an optional `managerId`. The DTO adds
`managerId` and `managerName` (or null). Validation errors:

- `400 INVALID_MANAGER` when the manager is missing, in another organization,
  is the employee themselves, or is one of the employee's direct reports.

## 9. Calendar math

### 9.1 Shared module

`apps/api/src/lib/workingDays.ts`:

```ts
export function isWeekday(date: Date): boolean;
export function isWorkingDay(date: string, holidays?: ReadonlySet<string>): boolean;
export function workingDates(start: string, end: string, holidays?: ReadonlySet<string>): string[];
export function countWorkingDays(start: string, end: string, holidays?: ReadonlySet<string>): number;
export function toHolidaySet(dates: readonly string[]): ReadonlySet<string>;
```

All helpers operate on UTC calendar dates, matching the existing `dateOnly`
conventions.

### 9.2 Leave

- `totalDays = countWorkingDays(startDate, endDate, orgHolidays)`.
- `0` working days → `400 LEAVE_NO_WORKING_DAYS`.
- Holiday rows are loaded for the request range in the same transaction.

### 9.3 Payroll

- `CalcInput` gains `holidays?: string[]` (default empty, so existing unit tests
  and callers keep working).
- `workingDaysIn(start, end, holidays?)` delegates to `countWorkingDays`.
- `unpaidFractions` skips holidays in addition to weekends.
- `payroll.service.ts` loads the organization's holidays for the payroll period
  and passes them to the calculator.
- A full month's gross pay is unchanged because both the denominator and the
  paid-day count shrink by the same holidays. Mid-month joiners and unpaid leave
  crossing a holiday now prorate correctly.
- `payroll.calc.ts` continues to export `isWeekday` and `workingDaysIn` so
  existing imports and tests remain valid.

## 10. Web UI

### 10.1 Leave page

`apps/web/src/pages/LeavePage.tsx` keeps its current layout and gains:

- **Filters:** status, leave type, and an "Awaiting my approval" toggle shown to
  managers and HR.
- **Request detail modal:** opened by clicking a row. Shows the request fields,
  the approval timeline (tier, approver email, status, comment, decided time),
  and a comment field plus Approve/Reject buttons when `canDecide` is true.
- **Cancel action:** shown on the owner's `PENDING` and `APPROVED` requests.
- **Holidays panel:** HR-only collapsible panel listing the selected year's
  holidays with add, edit, and delete controls. It follows the
  `LocationsPanel` pattern used on the Attendance page.

The list keeps pagination and the summary cards. Terminal requests show no
decision controls.

### 10.2 Employee form

The employee create/edit modal adds a **Manager** select populated from active
employees in the organization, excluding the employee being edited. The value
is optional and clears with "No manager".

### 10.3 Client modules

- `apps/web/src/lib/leave.ts`: `decideLeaveRequest`, `cancelLeaveRequest`,
  `listHolidays`, `createHoliday`, `updateHoliday`, `deleteHoliday`; list
  parameters gain `leaveType` and `awaiting`.
- `apps/web/src/lib/employees.ts`: `managerId` on create/update input.
- `apps/web/src/types/index.ts`: `LeaveApprovalTier`,
  `LeaveApprovalStepStatus`, `LeaveApprovalStep`, `Holiday`, and the extended
  `LeaveRequestDto` and employee types.

`SettingsPage.tsx`, `DashboardPage.tsx`, and `DepartmentsPage.tsx` are not
edited.

## 11. Security and tenancy

- Every service query filters by the authenticated `organizationId`; RLS is the
  second layer.
- Manager scope is resolved server-side from the caller's employee row.
  `employeeId` query parameters are ignored for non-HR callers.
- Approval steps are never writable through a dedicated endpoint; they change
  only through the decision and cancellation services.
- Self-approval is rejected for every role.
- The decision and cancel endpoints verify the request belongs to the caller's
  organization before any authorization check, so cross-tenant IDs return
  `404` rather than leaking existence.
- Holiday writes are HR-only and audited.
- Audit actions: `leave.created`, `leave.approved`, `leave.rejected`,
  `leave.cancelled`, `holiday.created`, `holiday.updated`, `holiday.deleted`.
- Metrics: existing `leaveRequestsCreatedTotal` and `leaveReviewsTotal` are
  kept; add `leaveCancellationsTotal`.

## 12. Error handling

| Code | Status | Meaning |
|---|---|---|
| `LEAVE_NO_WORKING_DAYS` | 400 | Range contains only weekends and holidays |
| `INVALID_MANAGER` | 400 | Manager is cross-tenant, self, or a direct report |
| `LEAVE_DECISION_FORBIDDEN` | 403 | Caller is not the current approver or HR |
| `LEAVE_SELF_APPROVAL` | 403 | Caller is the request's employee |
| `LEAVE_CANCEL_FORBIDDEN` | 403 | Caller is neither owner nor HR |
| `LEAVE_NOT_FOUND` | 404 | Unknown or cross-tenant request |
| `HOLIDAY_NOT_FOUND` | 404 | Unknown or cross-tenant holiday |
| `LEAVE_OVERLAP` | 409 | Overlaps a pending or approved request |
| `LEAVE_NOT_PENDING` | 409 | Request is already terminal |
| `LEAVE_STEP_NOT_PENDING` | 409 | Another actor decided the step first |
| `LEAVE_NOT_CANCELLABLE` | 409 | Request is rejected or already cancelled |
| `HOLIDAY_EXISTS` | 409 | A holiday already exists on that date |

Validation failures keep the existing `VALIDATION_ERROR` shape with field
paths.

## 13. Testing strategy

**Unit**

- `workingDays`: weekends, single-day ranges, holidays inside and outside the
  range, holiday sets, reversed ranges.
- `leave.workflow`: chain construction for manager/no-manager/self-manager
  cases; current-step selection; approve/reject/HR-override transitions.
- Leave schema: decision comment bounds, cancel schema, holiday schema, real
  date validation.
- Leave DTO: `currentStage`, `canDecide`, and approval mapping.
- Payroll calculator: holiday-aware working days and unpaid fractions; full
  month gross unchanged.

**Integration**

- Employee manager assignment: valid, cross-tenant, self, direct-report cycle.
- Submit creates the expected chain; no-manager requests start at HR.
- Manager approve advances to HR; manager reject finalizes.
- HR override approves at the manager tier and finalizes.
- Self-approval is blocked for HR.
- Manager sees own plus direct reports only; `awaiting=me` returns the right
  queue; `employeeId` is ignored for non-HR.
- Cancel pending and approved; cancel rejected returns 409.
- Holiday CRUD, duplicate date, year filter, and tenant isolation.
- Leave `totalDays` excludes weekends and holidays.
- Payroll proration with a holiday in the period.
- RLS tests for `leave_approval_steps` and `holidays`.
- Updated existing leave assertions for working-day `totalDays`.

**Fixtures**

The new integration suite owns UUID prefixes `b2c3d4e5-0001-...` and
`b2c3d4e5-0002-...` to avoid collisions with `payroll.integration.test.ts`
(`cccccccc`/`dddddddd`/`eeeeeeee`/`ffffffff`) and
`attendanceGeo.integration.test.ts` (`a1b2c3d4-0001-...`/`a1b2c3d4-0002-...`).

## 14. Rollout and compatibility

- One migration: `20261115120000_leave_approval_holidays`. It adds the enums,
  `employees.manager_id`, `leave_approval_steps`, `holidays`, the cancellation
  columns, indexes, RLS policies, grants, and the pending-request backfill.
- Existing requests stay valid. Pending requests gain an HR step; terminal
  requests keep empty approval arrays.
- `PATCH /:id/review` is replaced by `PATCH /:id/decision`; the web client,
  integration tests, and README are updated together.
- Existing `totalDays` assertions that assumed calendar days are updated to
  working-day expectations.
- No data is deleted and no existing column changes type.

## 15. Future work

- Leave balances, accrual, carry-over, and balance checks at submission.
- Half-day and hourly leave.
- Configurable multi-step policies per leave type.
- Manager delegation and out-of-office routing.
- Notifications through email or in-app delivery.
- Auto-creating `ON_LEAVE` attendance records for approved leave.
