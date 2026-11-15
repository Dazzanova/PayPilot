# Attendance System — Design

**Date:** 2026-11-14
**Status:** Approved for planning
**Scope:** Milestone 4 — geo/device-aware clock-in and timesheet export

## 1. Summary

Extend the existing attendance feature with:

- Optional geofence enforcement against one or more office locations per
  organization.
- Latitude, longitude, accuracy, nearest office, and geofence result captured on
  clock-in and clock-out.
- Device identity capture with a non-blocking "new device" flag.
- Organization-timezone-aware work dates and exported timestamps.
- A CSV timesheet export for HR, managers, and employees.

The existing one-record-per-employee-per-day model, self-service punch endpoints,
HR upsert, tenant-scoped list, and status summary remain intact. Organizations
that do not configure geofencing keep working exactly as they do today.

Out of scope for this stage: multiple punches or breaks per day, biometric
verification, IP allowlists, offline punch queues, payroll consuming timesheet
hours, and the leave approval engine.

## 2. Goals and non-goals

**Goals**

- Let HR define multiple office locations with a radius and enable enforcement
  per organization.
- Record where a punch happened and whether it was inside an allowed office.
- Flag punches from devices an employee has not used before without locking
  anyone out.
- Make "today" and exported times correct for the organization's timezone.
- Export a date-bounded timesheet as CSV with role-appropriate scope.
- Preserve tenant isolation through RLS and tenant-scoped service queries.
- Keep every existing attendance request and response backward compatible.

**Non-goals**

- Multiple check-ins/check-outs or break segments per day.
- Trusted-device enrollment or blocking unknown devices.
- Biometrics, NFC, QR, or hardware terminal integration.
- Offline punches, background sync, or mobile SDKs.
- Per-office shift schedules, overtime, or timesheet approval.
- Feeding timesheet hours into payroll calculations.
- A holiday calendar or leave approval workflow.

## 3. Current state

`apps/api/src/features/attendance/` provides:

- `POST /api/attendance/punch` for self-service `in`/`out` with an optional
  `workDate` and `notes`.
- `POST /api/attendance/records` for HR upsert.
- `GET /api/attendance` with `workDate`, `from`, `to`, `employeeId`, `status`,
  pagination, and a status summary.
- Role behavior: all roles can punch; employees and managers are restricted to
  their own linked employee record; HR sees all records.

`AttendanceRecord` is unique on `(employeeId, workDate)` and stores `status`,
`checkInTime`, `checkOutTime`, and `notes`. There are no location, office,
device, or export fields.

`workDate` defaults to `new Date().toISOString().slice(0, 10)`, which is UTC
today. `Organization.timezone` exists and is already returned by the auth
payload, but attendance does not use it.

`apps/web/src/pages/AttendancePage.tsx` renders the day's records and punch
buttons. `apps/web/src/lib/attendance.ts` exposes `listAttendance` and
`punchAttendance`. CSV generation already exists in
`apps/api/src/features/payrollImport/export.ts` with the injection-safe
`safeCsvCell` helper.

## 4. Decisions

| Decision | Choice |
|---|---|
| Geofence strictness | Capture metadata always; block only when the organization enables enforcement and the punch is outside an allowed office. |
| Office model | Multiple `OfficeLocation` rows per organization, with an optional per-employee assignment. |
| Device handling | Capture device ID, label, and user-agent hash; flag first use per employee; never block. |
| Timesheet shape | CSV, one row per attendance record, date-range bounded. |
| Timezone | Use `Organization.timezone` for default work dates and exported times; store instants in UTC. |
| Punch model | One check-in/check-out pair per employee per day; attach metadata to the existing record. |
| Office admin UI | HR-only panel on the existing Attendance page; `SettingsPage.tsx` is not edited. |
| Storage shape | Denormalized snapshot columns on `AttendanceRecord` plus an `OfficeLocation` table. |

## 5. Architecture

```
POST /attendance/punch
  ├─ resolve employee + org timezone + geofence setting
  ├─ evaluate geofence (pure haversine module)
  │    ├─ nearest allowed office
  │    ├─ inside/outside/not applicable
  │    └─ reject when enforcement is on and the punch is not allowed
  ├─ flag new device (tenant-scoped prior-use lookup)
  └─ write AttendanceRecord + audit log

GET /attendance/timesheet
  ├─ role-scoped query over AttendanceRecord
  ├─ format times in Organization.timezone
  └─ buildTimesheetCsv (pure module + safeCsvCell)
```

