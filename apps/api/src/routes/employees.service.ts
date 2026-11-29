import { Prisma, UserRole } from '@prisma/client';
import { config } from '../config/env';
import { HttpError } from '../lib/httpError';
import { nextEmployeeNumber } from '../lib/employeeNumber';
import type { AccountProvisioner } from '../lib/keycloakAdmin';
import { logger } from '../lib/logger';
import {
  EmployeeCreateInput,
  EmployeeInviteInput,
  EmployeeListQuery,
  EmployeeUpdateInput,
} from './employees.schema';
import { EmployeeWithRelations, toEmployeeDto } from './employees.dto';

const EMPLOYEE_INCLUDE = {
  department: true,
  manager: { select: { firstName: true, lastName: true, employeeNumber: true } },
  user: {
    select: {
      id: true,
      email: true,
      role: true,
      isActive: true,
      identitySubject: true,
    },
  },
} as const;

type Tx = Prisma.TransactionClient;

async function acquireAdvisoryLock(
  tx: Tx,
  organizationId: string,
  key: string
): Promise<void> {
  await tx.$executeRaw`
    SELECT pg_advisory_xact_lock(
      hashtext(${organizationId}::text),
      hashtext(${key}::text)
    )
  `;
}

/**
 * Serializes employee-number allocation and email changes for one tenant.
 * Create and update must share this lock so the email pre-check cannot be
 * overtaken between the check and the write.
 */
async function acquireEmployeeLock(tx: Tx, organizationId: string): Promise<void> {
  await acquireAdvisoryLock(tx, organizationId, 'employee_number');
}

/**
 * Serializes status transitions for one employee so the audit `from` value is
 * read from the same state that the update replaces.
 */
async function acquireEmployeeStatusLock(
  tx: Tx,
  organizationId: string,
  employeeId: string
): Promise<void> {
  await acquireAdvisoryLock(tx, organizationId, `employee_status:${employeeId}`);
}

async function allocateEmployeeNumber(tx: Tx, organizationId: string): Promise<string> {
  await acquireEmployeeLock(tx, organizationId);

  const existing = await tx.employee.findMany({
    where: { organizationId },
    select: { employeeNumber: true },
  });

  return nextEmployeeNumber(existing.map((row) => row.employeeNumber));
}

async function requireEmployee(
  tx: Tx,
  organizationId: string,
  employeeId: string
): Promise<EmployeeWithRelations> {
  const employee = await tx.employee.findFirst({
    where: { id: employeeId, organizationId },
    include: EMPLOYEE_INCLUDE,
  });

  if (!employee) {
    throw new HttpError(404, 'EMPLOYEE_NOT_FOUND', 'Employee not found');
  }

  return employee;
}

async function assertEmailAvailable(
  tx: Tx,
  organizationId: string,
  email: string,
  excludeEmployeeId?: string
): Promise<void> {
  const duplicate = await tx.employee.findFirst({
    where: {
      organizationId,
      email: { equals: email, mode: 'insensitive' },
      ...(excludeEmployeeId ? { id: { not: excludeEmployeeId } } : {}),
    },
    select: { id: true },
  });

  if (duplicate) {
    throw new HttpError(409, 'EMAIL_ALREADY_EXISTS', 'An employee with this email already exists');
  }
}

async function assertDepartment(
  tx: Tx,
  organizationId: string,
  departmentId: string | null | undefined
): Promise<void> {
  if (!departmentId) {
    return;
  }

  const department = await tx.department.findFirst({
    where: { id: departmentId, organizationId },
    select: { id: true },
  });

  if (!department) {
    throw new HttpError(400, 'INVALID_DEPARTMENT', 'Department does not exist in this organization');
  }
}

