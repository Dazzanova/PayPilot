import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express, { RequestHandler } from 'express';
import { PayrollImportStatus, PrismaClient, UserRole } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { errorHandler } from '../../middleware/errorHandler';
import { AuthenticatedRequest } from '../../types/auth';
import { createAccountProfileRouter, createOrganizationSettingsRouter } from './accountSettings.routes';

const enabled = process.env.RUN_DB_INTEGRATION === '1';
const describeDb = enabled ? describe : describe.skip;
const orgId = '6afdd626-6581-4f32-99a2-2d0106c52001';
const otherOrgId = '6afdd626-6581-4f32-99a2-2d0106c52002';
const adminId = '6afdd626-6581-4f32-99a2-2d0106c52011';
const userId = '6afdd626-6581-4f32-99a2-2d0106c52012';
const otherOrgUserId = '6afdd626-6581-4f32-99a2-2d0106c52013';
let admin: PrismaClient;
let server: http.Server;
let baseUrl = '';

const fakeAuth: RequestHandler = (req, _res, next) => {
  const organizationId = req.header('x-test-org') ?? orgId;
  const userIdFromRequest = req.header('x-test-user') ?? adminId;
  const role = (req.header('x-test-role') ?? UserRole.ADMIN) as UserRole;
  (req as AuthenticatedRequest).auth = {
    user: { id: userIdFromRequest, email: `${userIdFromRequest}@example.com`, role, isActive: true, organizationId },
    organization: { id: organizationId, name: 'Account test', slug: 'account-test', currency: 'USD', timezone: 'UTC' },
  } as AuthenticatedRequest['auth'];
  next();
};

async function request(method: string, path: string, options: { org?: string; user?: string; role?: UserRole; body?: unknown } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-test-org': options.org ?? orgId,
      'x-test-user': options.user ?? adminId,
      'x-test-role': options.role ?? UserRole.ADMIN,
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  return { status: response.status, body: await response.json() as any };
}