New pure modules:

- `apps/api/src/features/attendance/attendance.geo.ts` — haversine distance,
  candidate-office selection, and geofence evaluation.
- `apps/api/src/features/attendance/attendance.csv.ts` — timesheet row mapping
  and CSV assembly.
- `apps/api/src/lib/timezone.ts` — `todayInTimeZone` and
  `formatDateTimeInTimeZone` with a UTC fallback for invalid zones.

Keeping distance math and CSV formatting pure mirrors the existing payroll
engine pattern and keeps them unit-testable without a database.

## 6. Data model

### 6.1 GeofenceStatus enum

```prisma
enum GeofenceStatus {
  NOT_APPLICABLE
  INSIDE
  OUTSIDE
}
```

`NOT_APPLICABLE` means no location was supplied, no office was configured, or
the accuracy was too poor to evaluate while enforcement was off.

### 6.2 OfficeLocation

| Column | Type | Default | Meaning |
|---|---|---|---|
| `id` | `String @id` | uuid | Identifier |
| `organization_id` | `String` | — | Tenant |
| `name` | `String @db.VarChar(120)` | — | Human-readable site name |
| `latitude` | `Decimal @db.Decimal(9,6)` | — | WGS-84 latitude |
| `longitude` | `Decimal @db.Decimal(9,6)` | — | WGS-84 longitude |
| `radius_meters` | `Int` | `150` | Inclusive allowed radius |
| `is_active` | `Boolean` | `true` | Soft enable/disable |
| `created_at`, `updated_at` | `DateTime` | now | Timestamps |

Constraints:

- Unique `(organization_id, name)`.
- Index `(organization_id, is_active)`.
- FK `organization_id → organizations.id ON DELETE CASCADE`.
- No hard delete endpoint; deactivation preserves historical references.

### 6.3 Organization

Add `geofence_enabled Boolean @default(false) @map("geofence_enabled")`.

### 6.4 Employee

Add optional `office_location_id String?` with FK
`→ office_locations.id ON DELETE SET NULL` and index
`(organization_id, office_location_id)`.

Assignment semantics:

- Assigned employee: only that office is a candidate.
- Unassigned employee: every active office in the organization is a candidate.

### 6.5 AttendanceRecord

Add nullable columns:

| Column | Type | Meaning |
|---|---|---|
| `check_in_latitude` | `Decimal? @db.Decimal(9,6)` | Clock-in latitude |
| `check_in_longitude` | `Decimal? @db.Decimal(9,6)` | Clock-in longitude |
| `check_in_accuracy_meters` | `Decimal? @db.Decimal(8,2)` | Reported accuracy |
| `check_in_office_id` | `String?` | Nearest candidate office |
| `check_out_latitude` | `Decimal? @db.Decimal(9,6)` | Clock-out latitude |
| `check_out_longitude` | `Decimal? @db.Decimal(9,6)` | Clock-out longitude |
| `check_out_accuracy_meters` | `Decimal? @db.Decimal(8,2)` | Reported accuracy |
| `check_out_office_id` | `String?` | Nearest candidate office |
| `geofence_status` | `GeofenceStatus` default `NOT_APPLICABLE` | Clock-in result |
| `check_out_geofence_status` | `GeofenceStatus` default `NOT_APPLICABLE` | Clock-out result |
| `device_id` | `String? @db.VarChar(128)` | Client device identifier |
| `device_label` | `String? @db.VarChar(120)` | Friendly device name |
| `device_user_agent_hash` | `String? @db.VarChar(64)` | SHA-256 of the user agent |
| `is_new_device` | `Boolean` default `false` | First use of the device by this employee |

Office FKs use `ON DELETE SET NULL`. Add index
`(organization_id, is_new_device)` and `(organization_id, geofence_status)` to
support the flagged filter.

Device fields describe the clock-in device. Clock-out location is recorded, but
a clock-out from a different device is noted only in the audit log rather than
overwriting the clock-in device snapshot.

### 6.6 RLS and grants

Enable and force row-level security on `office_locations` and add policies
matching the existing tables:

- `office_locations_app_select`, `_insert`, `_update`, `_delete` using
  `organization_id = public.paypilot_current_organization_id()`.
- `office_locations_migrator_all` with `USING (true) WITH CHECK (true)`.
- `GRANT SELECT, INSERT, UPDATE, DELETE ON public.office_locations TO paypilot_app;`

