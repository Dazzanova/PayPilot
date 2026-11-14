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