async function assertManager(
  tx: Tx,
  organizationId: string,
  employeeId: string | null,
  managerId: string | null | undefined
): Promise<void> {
  if (managerId === undefined || managerId === null) {
    return;
  }

  if (employeeId && managerId === employeeId) {
    throw new HttpError(400, 'INVALID_MANAGER', 'An employee cannot manage themselves');
  }

  const manager = await tx.employee.findFirst({
    where: { id: managerId, organizationId },
    select: { id: true, managerId: true },
  });

  if (!manager) {
    throw new HttpError(400, 'INVALID_MANAGER', 'Manager does not exist in this organization');
  }

  if (employeeId && manager.managerId === employeeId) {
    throw new HttpError(400, 'INVALID_MANAGER', 'Reporting lines cannot form a cycle');
  }
}

function isRecordNotFound(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2025'
  );
}

function isForeignKeyViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2003'
  );
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

// Prisma on this PostgreSQL setup reports P2002 with meta.target = null, so the
// constraint name is not usable for classification. Callers therefore
// pre-check the conflict they can identify while holding the tenant lock and
// treat any remaining P2002 as the other unique constraint.
function isUniqueViolationError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

async function writeAudit(
  tx: Tx,
  organizationId: string,
  actorId: string,
  action: string,
  employeeId: string,
  metadata: Prisma.InputJsonValue
): Promise<void> {
  await tx.auditLog.create({
    data: {
      organizationId,
      actorId,
      action,
      entityType: 'Employee',
      entityId: employeeId,
      metadata,
    },
  });
}