No new grants are needed on `attendance_records` or `employees` because the
table-level grants already cover new columns.

`organizations` is deliberately read-only for the runtime role, and an existing
RLS test asserts that tenants cannot edit their organization record. To keep
that guarantee while allowing the geofence toggle:

- `REVOKE UPDATE ON public.organizations FROM paypilot_app`.
- `GRANT UPDATE (geofence_enabled, updated_at) ON public.organizations TO paypilot_app`.
- Add `organizations_app_update_geofence` with
  `USING (id = public.paypilot_current_organization_id())` and the matching
  `WITH CHECK`.

This lets `PATCH /attendance/settings` change only the flag (and Prisma's
automatic `updated_at`) while any other tenant update remains denied.

## 7. Punch and geofence rules

### 7.1 Punch request

`POST /api/attendance/punch` accepts the existing fields plus:

```json
{
  "action": "in",
  "workDate": "2026-11-14",
  "notes": "On site",
  "location": {
    "latitude": 19.07609,
    "longitude": 72.877426,
    "accuracyMeters": 18.5
  },
  "device": {
    "id": "b0f1c0de-6f0f-4f0e-9a9e-2f6c1f9d3a11",
    "label": "Linux · Desktop"
  }
}
```

Validation:

- `latitude` between -90 and 90.
- `longitude` between -180 and 180.
- `accuracyMeters` between 0 and 100000, optional.
- Latitude and longitude must be supplied together.
- `device.id` 8–128 characters, `[A-Za-z0-9._:-]`.
- `device.label` up to 120 characters, optional.
- `location` and `device` are optional, so older clients keep working.

### 7.2 Candidate offices

1. Load `Organization.geofenceEnabled` and the employee's
   `officeLocationId`.
2. If the employee is assigned, candidates = that office when active.
3. Otherwise candidates = all active offices in the organization.
4. If there are no candidates, the result is `NOT_APPLICABLE` and enforcement
   cannot block the punch.

### 7.3 Distance and result

Distance uses the haversine formula on WGS-84 coordinates:

```
a = sin²(Δφ/2) + cos φ1 · cos φ2 · sin²(Δλ/2)
d = 2 · R · atan2(√a, √(1−a)),  R = 6371000 m
```

The nearest candidate office wins. Distance is rounded to two decimals for
storage and messages.

Evaluation order:

1. No location supplied:
   - enforcement on and candidates exist → `422 LOCATION_REQUIRED`
   - otherwise → `NOT_APPLICABLE`
2. `accuracyMeters > 200`:
   - enforcement on → `422 LOCATION_ACCURACY_TOO_LOW`
   - otherwise → `NOT_APPLICABLE` (coordinates are still stored)
3. Nearest distance `<= radiusMeters` → `INSIDE`
4. Nearest distance `> radiusMeters`:
   - enforcement on → `422 OUTSIDE_GEOFENCE` with the office name and distance
   - otherwise → `OUTSIDE` (accepted and stored)

The 200 m accuracy ceiling is a constant in this stage, not a per-organization
setting. It prevents an obviously coarse fix from satisfying a tight radius.

### 7.4 Device flag

When `device.id` is supplied:

- Look for an earlier `AttendanceRecord` for the same `organizationId` and
  `employeeId` with the same `deviceId`, excluding the current record.
- If none exists → `isNewDevice = true`.
- Store `deviceId`, `deviceLabel`, and `sha256(user-agent)` when the request
  includes a user agent.
- Device presence never blocks a punch.

The flag is computed at clock-in. Clock-out does not change the record's device
snapshot.

### 7.5 Audit

Punch audit metadata adds:

- `geofenceStatus`, `officeId`, `distanceMeters`, `accuracyMeters` for the
  action being performed
- `isNewDevice` and `deviceLabel` on clock-in

Office and settings mutations use:

- `attendance.office_created`
- `attendance.office_updated`
- `attendance.geofence_updated`
- `attendance.employee_office_assigned`

## 8. Timezone handling

`Organization.timezone` drives:

- the default `workDate` when the punch omits one
- the formatted check-in/check-out values in the CSV export

Stored timestamps remain UTC instants. `workDate` remains a `@db.Date`.

Helpers in `apps/api/src/lib/timezone.ts`:

- `todayInTimeZone(timeZone: string, now = new Date()): string` — returns
  `YYYY-MM-DD` using `Intl.DateTimeFormat('en-CA', { timeZone, ... })` or
  `formatToParts`.
