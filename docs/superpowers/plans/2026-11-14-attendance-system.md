# Attendance System Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add optional geofence enforcement, device-aware punches, organization-timezone handling, and a role-scoped timesheet CSV export to the existing attendance feature.

**Architecture:** Keep the existing one-record-per-employee-per-day model and attach location/device snapshots to `AttendanceRecord`. Add a tenant-scoped `OfficeLocation` table and an organization-level `geofenceEnabled` flag. Pure modules handle haversine/geofence evaluation, timezone formatting, and CSV assembly; services handle persistence and audit logging.

**Tech Stack:** TypeScript, Express, Zod, Prisma/PostgreSQL with RLS, Node test runner, React, Tailwind, Vite.

---

## Task 1: Database schema and migration

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20261114120000_attendance_geo_device/migration.sql`
- Test: `npm run prisma:validate` plus integration suites in later tasks

- [ ] **Step 1: Add the enum and model fields to `prisma/schema.prisma`**

Add the enum after `AttendanceStatus`:

```prisma
enum GeofenceStatus {
  NOT_APPLICABLE
  INSIDE
  OUTSIDE
}
```

Add `geofenceEnabled` to `Organization` directly after the `timezone` field, and
add the reverse relation after `payrollProfessionalTaxSlabs`:

```prisma
  geofenceEnabled Boolean @default(false) @map("geofence_enabled")
```

```prisma
  officeLocations                OfficeLocation[]
```

Add the assignment field to `Employee` after `esiApplicable`, the relation after
`payrollImportRecords`, and the index after `@@index([departmentId])`:

```prisma
  officeLocationId String? @map("office_location_id")
```

```prisma
  officeLocation       OfficeLocation?         @relation(fields: [officeLocationId], references: [id], onDelete: SetNull)
```

```prisma
  @@index([organizationId, officeLocationId])
```

Add the new model after the closing brace of `AttendanceRecord`:

```prisma
model OfficeLocation {
  id             String   @id @default(uuid())
  organizationId String   @map("organization_id")
  name           String   @db.VarChar(120)
  latitude       Decimal  @db.Decimal(9, 6)
  longitude      Decimal  @db.Decimal(9, 6)
  radiusMeters   Int      @default(150) @map("radius_meters")
  isActive       Boolean  @default(true) @map("is_active")
  createdAt      DateTime @default(now()) @map("created_at")
  updatedAt      DateTime @updatedAt @map("updated_at")

  organization          Organization       @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  employees             Employee[]
  attendanceCheckIns    AttendanceRecord[] @relation("AttendanceCheckInOffice")
  attendanceCheckOuts   AttendanceRecord[] @relation("AttendanceCheckOutOffice")

  @@unique([organizationId, name])
  @@index([organizationId, isActive])
  @@map("office_locations")
}
```

Add the new columns to `AttendanceRecord` after `notes`, the relations after
`employee`, and the indexes after `@@index([organizationId, workDate])`:

```prisma
  checkInLatitude        Decimal?       @map("check_in_latitude") @db.Decimal(9, 6)
  checkInLongitude       Decimal?       @map("check_in_longitude") @db.Decimal(9, 6)
  checkInAccuracyMeters  Decimal?       @map("check_in_accuracy_meters") @db.Decimal(8, 2)
  checkInOfficeId        String?        @map("check_in_office_id")
  checkOutLatitude       Decimal?       @map("check_out_latitude") @db.Decimal(9, 6)
  checkOutLongitude      Decimal?       @map("check_out_longitude") @db.Decimal(9, 6)
  checkOutAccuracyMeters Decimal?       @map("check_out_accuracy_meters") @db.Decimal(8, 2)
  checkOutOfficeId       String?        @map("check_out_office_id")
  geofenceStatus         GeofenceStatus @default(NOT_APPLICABLE) @map("geofence_status")
  checkOutGeofenceStatus GeofenceStatus @default(NOT_APPLICABLE) @map("check_out_geofence_status")
  deviceId               String?        @map("device_id") @db.VarChar(128)
  deviceLabel            String?        @map("device_label") @db.VarChar(120)
  deviceUserAgentHash    String?        @map("device_user_agent_hash") @db.VarChar(64)
  isNewDevice            Boolean        @default(false) @map("is_new_device")
```

```prisma
  checkInOffice  OfficeLocation? @relation("AttendanceCheckInOffice", fields: [checkInOfficeId], references: [id], onDelete: SetNull)
  checkOutOffice OfficeLocation? @relation("AttendanceCheckOutOffice", fields: [checkOutOfficeId], references: [id], onDelete: SetNull)
```

```prisma
  @@index([organizationId, isNewDevice])
  @@index([organizationId, geofenceStatus])
```

- [ ] **Step 2: Create the migration SQL**

Create `prisma/migrations/20261114120000_attendance_geo_device/migration.sql`:

```sql
-- CreateEnum
CREATE TYPE "GeofenceStatus" AS ENUM ('NOT_APPLICABLE', 'INSIDE', 'OUTSIDE');

-- AlterTable
ALTER TABLE "organizations"
ADD COLUMN "geofence_enabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "office_locations" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "latitude" DECIMAL(9,6) NOT NULL,
    "longitude" DECIMAL(9,6) NOT NULL,
    "radius_meters" INTEGER NOT NULL DEFAULT 150,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "office_locations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "office_locations_organization_id_name_key"
ON "office_locations"("organization_id", "name");

-- CreateIndex
CREATE INDEX "office_locations_organization_id_is_active_idx"
ON "office_locations"("organization_id", "is_active");

-- AddForeignKey
ALTER TABLE "office_locations"
ADD CONSTRAINT "office_locations_organization_id_fkey"
FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "employees"
ADD COLUMN "office_location_id" TEXT;

-- CreateIndex
CREATE INDEX "employees_organization_id_office_location_id_idx"
ON "employees"("organization_id", "office_location_id");

-- AddForeignKey
ALTER TABLE "employees"
ADD CONSTRAINT "employees_office_location_id_fkey"
FOREIGN KEY ("office_location_id") REFERENCES "office_locations"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "attendance_records"
ADD COLUMN "check_in_latitude" DECIMAL(9,6),
ADD COLUMN "check_in_longitude" DECIMAL(9,6),
ADD COLUMN "check_in_accuracy_meters" DECIMAL(8,2),
ADD COLUMN "check_in_office_id" TEXT,
ADD COLUMN "check_out_latitude" DECIMAL(9,6),
ADD COLUMN "check_out_longitude" DECIMAL(9,6),
ADD COLUMN "check_out_accuracy_meters" DECIMAL(8,2),
ADD COLUMN "check_out_office_id" TEXT,
ADD COLUMN "geofence_status" "GeofenceStatus" NOT NULL DEFAULT 'NOT_APPLICABLE',
ADD COLUMN "check_out_geofence_status" "GeofenceStatus" NOT NULL DEFAULT 'NOT_APPLICABLE',
ADD COLUMN "device_id" VARCHAR(128),
ADD COLUMN "device_label" VARCHAR(120),
ADD COLUMN "device_user_agent_hash" VARCHAR(64),
ADD COLUMN "is_new_device" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "attendance_records_organization_id_is_new_device_idx"
ON "attendance_records"("organization_id", "is_new_device");

-- CreateIndex
CREATE INDEX "attendance_records_organization_id_geofence_status_idx"
ON "attendance_records"("organization_id", "geofence_status");

-- AddForeignKey
ALTER TABLE "attendance_records"
ADD CONSTRAINT "attendance_records_check_in_office_id_fkey"
FOREIGN KEY ("check_in_office_id") REFERENCES "office_locations"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_records"
ADD CONSTRAINT "attendance_records_check_out_office_id_fkey"
FOREIGN KEY ("check_out_office_id") REFERENCES "office_locations"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

-- Row-level security for office_locations
ALTER TABLE public.office_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.office_locations FORCE ROW LEVEL SECURITY;

CREATE POLICY office_locations_app_select ON public.office_locations
  FOR SELECT TO paypilot_app
  USING (organization_id = public.paypilot_current_organization_id());
CREATE POLICY office_locations_app_insert ON public.office_locations
  FOR INSERT TO paypilot_app
  WITH CHECK (organization_id = public.paypilot_current_organization_id());
CREATE POLICY office_locations_app_update ON public.office_locations
  FOR UPDATE TO paypilot_app
  USING (organization_id = public.paypilot_current_organization_id())
  WITH CHECK (organization_id = public.paypilot_current_organization_id());
CREATE POLICY office_locations_app_delete ON public.office_locations
  FOR DELETE TO paypilot_app
  USING (organization_id = public.paypilot_current_organization_id());

CREATE POLICY office_locations_migrator_all ON public.office_locations
  FOR ALL TO paypilot_migrator USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.office_locations TO paypilot_app;

-- Organizations are read-only for the runtime role except for the geofence
-- flag. Column-level grants keep the existing "tenants cannot edit their
-- organization record" guarantee while allowing the settings endpoint.
REVOKE UPDATE ON public.organizations FROM paypilot_app;
GRANT UPDATE (geofence_enabled, updated_at) ON public.organizations TO paypilot_app;

CREATE POLICY organizations_app_update_geofence ON public.organizations
  FOR UPDATE TO paypilot_app
  USING (id = public.paypilot_current_organization_id())
  WITH CHECK (id = public.paypilot_current_organization_id());
```

- [ ] **Step 3: Validate and apply the migration**

Run: `npm run prisma:validate`
Expected: "The schema at prisma/schema.prisma is valid 🚀"

Run: `npm run prisma:generate`
Expected: Prisma Client generated successfully.

Run: `npm run db:migrate`
Expected: `20261114120000_attendance_geo_device` applied with no errors.

- [ ] **Step 4: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/20261114120000_attendance_geo_device
git commit -m "feat(db): add attendance geofence and device metadata"
```

---

## Task 2: Timezone helper

**Files:**
- Create: `apps/api/src/lib/timezone.ts`
- Test: `apps/api/src/lib/timezone.test.ts`

- [ ] **Step 1: Write the failing test**

Create `apps/api/src/lib/timezone.test.ts`:

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDateTimeInTimeZone, todayInTimeZone } from './timezone';

test('todayInTimeZone crosses the UTC date boundary in Asia/Kolkata', () => {
  const now = new Date('2026-11-14T19:00:00.000Z');
  assert.equal(todayInTimeZone('Asia/Kolkata', now), '2026-11-15');
});

test('todayInTimeZone stays on the previous date in America/New_York', () => {
  const now = new Date('2026-11-15T03:00:00.000Z');
  assert.equal(todayInTimeZone('America/New_York', now), '2026-11-14');
});

test('todayInTimeZone returns the UTC date for UTC', () => {
  const now = new Date('2026-11-14T23:30:00.000Z');
  assert.equal(todayInTimeZone('UTC', now), '2026-11-14');
});

test('formatDateTimeInTimeZone formats an instant in the requested zone', () => {
  assert.equal(
    formatDateTimeInTimeZone(new Date('2026-11-14T19:00:00.000Z'), 'Asia/Kolkata'),
    '2026-11-15 00:30'
  );
});