export interface EmployeeListResult {
  employees: ReturnType<typeof toEmployeeDto>[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
  summary: {
    total: number;
    active: number;
    onLeave: number;
    suspended: number;
    terminated: number;
  };
  sort: { field: EmployeeListQuery['sort']; order: EmployeeListQuery['order'] };
}

export async function listEmployees(
  tx: Tx,
  organizationId: string,
  query: EmployeeListQuery
): Promise<EmployeeListResult> {
  const where: Prisma.EmployeeWhereInput = { organizationId };

  const orderBy: Prisma.EmployeeOrderByWithRelationInput[] = [
    { [query.sort]: query.order },
    { id: 'asc' },
  ];

  if (query.search) {
    const search = escapeLikePattern(query.search);
    where.OR = [
      { firstName: { contains: search, mode: 'insensitive' } },
      { lastName: { contains: search, mode: 'insensitive' } },
      { email: { contains: search, mode: 'insensitive' } },
      { employeeNumber: { contains: search, mode: 'insensitive' } },
      { jobTitle: { contains: search, mode: 'insensitive' } },
    ];
  }
  if (query.departmentId) {
    where.departmentId = query.departmentId;
  }
  if (query.status) {
    where.status = query.status;
  }

  const [total, employees, grouped] = await Promise.all([
    tx.employee.count({ where }),
    tx.employee.findMany({
      where,
      include: EMPLOYEE_INCLUDE,
      orderBy,
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    tx.employee.groupBy({
      by: ['status'],
      where: { organizationId },
      _count: { _all: true },
    }),
  ]);

  const counts = new Map(grouped.map((row) => [row.status, row._count._all]));
  const summaryTotal = grouped.reduce((sum, row) => sum + row._count._all, 0);

  return {
    employees: employees.map(toEmployeeDto),
    pagination: {
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    },
    summary: {
      total: summaryTotal,
      active: counts.get('ACTIVE') ?? 0,
      onLeave: counts.get('ON_LEAVE') ?? 0,
      suspended: counts.get('SUSPENDED') ?? 0,
      terminated: counts.get('TERMINATED') ?? 0,
    },
    sort: { field: query.sort, order: query.order },
  };
}

export async function getEmployee(tx: Tx, organizationId: string, employeeId: string) {
  const employee = await requireEmployee(tx, organizationId, employeeId);
  return toEmployeeDto(employee);
}

export interface InvitedAccount {
  userId: string;
  email: string;
  role: UserRole;
  temporaryPassword: string | null;
}

export async function inviteEmployee(
  tx: Tx,
  organizationId: string,
  actorId: string,
  employeeId: string,
  role: EmployeeInviteInput['role'],
  provisioner: AccountProvisioner
): Promise<{
  employee: ReturnType<typeof toEmployeeDto>;
  account: InvitedAccount;
}> {
  const employee = await requireEmployee(tx, organizationId, employeeId);

  if (employee.userId) {
    throw new HttpError(
      409,
      'EMPLOYEE_ALREADY_HAS_ACCOUNT',
      'This employee already has an account'
    );
  }

  const existingUser = await tx.user.findUnique({
    where: { email: employee.email },
  });

  if (existingUser) {
    if (existingUser.organizationId !== organizationId) {
      throw new HttpError(
        409,
        'EMAIL_ALREADY_EXISTS',
        'This email belongs to another organization'
      );
    }

    const linked = await tx.employee.findUnique({
      where: { userId: existingUser.id },
      select: { id: true },
    });
    if (linked) {
      throw new HttpError(
        409,
        'EMAIL_ALREADY_EXISTS',
        'This account is already linked to another employee'
      );
    }
  }

  const provisioned = await provisioner.provisionAccount({
    email: employee.email,
    firstName: employee.firstName,
    lastName: employee.lastName,
  });

  const rollback = async (error: unknown): Promise<never> => {
    if (provisioned.created) {
      await provisioner.deleteAccount(provisioned.subject).catch((cleanupError) => {
        logger.warn(
          'Unable to roll back Keycloak user after invite failure',
          cleanupError
        );
      });
    }
    throw error;
  };

  try {
    if (
      !provisioned.created &&
      (!existingUser?.identitySubject ||
        existingUser.identitySubject !== provisioned.subject)
    ) {
      throw new HttpError(
        409,
        'KEYCLOAK_ACCOUNT_ALREADY_EXISTS',
        'An account already exists for this email and is not linked to this PayPilot user'
      );
    }

    if (
      existingUser?.identitySubject &&
      existingUser.identitySubject !== provisioned.subject
    ) {
      throw new HttpError(
        409,
        'IDENTITY_ALREADY_LINKED',
        'This account is already linked to a different sign-in identity'
      );
    }

    const user = existingUser
      ? await tx.user.update({
          where: { id: existingUser.id },
          data: {
            identityIssuer: config.KEYCLOAK_ISSUER,
            identitySubject: provisioned.subject,
            role,
            isActive: true,
          },
        })
      : await tx.user.create({
          data: {
            organizationId,
            identityIssuer: config.KEYCLOAK_ISSUER,
            identitySubject: provisioned.subject,
            email: employee.email,
            role,
            isActive: true,
          },
        });

    const updated = await tx.employee.update({
      where: { id: employee.id, organizationId },
      data: { userId: user.id },
      include: EMPLOYEE_INCLUDE,
    });

    await writeAudit(
      tx,
      organizationId,
      actorId,
      'employee.account_invited',
      employee.id,
      {
        userId: user.id,
        role,
        keycloakCreated: provisioned.created,
      }
    );

    return {
      employee: toEmployeeDto(updated),
      account: {
        userId: user.id,
        email: user.email,
        role: user.role,
        temporaryPassword: provisioned.temporaryPassword,
      },
    };
  } catch (error) {
    // RLS hides users from other tenants, so a cross-tenant email collision is
    // only observable as the global unique constraint on users.email.
    if (isUniqueViolationError(error)) {
      return rollback(
        new HttpError(
          409,
          'EMAIL_ALREADY_EXISTS',
          'This email is already linked to another account'
        )
      );
    }
    return rollback(error);
  }
}

export async function createEmployee(
  tx: Tx,
  organizationId: string,
  actorId: string,
  input: EmployeeCreateInput
) {
  await assertDepartment(tx, organizationId, input.departmentId);
  await assertManager(tx, organizationId, null, input.managerId);

  const employeeNumber = await allocateEmployeeNumber(tx, organizationId);

  // Prisma reports P2002 with meta.target = null on this PostgreSQL setup, so
  // detect the email conflict up front while the advisory lock is still held.
  await assertEmailAvailable(tx, organizationId, input.email);

  let employee: EmployeeWithRelations;

  try {
    employee = await tx.employee.create({
      data: {
        organizationId,
        employeeNumber,
        firstName: input.firstName,
        lastName: input.lastName,
        email: input.email,
        phone: input.phone ?? null,
        jobTitle: input.jobTitle,
        employmentType: input.employmentType,
        joinedAt: new Date(`${input.joinedAt}T00:00:00.000Z`),
        baseSalary: new Prisma.Decimal(input.baseSalary),
        state: input.state ?? null,
        pfApplicable: input.pfApplicable,
        esiApplicable: input.esiApplicable,
        departmentId: input.departmentId ?? null,
        managerId: input.managerId ?? null,
      },
      include: EMPLOYEE_INCLUDE,
    });
  } catch (error) {
    // The email pre-check ran while the tenant advisory lock was held, so an
    // unidentifiable P2002 here can only be an employee-number collision.
    if (isUniqueViolationError(error)) {
      throw new HttpError(
        409,
        'DUPLICATE_EMPLOYEE_NUMBER',
        'Could not allocate a unique employee number'
      );
    }
    if (isForeignKeyViolation(error)) {
      throw new HttpError(
        400,
        'INVALID_DEPARTMENT',
        'Department does not exist in this organization'
      );
    }
    throw error;
  }

  await writeAudit(tx, organizationId, actorId, 'employee.created', employee.id, {
    employeeNumber: employee.employeeNumber,
  });

  return toEmployeeDto(employee);
}

export async function updateEmployee(
  tx: Tx,
  organizationId: string,
  actorId: string,
  employeeId: string,
  input: EmployeeUpdateInput
) {
  // Only email changes can collide with a concurrent create, so only those
  // updates take the numbering lock.
  if (input.email !== undefined) {
    await acquireEmployeeLock(tx, organizationId);
  }

  const existing = await requireEmployee(tx, organizationId, employeeId);

  if (input.email !== undefined && input.email !== existing.email) {
    await assertEmailAvailable(tx, organizationId, input.email, employeeId);
  }

  if (input.departmentId !== undefined) {
    await assertDepartment(tx, organizationId, input.departmentId);
  }

  if (input.managerId !== undefined) {
    await assertManager(tx, organizationId, employeeId, input.managerId);
  }

  const data: Prisma.EmployeeUpdateInput = {};
  const changedFields: string[] = [];

  if (input.firstName !== undefined && input.firstName !== existing.firstName) {
    data.firstName = input.firstName;
    changedFields.push('firstName');
  }
  if (input.lastName !== undefined && input.lastName !== existing.lastName) {
    data.lastName = input.lastName;
    changedFields.push('lastName');
  }
  if (input.email !== undefined && input.email !== existing.email) {
    data.email = input.email;
    changedFields.push('email');
  }
  if (input.phone !== undefined && input.phone !== existing.phone) {
    data.phone = input.phone;
    changedFields.push('phone');
  }
  if (input.jobTitle !== undefined && input.jobTitle !== existing.jobTitle) {
    data.jobTitle = input.jobTitle;
    changedFields.push('jobTitle');
  }
  if (
    input.employmentType !== undefined &&
    input.employmentType !== existing.employmentType
  ) {
    data.employmentType = input.employmentType;
    changedFields.push('employmentType');
  }
  if (input.joinedAt !== undefined) {
    const joinedAt = new Date(`${input.joinedAt}T00:00:00.000Z`);
    if (joinedAt.getTime() !== existing.joinedAt.getTime()) {
      data.joinedAt = joinedAt;
      changedFields.push('joinedAt');
    }
  }
  if (input.baseSalary !== undefined) {
    const baseSalary = new Prisma.Decimal(input.baseSalary);
    if (!baseSalary.equals(existing.baseSalary)) {
      data.baseSalary = baseSalary;
      changedFields.push('baseSalary');
    }
  }
  if (input.state !== undefined && input.state !== existing.state) {
    data.state = input.state;
    changedFields.push('state');
  }
  if (
    input.pfApplicable !== undefined &&
    input.pfApplicable !== existing.pfApplicable
  ) {
    data.pfApplicable = input.pfApplicable;
    changedFields.push('pfApplicable');
  }
  if (
    input.esiApplicable !== undefined &&
    input.esiApplicable !== existing.esiApplicable
  ) {
    data.esiApplicable = input.esiApplicable;
    changedFields.push('esiApplicable');
  }
  if (input.departmentId !== undefined && input.departmentId !== existing.departmentId) {
    data.department = input.departmentId
      ? { connect: { id: input.departmentId } }
      : { disconnect: true };
    changedFields.push('departmentId');
  }
  if (input.managerId !== undefined && input.managerId !== existing.managerId) {
    data.manager = input.managerId
      ? { connect: { id: input.managerId } }
      : { disconnect: true };
    changedFields.push('managerId');
  }

  if (changedFields.length === 0) {
    return toEmployeeDto(existing);
  }

  let employee: EmployeeWithRelations;

  try {
    employee = await tx.employee.update({
      where: { id: employeeId, organizationId },
      data,
      include: EMPLOYEE_INCLUDE,
    });
  } catch (error) {
    // Employee numbers never change on update, so an unidentifiable P2002
    // here is an email collision.
    if (isUniqueViolationError(error)) {
      throw new HttpError(
        409,
        'EMAIL_ALREADY_EXISTS',
        'An employee with this email already exists'
      );
    }
    if (isRecordNotFound(error)) {
      throw new HttpError(404, 'EMPLOYEE_NOT_FOUND', 'Employee not found');
    }
    if (isForeignKeyViolation(error)) {
      throw new HttpError(
        400,
        'INVALID_DEPARTMENT',
        'Department does not exist in this organization'
      );
    }
    throw error;
  }

  await writeAudit(tx, organizationId, actorId, 'employee.updated', employee.id, {
    changedFields,
  });

  return toEmployeeDto(employee);
}

async function syncAccountStatus(
  tx: Tx,
  employee: EmployeeWithRelations,
  status: EmployeeWithRelations['status'],
  provisioner?: AccountProvisioner
): Promise<void> {
  if (!employee.userId) {
    return;
  }

  const isActive = status !== 'TERMINATED';
  await tx.user.update({
    where: { id: employee.userId },
    data: { isActive },
  });

  if (!provisioner || !employee.user?.identitySubject) {
    return;
  }

  try {
    await provisioner.setEnabled(employee.user.identitySubject, isActive);
  } catch (error) {
    logger.warn(
      'Unable to update Keycloak account status; API access is already enforced by the database',
      error
    );
  }
}

export async function changeEmployeeStatus(
  tx: Tx,
  organizationId: string,
  actorId: string,
  employeeId: string,
  status: EmployeeWithRelations['status'],
  provisioner?: AccountProvisioner
) {
  // Hold a per-employee lock so the audited `from` status matches the state
  // that this update actually replaces.
  await acquireEmployeeStatusLock(tx, organizationId, employeeId);

  const existing = await requireEmployee(tx, organizationId, employeeId);

  if (existing.status === status) {
    return toEmployeeDto(existing);
  }

  let employee: EmployeeWithRelations;

  try {
    employee = await tx.employee.update({
      where: { id: employeeId, organizationId },
      data: { status },
      include: EMPLOYEE_INCLUDE,
    });
  } catch (error) {
    if (isRecordNotFound(error)) {
      throw new HttpError(404, 'EMPLOYEE_NOT_FOUND', 'Employee not found');
    }
    throw error;
  }

  await syncAccountStatus(tx, employee, status, provisioner);

  await writeAudit(tx, organizationId, actorId, 'employee.status_changed', employee.id, {
    from: existing.status,
    to: status,
  });

  return toEmployeeDto(employee);
}
