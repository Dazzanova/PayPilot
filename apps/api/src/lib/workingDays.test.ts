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