test('formatDateTimeInTimeZone falls back to UTC for an invalid zone', () => {
  assert.equal(
    formatDateTimeInTimeZone(new Date('2026-11-14T19:00:00.000Z'), 'Not/AZone'),
    '2026-11-14 19:00'
  );
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `NODE_ENV=test npx tsx --test src/lib/timezone.test.ts` from `apps/api`
Expected: FAIL because `./timezone` does not exist.

- [ ] **Step 3: Implement the helper**

Create `apps/api/src/lib/timezone.ts`:

```ts
const FALLBACK_ZONE = 'UTC';

function safeTimeZone(timeZone: string): string {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format(new Date());
    return timeZone;
  } catch {
    return FALLBACK_ZONE;
  }
}

function parts(
  date: Date,
  timeZone: string,
  options: Intl.DateTimeFormatOptions
): Intl.DateTimeFormatPart[] {
  return new Intl.DateTimeFormat('en-US', {
    ...options,
    timeZone: safeTimeZone(timeZone),
  }).formatToParts(date);
}

function part(partsList: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes): string {
  return partsList.find((entry) => entry.type === type)?.value ?? '';
}

export function todayInTimeZone(timeZone: string, now: Date = new Date()): string {
  const value = parts(now, timeZone, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return `${part(value, 'year')}-${part(value, 'month')}-${part(value, 'day')}`;
}

export function formatDateTimeInTimeZone(date: Date, timeZone: string): string {
  const value = parts(date, timeZone, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const hour = part(value, 'hour') === '24' ? '00' : part(value, 'hour');
  return `${part(value, 'year')}-${part(value, 'month')}-${part(value, 'day')} ${hour}:${part(value, 'minute')}`;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `NODE_ENV=test npx tsx --test src/lib/timezone.test.ts` from `apps/api`
Expected: 5 passing tests.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/lib/timezone.ts apps/api/src/lib/timezone.test.ts
git commit -m "feat(api): add organization timezone helpers"
```

---

## Task 3: Geofence evaluation module

**Files:**
- Create: `apps/api/src/features/attendance/attendance.geo.ts`
- Test: `apps/api/src/features/attendance/attendance.geo.test.ts`

- [ ] **Step 1: Write the failing test**

Create `apps/api/src/features/attendance/attendance.geo.test.ts`:

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { GeofenceStatus } from '@prisma/client';
import {
  evaluateGeofence,
  haversineMeters,
  MAX_ACCURACY_METERS,
  type GeofenceCandidate,
} from './attendance.geo';

const mumbai: GeofenceCandidate = {
  id: 'office-mumbai',
  name: 'Mumbai HQ',
  latitude: 19.07609,
  longitude: 72.877426,
  radiusMeters: 200,
};

test('haversineMeters returns zero for the same point', () => {
  assert.equal(
    haversineMeters(
      { latitude: 19.07609, longitude: 72.877426 },
      { latitude: 19.07609, longitude: 72.877426 }
    ),
    0
  );
});

test('haversineMeters approximates one thousandth of a degree of latitude', () => {
  const distance = haversineMeters(
    { latitude: 19.07609, longitude: 72.877426 },
    { latitude: 19.07709, longitude: 72.877426 }
  );
  assert.ok(distance > 110 && distance < 113, `unexpected distance ${distance}`);
});

test('evaluateGeofence marks a location inside the nearest office', () => {
  const result = evaluateGeofence({
    location: { latitude: 19.07609, longitude: 72.877426, accuracyMeters: 10 },
    candidates: [mumbai],
    enforcementEnabled: true,
  });
  assert.equal(result.status, GeofenceStatus.INSIDE);
  assert.equal(result.officeId, 'office-mumbai');
  assert.equal(result.officeName, 'Mumbai HQ');
  assert.equal(result.reason, undefined);
});

test('evaluateGeofence marks a location outside and reports rejection under enforcement', () => {
  const result = evaluateGeofence({
    location: { latitude: 19.08, longitude: 72.877426, accuracyMeters: 10 },
    candidates: [mumbai],
    enforcementEnabled: true,
  });
  assert.equal(result.status, GeofenceStatus.OUTSIDE);
  assert.equal(result.reason, 'OUTSIDE_GEOFENCE');
  assert.ok((result.distanceMeters ?? 0) > 200);
});

test('evaluateGeofence accepts outside locations when enforcement is off', () => {
  const result = evaluateGeofence({
    location: { latitude: 0, longitude: 0, accuracyMeters: 10 },
    candidates: [mumbai],
    enforcementEnabled: false,
  });
  assert.equal(result.status, GeofenceStatus.OUTSIDE);
  assert.equal(result.reason, undefined);
});

test('evaluateGeofence selects the nearest of several offices', () => {
  const nearby: GeofenceCandidate = {
    id: 'office-nearby',
    name: 'Nearby Office',
    latitude: 19.077,
    longitude: 72.877426,
    radiusMeters: 200,
  };
  const result = evaluateGeofence({
    location: { latitude: 19.0768, longitude: 72.877426, accuracyMeters: 10 },
    candidates: [mumbai, nearby],
    enforcementEnabled: true,
  });
  assert.equal(result.officeId, 'office-nearby');
  assert.equal(result.status, GeofenceStatus.INSIDE);
});

test('evaluateGeofence requires a location when enforcement is on', () => {
  const result = evaluateGeofence({
    location: null,
    candidates: [mumbai],
    enforcementEnabled: true,
  });
  assert.equal(result.status, GeofenceStatus.NOT_APPLICABLE);
  assert.equal(result.reason, 'LOCATION_REQUIRED');
});

test('evaluateGeofence rejects poor accuracy only when enforcement is on', () => {
  const enforced = evaluateGeofence({
    location: { latitude: 19.07609, longitude: 72.877426, accuracyMeters: MAX_ACCURACY_METERS + 1 },
    candidates: [mumbai],
    enforcementEnabled: true,
  });
  assert.equal(enforced.reason, 'LOCATION_ACCURACY_TOO_LOW');

  const permissive = evaluateGeofence({
    location: { latitude: 19.07609, longitude: 72.877426, accuracyMeters: MAX_ACCURACY_METERS + 1 },
    candidates: [mumbai],
    enforcementEnabled: false,
  });
  assert.equal(permissive.status, GeofenceStatus.NOT_APPLICABLE);
  assert.equal(permissive.reason, undefined);
});

test('evaluateGeofence is not applicable when no office exists', () => {
  const result = evaluateGeofence({
    location: { latitude: 19.07609, longitude: 72.877426, accuracyMeters: 10 },
    candidates: [],
    enforcementEnabled: true,
  });
  assert.equal(result.status, GeofenceStatus.NOT_APPLICABLE);
  assert.equal(result.reason, undefined);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `NODE_ENV=test npx tsx --test src/features/attendance/attendance.geo.test.ts` from `apps/api`
Expected: FAIL because `./attendance.geo` does not exist.

- [ ] **Step 3: Implement the module**

Create `apps/api/src/features/attendance/attendance.geo.ts`:

```ts
import { GeofenceStatus } from '@prisma/client';

export const MAX_ACCURACY_METERS = 200;

export interface Coordinates {
  latitude: number;
  longitude: number;
  accuracyMeters?: number | null;
}

export interface GeofenceCandidate {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
}

export type GeofenceReason =
  | 'LOCATION_REQUIRED'
  | 'LOCATION_ACCURACY_TOO_LOW'
  | 'OUTSIDE_GEOFENCE';

export interface GeofenceEvaluation {
  status: GeofenceStatus;
  officeId: string | null;
  officeName: string | null;
  distanceMeters: number | null;
  reason?: GeofenceReason;
}

function empty(status: GeofenceStatus = GeofenceStatus.NOT_APPLICABLE): GeofenceEvaluation {
  return { status, officeId: null, officeName: null, distanceMeters: null };
}

export function haversineMeters(
  from: Pick<Coordinates, 'latitude' | 'longitude'>,
  to: Pick<Coordinates, 'latitude' | 'longitude'>
): number {
  const earthRadiusMeters = 6_371_000;
  const toRadians = (value: number) => (value * Math.PI) / 180;
  const deltaLat = toRadians(to.latitude - from.latitude);
  const deltaLon = toRadians(to.longitude - from.longitude);
  const lat1 = toRadians(from.latitude);
  const lat2 = toRadians(to.latitude);

  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLon / 2) ** 2;

  return 2 * earthRadiusMeters * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function evaluateGeofence(input: {
  location?: Coordinates | null;
  candidates: readonly GeofenceCandidate[];
  enforcementEnabled: boolean;
}): GeofenceEvaluation {
  const { location, candidates, enforcementEnabled } = input;

  if (candidates.length === 0) {
    return empty();
  }

  if (!location) {
    return enforcementEnabled ? { ...empty(), reason: 'LOCATION_REQUIRED' } : empty();
  }

  if (location.accuracyMeters != null && location.accuracyMeters > MAX_ACCURACY_METERS) {
    return enforcementEnabled
      ? { ...empty(), reason: 'LOCATION_ACCURACY_TOO_LOW' }
      : empty();
  }

  let nearest = candidates[0];
  let nearestDistance = haversineMeters(location, nearest);

  for (const candidate of candidates.slice(1)) {
    const distance = haversineMeters(location, candidate);
    if (distance < nearestDistance) {
      nearest = candidate;
      nearestDistance = distance;
    }
  }

  const inside = nearestDistance <= nearest.radiusMeters;
  return {
    status: inside ? GeofenceStatus.INSIDE : GeofenceStatus.OUTSIDE,
    officeId: nearest.id,
    officeName: nearest.name,
    distanceMeters: Math.round(nearestDistance * 100) / 100,
    reason: !inside && enforcementEnabled ? 'OUTSIDE_GEOFENCE' : undefined,
  };
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `NODE_ENV=test npx tsx --test src/features/attendance/attendance.geo.test.ts` from `apps/api`
Expected: 9 passing tests.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/features/attendance/attendance.geo.ts apps/api/src/features/attendance/attendance.geo.test.ts
git commit -m "feat(api): add geofence distance evaluation"
```

---

## Task 4: Validation schemas

**Files:**
- Modify: `apps/api/src/features/attendance/attendance.schema.ts`
- Modify: `apps/api/src/features/attendance/attendance.schema.test.ts`

- [ ] **Step 1: Write the failing tests**

First replace the existing import at the top of
`apps/api/src/features/attendance/attendance.schema.test.ts` with:

```ts
import {
  attendanceListQuerySchema,
  attendanceOfficeAssignmentSchema,
  attendanceOfficeCreateSchema,
  attendanceOfficeUpdateSchema,
  attendancePunchSchema,
  attendanceSettingsUpdateSchema,
  attendanceTimesheetQuerySchema,
  attendanceUpsertSchema,
} from './attendance.schema';
```

Then append these tests to the same file:

```ts
test('attendancePunchSchema accepts paired location and device metadata', () => {
  const result = attendancePunchSchema.safeParse({
    action: 'in',
    location: { latitude: 19.07609, longitude: 72.877426, accuracyMeters: 12.5 },
    device: { id: 'device-abc-1234', label: 'Linux · Desktop' },
  });
  assert.equal(result.success, true);
});

test('attendancePunchSchema rejects latitude without longitude', () => {
  const result = attendancePunchSchema.safeParse({
    action: 'in',
    location: { latitude: 19.07609 },
  });
  assert.equal(result.success, false);
});

test('attendancePunchSchema rejects out-of-range coordinates', () => {
  assert.equal(
    attendancePunchSchema.safeParse({
      action: 'in',
      location: { latitude: 91, longitude: 72.877426 },
    }).success,
    false
  );
  assert.equal(
    attendancePunchSchema.safeParse({
      action: 'in',
      location: { latitude: 19.07609, longitude: 181 },
    }).success,
    false
  );
});

test('attendancePunchSchema rejects short device ids', () => {
  assert.equal(
    attendancePunchSchema.safeParse({ action: 'in', device: { id: 'short' } }).success,
    false
  );
});

test('attendanceOfficeCreateSchema applies the default radius and rejects bad radii', () => {
  const parsed = attendanceOfficeCreateSchema.parse({
    name: 'Mumbai HQ',
    latitude: 19.07609,
    longitude: 72.877426,
  });
  assert.equal(parsed.radiusMeters, 150);
  assert.equal(
    attendanceOfficeCreateSchema.safeParse({
      name: 'Mumbai HQ',
      latitude: 19.07609,
      longitude: 72.877426,
      radiusMeters: 10,
    }).success,
    false
  );
});

test('attendanceOfficeUpdateSchema requires at least one field', () => {
  assert.equal(attendanceOfficeUpdateSchema.safeParse({}).success, false);
  assert.equal(attendanceOfficeUpdateSchema.safeParse({ isActive: false }).success, true);
});

test('attendanceSettingsUpdateSchema accepts only a boolean flag', () => {
  assert.equal(attendanceSettingsUpdateSchema.safeParse({ geofenceEnabled: true }).success, true);
  assert.equal(attendanceSettingsUpdateSchema.safeParse({ geofenceEnabled: 'yes' }).success, false);
});

test('attendanceOfficeAssignmentSchema accepts a uuid or null', () => {
  assert.equal(
    attendanceOfficeAssignmentSchema.safeParse({
      officeLocationId: '00000000-0000-4000-8000-000000000001',
    }).success,
    true
  );
  assert.equal(attendanceOfficeAssignmentSchema.safeParse({ officeLocationId: null }).success, true);
});

test('attendanceTimesheetQuerySchema rejects reversed and oversized ranges', () => {
  assert.equal(
    attendanceTimesheetQuerySchema.safeParse({ from: '2026-11-10', to: '2026-11-01' }).success,
    false
  );
  assert.equal(
    attendanceTimesheetQuerySchema.safeParse({ from: '2026-01-01', to: '2026-06-01' }).success,
    false
  );
  assert.equal(
    attendanceTimesheetQuerySchema.safeParse({ from: '2026-11-01', to: '2026-11-30' }).success,
    true
  );
});

test('attendanceListQuerySchema parses flaggedOnly and caps the range', () => {
  assert.equal(attendanceListQuerySchema.parse({ flaggedOnly: 'true' }).flaggedOnly, true);
  assert.equal(attendanceListQuerySchema.parse({}).flaggedOnly, false);
  assert.equal(
    attendanceListQuerySchema.safeParse({ from: '2026-01-01', to: '2026-06-01' }).success,
    false
  );
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `NODE_ENV=test npx tsx --test src/features/attendance/attendance.schema.test.ts` from `apps/api`
Expected: FAIL because the new schemas and fields do not exist.

- [ ] **Step 3: Implement the schema changes**

Replace `apps/api/src/features/attendance/attendance.schema.ts` with:

```ts
import { AttendanceStatus } from '@prisma/client';
import { z } from 'zod';
import { isDateOnly } from '../../lib/dateOnly';

const dateString = z.string().refine(isDateOnly, 'Expected a real YYYY-MM-DD date');
const latitudeSchema = z.number().min(-90).max(90);
const longitudeSchema = z.number().min(-180).max(180);
const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

function dayCount(from: string, to: string): number {
  return (
    (Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) /
      86_400_000 +
    1
  );
}

const rangeRefinement = (
  value: { from?: string; to?: string },
  ctx: z.RefinementCtx
) => {
  if (value.from && value.to) {
    if (value.to < value.from) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['to'],
        message: 'End date must be on or after start date',
      });
      return;
    }
    if (dayCount(value.from, value.to) > 92) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['to'],
        message: 'Date range must be 92 days or fewer',
      });
    }
  }
};

export const attendanceListQuerySchema = paginationSchema
  .extend({
    workDate: dateString.optional(),
    from: dateString.optional(),
    to: dateString.optional(),
    employeeId: z.string().uuid().optional(),
    status: z.nativeEnum(AttendanceStatus).optional(),
    flaggedOnly: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
  })
  .superRefine(rangeRefinement);

export const attendancePunchSchema = z.object({
  action: z.enum(['in', 'out']),
  workDate: dateString.optional(),
  notes: z.string().trim().max(500).optional().nullable(),
  location: z
    .object({
      latitude: latitudeSchema,
      longitude: longitudeSchema,
      accuracyMeters: z.number().min(0).max(100_000).optional().nullable(),
    })
    .optional()
    .nullable(),
  device: z
    .object({
      id: z
        .string()
        .regex(/^[A-Za-z0-9._:-]{8,128}$/, 'Device id must be 8-128 URL-safe characters'),
      label: z.string().trim().max(120).optional().nullable(),
    })
    .optional()
    .nullable(),
});

export const attendanceUpsertSchema = z
  .object({
    employeeId: z.string().uuid(),
    workDate: dateString,
    status: z.nativeEnum(AttendanceStatus),
    checkInTime: z.string().datetime().optional().nullable(),
    checkOutTime: z.string().datetime().optional().nullable(),
    notes: z.string().trim().max(500).optional().nullable(),
  })
  .superRefine((value, ctx) => {
    if (value.checkInTime && value.checkOutTime && new Date(value.checkOutTime) <= new Date(value.checkInTime)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['checkOutTime'], message: 'Check-out time must be after check-in time' });
    }
  });

export const attendanceOfficeCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  latitude: latitudeSchema,
  longitude: longitudeSchema,
  radiusMeters: z.number().int().min(25).max(5_000).default(150),
});

export const attendanceOfficeUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    latitude: latitudeSchema.optional(),
    longitude: longitudeSchema.optional(),
    radiusMeters: z.number().int().min(25).max(5_000).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'At least one field is required');

export const attendanceSettingsUpdateSchema = z
  .object({ geofenceEnabled: z.boolean() })
  .strict();

export const attendanceOfficeAssignmentSchema = z
  .object({ officeLocationId: z.string().uuid().nullable() })
  .strict();

export const attendanceOfficeIdSchema = z.string().uuid();

export const attendanceTimesheetQuerySchema = z
  .object({
    from: dateString,
    to: dateString,
    employeeId: z.string().uuid().optional(),
    status: z.nativeEnum(AttendanceStatus).optional(),
  })
  .superRefine(rangeRefinement);

