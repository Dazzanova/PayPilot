import { Holiday, Prisma } from '@prisma/client';
import { HttpError } from '../../lib/httpError';
import { todayInTimeZone } from '../../lib/timezone';
import type { HolidayCreateInput, HolidayUpdateInput } from './leave.schema';

type Tx = Prisma.TransactionClient;

export interface HolidayDto {
  id: string;
  date: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

function toDto(row: Holiday): HolidayDto {
  return {
    id: row.id,
    date: row.date.toISOString().slice(0, 10),
    name: row.name,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function dateValue(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

export async function listHolidays(
  tx: Tx,
  organizationId: string,
  year: number | undefined,
  timezone: string
) {
  const selected = year ?? Number(todayInTimeZone(timezone).slice(0, 4));
  const holidays = await tx.holiday.findMany({
    where: {
      organizationId,
      date: {
        gte: dateValue(`${selected}-01-01`),
        lte: dateValue(`${selected}-12-31`),
      },
    },
    orderBy: { date: 'asc' },
  });
  return { year: selected, holidays: holidays.map(toDto) };
}

async function assertDateAvailable(
  tx: Tx,
  organizationId: string,
  date: string,
  excludeId?: string
): Promise<void> {
  const duplicate = await tx.holiday.findFirst({
    where: {
      organizationId,
      date: dateValue(date),
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: { id: true },
  });
  if (duplicate) {
    throw new HttpError(409, 'HOLIDAY_EXISTS', 'A holiday already exists on that date');
  }
}

export async function createHoliday(
  tx: Tx,
  organizationId: string,
  actorId: string,
  input: HolidayCreateInput
): Promise<HolidayDto> {
  await assertDateAvailable(tx, organizationId, input.date);

  const holiday = await tx.holiday.create({
    data: {
      organizationId,
      date: dateValue(input.date),
      name: input.name,
    },
  });

  await tx.auditLog.create({
    data: {
      organizationId,
      actorId,
      action: 'holiday.created',
      entityType: 'Holiday',
      entityId: holiday.id,
      metadata: { date: input.date, name: input.name },
    },
  });

  return toDto(holiday);
}

export async function updateHoliday(
  tx: Tx,
  organizationId: string,
  actorId: string,
  holidayId: string,
  input: HolidayUpdateInput
): Promise<HolidayDto> {
  const existing = await tx.holiday.findFirst({
    where: { id: holidayId, organizationId },
  });
  if (!existing) {
    throw new HttpError(404, 'HOLIDAY_NOT_FOUND', 'Holiday not found');
  }

  if (input.date !== undefined) {
    await assertDateAvailable(tx, organizationId, input.date, holidayId);
  }

  const holiday = await tx.holiday.update({
    where: { id: holidayId },
    data: {
      ...(input.date !== undefined ? { date: dateValue(input.date) } : {}),
      ...(input.name !== undefined ? { name: input.name } : {}),
    },
  });

  await tx.auditLog.create({
    data: {
      organizationId,
      actorId,
      action: 'holiday.updated',
      entityType: 'Holiday',
      entityId: holiday.id,
      metadata: { changedFields: Object.keys(input) },
    },
  });

  return toDto(holiday);
}

export async function deleteHoliday(
  tx: Tx,
  organizationId: string,
  actorId: string,
  holidayId: string
): Promise<void> {
  const existing = await tx.holiday.findFirst({
    where: { id: holidayId, organizationId },
  });
  if (!existing) {
    throw new HttpError(404, 'HOLIDAY_NOT_FOUND', 'Holiday not found');
  }

  await tx.holiday.delete({ where: { id: holidayId } });

  await tx.auditLog.create({
    data: {
      organizationId,
      actorId,
      action: 'holiday.deleted',
      entityType: 'Holiday',
      entityId: holidayId,
      metadata: { date: existing.date.toISOString().slice(0, 10), name: existing.name },
    },
  });
}
