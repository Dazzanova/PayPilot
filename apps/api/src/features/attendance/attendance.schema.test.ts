import test from 'node:test';
import assert from 'node:assert/strict';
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

test('attendancePunchSchema accepts clock in', () => {
  const result = attendancePunchSchema.safeParse({ action: 'in' });
  assert.equal(result.success, true);
});

test('attendancePunchSchema rejects invalid action', () => {
  const result = attendancePunchSchema.safeParse({ action: 'break' });
  assert.equal(result.success, false);
});

test('attendanceUpsertSchema rejects checkout before checkin', () => {
  const result = attendanceUpsertSchema.safeParse({
    employeeId: '00000000-0000-0000-0000-000000000001',
    workDate: '2026-11-08',
    status: 'PRESENT',
    checkInTime: '2026-11-08T10:00:00.000Z',
    checkOutTime: '2026-11-08T09:00:00.000Z',
  });
  assert.equal(result.success, false);
});

test('attendance schemas reject impossible calendar dates', () => {
  assert.equal(attendancePunchSchema.safeParse({ action: 'in', workDate: '2026-02-30' }).success, false);
  assert.equal(
    attendanceUpsertSchema.safeParse({
      employeeId: '00000000-0000-0000-0000-000000000001',
      workDate: '2026-13-01',
      status: 'PRESENT',
    }).success,
    false
  );
});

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
