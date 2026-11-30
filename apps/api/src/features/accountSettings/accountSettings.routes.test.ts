import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express, { RequestHandler } from 'express';
import { UserRole } from '@prisma/client';
import { AuthenticatedRequest } from '../../types/auth';
import { createOrganizationSettingsRouter } from './accountSettings.routes';

const roles = [UserRole.HR_MANAGER, UserRole.MANAGER, UserRole.EMPLOYEE];
let server: http.Server;
let baseUrl = '';

const fakeAuth: RequestHandler = (req, _res, next) => {
  const role = (req.header('x-test-role') ?? UserRole.EMPLOYEE) as UserRole;
  (req as AuthenticatedRequest).auth = {
    user: { id: 'user-1', email: 'user@example.com', role, isActive: true, organizationId: 'org-1' },
    organization: { id: 'org-1', name: 'Test', slug: 'test', currency: 'USD', timezone: 'UTC' },
  } as AuthenticatedRequest['auth'];
  next();
};

describe('organization settings authorization', () => {
  after(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('rejects organization changes for HR managers, managers, and employees before database access', async () => {
    const app = express();
    app.use(express.json());
    app.use('/organization', createOrganizationSettingsRouter(fakeAuth));
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    baseUrl = `http://127.0.0.1:${address.port}`;

    for (const role of roles) {
      const response = await fetch(`${baseUrl}/organization/settings`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', 'x-test-role': role },
        body: JSON.stringify({ name: 'Attempted change' }),
      });
      assert.equal(response.status, 403, role);
      const body = await response.json() as { error: { code: string } };
      assert.equal(body.error.code, 'INSUFFICIENT_PERMISSIONS');
    }
  });
});
