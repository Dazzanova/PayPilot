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