export type AttendanceListQuery = z.infer<typeof attendanceListQuerySchema>;
export type AttendancePunchInput = z.infer<typeof attendancePunchSchema>;
export type AttendanceUpsertInput = z.infer<typeof attendanceUpsertSchema>;
export type AttendanceOfficeCreateInput = z.infer<typeof attendanceOfficeCreateSchema>;
export type AttendanceOfficeUpdateInput = z.infer<typeof attendanceOfficeUpdateSchema>;
export type AttendanceSettingsUpdateInput = z.infer<typeof attendanceSettingsUpdateSchema>;
export type AttendanceTimesheetQuery = z.infer<typeof attendanceTimesheetQuerySchema>;
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `NODE_ENV=test npx tsx --test src/features/attendance/attendance.schema.test.ts` from `apps/api`
Expected: all schema tests pass.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/features/attendance/attendance.schema.ts apps/api/src/features/attendance/attendance.schema.test.ts
git commit -m "feat(api): validate attendance location and office payloads"
```

---

## Task 5: Timesheet CSV module

**Files:**
- Create: `apps/api/src/features/attendance/attendance.csv.ts`
- Test: `apps/api/src/features/attendance/attendance.csv.test.ts`

- [ ] **Step 1: Write the failing test**

Create `apps/api/src/features/attendance/attendance.csv.test.ts`:

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTimesheetCsv, hoursBetween } from './attendance.csv';

test('buildTimesheetCsv writes headers and rows with CRLF', () => {
  const csv = buildTimesheetCsv([
    {
      employeeNumber: 'EMP-1',
      employeeName: 'Alice Test',
      departmentName: 'Engineering',
      workDate: '2026-11-14',
      status: 'PRESENT',
      checkIn: '2026-11-14 09:00',
      checkOut: '2026-11-14 17:30',
      hoursWorked: '8.50',
      officeName: 'Mumbai HQ',
      geofenceStatus: 'INSIDE',
      newDevice: false,
      deviceLabel: 'Linux · Desktop',
      notes: 'On site',
    },
  ]);

  const lines = csv.trimEnd().split('\r\n');
  assert.equal(
    lines[0],
    '"employee_number","employee_name","department","work_date","status","check_in","check_out","hours_worked","office","geofence_status","new_device","device_label","notes"'
  );
  assert.ok(lines[1].startsWith('"EMP-1","Alice Test","Engineering","2026-11-14","PRESENT"'));
  assert.ok(lines[1].includes('"8.50"'));
  assert.ok(lines[1].endsWith('"On site"'));
});

test('buildTimesheetCsv leaves missing times and hours blank', () => {
  const csv = buildTimesheetCsv([
    {
      employeeNumber: 'EMP-2',
      employeeName: 'Bob Test',
      departmentName: null,
      workDate: '2026-11-14',
      status: 'ABSENT',
      checkIn: null,
      checkOut: null,
      hoursWorked: null,
      officeName: null,
      geofenceStatus: 'NOT_APPLICABLE',
      newDevice: false,
      deviceLabel: null,
      notes: null,
    },
  ]);
  assert.ok(csv.includes('"","",""'));
});

test('buildTimesheetCsv neutralizes spreadsheet formulas', () => {
  const csv = buildTimesheetCsv([
    {
      employeeNumber: 'EMP-3',
      employeeName: '=SUM(A1)',
      departmentName: null,
      workDate: '2026-11-14',
      status: 'PRESENT',
      checkIn: null,
      checkOut: null,
      hoursWorked: null,
      officeName: null,
      geofenceStatus: 'NOT_APPLICABLE',
      newDevice: true,
      deviceLabel: null,
      notes: null,
    },
  ]);
  assert.ok(csv.includes('"\'=SUM(A1)"'));
});

test('hoursBetween rounds to two decimals and returns null for incomplete pairs', () => {
  assert.equal(hoursBetween(null, null), null);
  assert.equal(hoursBetween(new Date('2026-11-14T09:00:00Z'), null), null);
  assert.equal(
    hoursBetween(new Date('2026-11-14T09:00:00Z'), new Date('2026-11-14T17:30:00Z')),
    '8.50'
  );
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `NODE_ENV=test npx tsx --test src/features/attendance/attendance.csv.test.ts` from `apps/api`
Expected: FAIL because `./attendance.csv` does not exist.

- [ ] **Step 3: Implement the module**

Create `apps/api/src/features/attendance/attendance.csv.ts`:

```ts
import { safeCsvCell } from '../payrollImport/export';

export interface TimesheetCsvRow {
  employeeNumber: string;
  employeeName: string;
  departmentName: string | null;
  workDate: string;
  status: string;
  checkIn: string | null;
  checkOut: string | null;
  hoursWorked: string | null;
  officeName: string | null;
  geofenceStatus: string;
  newDevice: boolean;
  deviceLabel: string | null;
  notes: string | null;
}

const HEADERS = [
  'employee_number',
  'employee_name',
  'department',
  'work_date',
  'status',
  'check_in',
  'check_out',
  'hours_worked',
  'office',
  'geofence_status',
  'new_device',
  'device_label',
  'notes',
] as const;

export function hoursBetween(checkIn: Date | null, checkOut: Date | null): string | null {
  if (!checkIn || !checkOut) {
    return null;
  }
  return ((checkOut.getTime() - checkIn.getTime()) / 3_600_000).toFixed(2);
}

export function buildTimesheetCsv(rows: readonly TimesheetCsvRow[]): string {
  const lines = [HEADERS.map(safeCsvCell).join(',')];

  for (const row of rows) {
    lines.push(
      [
        row.employeeNumber,
        row.employeeName,
        row.departmentName,
        row.workDate,
        row.status,
        row.checkIn,
        row.checkOut,
        row.hoursWorked,
        row.officeName,
        row.geofenceStatus,
        row.newDevice ? 'true' : 'false',
        row.deviceLabel,
        row.notes,
      ]
        .map(safeCsvCell)
        .join(',')
    );
  }

  return `${lines.join('\r\n')}\r\n`;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `NODE_ENV=test npx tsx --test src/features/attendance/attendance.csv.test.ts` from `apps/api`
Expected: 4 passing tests.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/features/attendance/attendance.csv.ts apps/api/src/features/attendance/attendance.csv.test.ts
git commit -m "feat(api): build attendance timesheet CSV"
```

---

## Task 6: Office and settings service

**Files:**
- Create: `apps/api/src/features/attendance/attendance.offices.service.ts`

- [ ] **Step 1: Implement the service**

Create `apps/api/src/features/attendance/attendance.offices.service.ts`:

```ts
import { Prisma } from '@prisma/client';
import { HttpError } from '../../lib/httpError';
import type {
  AttendanceOfficeCreateInput,
  AttendanceOfficeUpdateInput,
  AttendanceSettingsUpdateInput,
} from './attendance.schema';

type Tx = Prisma.TransactionClient;

const OFFICE_SELECT = {
  id: true,
  name: true,
  latitude: true,
  longitude: true,
  radiusMeters: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { employees: true } },
} as const;

type OfficeRow = Prisma.OfficeLocationGetPayload<{ select: typeof OFFICE_SELECT }>;

export interface OfficeLocationDto {
  id: string;
  name: string;
  latitude: string;
  longitude: string;
  radiusMeters: number;
  isActive: boolean;
  assignedEmployees: number;
  createdAt: string;
  updatedAt: string;
}

export interface AttendanceSettingsDto {
  geofenceEnabled: boolean;
  timezone: string;
}

function toOfficeDto(office: OfficeRow): OfficeLocationDto {
  return {
    id: office.id,
    name: office.name,
    latitude: office.latitude.toFixed(6),
    longitude: office.longitude.toFixed(6),
    radiusMeters: office.radiusMeters,
    isActive: office.isActive,
    assignedEmployees: office._count.employees,
    createdAt: office.createdAt.toISOString(),
    updatedAt: office.updatedAt.toISOString(),
  };
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

export async function listOffices(
  tx: Tx,
  organizationId: string,
  includeInactive: boolean
): Promise<OfficeLocationDto[]> {
  const offices = await tx.officeLocation.findMany({
    where: {
      organizationId,
      ...(includeInactive ? {} : { isActive: true }),
    },
    select: OFFICE_SELECT,
    orderBy: { name: 'asc' },
  });
  return offices.map(toOfficeDto);
}

export async function createOffice(
  tx: Tx,
  organizationId: string,
  actorId: string,
  input: AttendanceOfficeCreateInput
): Promise<OfficeLocationDto> {
  try {
    const office = await tx.officeLocation.create({
      data: {
        organizationId,
        name: input.name,
        latitude: new Prisma.Decimal(input.latitude),
        longitude: new Prisma.Decimal(input.longitude),
        radiusMeters: input.radiusMeters,
      },
      select: OFFICE_SELECT,
    });
    await tx.auditLog.create({
      data: {
        organizationId,
        actorId,
        action: 'attendance.office_created',
        entityType: 'OfficeLocation',
        entityId: office.id,
        metadata: { name: office.name },
      },
    });
    return toOfficeDto(office);
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new HttpError(409, 'OFFICE_NAME_TAKEN', 'An office with this name already exists');
    }
    throw error;
  }
}

export async function updateOffice(
  tx: Tx,
  organizationId: string,
  actorId: string,
  officeId: string,
  input: AttendanceOfficeUpdateInput
): Promise<OfficeLocationDto> {
  const existing = await tx.officeLocation.findFirst({
    where: { id: officeId, organizationId },
    select: { id: true },
  });
  if (!existing) {
    throw new HttpError(404, 'OFFICE_NOT_FOUND', 'Office location not found');
  }

  try {
    const office = await tx.officeLocation.update({
      where: { id: officeId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.latitude !== undefined
          ? { latitude: new Prisma.Decimal(input.latitude) }
          : {}),
        ...(input.longitude !== undefined
          ? { longitude: new Prisma.Decimal(input.longitude) }
          : {}),
        ...(input.radiusMeters !== undefined ? { radiusMeters: input.radiusMeters } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
      select: OFFICE_SELECT,
    });
    await tx.auditLog.create({
      data: {
        organizationId,
        actorId,
        action: 'attendance.office_updated',
        entityType: 'OfficeLocation',
        entityId: office.id,
        metadata: {
          name: office.name,
          isActive: office.isActive,
          radiusMeters: office.radiusMeters,
        },
      },
    });
    return toOfficeDto(office);
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new HttpError(409, 'OFFICE_NAME_TAKEN', 'An office with this name already exists');
    }
    throw error;
  }
}

export async function getAttendanceSettings(
  tx: Tx,
  organizationId: string
): Promise<AttendanceSettingsDto> {
  const organization = await tx.organization.findUnique({
    where: { id: organizationId },
    select: { geofenceEnabled: true, timezone: true },
  });
  if (!organization) {
    throw new HttpError(404, 'ORGANIZATION_NOT_FOUND', 'Organization not found');
  }
  return organization;
}

export async function updateAttendanceSettings(
  tx: Tx,
  organizationId: string,
  actorId: string,
  input: AttendanceSettingsUpdateInput
): Promise<AttendanceSettingsDto> {
  const organization = await tx.organization.update({
    where: { id: organizationId },
    data: { geofenceEnabled: input.geofenceEnabled },
    select: { geofenceEnabled: true, timezone: true },
  });
  await tx.auditLog.create({
    data: {
      organizationId,
      actorId,
      action: 'attendance.geofence_updated',
      entityType: 'Organization',
      entityId: organizationId,
      metadata: { geofenceEnabled: organization.geofenceEnabled },
    },
  });
  return organization;
}

export async function assignEmployeeOffice(
  tx: Tx,
  organizationId: string,
  actorId: string,
  employeeId: string,
  officeLocationId: string | null
): Promise<{ employeeId: string; officeLocationId: string | null }> {
  const employee = await tx.employee.findFirst({
    where: { id: employeeId, organizationId },
    select: { id: true },
  });
  if (!employee) {
    throw new HttpError(404, 'EMPLOYEE_NOT_FOUND', 'Employee not found');
  }

  if (officeLocationId) {
    const office = await tx.officeLocation.findFirst({
      where: { id: officeLocationId, organizationId },
      select: { id: true },
    });
    if (!office) {
      throw new HttpError(404, 'OFFICE_NOT_FOUND', 'Office location not found');
    }
  }

  await tx.employee.update({
    where: { id: employeeId },
    data: { officeLocationId },
  });
  await tx.auditLog.create({
    data: {
      organizationId,
      actorId,
      action: 'attendance.employee_office_assigned',
      entityType: 'Employee',
      entityId: employeeId,
      metadata: { officeLocationId },
    },
  });

  return { employeeId, officeLocationId };
}
```

- [ ] **Step 2: Typecheck the service**

Run: `npm run typecheck --workspace=apps/api`
Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add apps/api/src/features/attendance/attendance.offices.service.ts
git commit -m "feat(api): add office and geofence settings service"
```

---

## Task 7: Office, settings, and assignment routes

**Files:**
- Modify: `apps/api/src/features/attendance/attendance.routes.ts`
- Create: `apps/api/src/features/attendance/attendanceGeo.integration.test.ts`

- [ ] **Step 1: Write the failing integration test**

Create `apps/api/src/features/attendance/attendanceGeo.integration.test.ts` with the setup and office tests:

```ts
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express, { RequestHandler } from 'express';
import { EmployeeStatus, EmploymentType, PrismaClient, UserRole } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { errorHandler } from '../../middleware/errorHandler';
import { AuthenticatedRequest } from '../../types/auth';
import { createAttendanceRouter } from './attendance.routes';
import { todayInTimeZone } from '../../lib/timezone';

const dbIntegration = process.env.RUN_DB_INTEGRATION === '1';
const describeDb = dbIntegration ? describe : describe.skip;

const orgC = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const orgD = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

const userHrC = 'cccccccc-cccc-4ccc-8ccc-cccccccccc01';
const userEmployeeC1 = 'cccccccc-cccc-4ccc-8ccc-cccccccccc02';
const userEmployeeC2 = 'cccccccc-cccc-4ccc-8ccc-cccccccccc03';
const userHrD = 'dddddddd-dddd-4ddd-8ddd-dddddddddd01';
const userEmployeeD1 = 'dddddddd-dddd-4ddd-8ddd-dddddddddd02';

type JsonResponse = { status: number; body: any; text: string; headers: Headers };

let adminPrisma: PrismaClient;
let httpServer: http.Server;
let baseUrl: string;

let employeeC1: string;
let employeeC2: string;
let employeeD1: string;

const timezones = new Map<string, string>([
  [orgC, 'Asia/Kolkata'],
  [orgD, 'UTC'],
]);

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
      timezone: timezones.get(user.organizationId) ?? 'UTC',
    },
  };

  next();
};

async function api(
  pathName: string,
  options: { method?: string; user?: string; body?: unknown } = {}
): Promise<JsonResponse> {
  const { method = 'GET', user = userHrC, body } = options;
  const response = await fetch(`${baseUrl}${pathName}`, {
    method,
    headers: {
      ...(user ? { 'x-test-user': user } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text && response.headers.get('content-type')?.includes('application/json') ? JSON.parse(text) : null,
    text,
    headers: response.headers,
  };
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

  adminPrisma = new PrismaClient({ datasources: { db: { url: process.env.DIRECT_URL } } });

  for (const org of [
    { id: orgC, name: 'Attendance Geo Org C', slug: 'attendance-geo-org-c' },
    { id: orgD, name: 'Attendance Geo Org D', slug: 'attendance-geo-org-d' },
  ]) {
    await adminPrisma.organization.upsert({
      where: { id: org.id },
      update: {
        geofenceEnabled: false,
        timezone: timezones.get(org.id) ?? 'UTC',
      },
      create: { ...org, currency: 'USD', timezone: timezones.get(org.id) ?? 'UTC' },
    });
  }

  const tenantIds = [orgC, orgD];
  await adminPrisma.attendanceRecord.deleteMany({ where: { organizationId: { in: tenantIds } } });
  await adminPrisma.auditLog.deleteMany({ where: { organizationId: { in: tenantIds } } });
  await adminPrisma.employee.deleteMany({ where: { organizationId: { in: tenantIds } } });
  await adminPrisma.officeLocation.deleteMany({ where: { organizationId: { in: tenantIds } } });
  await adminPrisma.user.deleteMany({ where: { organizationId: { in: tenantIds } } });

  const userFixtures = [
    { id: userHrC, organizationId: orgC, role: UserRole.HR_MANAGER, email: 'geo-hr-c@example.com' },
    { id: userEmployeeC1, organizationId: orgC, role: UserRole.EMPLOYEE, email: 'geo-employee-c1@example.com' },
    { id: userEmployeeC2, organizationId: orgC, role: UserRole.EMPLOYEE, email: 'geo-employee-c2@example.com' },
    { id: userHrD, organizationId: orgD, role: UserRole.HR_MANAGER, email: 'geo-hr-d@example.com' },
    { id: userEmployeeD1, organizationId: orgD, role: UserRole.EMPLOYEE, email: 'geo-employee-d1@example.com' },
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

  employeeC1 = (await createEmployee(orgC, 'GEO-1001', 'Alice', userEmployeeC1)).id;
  employeeC2 = (await createEmployee(orgC, 'GEO-1002', 'Bob', userEmployeeC2)).id;
  employeeD1 = (await createEmployee(orgD, 'GEO-2001', 'Cara', userEmployeeD1)).id;

  const app = express();
  app.use(express.json());
  app.use('/api/attendance', createAttendanceRouter(fakeAuth));
  app.use((req, res) => {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: `Cannot ${req.method} ${req.originalUrl}` },
    });
  });
  app.use(errorHandler);

  await new Promise<void>((resolve) => {
    httpServer = app.listen(0, () => {
      const address = httpServer.address();
      if (address && typeof address === 'object') {
        baseUrl = `http://localhost:${address.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  if (!dbIntegration) return;

  if (httpServer) {
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  }

  const tenantIds = [orgC, orgD];
  await adminPrisma.attendanceRecord.deleteMany({ where: { organizationId: { in: tenantIds } } });
  await adminPrisma.auditLog.deleteMany({ where: { organizationId: { in: tenantIds } } });
  await adminPrisma.employee.deleteMany({ where: { organizationId: { in: tenantIds } } });
  await adminPrisma.officeLocation.deleteMany({ where: { organizationId: { in: tenantIds } } });
  await adminPrisma.user.deleteMany({ where: { organizationId: { in: tenantIds } } });
  await adminPrisma.organization.deleteMany({ where: { id: { in: tenantIds } } });

  await adminPrisma.$disconnect();
  await prisma.$disconnect();
});

