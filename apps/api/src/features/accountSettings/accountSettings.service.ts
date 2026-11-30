import { Prisma, UserRole } from '@prisma/client';
import { HttpError } from '../../lib/httpError';
import type { OrganizationSettingsPatchInput, ProfilePatchInput } from './accountSettings.schema';

export type AccountSettingsTx = Prisma.TransactionClient;

function profileDto(user: {
  id: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  displayName: string | null;
  username: string | null;
  avatarKey: string | null;
  createdAt: Date;
  lastLoginAt: Date | null;
  organization: { name: string };
}) {
  return {
    displayName: user.displayName,
    username: user.username,
    avatarKey: user.avatarKey,
    email: user.email,
    role: user.role,
    isActive: user.isActive,
    createdAt: user.createdAt.toISOString(),
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    organizationName: user.organization.name,
  };
}

export async function getAccountProfile(tx: AccountSettingsTx, organizationId: string, userId: string) {
  const user = await tx.user.findFirst({
    where: { id: userId, organizationId },
    select: {
      id: true,
      email: true,
      role: true,
      isActive: true,
      displayName: true,
      username: true,
      avatarKey: true,
      createdAt: true,
      lastLoginAt: true,
      organization: { select: { name: true } },
    },
  });
  if (!user) throw new HttpError(404, 'PROFILE_NOT_FOUND', 'Account profile not found');
  return profileDto(user);
}

export async function updateAccountProfile(
  tx: AccountSettingsTx,
  organizationId: string,
  userId: string,
  input: ProfilePatchInput
) {
  const user = await tx.user.findFirst({
    where: { id: userId, organizationId },
    select: { id: true, displayName: true, username: true, avatarKey: true },
  });
  if (!user) throw new HttpError(404, 'PROFILE_NOT_FOUND', 'Account profile not found');

  const changedFields = (Object.keys(input) as Array<keyof ProfilePatchInput>).filter((field) =>
    user[field] !== input[field]
  );
  if (changedFields.length === 0) return getAccountProfile(tx, organizationId, userId);

  try {
    const updated = await tx.user.updateMany({
      where: { id: userId, organizationId },
      data: input,
    });
    if (updated.count !== 1) throw new HttpError(404, 'PROFILE_NOT_FOUND', 'Account profile not found');
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new HttpError(409, 'USERNAME_TAKEN', 'That username is already used in this organization');
    }
    throw error;
  }

  await tx.auditLog.create({
    data: {
      organizationId,
      actorId: userId,
      action: 'account.profile_updated',
      entityType: 'User',
      entityId: userId,
      metadata: { changedFields },
    },
  });
  return getAccountProfile(tx, organizationId, userId);
}

async function organizationSettingsDto(tx: AccountSettingsTx, organizationId: string) {
  const organization = await tx.organization.findUnique({
    where: { id: organizationId },
    select: { name: true, slug: true, currency: true, timezone: true, createdAt: true, updatedAt: true },
  });
  if (!organization) throw new HttpError(404, 'ORGANIZATION_NOT_FOUND', 'Organization settings not found');

  const [payrollRuns, payslips, importBatches] = await Promise.all([
    tx.payrollRun.count({ where: { organizationId } }),
    tx.payslip.count({ where: { organizationId } }),
    tx.payrollImportBatch.count({ where: { organizationId } }),
  ]);
  const hasPayrollHistory = payrollRuns + payslips + importBatches > 0;
  return {
    ...organization,
    createdAt: organization.createdAt.toISOString(),
    updatedAt: organization.updatedAt.toISOString(),
    currencyEditable: !hasPayrollHistory,
    currencyLockReason: hasPayrollHistory
      ? 'Currency is locked because payroll runs, payslips, or payroll imports already exist. Changing it could reinterpret historical financial records.'
      : null,
  };
}

export async function getOrganizationSettings(tx: AccountSettingsTx, organizationId: string) {
  return organizationSettingsDto(tx, organizationId);
}

export async function updateOrganizationSettings(
  tx: AccountSettingsTx,
  organizationId: string,
  actorId: string,
  input: OrganizationSettingsPatchInput
) {
  const current = await tx.organization.findUnique({
    where: { id: organizationId },
    select: { name: true, currency: true, timezone: true, updatedAt: true },
  });
  if (!current) throw new HttpError(404, 'ORGANIZATION_NOT_FOUND', 'Organization settings not found');

  const expectedUpdatedAt = new Date(input.expectedUpdatedAt);
  if (current.updatedAt.getTime() !== expectedUpdatedAt.getTime()) {
    throw new HttpError(409, 'SETTINGS_CHANGED', 'Organization settings changed since you loaded them. Refresh and try again.');
  }

  const data = {
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.currency !== undefined ? { currency: input.currency } : {}),
    ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
  };
  const changedFields = (Object.keys(data) as Array<keyof typeof data>).filter((field) => current[field] !== data[field]);
  if (changedFields.length === 0) return organizationSettingsDto(tx, organizationId);

  if (input.currency !== undefined && input.currency !== current.currency) {
    const [payrollRuns, payslips, importBatches] = await Promise.all([
      tx.payrollRun.count({ where: { organizationId } }),
      tx.payslip.count({ where: { organizationId } }),
      tx.payrollImportBatch.count({ where: { organizationId } }),
    ]);
    if (payrollRuns + payslips + importBatches > 0) {
      throw new HttpError(409, 'CURRENCY_LOCKED', 'Currency cannot change after payroll runs, payslips, or payroll imports exist');
    }
  }

  const result = await tx.organization.updateMany({
    where: { id: organizationId, updatedAt: expectedUpdatedAt },
    data: { ...data, updatedAt: new Date() },
  });
  if (result.count !== 1) {
    throw new HttpError(409, 'SETTINGS_CHANGED', 'Organization settings changed since you loaded them. Refresh and try again.');
  }

  await tx.auditLog.create({
    data: {
      organizationId,
      actorId,
      action: 'organization.settings_updated',
      entityType: 'Organization',
      entityId: organizationId,
      metadata: { changedFields },
    },
  });
  return organizationSettingsDto(tx, organizationId);
}
