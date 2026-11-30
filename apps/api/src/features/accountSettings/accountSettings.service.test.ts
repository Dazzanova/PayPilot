import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { HttpError } from '../../lib/httpError';
import { profilePatchSchema, organizationSettingsPatchSchema } from './accountSettings.schema';
import { updateAccountProfile, updateOrganizationSettings, type AccountSettingsTx } from './accountSettings.service';

const orgId = 'org-1';
const userId = 'user-1';
const originalUpdatedAt = new Date('2026-11-30T10:00:00.000Z');

function profileTx() {
  const state: any = {
    id: userId,
    organizationId: orgId,
    email: 'person@example.com',
    role: 'EMPLOYEE',
    isActive: true,
    displayName: 'Old Name',
    username: 'old.name',
    avatarKey: null,
    createdAt: new Date('2025-01-01T00:00:00.000Z'),
    lastLoginAt: null,
    organization: { name: 'Acme' },
  };
  const audits: any[] = [];
  const tx = {
    user: {
      findFirst: async () => state,
      updateMany: async ({ data }: any) => { Object.assign(state, data); return { count: 1 }; },
    },
    auditLog: { create: async ({ data }: any) => { audits.push(data); return data; } },
  } as unknown as AccountSettingsTx;
  return { tx, state, audits };
}

function organizationTx(options: { payrollRuns?: number; payslips?: number; imports?: number; updateCount?: number } = {}) {
  const state = {
    name: 'Acme',
    slug: 'acme',
    currency: 'USD',
    timezone: 'UTC',
    createdAt: new Date('2024-01-01T00:00:00.000Z'),
    updatedAt: originalUpdatedAt,
  };
  const audits: any[] = [];
  const tx = {
    organization: {
      findUnique: async () => ({ ...state }),
      updateMany: async ({ data }: any) => {
        if (options.updateCount === 0) return { count: 0 };
        Object.assign(state, data);
        return { count: 1 };
      },
    },
    payrollRun: { count: async () => options.payrollRuns ?? 0 },
    payslip: { count: async () => options.payslips ?? 0 },
    payrollImportBatch: { count: async () => options.imports ?? 0 },
    auditLog: { create: async ({ data }: any) => { audits.push(data); return data; } },
  } as unknown as AccountSettingsTx;
  return { tx, state, audits };
}

describe('account profile service', () => {
  it('updates only supplied profile fields and writes an audit event without sensitive values', async () => {
    const { tx, state, audits } = profileTx();
    const input = profilePatchSchema.parse({ displayName: 'New Name', avatarKey: 'avatar-04' });
    const result = await updateAccountProfile(tx, orgId, userId, input);

    assert.equal(result.displayName, 'New Name');
    assert.equal(result.avatarKey, 'avatar-04');
    assert.equal(state.email, 'person@example.com');
    assert.equal(state.role, 'EMPLOYEE');
    assert.equal(audits.length, 1);
    assert.deepEqual(audits[0].metadata, { changedFields: ['displayName', 'avatarKey'] });
  });
});

describe('organization settings service', () => {
  it('blocks currency changes when any payroll history exists', async () => {
    const { tx, audits } = organizationTx({ imports: 1 });
    const input = organizationSettingsPatchSchema.parse({ currency: 'EUR', expectedUpdatedAt: originalUpdatedAt.toISOString() });

    await assert.rejects(
      updateOrganizationSettings(tx, orgId, userId, input),
      (error: unknown) => error instanceof HttpError && error.code === 'CURRENCY_LOCKED'
    );
    assert.equal(audits.length, 0);
  });

  it('rejects stale edits and audits successful changes in the same transaction', async () => {
    const stale = organizationTx();
    const staleInput = organizationSettingsPatchSchema.parse({ name: 'Acme Group', expectedUpdatedAt: new Date(originalUpdatedAt.getTime() - 1).toISOString() });
    await assert.rejects(
      updateOrganizationSettings(stale.tx, orgId, userId, staleInput),
      (error: unknown) => error instanceof HttpError && error.code === 'SETTINGS_CHANGED'
    );

    const current = organizationTx();
    const input = organizationSettingsPatchSchema.parse({ name: 'Acme Group', timezone: 'Asia/Kolkata', expectedUpdatedAt: originalUpdatedAt.toISOString() });
    const result = await updateOrganizationSettings(current.tx, orgId, userId, input);
    assert.equal(result.name, 'Acme Group');
    assert.equal(result.timezone, 'Asia/Kolkata');
    assert.equal(current.audits.length, 1);
    assert.deepEqual(current.audits[0].metadata, { changedFields: ['name', 'timezone'] });
  });

  it('returns a conflict when a concurrent write wins the optimistic update', async () => {
    const { tx } = organizationTx({ updateCount: 0 });
    const input = organizationSettingsPatchSchema.parse({ name: 'Concurrent Name', expectedUpdatedAt: originalUpdatedAt.toISOString() });
    await assert.rejects(
      updateOrganizationSettings(tx, orgId, userId, input),
      (error: unknown) => error instanceof HttpError && error.code === 'SETTINGS_CHANGED'
    );
  });
});