describeDb('Attendance geofence, device, and timesheet integration', () => {
  let mumbaiOfficeId: string;

  it('creates, lists, and updates offices for HR only', async () => {
    const forbidden = await api('/api/attendance/offices', {
      method: 'POST',
      user: userEmployeeC1,
      body: { name: 'Forbidden', latitude: 19.07609, longitude: 72.877426 },
    });
    assert.equal(forbidden.status, 403);

    const created = await api('/api/attendance/offices', {
      method: 'POST',
      user: userHrC,
      body: { name: 'Mumbai HQ', latitude: 19.07609, longitude: 72.877426, radiusMeters: 200 },
    });
    assert.equal(created.status, 201, created.text);
    mumbaiOfficeId = created.body.data.office.id;
    assert.equal(created.body.data.office.name, 'Mumbai HQ');
    assert.equal(created.body.data.office.assignedEmployees, 0);

    const duplicate = await api('/api/attendance/offices', {
      method: 'POST',
      user: userHrC,
      body: { name: 'Mumbai HQ', latitude: 19.07609, longitude: 72.877426 },
    });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.body.error.code, 'OFFICE_NAME_TAKEN');

    const employeeList = await api('/api/attendance/offices', { user: userEmployeeC1 });
    assert.equal(employeeList.status, 200, employeeList.text);
    assert.equal(employeeList.body.data.offices.length, 1);

    const updated = await api(`/api/attendance/offices/${mumbaiOfficeId}`, {
      method: 'PATCH',
      user: userHrC,
      body: { radiusMeters: 250 },
    });
    assert.equal(updated.status, 200, updated.text);
    assert.equal(updated.body.data.office.radiusMeters, 250);

    const crossTenant = await api(`/api/attendance/offices/${mumbaiOfficeId}`, {
      method: 'PATCH',
      user: userHrD,
      body: { radiusMeters: 300 },
    });
    assert.equal(crossTenant.status, 404);
    assert.equal(crossTenant.body.error.code, 'OFFICE_NOT_FOUND');

    const orgDOffices = await api('/api/attendance/offices', { user: userHrD });
    assert.equal(orgDOffices.body.data.offices.length, 0);
  });

  it('reads and updates the geofence setting for HR only', async () => {
    const initial = await api('/api/attendance/settings', { user: userHrC });
    assert.equal(initial.status, 200, initial.text);
    assert.equal(initial.body.data.geofenceEnabled, false);
    assert.equal(initial.body.data.timezone, 'Asia/Kolkata');

    const forbidden = await api('/api/attendance/settings', { user: userEmployeeC1 });
    assert.equal(forbidden.status, 403);

    const updated = await api('/api/attendance/settings', {
      method: 'PATCH',
      user: userHrC,
      body: { geofenceEnabled: true },
    });
    assert.equal(updated.status, 200, updated.text);
    assert.equal(updated.body.data.geofenceEnabled, true);
  });

  it('assigns employees to offices and rejects cross-tenant assignments', async () => {
    const assigned = await api(`/api/attendance/employees/${employeeC1}/office`, {
      method: 'PATCH',
      user: userHrC,
      body: { officeLocationId: mumbaiOfficeId },
    });
    assert.equal(assigned.status, 200, assigned.text);
    assert.equal(assigned.body.data.officeLocationId, mumbaiOfficeId);

    const crossTenant = await api(`/api/attendance/employees/${employeeC1}/office`, {
      method: 'PATCH',
      user: userHrD,
      body: { officeLocationId: mumbaiOfficeId },
    });
    assert.equal(crossTenant.status, 404);
    assert.equal(crossTenant.body.error.code, 'EMPLOYEE_NOT_FOUND');
  });
});
```

- [ ] **Step 2: Run the integration test to verify it fails**

Run:

```bash
RUN_DB_INTEGRATION=1 DIRECT_URL="$(grep '^DIRECT_URL=' .env | cut -d= -f2- | tr -d '\"')" npm run test:integration --workspace=apps/api
```

Expected: FAIL because the routes do not exist.

- [ ] **Step 3: Add the routes**

Replace `apps/api/src/features/attendance/attendance.routes.ts` with:

```ts
import { RequestHandler, Router } from 'express';
import { UserRole } from '@prisma/client';
import { ZodTypeAny } from 'zod';
import { requireAuth, requireRole, tenantRouteHandler } from '../../middleware/auth';
import { HttpError } from '../../lib/httpError';
import { attendancePunchesTotal, onRequestSuccess } from '../../lib/metrics';
import { AuthenticatedRequest } from '../../types/auth';
import {
  attendanceListQuerySchema,
  attendanceOfficeAssignmentSchema,
  attendanceOfficeCreateSchema,
  attendanceOfficeIdSchema,
  attendanceOfficeUpdateSchema,
  attendancePunchSchema,
  attendanceSettingsUpdateSchema,
  attendanceUpsertSchema,
} from './attendance.schema';
import {
  assignEmployeeOffice,
  createOffice,
  getAttendanceSettings,
  listOffices,
  updateAttendanceSettings,
  updateOffice,
} from './attendance.offices.service';
import { listAttendance, punchAttendance, upsertAttendance } from './attendance.service';

const HR_ROLES = [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.HR_MANAGER] as const;
const ALL_ROLES = [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.HR_MANAGER, UserRole.MANAGER, UserRole.EMPLOYEE] as const;

function parse<T extends ZodTypeAny>(schema: T, value: unknown): ReturnType<T['parse']> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid request', result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  }
  return result.data;
}

function actor(req: AuthenticatedRequest) {
  if (!req.auth) throw new HttpError(401, 'NOT_AUTHENTICATED', 'Authentication required');
  return {
    organizationId: req.auth.organization.id,
    userId: req.auth.user.id,
    role: req.auth.user.role,
    timezone: req.auth.organization.timezone,
  };
}

function isHr(role: UserRole): boolean {
  return HR_ROLES.includes(role as (typeof HR_ROLES)[number]);
}

export function createAttendanceRouter(authMiddleware: RequestHandler = requireAuth): Router {
  const router = Router();
  router.use(authMiddleware);

  router.get(
    '/',
    requireRole(...ALL_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId, role } = actor(req);
      const query = parse(attendanceListQuerySchema, req.query);
      // Employees/managers see only their own linked employee records unless they are HR+.
      if (!isHr(role)) {
        const employee = await tx.employee.findFirst({ where: { organizationId, userId }, select: { id: true } });
        if (!employee) return { body: { success: true, data: { records: [], pagination: { page: 1, pageSize: query.pageSize, total: 0, totalPages: 1 }, summary: { present: 0, remote: 0, halfDay: 0, onLeave: 0, absent: 0 } } } };
        query.employeeId = employee.id;
      }
      const result = await listAttendance(tx, organizationId, query);
      return { body: { success: true, data: result } };
    })
  );

  router.post(
    '/punch',
    requireRole(...ALL_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId } = actor(req);
      const input = parse(attendancePunchSchema, req.body);
      const record = await punchAttendance(tx, organizationId, userId, input);
      onRequestSuccess(req, () =>
        attendancePunchesTotal.inc({ action: input.action })
      );
      return { body: { success: true, data: { record } } };
    })
  );

  router.post(
    '/records',
    requireRole(...HR_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId } = actor(req);
      const input = parse(attendanceUpsertSchema, req.body);
      const record = await upsertAttendance(tx, organizationId, userId, input);
      return { status: 201, body: { success: true, data: { record } } };
    })
  );

  router.get(
    '/offices',
    requireRole(...ALL_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, role } = actor(req);
      const offices = await listOffices(tx, organizationId, isHr(role));
      return { body: { success: true, data: { offices } } };
    })
  );

  router.post(
    '/offices',
    requireRole(...HR_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId } = actor(req);
      const input = parse(attendanceOfficeCreateSchema, req.body);
      const office = await createOffice(tx, organizationId, userId, input);
      return { status: 201, body: { success: true, data: { office } } };
    })
  );

  router.patch(
    '/offices/:id',
    requireRole(...HR_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId } = actor(req);
      const id = parse(attendanceOfficeIdSchema, req.params.id);
      const input = parse(attendanceOfficeUpdateSchema, req.body);
      const office = await updateOffice(tx, organizationId, userId, id, input);
      return { body: { success: true, data: { office } } };
    })
  );

  router.get(
    '/settings',
    requireRole(...HR_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId } = actor(req);
      const settings = await getAttendanceSettings(tx, organizationId);
      return { body: { success: true, data: settings } };
    })
  );

  router.patch(
    '/settings',
    requireRole(...HR_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId } = actor(req);
      const input = parse(attendanceSettingsUpdateSchema, req.body);
      const settings = await updateAttendanceSettings(tx, organizationId, userId, input);
      return { body: { success: true, data: settings } };
    })
  );

  router.patch(
    '/employees/:employeeId/office',
    requireRole(...HR_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId } = actor(req);
      const employeeId = parse(attendanceOfficeIdSchema, req.params.employeeId);
      const input = parse(attendanceOfficeAssignmentSchema, req.body);
      const result = await assignEmployeeOffice(
        tx,
        organizationId,
        userId,
        employeeId,
        input.officeLocationId
      );
      return { body: { success: true, data: result } };
    })
  );

  return router;
}

export const attendanceRouter = createAttendanceRouter();
```

- [ ] **Step 4: Run the integration test to verify it passes**

Run the same integration command as Step 2.
Expected: the three office/settings/assignment tests pass.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/features/attendance/attendance.routes.ts apps/api/src/features/attendance/attendanceGeo.integration.test.ts
git commit -m "feat(api): expose office and geofence settings routes"
```

---

## Task 8: Geo/device-aware punch and list fields

**Files:**
- Modify: `apps/api/src/features/attendance/attendance.dto.ts`
- Modify: `apps/api/src/features/attendance/attendance.service.ts`
- Modify: `apps/api/src/features/attendance/attendance.routes.ts`
- Modify: `apps/api/src/features/attendance/attendanceGeo.integration.test.ts`

- [ ] **Step 1: Add failing punch integration tests**

Append these tests inside the existing `describeDb(...)` block in `apps/api/src/features/attendance/attendanceGeo.integration.test.ts`:

```ts
  it('records an inside punch with device metadata and flags a new device', async () => {
    await api('/api/attendance/settings', {
      method: 'PATCH',
      user: userHrC,
      body: { geofenceEnabled: true },
    });

    const clockIn = await api('/api/attendance/punch', {
      method: 'POST',
      user: userEmployeeC1,
      body: {
        action: 'in',
        workDate: '2026-11-02',
        location: { latitude: 19.07609, longitude: 72.877426, accuracyMeters: 10 },
        device: { id: 'device-c1-0001', label: 'Linux · Desktop' },
      },
    });
    assert.equal(clockIn.status, 200, clockIn.text);
    assert.equal(clockIn.body.data.record.geofenceStatus, 'INSIDE');
    assert.equal(clockIn.body.data.record.officeName, 'Mumbai HQ');
    assert.equal(clockIn.body.data.record.isNewDevice, true);
    assert.equal(clockIn.body.data.record.deviceLabel, 'Linux · Desktop');

    const clockOut = await api('/api/attendance/punch', {
      method: 'POST',
      user: userEmployeeC1,
      body: {
        action: 'out',
        workDate: '2026-11-02',
        location: { latitude: 19.07609, longitude: 72.877426, accuracyMeters: 12 },
        device: { id: 'device-c1-0001', label: 'Linux · Desktop' },
      },
    });
    assert.equal(clockOut.status, 200, clockOut.text);
    assert.equal(clockOut.body.data.record.checkOutGeofenceStatus, 'INSIDE');
    assert.equal(clockOut.body.data.record.isNewDevice, true);
  });

  it('rejects outside, missing, and inaccurate locations when enforcement is on', async () => {
    await api('/api/attendance/settings', {
      method: 'PATCH',
      user: userHrC,
      body: { geofenceEnabled: true },
    });

    const outside = await api('/api/attendance/punch', {
      method: 'POST',
      user: userEmployeeC2,
      body: {
        action: 'in',
        workDate: '2026-11-03',
        location: { latitude: 0, longitude: 0, accuracyMeters: 10 },
        device: { id: 'device-c2-0001' },
      },
    });
    assert.equal(outside.status, 422);
    assert.equal(outside.body.error.code, 'OUTSIDE_GEOFENCE');
    assert.match(outside.body.error.message, /Mumbai HQ/);

    const missing = await api('/api/attendance/punch', {
      method: 'POST',
      user: userEmployeeC1,
      body: { action: 'in', workDate: '2026-11-04' },
    });
    assert.equal(missing.status, 422);
    assert.equal(missing.body.error.code, 'LOCATION_REQUIRED');

    const inaccurate = await api('/api/attendance/punch', {
      method: 'POST',
      user: userEmployeeC1,
      body: {
        action: 'in',
        workDate: '2026-11-04',
        location: { latitude: 19.07609, longitude: 72.877426, accuracyMeters: 500 },
      },
    });
    assert.equal(inaccurate.status, 422);
    assert.equal(inaccurate.body.error.code, 'LOCATION_ACCURACY_TOO_LOW');
  });

  it('accepts an outside punch and records it when enforcement is off', async () => {
    await api('/api/attendance/settings', {
      method: 'PATCH',
      user: userHrC,
      body: { geofenceEnabled: false },
    });

    const accepted = await api('/api/attendance/punch', {
      method: 'POST',
      user: userEmployeeC2,
      body: {
        action: 'in',
        workDate: '2026-11-03',
        location: { latitude: 0, longitude: 0, accuracyMeters: 10 },
        device: { id: 'device-c2-0001' },
      },
    });
    assert.equal(accepted.status, 200, accepted.text);
    assert.equal(accepted.body.data.record.geofenceStatus, 'OUTSIDE');
    assert.equal(accepted.body.data.record.isNewDevice, true);
  });

  it('does not flag a device the employee has already used', async () => {
    await api('/api/attendance/settings', {
      method: 'PATCH',
      user: userHrC,
      body: { geofenceEnabled: true },
    });

    const recognized = await api('/api/attendance/punch', {
      method: 'POST',
      user: userEmployeeC1,
      body: {
        action: 'in',
        workDate: '2026-11-05',
        location: { latitude: 19.07609, longitude: 72.877426, accuracyMeters: 10 },
        device: { id: 'device-c1-0001', label: 'Linux · Desktop' },
      },
    });
    assert.equal(recognized.status, 200, recognized.text);
    assert.equal(recognized.body.data.record.isNewDevice, false);
  });

  it('defaults the work date to today in the organization timezone', async () => {
    const before = todayInTimeZone('Asia/Kolkata');
    const punch = await api('/api/attendance/punch', {
      method: 'POST',
      user: userEmployeeC1,
      body: {
        action: 'in',
        location: { latitude: 19.07609, longitude: 72.877426, accuracyMeters: 10 },
        device: { id: 'device-c1-0001' },
      },
    });
    const after = todayInTimeZone('Asia/Kolkata');

    assert.equal(punch.status, 200, punch.text);
    assert.ok(
      punch.body.data.record.workDate === before || punch.body.data.record.workDate === after,
      `unexpected work date ${punch.body.data.record.workDate}`
    );
  });

  it('filters flagged attendance records', async () => {
    const flagged = await api('/api/attendance?flaggedOnly=true', { user: userHrC });
    assert.equal(flagged.status, 200, flagged.text);
    assert.ok(flagged.body.data.records.some((record: any) => record.isNewDevice === true));
    assert.ok(
      flagged.body.data.records.some((record: any) => record.geofenceStatus === 'OUTSIDE')
    );
  });
```

