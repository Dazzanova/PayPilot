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
