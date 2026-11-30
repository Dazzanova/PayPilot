import { RequestHandler, Router } from 'express';
import { UserRole } from '@prisma/client';
import { ZodTypeAny } from 'zod';
import { HttpError } from '../../lib/httpError';
import { requireAuth, requireRole, tenantRouteHandler } from '../../middleware/auth';
import { AuthenticatedRequest } from '../../types/auth';
import {
  organizationSettingsPatchSchema,
  profilePatchSchema,
} from './accountSettings.schema';
import {
  getAccountProfile,
  getOrganizationSettings,
  updateAccountProfile,
  updateOrganizationSettings,
} from './accountSettings.service';

const ORGANIZATION_ADMIN_ROLES = [UserRole.SUPER_ADMIN, UserRole.ADMIN] as const;

function parse<T extends ZodTypeAny>(schema: T, value: unknown): ReturnType<T['parse']> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid request', result.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    })));
  }
  return result.data;
}

function actor(req: AuthenticatedRequest) {
  if (!req.auth) throw new HttpError(401, 'NOT_AUTHENTICATED', 'Authentication required');
  return { organizationId: req.auth.organization.id, userId: req.auth.user.id };
}

export function createAccountProfileRouter(authMiddleware: RequestHandler = requireAuth): Router {
  const router = Router();
  router.use(authMiddleware);

  router.get('/me', tenantRouteHandler(async (req, tx) => {
    const { organizationId, userId } = actor(req);
    const profile = await getAccountProfile(tx, organizationId, userId);
    return { body: { success: true, data: { profile } } };
  }));

  router.patch('/me', tenantRouteHandler(async (req, tx) => {
    const { organizationId, userId } = actor(req);
    const input = parse(profilePatchSchema, req.body);
    const profile = await updateAccountProfile(tx, organizationId, userId, input);
    return { body: { success: true, data: { profile } } };
  }));

  return router;
}

export function createOrganizationSettingsRouter(authMiddleware: RequestHandler = requireAuth): Router {
  const router = Router();
  router.use(authMiddleware);

  router.get('/settings', tenantRouteHandler(async (req, tx) => {
    const { organizationId } = actor(req);
    const settings = await getOrganizationSettings(tx, organizationId);
    return { body: { success: true, data: { settings } } };
  }));

  router.patch(
    '/settings',
    requireRole(...ORGANIZATION_ADMIN_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId } = actor(req);
      const input = parse(organizationSettingsPatchSchema, req.body);
      const settings = await updateOrganizationSettings(tx, organizationId, userId, input);
      return { body: { success: true, data: { settings } } };
    })
  );

  return router;
}

export const accountProfileRouter = createAccountProfileRouter();
export const organizationSettingsRouter = createOrganizationSettingsRouter();