- [ ] **Step 2: Run the integration test to verify it fails**

Run the integration command from Task 7.
Expected: FAIL because the service does not accept the new options and the DTO lacks the new fields.

- [ ] **Step 3: Update the DTO**

Replace `apps/api/src/features/attendance/attendance.dto.ts` with:

```ts
import { GeofenceStatus, Prisma } from '@prisma/client';

export type AttendanceWithEmployee = Prisma.AttendanceRecordGetPayload<{
  include: {
    employee: {
      select: {
        firstName: true;
        lastName: true;
        employeeNumber: true;
        department: { select: { name: true } };
      };
    };
    checkInOffice: { select: { name: true } };
  };
}>;

export interface AttendanceRecordDto {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeNumber: string;
  departmentName: string | null;
  workDate: string;
  status: string;
  checkInTime: string | null;
  checkOutTime: string | null;
  notes: string | null;
  officeName: string | null;
  geofenceStatus: GeofenceStatus;
  checkOutGeofenceStatus: GeofenceStatus;
  isNewDevice: boolean;
  deviceLabel: string | null;
  createdAt: string;
  updatedAt: string;
}

export function toAttendanceDto(record: AttendanceWithEmployee): AttendanceRecordDto {
  return {
    id: record.id,
    employeeId: record.employeeId,
    employeeName: `${record.employee.firstName} ${record.employee.lastName}`,
    employeeNumber: record.employee.employeeNumber,
    departmentName: record.employee.department?.name ?? null,
    workDate: record.workDate.toISOString().slice(0, 10),
    status: record.status,
    checkInTime: record.checkInTime?.toISOString() ?? null,
    checkOutTime: record.checkOutTime?.toISOString() ?? null,
    notes: record.notes,
    officeName: record.checkInOffice?.name ?? null,
    geofenceStatus: record.geofenceStatus,
    checkOutGeofenceStatus: record.checkOutGeofenceStatus,
    isNewDevice: record.isNewDevice,
    deviceLabel: record.deviceLabel,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
```

- [ ] **Step 4: Replace the attendance service**

Replace `apps/api/src/features/attendance/attendance.service.ts` with:

```ts
import crypto from 'node:crypto';
import { AttendanceStatus, GeofenceStatus, Prisma } from '@prisma/client';
import { HttpError } from '../../lib/httpError';
import { formatDateTimeInTimeZone, todayInTimeZone } from '../../lib/timezone';
import { buildTimesheetCsv, hoursBetween } from './attendance.csv';
import { toAttendanceDto } from './attendance.dto';
import { evaluateGeofence, type GeofenceCandidate } from './attendance.geo';
import type {
  AttendanceListQuery,
  AttendancePunchInput,
  AttendanceTimesheetQuery,
  AttendanceUpsertInput,
} from './attendance.schema';

type Tx = Prisma.TransactionClient;
const INCLUDE = {
  employee: {
    select: {
      firstName: true,
      lastName: true,
      employeeNumber: true,
      department: { select: { name: true } },
    },
  },
  checkInOffice: { select: { name: true } },
} as const;

const TIMESHEET_MAX_ROWS = 50_000;

function dateValue(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function pagination(page: number, pageSize: number, total: number) {
  return { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

function hashUserAgent(userAgent?: string | null): string | null {
  if (!userAgent) return null;
  return crypto.createHash('sha256').update(userAgent).digest('hex');
}

async function requireOwnEmployee(tx: Tx, organizationId: string, userId: string) {
  const employee = await tx.employee.findFirst({
    where: { organizationId, userId },
    select: { id: true, status: true, officeLocationId: true },
  });
  if (!employee) throw new HttpError(404, 'EMPLOYEE_PROFILE_NOT_FOUND', 'No employee profile is linked to this account');
  return employee;
}

async function requireEmployeeInOrg(tx: Tx, organizationId: string, employeeId: string) {
  const employee = await tx.employee.findFirst({
    where: { organizationId, id: employeeId },
    select: { id: true },
  });
  if (!employee) throw new HttpError(404, 'EMPLOYEE_NOT_FOUND', 'Employee not found');
}

async function loadGeofenceCandidates(
  tx: Tx,
  organizationId: string,
  officeLocationId: string | null
): Promise<GeofenceCandidate[]> {
  const offices = await tx.officeLocation.findMany({
    where: {
      organizationId,
      isActive: true,
      ...(officeLocationId ? { id: officeLocationId } : {}),
    },
    select: {
      id: true,
      name: true,
      latitude: true,
      longitude: true,
      radiusMeters: true,
    },
  });

  return offices.map((office) => ({
    id: office.id,
    name: office.name,
    latitude: Number(office.latitude),
    longitude: Number(office.longitude),
    radiusMeters: office.radiusMeters,
  }));
}

async function resolveDevice(
  tx: Tx,
  organizationId: string,
  employeeId: string,
  device: NonNullable<AttendancePunchInput['device']> | null,
  userAgent: string | null | undefined,
  excludeRecordId?: string
) {
  const userAgentHash = hashUserAgent(userAgent);
  if (!device) {
    return { deviceId: null, deviceLabel: null, userAgentHash, isNewDevice: false };
  }

  const prior = await tx.attendanceRecord.findFirst({
    where: {
      organizationId,
      employeeId,
      deviceId: device.id,
      ...(excludeRecordId ? { id: { not: excludeRecordId } } : {}),
    },
    select: { id: true },
  });

  return {
    deviceId: device.id,
    deviceLabel: device.label ?? null,
    userAgentHash,
    isNewDevice: !prior,
  };
}

export async function listAttendance(tx: Tx, organizationId: string, query: AttendanceListQuery) {
  // Summary counts must respect the same tenant/employee/date scope as the list.
  // The status and flagged filters are deliberately excluded so the breakdown
  // stays meaningful while a filter is selected.
  const baseWhere: Prisma.AttendanceRecordWhereInput = { organizationId };
  if (query.workDate) baseWhere.workDate = dateValue(query.workDate);
  if (query.from || query.to) {
    baseWhere.workDate = {
      ...(query.from ? { gte: dateValue(query.from) } : {}),
      ...(query.to ? { lte: dateValue(query.to) } : {}),
    };
  }
  if (query.employeeId) baseWhere.employeeId = query.employeeId;

  const where: Prisma.AttendanceRecordWhereInput = { ...baseWhere };
  if (query.status) where.status = query.status;
  if (query.flaggedOnly) {
    where.OR = [
      { isNewDevice: true },
      { geofenceStatus: GeofenceStatus.OUTSIDE },
    ];
  }

  const [total, records, grouped] = await Promise.all([
    tx.attendanceRecord.count({ where }),
    tx.attendanceRecord.findMany({
      where,
      include: INCLUDE,
      orderBy: [{ workDate: 'desc' }, { checkInTime: 'desc' }, { id: 'desc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    tx.attendanceRecord.groupBy({
      by: ['status'],
      where: baseWhere,
      _count: { _all: true },
    }),
  ]);

  const counts = new Map(grouped.map((row) => [row.status, row._count._all]));
  return {
    records: records.map(toAttendanceDto),
    pagination: pagination(query.page, query.pageSize, total),
    summary: {
      present: counts.get(AttendanceStatus.PRESENT) ?? 0,
      remote: counts.get(AttendanceStatus.REMOTE) ?? 0,
      halfDay: counts.get(AttendanceStatus.HALF_DAY) ?? 0,
      onLeave: counts.get(AttendanceStatus.ON_LEAVE) ?? 0,
      absent: counts.get(AttendanceStatus.ABSENT) ?? 0,
    },
  };
}

export async function punchAttendance(
  tx: Tx,
  organizationId: string,
  userId: string,
  input: AttendancePunchInput,
  options: { timezone: string; userAgent?: string | null }
) {
  const employee = await requireOwnEmployee(tx, organizationId, userId);
  const workDate = input.workDate ?? todayInTimeZone(options.timezone);
  const now = new Date();
  const existing = await tx.attendanceRecord.findUnique({
    where: { employeeId_workDate: { employeeId: employee.id, workDate: dateValue(workDate) } },
    include: INCLUDE,
  });

  if (input.action === 'in') {
    if (existing?.checkInTime) {
      throw new HttpError(409, 'ALREADY_CLOCKED_IN', 'You have already clocked in for this date');
    }
  } else {
    if (!existing || !existing.checkInTime) {
      throw new HttpError(409, 'NOT_CLOCKED_IN', 'Clock in before clocking out');
    }
    if (existing.checkOutTime) {
      throw new HttpError(409, 'ALREADY_CLOCKED_OUT', 'You have already clocked out for this date');
    }
  }

  const organization = await tx.organization.findUnique({
    where: { id: organizationId },
    select: { geofenceEnabled: true },
  });
  if (!organization) {
    throw new HttpError(404, 'ORGANIZATION_NOT_FOUND', 'Organization not found');
  }

  const candidates = await loadGeofenceCandidates(tx, organizationId, employee.officeLocationId);
  const evaluation = evaluateGeofence({
    location: input.location ?? null,
    candidates,
    enforcementEnabled: organization.geofenceEnabled,
  });

  if (evaluation.reason === 'LOCATION_REQUIRED') {
    throw new HttpError(422, 'LOCATION_REQUIRED', 'Location is required to record attendance at this organization');
  }
  if (evaluation.reason === 'LOCATION_ACCURACY_TOO_LOW') {
    throw new HttpError(422, 'LOCATION_ACCURACY_TOO_LOW', 'Location accuracy is too low; move to an open area and try again');
  }
  if (evaluation.reason === 'OUTSIDE_GEOFENCE') {
    throw new HttpError(422, 'OUTSIDE_GEOFENCE', `You are ${evaluation.distanceMeters} m from ${evaluation.officeName}, outside the allowed radius`);
  }

  const location = input.location ?? null;

  if (input.action === 'in') {
    const device = await resolveDevice(
      tx,
      organizationId,
      employee.id,
      input.device ?? null,
      options.userAgent,
      existing?.id
    );

    const data = {
      status: AttendanceStatus.PRESENT,
      checkInTime: now,
      notes: input.notes ?? existing?.notes ?? null,
      ...(location
        ? {
            checkInLatitude: new Prisma.Decimal(location.latitude),
            checkInLongitude: new Prisma.Decimal(location.longitude),
            checkInAccuracyMeters:
              location.accuracyMeters != null
                ? new Prisma.Decimal(location.accuracyMeters)
                : null,
            checkInOfficeId: evaluation.officeId,
          }
        : {
            checkInLatitude: null,
            checkInLongitude: null,
            checkInAccuracyMeters: null,
            checkInOfficeId: null,
          }),
      geofenceStatus: evaluation.status,
      deviceId: device.deviceId,
      deviceLabel: device.deviceLabel,
      deviceUserAgentHash: device.userAgentHash,
      isNewDevice: device.isNewDevice,
    };

    const record = existing
      ? await tx.attendanceRecord.update({
          where: { id: existing.id },
          data,
          include: INCLUDE,
        })
      : await tx.attendanceRecord.create({
          data: {
            organizationId,
            employeeId: employee.id,
            workDate: dateValue(workDate),
            ...data,
          },
          include: INCLUDE,
        });

    await tx.auditLog.create({
      data: {
        organizationId,
        actorId: userId,
        action: 'attendance.clock_in',
        entityType: 'AttendanceRecord',
        entityId: record.id,
        metadata: {
          workDate,
          geofenceStatus: evaluation.status,
          officeId: evaluation.officeId,
          distanceMeters: evaluation.distanceMeters,
          accuracyMeters: location?.accuracyMeters ?? null,
          isNewDevice: device.isNewDevice,
          deviceLabel: device.deviceLabel,
        },
      },
    });
    return toAttendanceDto(record);
  }

  if (!existing) {
    throw new HttpError(409, 'NOT_CLOCKED_IN', 'Clock in before clocking out');
  }

  const data = {
    checkOutTime: now,
    notes: input.notes ?? existing.notes,
    ...(location
      ? {
          checkOutLatitude: new Prisma.Decimal(location.latitude),
          checkOutLongitude: new Prisma.Decimal(location.longitude),
          checkOutAccuracyMeters:
            location.accuracyMeters != null
              ? new Prisma.Decimal(location.accuracyMeters)
              : null,
          checkOutOfficeId: evaluation.officeId,
        }
      : {
          checkOutLatitude: null,
          checkOutLongitude: null,
          checkOutAccuracyMeters: null,
          checkOutOfficeId: null,
        }),
    checkOutGeofenceStatus: evaluation.status,
  };

  const record = await tx.attendanceRecord.update({
    where: { id: existing.id },
    data,
    include: INCLUDE,
  });
  await tx.auditLog.create({
    data: {
      organizationId,
      actorId: userId,
      action: 'attendance.clock_out',
      entityType: 'AttendanceRecord',
      entityId: record.id,
      metadata: {
        workDate,
        geofenceStatus: evaluation.status,
        officeId: evaluation.officeId,
        distanceMeters: evaluation.distanceMeters,
        accuracyMeters: location?.accuracyMeters ?? null,
        deviceId: input.device?.id ?? null,
        deviceLabel: input.device?.label ?? null,
      },
    },
  });
  return toAttendanceDto(record);
}

export async function upsertAttendance(
  tx: Tx,
  organizationId: string,
  actorId: string,
  input: AttendanceUpsertInput
) {
  await requireEmployeeInOrg(tx, organizationId, input.employeeId);
  const workDate = dateValue(input.workDate);
  const existing = await tx.attendanceRecord.findUnique({
    where: { employeeId_workDate: { employeeId: input.employeeId, workDate } },
    select: { id: true },
  });
  const data = {
    organizationId,
    employeeId: input.employeeId,
    workDate,
    status: input.status,
    checkInTime: input.checkInTime ? new Date(input.checkInTime) : null,
    checkOutTime: input.checkOutTime ? new Date(input.checkOutTime) : null,
    notes: input.notes ?? null,
  };
  const record = existing
    ? await tx.attendanceRecord.update({ where: { id: existing.id }, data, include: INCLUDE })
    : await tx.attendanceRecord.create({ data, include: INCLUDE });
  await tx.auditLog.create({ data: { organizationId, actorId, action: existing ? 'attendance.updated' : 'attendance.created', entityType: 'AttendanceRecord', entityId: record.id, metadata: { employeeId: input.employeeId, workDate: input.workDate, status: input.status } } });
  return toAttendanceDto(record);
}

export async function buildTimesheetExport(
  tx: Tx,
  organizationId: string,
  timezone: string,
  query: AttendanceTimesheetQuery,
  employeeId?: string
): Promise<{ content: string; filename: string }> {
  const where: Prisma.AttendanceRecordWhereInput = {
    organizationId,
    workDate: { gte: dateValue(query.from), lte: dateValue(query.to) },
  };
  if (employeeId) where.employeeId = employeeId;
  if (query.status) where.status = query.status;

  const total = await tx.attendanceRecord.count({ where });
  if (total > TIMESHEET_MAX_ROWS) {
    throw new HttpError(422, 'TIMESHEET_TOO_LARGE', `Timesheet export is limited to ${TIMESHEET_MAX_ROWS} rows`);
  }

  const records = await tx.attendanceRecord.findMany({
    where,
    include: INCLUDE,
    orderBy: [{ workDate: 'asc' }, { employee: { employeeNumber: 'asc' } }],
  });

  const content = buildTimesheetCsv(
    records.map((record) => ({
      employeeNumber: record.employee.employeeNumber,
      employeeName: `${record.employee.firstName} ${record.employee.lastName}`,
      departmentName: record.employee.department?.name ?? null,
      workDate: record.workDate.toISOString().slice(0, 10),
      status: record.status,
      checkIn: record.checkInTime
        ? formatDateTimeInTimeZone(record.checkInTime, timezone)
        : null,
      checkOut: record.checkOutTime
        ? formatDateTimeInTimeZone(record.checkOutTime, timezone)
        : null,
      hoursWorked: hoursBetween(record.checkInTime, record.checkOutTime),
      officeName: record.checkInOffice?.name ?? null,
      geofenceStatus: record.geofenceStatus,
      newDevice: record.isNewDevice,
      deviceLabel: record.deviceLabel,
      notes: record.notes,
    }))
  );

  return {
    content,
    filename: `timesheet-${query.from}-${query.to}.csv`,
  };
}
```

