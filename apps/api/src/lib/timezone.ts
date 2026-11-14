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