describeDb('account settings PostgreSQL integration', () => {
  before(async () => {
    if (!process.env.DIRECT_URL) throw new Error('DIRECT_URL must point to a disposable test database');
    admin = new PrismaClient({ datasources: { db: { url: process.env.DIRECT_URL } } });
    await admin.organization.upsert({ where: { id: orgId }, update: {}, create: { id: orgId, name: 'Account Settings Test', slug: 'account-settings-test', currency: 'USD', timezone: 'UTC' } });
    await admin.organization.upsert({ where: { id: otherOrgId }, update: {}, create: { id: otherOrgId, name: 'Other Account Test', slug: 'other-account-test', currency: 'USD', timezone: 'UTC' } });
    for (const [id, organizationId, email, role] of [
      [adminId, orgId, 'account-settings-admin@example.com', UserRole.ADMIN],
      [userId, orgId, 'account-settings-user@example.com', UserRole.EMPLOYEE],
      [otherOrgUserId, otherOrgId, 'account-settings-other@example.com', UserRole.ADMIN],
    ] as const) {
      await admin.user.upsert({
        where: { id }, update: {},
        create: { id, organizationId, email, role, identityIssuer: 'account-settings-test', identitySubject: id, username: id === adminId ? 'owner' : 'member' },
      });
    }
    await admin.payrollImportBatch.deleteMany({ where: { organizationId: orgId } });
    await admin.auditLog.deleteMany({ where: { organizationId: orgId } });

    const app = express();
    app.use(express.json());
    app.use('/profile', createAccountProfileRouter(fakeAuth));
    app.use('/organization', createOrganizationSettingsRouter(fakeAuth));
    app.use(errorHandler);
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const address = server.address();
        if (address && typeof address === 'object') baseUrl = `http://127.0.0.1:${address.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (!enabled) return;
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    await admin.payrollImportBatch.deleteMany({ where: { organizationId: orgId } });
    await admin.auditLog.deleteMany({ where: { organizationId: orgId } });
    await admin.organization.deleteMany({ where: { id: { in: [orgId, otherOrgId] } } });
    await admin.user.deleteMany({ where: { id: { in: [adminId, userId, otherOrgUserId] } } });
    await admin.$disconnect();
  });

  it('updates a profile, enforces tenant username uniqueness, protects identity fields, and audits the change', async () => {
    const initial = await request('GET', '/profile/me', { user: userId, role: UserRole.EMPLOYEE });
    assert.equal(initial.status, 200);
    assert.equal(initial.body.data.profile.email, 'account-settings-user@example.com');

    const updated = await request('PATCH', '/profile/me', {
      user: userId,
      role: UserRole.EMPLOYEE,
      body: { displayName: 'Profile Member', username: 'profile.member', avatarKey: 'avatar-07' },
    });
    assert.equal(updated.status, 200, JSON.stringify(updated.body));
    assert.equal(updated.body.data.profile.avatarKey, 'avatar-07');

    const forbidden = await request('PATCH', '/profile/me', {
      user: userId,
      role: UserRole.EMPLOYEE,
      body: { email: 'changed@example.com' },
    });
    assert.equal(forbidden.status, 400);

    const duplicate = await request('PATCH', '/profile/me', {
      user: adminId,
      body: { username: 'profile.member' },
    });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.body.error.code, 'USERNAME_TAKEN');

    const crossTenant = await request('GET', '/profile/me', { org: otherOrgId, user: userId, role: UserRole.EMPLOYEE });
    assert.equal(crossTenant.status, 404);
    const audit = await admin.auditLog.findFirstOrThrow({ where: { organizationId: orgId, actorId: userId, action: 'account.profile_updated' } });
    assert.deepEqual(audit.metadata, { changedFields: ['displayName', 'username', 'avatarKey'] });
  });

  it('restricts organization writes and prevents currency reinterpretation after imports exist', async () => {
    const forbidden = await request('PATCH', '/organization/settings', {
      user: userId,
      role: UserRole.HR_MANAGER,
      body: { name: 'No permission', expectedUpdatedAt: new Date().toISOString() },
    });
    assert.equal(forbidden.status, 403);

    const fetched = await request('GET', '/organization/settings');
    const expectedUpdatedAt = fetched.body.data.settings.updatedAt as string;
    const invalidTimezone = await request('PATCH', '/organization/settings', {
      body: { timezone: 'Mars/Olympus', expectedUpdatedAt },
    });
    assert.equal(invalidTimezone.status, 400);

    await admin.payrollImportBatch.create({
      data: {
        organizationId: orgId,
        createdById: adminId,
        originalFilename: 'validated.csv',
        fileHash: 'account-settings-currency-lock-hash',
        fileSizeBytes: 10,
        rulesetVersion: 'test-v1',
        status: PayrollImportStatus.COMPLETED,
        currency: 'USD',
        payPeriodStart: new Date('2026-10-01T00:00:00.000Z'),
        payPeriodEnd: new Date('2026-10-31T00:00:00.000Z'),
        retentionUntil: new Date('2030-01-01T00:00:00.000Z'),
      },
    });
    const locked = await request('PATCH', '/organization/settings', {
      body: { currency: 'EUR', expectedUpdatedAt },
    });
    assert.equal(locked.status, 409);
    assert.equal(locked.body.error.code, 'CURRENCY_LOCKED');
  });

  it('allows only one concurrent update from the same organization-settings version', async () => {
    const fetched = await request('GET', '/organization/settings');
    const expectedUpdatedAt = fetched.body.data.settings.updatedAt as string;
    const [first, second] = await Promise.all([
      request('PATCH', '/organization/settings', { body: { name: 'Workspace A', expectedUpdatedAt } }),
      request('PATCH', '/organization/settings', { body: { name: 'Workspace B', expectedUpdatedAt } }),
    ]);
    assert.deepEqual([first.status, second.status].sort(), [200, 409]);
  });
});