- [ ] **Step 5: Update the punch route call**

In `apps/api/src/features/attendance/attendance.routes.ts`, change the punch handler to:

```ts
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId, timezone } = actor(req);
      const input = parse(attendancePunchSchema, req.body);
      const record = await punchAttendance(tx, organizationId, userId, input, {
        timezone,
        userAgent: req.header('user-agent') ?? null,
      });
      onRequestSuccess(req, () =>
        attendancePunchesTotal.inc({ action: input.action })
      );
      return { body: { success: true, data: { record } } };
    })
```

- [ ] **Step 6: Run the integration test to verify it passes**

Run the integration command from Task 7.
Expected: all office, settings, assignment, punch, timezone, and flagged tests pass.

- [ ] **Step 7: Commit**

```bash
git add apps/api/src/features/attendance/attendance.dto.ts apps/api/src/features/attendance/attendance.service.ts apps/api/src/features/attendance/attendance.routes.ts apps/api/src/features/attendance/attendanceGeo.integration.test.ts
git commit -m "feat(api): record geofence and device metadata on punches"
```

---

## Task 9: Timesheet export route

**Files:**
- Modify: `apps/api/src/features/attendance/attendance.routes.ts`
- Modify: `apps/api/src/features/attendance/attendanceGeo.integration.test.ts`

- [ ] **Step 1: Add a user without an employee profile to the fixtures**

In `apps/api/src/features/attendance/attendanceGeo.integration.test.ts`, add:

```ts
const userNoEmployeeC = 'cccccccc-cccc-4ccc-8ccc-cccccccccc04';
```

Add it to `userFixtures`:

```ts
    { id: userNoEmployeeC, organizationId: orgC, role: UserRole.EMPLOYEE, email: 'geo-no-employee-c@example.com' },
```

- [ ] **Step 2: Add failing timesheet tests**

Append inside the `describeDb(...)` block:

```ts
  it('exports a timesheet CSV for HR with organization-timezone times', async () => {
    const exported = await api('/api/attendance/timesheet?from=2026-11-01&to=2026-11-30', {
      user: userHrC,
    });
    assert.equal(exported.status, 200, exported.text);
    assert.match(exported.headers.get('content-type') ?? '', /text\/csv/);
    assert.match(
      exported.headers.get('content-disposition') ?? '',
      /timesheet-2026-11-01-2026-11-30\.csv/
    );

    const lines = exported.text.trimEnd().split('\r\n');
    assert.equal(
      lines[0],
      '"employee_number","employee_name","department","work_date","status","check_in","check_out","hours_worked","office","geofence_status","new_device","device_label","notes"'
    );
    assert.ok(exported.text.includes('"GEO-1001"'));
    assert.ok(exported.text.includes('"Mumbai HQ"'));

    const records = await api('/api/attendance?workDate=2026-11-02', { user: userHrC });
    const record = records.body.data.records.find(
      (candidate: any) => candidate.employeeNumber === 'GEO-1001'
    );
    assert.ok(record?.checkInTime, 'expected a clock-in time for GEO-1001');
    const expected = formatDateTimeInTimeZone(
      new Date(record.checkInTime),
      'Asia/Kolkata'
    );
    assert.ok(exported.text.includes(`"${expected}"`));
  });

  it('scopes timesheet exports to the caller for non-HR users', async () => {
    const employeeExport = await api(
      `/api/attendance/timesheet?from=2026-11-01&to=2026-11-30&employeeId=${employeeC2}`,
      { user: userEmployeeC1 }
    );
    assert.equal(employeeExport.status, 200, employeeExport.text);
    assert.ok(employeeExport.text.includes('"GEO-1001"'));
    assert.ok(!employeeExport.text.includes('"GEO-1002"'));

    const noEmployee = await api('/api/attendance/timesheet?from=2026-11-01&to=2026-11-30', {
      user: userNoEmployeeC,
    });
    assert.equal(noEmployee.status, 200, noEmployee.text);
    assert.equal(noEmployee.text.trimEnd().split('\r\n').length, 1);
  });

  it('isolates timesheet exports by tenant and rejects oversized ranges', async () => {
    const orgD = await api('/api/attendance/timesheet?from=2026-11-01&to=2026-11-30', {
      user: userHrD,
    });
    assert.equal(orgD.status, 200, orgD.text);
    assert.equal(orgD.text.trimEnd().split('\r\n').length, 1);

    const tooWide = await api('/api/attendance/timesheet?from=2026-01-01&to=2026-06-01', {
      user: userHrC,
    });
    assert.equal(tooWide.status, 400);
    assert.equal(tooWide.body.error.code, 'VALIDATION_ERROR');
  });
```

Add `formatDateTimeInTimeZone` to the import from `../../lib/timezone`:

```ts
import { formatDateTimeInTimeZone, todayInTimeZone } from '../../lib/timezone';
```

- [ ] **Step 3: Run the integration test to verify it fails**

Run the integration command from Task 7.
Expected: FAIL because `/api/attendance/timesheet` returns 404.

- [ ] **Step 4: Add the route**

In `apps/api/src/features/attendance/attendance.routes.ts`, add these imports:

```ts
import { buildTimesheetCsv } from './attendance.csv';
import { attendanceTimesheetQuerySchema } from './attendance.schema';
import { buildTimesheetExport } from './attendance.service';
```

Add this route before `return router;`:

```ts
  router.get(
    '/timesheet',
    requireRole(...ALL_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId, role, timezone } = actor(req);
      const query = parse(attendanceTimesheetQuerySchema, req.query);

      let employeeId = query.employeeId;
      if (!isHr(role)) {
        const employee = await tx.employee.findFirst({
          where: { organizationId, userId },
          select: { id: true },
        });
        if (!employee) {
          return {
            file: {
              content: buildTimesheetCsv([]),
              contentType: 'text/csv; charset=utf-8',
              filename: `timesheet-${query.from}-${query.to}.csv`,
            },
          };
        }
        employeeId = employee.id;
      }

      const file = await buildTimesheetExport(
        tx,
        organizationId,
        timezone,
        query,
        employeeId
      );
      return {
        file: {
          content: file.content,
          contentType: 'text/csv; charset=utf-8',
          filename: file.filename,
        },
      };
    })
  );
```

- [ ] **Step 5: Run the integration test to verify it passes**

Run the integration command from Task 7.
Expected: all timesheet tests pass.

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/features/attendance/attendance.routes.ts apps/api/src/features/attendance/attendanceGeo.integration.test.ts
git commit -m "feat(api): export attendance timesheets as CSV"
```

---

## Task 10: RLS coverage for office locations

**Files:**
- Modify: `apps/api/src/middleware/rls.test.ts`

- [ ] **Step 1: Add failing RLS tests**

In `apps/api/src/middleware/rls.test.ts`, add cleanup in `before`:

```ts
  await adminPrisma.officeLocation.deleteMany({
    where: { organizationId: { in: [orgA, orgB] } },
  });
```

Add cleanup in `after`:

```ts
  await adminPrisma.officeLocation.deleteMany({
    where: { organizationId: { in: [orgA, orgB] } },
  });
```

Add this test inside `describeDb(...)`:

```ts
  it('isolates office locations through RLS', async () => {
    const office = await withOrganizationContext(orgA, (tx) =>
      tx.officeLocation.create({
        data: {
          organizationId: orgA,
          name: 'RLS Office A',
          latitude: 19.07609,
          longitude: 72.877426,
        },
      })
    );

    const withoutContext = await prisma.officeLocation.findMany({
      where: { organizationId: { in: [orgA, orgB] } },
    });
    assert.equal(withoutContext.length, 0);

    const orgARead = await withOrganizationContext(orgA, (tx) =>
      tx.officeLocation.findMany({ where: { organizationId: orgA } })
    );
    assert.equal(orgARead.length, 1);
    assert.equal(orgARead[0].id, office.id);

    const orgBRead = await withOrganizationContext(orgB, (tx) =>
      tx.officeLocation.findMany({ where: { organizationId: orgA } })
    );
    assert.equal(orgBRead.length, 0);
  });

  it('allows updating only the geofence flag for the current organization', async () => {
    const updated = await withOrganizationContext(orgA, (tx) =>
      tx.organization.update({
        where: { id: orgA },
        data: { geofenceEnabled: true },
        select: { geofenceEnabled: true },
      })
    );
    assert.equal(updated.geofenceEnabled, true);

    await assert.rejects(() =>
      withOrganizationContext(orgB, (tx) =>
        tx.organization.update({
          where: { id: orgA },
          data: { geofenceEnabled: false },
        })
      )
    );

    await adminPrisma.organization.update({
      where: { id: orgA },
      data: { geofenceEnabled: false },
    });
  });
```

- [ ] **Step 2: Run the RLS test to verify it passes**

Run the integration command from Task 7.
Expected: the office RLS test passes.

- [ ] **Step 3: Commit**

```bash
git add apps/api/src/middleware/rls.test.ts
git commit -m "test(api): cover office location RLS"
```

---

## Task 11: Web types, API client, and device helper

**Files:**
- Modify: `apps/api/src/routes/employees.dto.ts`
- Modify: `apps/web/src/types/index.ts`
- Modify: `apps/web/src/lib/utils.ts`
- Create: `apps/web/src/lib/device.ts`
- Modify: `apps/web/src/lib/attendance.ts`

- [ ] **Step 1: Add `officeLocationId` to the employee DTO**

In `apps/api/src/routes/employees.dto.ts`, add to `EmployeeDto`:

```ts
  officeLocationId: string | null;
```

Add to `toEmployeeDto`:

```ts
    officeLocationId: employee.officeLocationId,
```

- [ ] **Step 2: Add web types**

In `apps/web/src/types/index.ts`, replace the existing `AttendanceRecordDto` and add the new types:

```ts
export type GeofenceStatus = 'NOT_APPLICABLE' | 'INSIDE' | 'OUTSIDE';

export interface AttendanceRecordDto {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeNumber: string;
  departmentName: string | null;
  workDate: string;
  status: AttendanceStatus;
  checkInTime: string | null;
  checkOutTime: string | null;
  notes: string | null;
  officeName: string | null;
  geofenceStatus: GeofenceStatus;
  checkOutGeofenceStatus: GeofenceStatus;
  isNewDevice: boolean;
  deviceLabel: string | null;
}

export interface OfficeLocationDto {
  id: string;
  name: string;
  latitude: string;
  longitude: string;
  radiusMeters: number;
  isActive: boolean;
  assignedEmployees: number;
  createdAt: string;
  updatedAt: string;
}

export interface AttendanceSettingsDto {
  geofenceEnabled: boolean;
  timezone: string;
}

export interface PunchLocationInput {
  latitude: number;
  longitude: number;
  accuracyMeters?: number | null;
}

export interface PunchDeviceInput {
  id: string;
  label?: string | null;
}
```

Add `officeLocationId: string | null;` to `EmployeeDto`.

- [ ] **Step 3: Add timezone display helpers**

Append to `apps/web/src/lib/utils.ts`:

```ts
export function todayInTimeZone(timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
    return `${get('year')}-${get('month')}-${get('day')}`;
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function formatTimeInTimeZone(dateString: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(dateString));
  } catch {
    return new Date(dateString).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  }
}
```

- [ ] **Step 4: Create the device helper**

Create `apps/web/src/lib/device.ts`:

```ts
import type { PunchLocationInput } from '../types';