- `formatDateTimeInTimeZone(date: Date, timeZone: string): string` — returns
  `YYYY-MM-DD HH:mm` in the organization's zone.
- Both fall back to `UTC` when the stored zone is invalid.

Existing records keep their stored `workDate`; nothing is recomputed.

## 9. API

All endpoints remain under `/api/attendance` and require authentication.

### 9.1 Offices

`GET /api/attendance/offices`

- All roles may read.
- Non-HR roles receive active offices only; HR receives active and inactive.
- Response:

```json
{
  "offices": [
    {
      "id": "uuid",
      "name": "Mumbai HQ",
      "latitude": "19.076090",
      "longitude": "72.877426",
      "radiusMeters": 150,
      "isActive": true,
      "assignedEmployees": 12,
      "createdAt": "2026-11-14T05:00:00.000Z",
      "updatedAt": "2026-11-14T05:00:00.000Z"
    }
  ]
}
```

`POST /api/attendance/offices` — HR only

```json
{
  "name": "Mumbai HQ",
  "latitude": 19.07609,
  "longitude": 72.877426,
  "radiusMeters": 150
}
```

- `name` trimmed, 1–120 characters, unique per organization.
- `radiusMeters` integer 25–5000.
- Returns `201` with the created office.

`PATCH /api/attendance/offices/:id` — HR only

- Accepts any subset of `name`, `latitude`, `longitude`, `radiusMeters`,
  `isActive`.
- Cross-tenant or unknown ids return `404 OFFICE_NOT_FOUND`.
- Returns the updated office.

No `DELETE` endpoint. Deactivate with `isActive: false`.

### 9.2 Settings

`GET /api/attendance/settings` — HR only

```json
{ "geofenceEnabled": false, "timezone": "Asia/Kolkata" }
```

`PATCH /api/attendance/settings` — HR only

```json
{ "geofenceEnabled": true }
```

Returns the updated settings and writes an audit entry.

### 9.3 Employee office assignment

`PATCH /api/attendance/employees/:employeeId/office` — HR only

```json
{ "officeLocationId": "uuid-or-null" }
```

- Validates the employee and office both belong to the caller's organization.
- `null` clears the assignment.
- Returns `{ employeeId, officeLocationId }`.

### 9.4 Attendance list additions

`GET /api/attendance` gains:

- `flaggedOnly=true` — matches `isNewDevice = true OR geofenceStatus = OUTSIDE`.
  The summary still ignores this filter so the breakdown remains meaningful.
- `from`/`to` remain supported; when both are present the range must not exceed
  92 days.

Each record DTO adds:

```json
{
  "officeName": "Mumbai HQ",
  "geofenceStatus": "INSIDE",
  "checkOutGeofenceStatus": "NOT_APPLICABLE",
  "isNewDevice": false,
  "deviceLabel": "Linux · Desktop"
}
```

Raw coordinates and device IDs are not returned by the list endpoint.

### 9.5 Timesheet export

`GET /api/attendance/timesheet?from=YYYY-MM-DD&to=YYYY-MM-DD&employeeId=&status=`

Validation:

- `from` and `to` are required real dates.
- `from <= to`.
- Inclusive range at most 92 days.
- `employeeId` and `status` optional.
- Non-HR callers are forced to their own linked employee, matching the list
  endpoint. A non-HR caller without a linked employee receives an empty CSV.
- More than 50,000 matching rows → `422 TIMESHEET_TOO_LARGE`.

Ordering: `workDate` ascending, then `employeeNumber` ascending.

Response:

- `Content-Type: text/csv; charset=utf-8`
- `Content-Disposition: attachment; filename="timesheet-<from>-<to>.csv"`
- Columns:

```
employee_number, employee_name, department, work_date, status,
check_in, check_out, hours_worked, office, geofence_status,
new_device, device_label, notes
```

- `check_in` and `check_out` are `YYYY-MM-DD HH:mm` in the organization zone,
  blank when null.
- `hours_worked` is `(checkOut - checkIn) / 3600000` rounded to two decimals,
  blank unless both times exist.
- `new_device` is `true` or `false`.
- `office` is the clock-in office name or blank.
- Every cell passes through `safeCsvCell` to prevent spreadsheet formula
  injection.

The route returns `{ file: { content, contentType, filename } }` so
`tenantRouteHandler` sends it only after the transaction commits.

### 9.6 Error codes

