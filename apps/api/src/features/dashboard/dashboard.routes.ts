import { RequestHandler, Router } from 'express';
import { UserRole } from '@prisma/client';
import {
  requireAuth,
  requireRole,
  tenantRouteHandler,
} from '../../middleware/auth';
import { HttpError } from '../../lib/httpError';
import { AuthenticatedRequest } from '../../types/auth';
import { getDashboard } from './dashboard.service';

const ALL_ROLES = [
  UserRole.SUPER_ADMIN,
  UserRole.ADMIN,
  UserRole.HR_MANAGER,
  UserRole.MANAGER,
  UserRole.EMPLOYEE,
] as const;

export function createDashboardRouter(
  authMiddleware: RequestHandler = requireAuth
): Router {
  const router = Router();
  router.use(authMiddleware, requireRole(...ALL_ROLES));

  router.get(
    '/',
    tenantRouteHandler(async (req: AuthenticatedRequest, tx) => {
      if (!req.auth) {
        throw new HttpError(401, 'NOT_AUTHENTICATED', 'Authentication required');
      }

      const dashboard = await getDashboard(
        tx,
        req.auth.organization.id,
        {
          userId: req.auth.user.id,
          role: req.auth.user.role,
          timezone: req.auth.organization.timezone,
        }
      );

      return { body: { success: true, data: { dashboard } } };
    })
  );

  return router;
}

export const dashboardRouter = createDashboardRouter();