const DEVICE_ID_KEY = 'paypilot.device.id';
const DEVICE_LABEL_KEY = 'paypilot.device.label';

function randomDeviceId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `device-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
}

function browserName(): string {
  const agent = navigator.userAgent;
  if (agent.includes('Edg/')) return 'Edge';
  if (agent.includes('Firefox')) return 'Firefox';
  if (agent.includes('Chrome')) return 'Chrome';
  if (agent.includes('Safari')) return 'Safari';
  return 'Browser';
}

export function getDeviceIdentity(): { id: string; label: string } {
  let id = localStorage.getItem(DEVICE_ID_KEY);
  if (!id) {
    id = randomDeviceId();
    localStorage.setItem(DEVICE_ID_KEY, id);
  }

  let label = localStorage.getItem(DEVICE_LABEL_KEY);
  if (!label) {
    const platform = navigator.userAgent.includes('Mobile') ? 'Mobile' : 'Desktop';
    label = `${platform} · ${browserName()}`;
    localStorage.setItem(DEVICE_LABEL_KEY, label);
  }

  return { id, label };
}

export function requestLocation(): Promise<PunchLocationInput | null> {
  if (!('geolocation' in navigator)) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) =>
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracyMeters: position.coords.accuracy,
        }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  });
}
```

- [ ] **Step 5: Replace the attendance API client**

Replace `apps/web/src/lib/attendance.ts` with:

```ts
import { api } from './api';
import type {
  AttendanceListResult,
  AttendanceRecordDto,
  AttendanceSettingsDto,
  OfficeLocationDto,
  PunchDeviceInput,
  PunchLocationInput,
} from '../types';

export interface OfficeLocationInput {
  name: string;
  latitude: number;
  longitude: number;
  radiusMeters?: number;
}

function query(params: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value));
  }
  const value = search.toString();
  return value ? `?${value}` : '';
}

export function listAttendance(params: {
  page?: number;
  pageSize?: number;
  workDate?: string;
  from?: string;
  to?: string;
  status?: string;
  employeeId?: string;
  flaggedOnly?: boolean;
}): Promise<AttendanceListResult> {
  return api.get<AttendanceListResult>(`/attendance${query(params)}`);
}

export function punchAttendance(input: {
  action: 'in' | 'out';
  workDate?: string;
  notes?: string | null;
  location?: PunchLocationInput | null;
  device?: PunchDeviceInput | null;
}): Promise<{ record: AttendanceRecordDto }> {
  return api.post<{ record: AttendanceRecordDto }>('/attendance/punch', input);
}

export function listOffices(): Promise<{ offices: OfficeLocationDto[] }> {
  return api.get<{ offices: OfficeLocationDto[] }>('/attendance/offices');
}

export function createOffice(input: OfficeLocationInput): Promise<{ office: OfficeLocationDto }> {
  return api.post<{ office: OfficeLocationDto }>('/attendance/offices', input);
}

export function updateOffice(
  id: string,
  input: Partial<OfficeLocationInput> & { isActive?: boolean }
): Promise<{ office: OfficeLocationDto }> {
  return api.patch<{ office: OfficeLocationDto }>(`/attendance/offices/${id}`, input);
}

export function getAttendanceSettings(): Promise<AttendanceSettingsDto> {
  return api.get<AttendanceSettingsDto>('/attendance/settings');
}

export function updateAttendanceSettings(input: {
  geofenceEnabled: boolean;
}): Promise<AttendanceSettingsDto> {
  return api.patch<AttendanceSettingsDto>('/attendance/settings', input);
}

export function assignEmployeeOffice(
  employeeId: string,
  officeLocationId: string | null
): Promise<{ employeeId: string; officeLocationId: string | null }> {
  return api.patch<{ employeeId: string; officeLocationId: string | null }>(
    `/attendance/employees/${employeeId}/office`,
    { officeLocationId }
  );
}

export function downloadTimesheet(params: {
  from: string;
  to: string;
  status?: string;
  employeeId?: string;
}): Promise<{ blob: Blob; filename: string | null }> {
  return api.download(`/attendance/timesheet${query(params)}`);
}
```

- [ ] **Step 6: Typecheck**

Run: `npm run typecheck`
Expected: no errors.

- [ ] **Step 7: Commit**

```bash
git add apps/api/src/routes/employees.dto.ts apps/web/src/types/index.ts apps/web/src/lib/utils.ts apps/web/src/lib/device.ts apps/web/src/lib/attendance.ts
git commit -m "feat(web): add attendance geo types and API client"
```

---

## Task 12: Attendance page geolocation, device badges, and export

**Files:**
- Create: `apps/web/src/components/attendance/TimesheetExport.tsx`
- Modify: `apps/web/src/pages/AttendancePage.tsx`

- [ ] **Step 1: Create the timesheet export control**

Create `apps/web/src/components/attendance/TimesheetExport.tsx`:

```tsx
import React, { useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { Button } from '../ui/Button';
import { ApiError } from '../../lib/api';
import { downloadTimesheet } from '../../lib/attendance';
import { todayInTimeZone } from '../../lib/utils';

function monthStart(timeZone: string): string {
  return `${todayInTimeZone(timeZone).slice(0, 7)}-01`;
}

export const TimesheetExport: React.FC<{ timeZone: string }> = ({ timeZone }) => {
  const [from, setFrom] = useState(() => monthStart(timeZone));
  const [to, setTo] = useState(() => todayInTimeZone(timeZone));
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const download = async () => {
    setDownloading(true);
    setError(null);
    try {
      const { blob, filename } = await downloadTimesheet({ from, to });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename ?? `timesheet-${from}-${to}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not export the timesheet.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-2">
        <input
          type="date"
          value={from}
          onChange={(event) => setFrom(event.target.value)}
          aria-label="Timesheet start date"
          className="text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-slate-700"
        />
        <span className="text-xs text-slate-400">to</span>
        <input
          type="date"
          value={to}
          onChange={(event) => setTo(event.target.value)}
          aria-label="Timesheet end date"
          className="text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-slate-700"
        />
        <Button
          variant="outline"
          size="sm"
          icon={
            downloading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )
          }
          onClick={() => void download()}
          disabled={downloading}
        >
          Export CSV
        </Button>
      </div>
      {error && <p className="text-[11px] text-rose-600">{error}</p>}
    </div>
  );
};
```

- [ ] **Step 2: Replace the attendance page**

Replace `apps/web/src/pages/AttendancePage.tsx` with:

```tsx
import React, { useCallback, useEffect, useState } from 'react';
import {
  Calendar,
  CheckCircle,
  Clock,
  Laptop,
  Loader2,
  LogIn,
  LogOut,
  MapPin,
  RefreshCw,
  ShieldAlert,
  Smartphone,
} from 'lucide-react';
import { Card, CardContent } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../components/ui/Table';
import { EmptyState } from '../components/ui/EmptyState';
import { LocationsPanel } from '../components/attendance/LocationsPanel';
import { TimesheetExport } from '../components/attendance/TimesheetExport';
import { useAuth } from '../contexts/AuthContext';
import { ApiError } from '../lib/api';
import { listAttendance, punchAttendance } from '../lib/attendance';
import { getDeviceIdentity, requestLocation } from '../lib/device';
import { formatDate, formatTimeInTimeZone, todayInTimeZone } from '../lib/utils';
import type { AttendanceListResult, AttendanceStatus, GeofenceStatus } from '../types';