| Code | Status | When |
|---|---|---|
| `VALIDATION_ERROR` | 400 | Invalid body, query, range, or office fields |
| `INSUFFICIENT_PERMISSIONS` | 403 | Non-HR calls an HR-only endpoint |
| `OFFICE_NOT_FOUND` | 404 | Unknown or cross-tenant office |
| `EMPLOYEE_NOT_FOUND` | 404 | Unknown or cross-tenant employee |
| `EMPLOYEE_PROFILE_NOT_FOUND` | 404 | Punching user has no linked employee |
| `LOCATION_REQUIRED` | 422 | Enforcement on and no location supplied |
| `LOCATION_ACCURACY_TOO_LOW` | 422 | Enforcement on and accuracy worse than 200 m |
| `OUTSIDE_GEOFENCE` | 422 | Enforcement on and outside every allowed office |
| `TIMESHEET_TOO_LARGE` | 422 | More than 50,000 rows |
| `ALREADY_CLOCKED_IN`, `NOT_CLOCKED_IN`, `ALREADY_CLOCKED_OUT` | 409 | Existing punch guards |

`OUTSIDE_GEOFENCE` and `LOCATION_ACCURACY_TOO_LOW` include the nearest office
name and distance where available so the UI can explain the rejection.

## 10. UI

### 10.1 Attendance page

- Default `workDate` uses the organization timezone from `useAuth()`.
- Punch flow:
  1. Read or create a device identity in `localStorage` under
     `paypilot.device.id`; derive a friendly label once and store it under
     `paypilot.device.label`.
  2. Request `navigator.geolocation.getCurrentPosition` with
     `{ enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }`.
  3. Send location when available; otherwise send only the device.
  4. Surface `LOCATION_REQUIRED`, `LOCATION_ACCURACY_TOO_LOW`, and
     `OUTSIDE_GEOFENCE` messages inline. Other geolocation failures do not block
     a punch when enforcement is off.
- Table adds office, geofence, and new-device badges.
- HR-only **Flagged only** toggle.
- HR-only **Timesheet** control with `from`/`to` date inputs defaulting to the
  current month and a download button.

### 10.2 Locations & Geofence panel

An HR-only panel or modal on the Attendance page:

- Geofence enforcement toggle with a short explanation that blocking applies to
  both clock-in and clock-out.
- Office list showing name, radius, active state, and assigned employee count.
- Create/edit form with name, latitude, longitude, radius, and active state.
- **Use my current location** button that fills latitude/longitude from the
  browser.
- Deactivate/reactivate action.
- **Assign employees** modal listing organization employees with their current
  assignment and a select per employee (or a searchable multi-select).

`SettingsPage.tsx` is not edited. No new route or sidebar entry is required.

### 10.3 Types and API client

`apps/web/src/types/index.ts` adds:

- `GeofenceStatus`
- `OfficeLocationDto`, `AttendanceSettingsDto`
- New optional fields on `AttendanceRecordDto`
- Punch request types for `location` and `device`

`apps/web/src/lib/attendance.ts` adds:

- `listOffices`, `createOffice`, `updateOffice`
- `getAttendanceSettings`, `updateAttendanceSettings`
- `assignEmployeeOffice`
- `downloadTimesheet` using the existing `api.download` helper

## 11. Migration and compatibility

New migration `prisma/migrations/20261114120000_attendance_geo_device/`:

1. Create the `GeofenceStatus` enum.
2. Create `office_locations` with constraints and indexes.
3. Add `organizations.geofence_enabled` with default `false`.
4. Add `employees.office_location_id` with FK and index.
5. Add the attendance columns with defaults:
   - `geofence_status = 'NOT_APPLICABLE'`
   - `check_out_geofence_status = 'NOT_APPLICABLE'`
   - `is_new_device = false`
6. Enable/force RLS on `office_locations`, add app and migrator policies, and
   grant table privileges to `paypilot_app`.
7. Revoke table-level UPDATE on `organizations` from `paypilot_app`, grant
   column-level UPDATE on `geofence_enabled` and `updated_at`, and add the
   `organizations_app_update_geofence` policy.

Existing attendance rows are not rewritten. Existing clients that omit
`location` and `device` behave exactly as before. Organizations with
`geofenceEnabled = false` never reject a punch for location reasons.

Documentation updates:

- Mark milestone 4 complete in `README.md` and remove the stale claim that
  attendance remains a demo view.
- Document office setup, geofence enforcement, device flags, and the timesheet
  export in the attendance section.

