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
