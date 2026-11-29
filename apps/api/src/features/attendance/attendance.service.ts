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
  const location =
    input.location &&
    typeof input.location.latitude === 'number' &&
    typeof input.location.longitude === 'number'
      ? {
          latitude: input.location.latitude,
          longitude: input.location.longitude,
          accuracyMeters: input.location.accuracyMeters ?? null,
        }
      : null;
  const evaluation = evaluateGeofence({
    location,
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