## 12. Security and privacy

- Every office, settings, assignment, list, and export query is scoped by
  `organizationId`; cross-tenant identifiers return 404.
- RLS on `office_locations` prevents direct cross-tenant reads even outside the
  service layer.
- Raw coordinates and device IDs are exposed only to HR through office endpoints
  and are omitted from the employee-facing list response.
- Coordinates are snapshots for attendance review, not continuous tracking.
- All mutations are audited with actor, tenant, entity, and relevant metadata.
- CSV output is injection-safe via `safeCsvCell`.

## 13. Testing

### 13.1 Unit tests

**Schema**

- Valid and invalid latitude/longitude ranges.
- Latitude without longitude is rejected.
- Accuracy bounds.
- Device ID length and character rules.
- Office radius bounds and name length.
- Timesheet range validation (`from > to`, more than 92 days).

**Geofence (`attendance.geo.test.ts`)**

- Haversine distance against known coordinate pairs.
- Inside, outside, and exact-radius boundary.
- Nearest-office selection with overlapping offices.
- Assigned office restricts candidates.
- No candidates → `NOT_APPLICABLE`.
- Enforcement off accepts outside and records `OUTSIDE`.
- Enforcement on rejects missing location, poor accuracy, and outside.
- Poor accuracy with enforcement off records `NOT_APPLICABLE`.

**Timezone (`timezone.test.ts`)**

- `todayInTimeZone` around a UTC date boundary for `Asia/Kolkata`,
  `America/New_York`, and `UTC`.
- `formatDateTimeInTimeZone` produces `YYYY-MM-DD HH:mm`.
- Invalid zone falls back to UTC.

**CSV (`attendance.csv.test.ts`)**

- Header order and row values.
- Blank check-in/check-out and hours.
- Two-decimal hours.
- Timezone-formatted times.
- Formula-injection values are prefixed.
- CRLF line endings.

### 13.2 Integration tests

- Existing punch/list/upsert behavior is unchanged without metadata.
- Punch with an inside location stores office and `INSIDE`.
- Punch with an outside location and enforcement off stores `OUTSIDE` and
  succeeds.
- Punch with an outside location and enforcement on returns
  `422 OUTSIDE_GEOFENCE`.
- Punch with enforcement on and no location returns `422 LOCATION_REQUIRED`.
- Punch with poor accuracy and enforcement on returns
  `422 LOCATION_ACCURACY_TOO_LOW`.
- First punch from a device sets `isNewDevice = true`; the next punch from the
  same device sets `false`.
- Clock-out records check-out location and result without changing clock-in
  device fields.
- Punch uses the organization timezone for the default work date.
- Office create/list/update is HR-only; employees and managers get 403.
- Cross-tenant office reads and writes return 404 and persist nothing.
- Deactivating an office keeps historical records and removes it from candidate
  selection.
- Employee office assignment restricts geofence candidates.
- `flaggedOnly` returns new-device and outside records only.
- Timesheet export:
  - HR exports all employees in range.
  - Manager/employee export only their own records.
  - Non-HR without a linked employee gets an empty CSV.
  - Columns, order, timezone formatting, and filename are correct.
  - Range and row-cap errors return 422.
  - CSV formula injection is neutralized.
- Direct SQL access to `office_locations` without tenant context returns no rows.
- Existing 216 unit and 360 integration tests still pass.

### 13.3 Manual verification

- Enable geofencing, create an office, and confirm an in-range punch succeeds.
- Move the simulated location outside the radius and confirm the rejection
  message names the office and distance.
- Disable geofencing and confirm the same punch succeeds and is marked outside.
- Punch from a second browser profile and confirm the new-device flag.
- Export a timesheet in a non-UTC organization and confirm the times and work
  dates match the organization zone.
- Confirm the three protected pages remain unstaged.

## 14. Limitations

- One check-in/check-out pair per day; no breaks or multiple shifts.
- Geofencing trusts client-reported coordinates and accuracy. It is a policy
  aid, not tamper-proof proof of presence.
- The 200 m accuracy ceiling is fixed in this stage.
- Device identity is a client-generated ID in `localStorage`; clearing storage
  looks like a new device.
- Clock-out from a different device is audited but does not replace the
  clock-in device snapshot.
- Timesheet export is CSV only, capped at 92 days and 50,000 rows.
- No timesheet approval, overtime, or payroll integration.
- Office assignment has no bulk import; it is managed one employee at a time in
  the panel.