export const AttendancePage: React.FC = () => {
  const { user, organization } = useAuth();
  const timezone = organization?.timezone ?? 'UTC';
  const isHr =
    user?.role === 'SUPER_ADMIN' || user?.role === 'ADMIN' || user?.role === 'HR_MANAGER';

  const [workDate, setWorkDate] = useState(() => todayInTimeZone(timezone));
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [locationsOpen, setLocationsOpen] = useState(false);
  const [data, setData] = useState<AttendanceListResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState<'in' | 'out' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // The organization (and its timezone) arrives asynchronously after sign-in.
  // Re-anchor the default work date once it is known.
  useEffect(() => {
    setWorkDate(todayInTimeZone(timezone));
  }, [timezone]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setForbidden(false);
    try {
      const result = await listAttendance({
        workDate,
        page: 1,
        pageSize: 100,
        flaggedOnly,
      });
      setData(result);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 403) setForbidden(true);
      else setError(caught instanceof ApiError ? caught.message : 'Could not load attendance.');
    } finally {
      setLoading(false);
    }
  }, [workDate, flaggedOnly]);

  useEffect(() => {
    void load();
  }, [load]);

  const punch = async (action: 'in' | 'out') => {
    setActing(action);
    setError(null);
    setNotice(null);
    try {
      const device = getDeviceIdentity();
      const location = await requestLocation();
      await punchAttendance({ action, workDate, location, device });
      setNotice(action === 'in' ? 'Clocked in successfully.' : 'Clocked out successfully.');
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Punch action failed.');
    } finally {
      setActing(null);
    }
  };

  const getStatusBadge = (status: AttendanceStatus) => {
    switch (status) {
      case 'PRESENT':
        return <Badge variant="success" dot size="sm">Present</Badge>;
      case 'REMOTE':
        return <Badge variant="info" dot size="sm">Remote</Badge>;
      case 'HALF_DAY':
        return <Badge variant="warning" dot size="sm">Half Day</Badge>;
      case 'ON_LEAVE':
        return <Badge variant="danger" dot size="sm">On Leave</Badge>;
      case 'ABSENT':
        return <Badge variant="danger" size="sm">Absent</Badge>;
      default:
        return <Badge variant="neutral" size="sm">{status}</Badge>;
    }
  };

  const getGeofenceBadge = (status: GeofenceStatus) => {
    switch (status) {
      case 'INSIDE':
        return <Badge variant="success" size="sm">Inside</Badge>;
      case 'OUTSIDE':
        return <Badge variant="danger" size="sm">Outside</Badge>;
      default:
        return <Badge variant="neutral" size="sm">—</Badge>;
    }
  };

  if (forbidden) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <div className="p-3 bg-rose-50 text-rose-500 rounded-full mb-3">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h2 className="text-sm font-semibold text-slate-800">Access restricted</h2>
        <p className="text-xs text-slate-500 mt-1">You don’t have access to attendance records.</p>
      </div>
    );
  }

  const summary = data?.summary;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Attendance & Time Logs</h2>
          <p className="text-xs text-slate-500 mt-1">
            Daily attendance records, self-service clock in/out, and timesheet export.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            icon={acting === 'in' ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogIn className="w-4 h-4" />}
            onClick={() => void punch('in')}
            disabled={!!acting}
          >
            Clock In
          </Button>
          <Button
            variant="outline"
            icon={acting === 'out' ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogOut className="w-4 h-4" />}
            onClick={() => void punch('out')}
            disabled={!!acting}
          >
            Clock Out
          </Button>
          {isHr && (
            <Button
              variant="outline"
              icon={<MapPin className="w-4 h-4" />}
              onClick={() => setLocationsOpen(true)}
            >
              Locations
            </Button>
          )}
        </div>
      </div>

      {isHr && <TimesheetExport timeZone={timezone} />}

      {(error || notice) && (
        <div className={`px-3 py-2 rounded-lg text-xs border ${error ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-emerald-50 border-emerald-200 text-emerald-800'}`}>
          {error ?? notice}
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <Card className="p-4"><div className="flex items-center gap-2 text-emerald-600"><CheckCircle className="w-4 h-4" /><span className="text-[11px] font-medium uppercase tracking-wider text-slate-500">Present</span></div><p className="text-2xl font-bold text-slate-900 mt-2">{summary?.present ?? 0}</p></Card>
        <Card className="p-4"><div className="flex items-center gap-2 text-sky-600"><Laptop className="w-4 h-4" /><span className="text-[11px] font-medium uppercase tracking-wider text-slate-500">Remote</span></div><p className="text-2xl font-bold text-slate-900 mt-2">{summary?.remote ?? 0}</p></Card>
        <Card className="p-4"><div className="flex items-center gap-2 text-amber-600"><Clock className="w-4 h-4" /><span className="text-[11px] font-medium uppercase tracking-wider text-slate-500">Half Day</span></div><p className="text-2xl font-bold text-slate-900 mt-2">{summary?.halfDay ?? 0}</p></Card>
        <Card className="p-4"><div className="flex items-center gap-2 text-rose-600"><Calendar className="w-4 h-4" /><span className="text-[11px] font-medium uppercase tracking-wider text-slate-500">Leave/Absent</span></div><p className="text-2xl font-bold text-slate-900 mt-2">{(summary?.onLeave ?? 0) + (summary?.absent ?? 0)}</p></Card>
      </div>

      <Card>
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-slate-500" />
            <label className="text-xs font-semibold text-slate-800" htmlFor="attendance-date">Work Date</label>
            <input id="attendance-date" type="date" value={workDate} onChange={(event) => setWorkDate(event.target.value)} className="text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-slate-700" />
          </div>
          <div className="flex items-center gap-3">
            {isHr && (
              <label className="flex items-center gap-1.5 text-xs text-slate-600">
                <input type="checkbox" checked={flaggedOnly} onChange={(event) => setFlaggedOnly(event.target.checked)} />
                Flagged only
              </label>
            )}
            <Button variant="ghost" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={() => void load()} disabled={loading}>Refresh</Button>
          </div>
        </div>
        <CardContent className="p-0">
          {loading && !data ? (
            <div className="flex items-center justify-center gap-2 py-16 text-xs text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Loading attendance…</div>
          ) : !data || data.records.length === 0 ? (
            <EmptyState icon={<Calendar className="w-6 h-6" />} title="No attendance records" description="No records found for the selected date." className="m-4" />
          ) : (
            <Table>
              <TableHeader><TableRow><TableHead>Employee</TableHead><TableHead>Department</TableHead><TableHead>Date</TableHead><TableHead>Status</TableHead><TableHead>Check In</TableHead><TableHead>Check Out</TableHead><TableHead>Office</TableHead><TableHead>Geofence</TableHead><TableHead>Device</TableHead></TableRow></TableHeader>
              <TableBody>
                {data.records.map((record) => (
                  <TableRow key={record.id}>
                    <TableCell><div><p className="text-xs font-semibold text-slate-800">{record.employeeName}</p><p className="text-[10px] text-slate-400">{record.employeeNumber}</p></div></TableCell>
                    <TableCell className="text-xs text-slate-600">{record.departmentName ?? '—'}</TableCell>
                    <TableCell className="text-xs text-slate-600">{formatDate(record.workDate)}</TableCell>
                    <TableCell>{getStatusBadge(record.status)}</TableCell>
                    <TableCell className="text-xs text-slate-600">{record.checkInTime ? formatTimeInTimeZone(record.checkInTime, timezone) : '—'}</TableCell>
                    <TableCell className="text-xs text-slate-600">{record.checkOutTime ? formatTimeInTimeZone(record.checkOutTime, timezone) : '—'}</TableCell>
                    <TableCell className="text-xs text-slate-600">{record.officeName ?? '—'}</TableCell>
                    <TableCell>{getGeofenceBadge(record.geofenceStatus)}</TableCell>
                    <TableCell>
                      <div className="flex flex-col gap-1">
                        <span className="text-xs text-slate-600">{record.deviceLabel ?? '—'}</span>
                        {record.isNewDevice && <Badge variant="warning" size="sm"><Smartphone className="w-3 h-3" /> New device</Badge>}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {isHr && <LocationsPanel open={locationsOpen} onClose={() => setLocationsOpen(false)} />}
    </div>
  );
};
```

- [ ] **Step 3: Typecheck**

Run: `npm run typecheck --workspace=apps/web`
Expected: only the missing `LocationsPanel` import error remains until Task 13.

- [ ] **Step 4: Commit after Task 13**

Do not commit yet; Task 13 creates the missing component.

---

## Task 13: Locations and geofence admin panel

**Files:**
- Create: `apps/web/src/components/attendance/LocationsPanel.tsx`
- Commit: the page and panel together

- [ ] **Step 1: Create the panel**

Create `apps/web/src/components/attendance/LocationsPanel.tsx`:

```tsx
import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Loader2, MapPin, Pencil, Plus, Users } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { ApiError } from '../../lib/api';
import {
  assignEmployeeOffice,
  createOffice,
  getAttendanceSettings,
  listOffices,
  updateAttendanceSettings,
  updateOffice,
} from '../../lib/attendance';
import { listEmployees } from '../../lib/employees';
import type { EmployeeDto, OfficeLocationDto } from '../../types';

interface LocationsPanelProps {
  open: boolean;
  onClose: () => void;
}

interface OfficeFormState {
  id: string | null;
  name: string;
  latitude: string;
  longitude: string;
  radiusMeters: string;
  isActive: boolean;
}

const EMPTY_FORM: OfficeFormState = {
  id: null,
  name: '',
  latitude: '',
  longitude: '',
  radiusMeters: '150',
  isActive: true,
};

export const LocationsPanel: React.FC<LocationsPanelProps> = ({ open, onClose }) => {
  const [offices, setOffices] = useState<OfficeLocationDto[]>([]);
  const [geofenceEnabled, setGeofenceEnabled] = useState(false);
  const [timezone, setTimezone] = useState('UTC');
  const [mode, setMode] = useState<'list' | 'form' | 'assign'>('list');
  const [form, setForm] = useState<OfficeFormState>(EMPTY_FORM);
  const [employees, setEmployees] = useState<EmployeeDto[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [officeResult, settings] = await Promise.all([
        listOffices(),
        getAttendanceSettings(),
      ]);
      setOffices(officeResult.offices);
      setGeofenceEnabled(settings.geofenceEnabled);
      setTimezone(settings.timezone);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not load locations.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setMode('list');
      setError(null);
      void load();
    }
  }, [open, load]);

  const loadEmployees = useCallback(async (term: string) => {
    setError(null);
    try {
      const result = await listEmployees({ page: 1, pageSize: 100, search: term });
      setEmployees(result.employees);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not load employees.');
    }
  }, []);

  const toggleGeofence = async (enabled: boolean) => {
    setSaving(true);
    setError(null);
    try {
      const settings = await updateAttendanceSettings({ geofenceEnabled: enabled });
      setGeofenceEnabled(settings.geofenceEnabled);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not update the geofence setting.');
    } finally {
      setSaving(false);
    }
  };

  const startCreate = () => {
    setForm(EMPTY_FORM);
    setError(null);
    setMode('form');
  };

  const startEdit = (office: OfficeLocationDto) => {
    setForm({
      id: office.id,
      name: office.name,
      latitude: office.latitude,
      longitude: office.longitude,
      radiusMeters: String(office.radiusMeters),
      isActive: office.isActive,
    });
    setError(null);
    setMode('form');
  };

  const useCurrentLocation = () => {
    if (!('geolocation' in navigator)) {
      setError('Geolocation is not available in this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) =>
        setForm((current) => ({
          ...current,
          latitude: position.coords.latitude.toFixed(6),
          longitude: position.coords.longitude.toFixed(6),
        })),
      () => setError('Could not read your current location.'),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const saveOffice = async () => {
    const latitude = Number(form.latitude);
    const longitude = Number(form.longitude);
    const radiusMeters = Number(form.radiusMeters);

    if (
      !form.name.trim() ||
      !form.latitude.trim() ||
      !form.longitude.trim() ||
      !form.radiusMeters.trim() ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      !Number.isFinite(radiusMeters) ||
      radiusMeters < 25 ||
      radiusMeters > 5000
    ) {
      setError('Enter a name, valid coordinates, and a radius between 25 and 5000 metres.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      if (form.id) {
        await updateOffice(form.id, {
          name: form.name.trim(),
          latitude,
          longitude,
          radiusMeters,
          isActive: form.isActive,
        });
      } else {
        await createOffice({
          name: form.name.trim(),
          latitude,
          longitude,
          radiusMeters,
        });
      }
      await load();
      setMode('list');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not save the office.');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (office: OfficeLocationDto) => {
    setSaving(true);
    setError(null);
    try {
      await updateOffice(office.id, { isActive: !office.isActive });
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not update the office.');
    } finally {
      setSaving(false);
    }
  };

  const openAssignments = async () => {
    setMode('assign');
    setSearch('');
    await loadEmployees('');
  };

  const changeAssignment = async (employeeId: string, officeLocationId: string) => {
    setError(null);
    try {
      await assignEmployeeOffice(employeeId, officeLocationId || null);
      setEmployees((current) =>
        current.map((employee) =>
          employee.id === employeeId
            ? { ...employee, officeLocationId: officeLocationId || null }
            : employee
        )
      );
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not assign the employee.');
    }
  };

  return (
    <Modal
      open={open}
      title="Locations & Geofence"
      description="Configure office sites and optional geofence enforcement."
      onClose={onClose}
      className="max-w-3xl"
    >
      {error && (
        <div className="mx-6 mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-xs text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading locations…
        </div>
      ) : mode === 'form' ? (
        <div className="p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-800">
              {form.id ? 'Edit office' : 'New office'}
            </h3>
            <Button
              variant="ghost"
              size="sm"
              icon={<ArrowLeft className="w-3.5 h-3.5" />}
              onClick={() => setMode('list')}
            >
              Back
            </Button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium text-slate-700">
              Name
              <input
                value={form.name}
                onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-700"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Radius (metres)
              <input
                type="number"
                min={25}
                max={5000}
                value={form.radiusMeters}
                onChange={(event) => setForm((current) => ({ ...current, radiusMeters: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-700"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Latitude
              <input
                value={form.latitude}
                onChange={(event) => setForm((current) => ({ ...current, latitude: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-700"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Longitude
              <input
                value={form.longitude}
                onChange={(event) => setForm((current) => ({ ...current, longitude: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-700"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="outline"
              size="sm"
              icon={<MapPin className="w-3.5 h-3.5" />}
              onClick={useCurrentLocation}
            >
              Use my current location
            </Button>
            {form.id && (
              <label className="flex items-center gap-1.5 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(event) => setForm((current) => ({ ...current, isActive: event.target.checked }))}
                />
                Active
              </label>
            )}
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setMode('list')}>Cancel</Button>
            <Button
              onClick={() => void saveOffice()}
              disabled={saving}
              icon={saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
            >
              {form.id ? 'Save changes' : 'Create office'}
            </Button>
          </div>
        </div>
      ) : mode === 'assign' ? (
        <div className="p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-800">Assign employees</h3>
            <Button
              variant="ghost"
              size="sm"
              icon={<ArrowLeft className="w-3.5 h-3.5" />}
              onClick={() => setMode('list')}
            >
              Back
            </Button>
          </div>

          <div className="flex items-center gap-2">
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search employees"
              className="flex-1 rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-700"
            />
            <Button variant="outline" size="sm" onClick={() => void loadEmployees(search)}>
              Search
            </Button>
          </div>

          <p className="text-[11px] text-slate-500">
            Unassigned employees may punch at any active office. Assigning an employee limits
            geofence checks to that office.
          </p>

          <div className="max-h-80 space-y-2 overflow-y-auto">
            {employees.map((employee) => (
              <div
                key={employee.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-2"
              >
                <div>
                  <p className="text-xs font-semibold text-slate-800">
                    {employee.firstName} {employee.lastName}
                  </p>
                  <p className="text-[10px] text-slate-400">{employee.employeeNumber}</p>
                </div>
                <select
                  value={employee.officeLocationId ?? ''}
                  onChange={(event) => void changeAssignment(employee.id, event.target.value)}
                  className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-700"
                >
                  <option value="">Any active office</option>
                  {offices
                    .filter((office) => office.isActive)
                    .map((office) => (
                      <option key={office.id} value={office.id}>{office.name}</option>
                    ))}
                </select>
              </div>
            ))}
            {employees.length === 0 && (
              <p className="py-8 text-center text-xs text-slate-500">No employees found.</p>
            )}
          </div>
        </div>
      ) : (
        <div className="p-6 space-y-4">
          <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div>
              <p className="text-xs font-semibold text-slate-800">Geofence enforcement</p>
              <p className="text-[11px] text-slate-500">
                When on, clock-in and clock-out require a location inside an allowed office.
              </p>
            </div>
            <input
              type="checkbox"
              checked={geofenceEnabled}
              onChange={(event) => void toggleGeofence(event.target.checked)}
              disabled={saving}
              className="h-4 w-4"
              aria-label="Enable geofence enforcement"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500">Timezone: {timezone}</p>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                icon={<Users className="w-3.5 h-3.5" />}
                onClick={() => void openAssignments()}
              >
                Assign employees
              </Button>
              <Button
                size="sm"
                icon={<Plus className="w-3.5 h-3.5" />}
                onClick={startCreate}
              >
                Add office
              </Button>
            </div>
          </div>

          {offices.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">No office locations yet.</p>
          ) : (
            <div className="space-y-2">
              {offices.map((office) => (
                <div
                  key={office.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-semibold text-slate-800">{office.name}</p>
                      <Badge variant={office.isActive ? 'success' : 'neutral'} size="sm">
                        {office.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {office.latitude}, {office.longitude} · {office.radiusMeters} m ·{' '}
                      {office.assignedEmployees} assigned
                    </p>
                  </div>
                  <div className="flex gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={<Pencil className="w-3.5 h-3.5" />}
                      onClick={() => startEdit(office)}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => void toggleActive(office)}
                      disabled={saving}
                    >
                      {office.isActive ? 'Deactivate' : 'Activate'}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
};
```

- [ ] **Step 2: Typecheck the web app**

Run: `npm run typecheck --workspace=apps/web`
Expected: no errors.

- [ ] **Step 3: Build the web app**

Run: `npm run build --workspace=apps/web`
Expected: Vite build succeeds.

- [ ] **Step 4: Commit the page and panel**

```bash
git add apps/web/src/pages/AttendancePage.tsx apps/web/src/components/attendance/LocationsPanel.tsx apps/web/src/components/attendance/TimesheetExport.tsx
git commit -m "feat(web): add attendance locations and timesheet controls"
```

---

## Task 14: Documentation

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Update the stale phase line**

Replace:

```md
Payroll registers can now be imported and validated into dedicated import tables; attendance, leave, and finalized payroll remain demo views.
```

with:

```md
Payroll registers can now be imported and validated into dedicated import tables; the employee directory, attendance, leave, payroll imports, and payroll calculation are backed by live APIs, while dashboard analytics remain illustrative.
```

- [ ] **Step 2: Add the attendance section**

Insert before `## 12. API Endpoints`:

```md
## 12. Attendance System

Attendance is live at `/attendance`. Employees clock in and out from the page;
HR can upsert records for any employee. Each record is one employee-day and
stores status, check-in/out instants, notes, and optional location/device
metadata.

- **Office locations:** HR defines one or more offices with latitude, longitude,
  and an allowed radius from the **Locations** panel on the Attendance page.
- **Geofence enforcement:** Off by default. When enabled, clock-in and clock-out
  require a browser location within an allowed office. Employees assigned to an
  office are checked against that office; unassigned employees may match any
  active office.
- **Device awareness:** The browser stores a device ID and label. The first punch
  from a device is flagged as a new device. Flagging never blocks a punch.
- **Timezone:** Work dates default to today in the organization timezone, and
  exported times use that timezone.
- **Timesheet export:** HR exports any date range; managers and employees export
  their own records. CSV columns cover employee, date, status, times, hours,
  office, geofence result, device flag, and notes. Exports are capped at 92 days
  and 50,000 rows.
- **Privacy:** Raw coordinates and device IDs are not returned by the attendance
  list; HR sees office and geofence summaries.
```

- [ ] **Step 3: Renumber the following sections**

Change `## 12. API Endpoints` to `## 13. API Endpoints`.

Change `## 13. Next Implementation Milestones` to `## 14. Next Implementation Milestones`.

- [ ] **Step 4: Mark milestone 4 complete**

Replace:

```md
4. **Attendance System:** Geo/device-aware clock-in punch engine and timesheet export.
```

with:

```md
4. ~~**Attendance System:**~~ Complete — optional geofence enforcement, multi-office locations, device flags, organization-timezone work dates, and CSV timesheet export.
```

- [ ] **Step 5: Commit**

```bash
git add README.md
git commit -m "docs: document attendance geofencing and timesheets"
```

---

## Task 15: Final verification

**Files:**
- No new files

- [ ] **Step 1: Validate the Prisma schema**

Run: `npm run prisma:validate`
Expected: schema is valid.

- [ ] **Step 2: Typecheck both workspaces**

Run: `npm run typecheck`
Expected: no errors.

- [ ] **Step 3: Run the unit suites**

Run: `npm test`
Expected: all existing unit tests plus the new timezone, geofence, schema, and CSV tests pass.

- [ ] **Step 4: Run the integration suites**

Run:

```bash
RUN_DB_INTEGRATION=1 DIRECT_URL="$(grep '^DIRECT_URL=' .env | cut -d= -f2- | tr -d '\"')" npm run test:integration --workspace=apps/api
```

Expected: all existing integration tests plus the new office, geofence, device, timezone, timesheet, and RLS tests pass.

- [ ] **Step 5: Build both workspaces**

Run: `npm run build`
Expected: API TypeScript build and Vite web build succeed.

- [ ] **Step 6: Confirm protected files are not staged**

Run: `git status --short`
Expected: `apps/web/src/pages/DashboardPage.tsx`, `DepartmentsPage.tsx`, and `SettingsPage.tsx` still show as modified and uncommitted. They must never be added.

- [ ] **Step 7: Final commit**

```bash
git status --short
git log --oneline -12
```

Expected: every attendance task is committed on `feat/attendance-system`, and only the three protected files remain unstaged.

---

## Notes for the implementer

- Run commands from the repository root unless a step says otherwise.
- The API unit test script is `npm test --workspace=apps/api`; the root `npm test` runs API then web typecheck.
- Integration tests are skipped unless `RUN_DB_INTEGRATION=1` and `DIRECT_URL` are set.
- Never stage or commit `apps/web/src/pages/DashboardPage.tsx`, `DepartmentsPage.tsx`, or `SettingsPage.tsx`.
- If Prisma reports a drift after applying the migration, run `npm run prisma:generate` and retry.
- If the geofence boundary test is flaky, keep the radius margin at least 20 m; do not assert exact metres.


---

---

---

---

---

---

---
