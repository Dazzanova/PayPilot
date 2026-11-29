import { describe, expect, it } from 'vitest';
import { formatCurrency, formatDate, formatMoney, formatTimeInTimeZone, todayInTimeZone } from './utils';

describe('formatCurrency', () => {
  it('formats whole-dollar amounts without fractional digits', () => {
    expect(formatCurrency(1234.56)).toBe('$1,235');
  });

  it('supports currencies other than the default USD', () => {
    expect(formatCurrency(1200, 'EUR')).toContain('€');
  });
});

describe('formatMoney', () => {
  it('keeps two decimal places for payroll amounts', () => {
    expect(formatMoney(1234)).toBe('$1,234.00');
    expect(formatMoney(-12.5)).toBe('-$12.50');
  });
});

describe('formatDate', () => {
  it('formats a date-only value as its calendar date', () => {
    expect(formatDate('2025-03-02')).toBe('Mar 2, 2025');
  });
});

describe('time-zone formatters', () => {
  it('returns an ISO calendar date for a valid time zone', () => {
    expect(todayInTimeZone('Asia/Kolkata')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('falls back to local time formatting for an invalid time zone', () => {
    const timestamp = '2025-01-15T13:05:00.000Z';
    const expectedLocalTime = new Date(timestamp).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });

    expect(formatTimeInTimeZone(timestamp, 'Not/A-Time-Zone')).toBe(expectedLocalTime);
  });
});
