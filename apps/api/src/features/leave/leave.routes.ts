import { RequestHandler, Router } from 'express';
import { UserRole } from '@prisma/client';
import { ZodTypeAny, z } from 'zod';
import { requireAuth, requireRole, tenantRouteHandler } from '../../middleware/auth';
import { HttpError } from '../../lib/httpError';
import {
  leaveCancellationsTotal,
  leaveRequestsCreatedTotal,
  leaveReviewsTotal,
  onRequestSuccess,
} from '../../lib/metrics';
import { AuthenticatedRequest } from '../../types/auth';
import {
  leaveCreateSchema,
  leaveDecisionSchema,
  leaveListQuerySchema,
} from './leave.schema';
import {
  cancelLeaveRequest,
  createLeaveRequest,
  decideLeaveRequest,
  listLeaveRequests,
} from './leave.service';

const ALL_ROLES = [
  UserRole.SUPER_ADMIN,
  UserRole.ADMIN,
  UserRole.HR_MANAGER,
  UserRole.MANAGER,
  UserRole.EMPLOYEE,
] as const;

function parse<T extends ZodTypeAny>(schema: T, value: unknown): ReturnType<T['parse']> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new HttpError(
      400,
      'VALIDATION_ERROR',
      'Invalid request',
      result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }))
    );
  }
  return result.data;
}

function actor(req: AuthenticatedRequest) {
  if (!req.auth) {
    throw new HttpError(401, 'NOT_AUTHENTICATED', 'Authentication required');
  }
  return {
    organizationId: req.auth.organization.id,
    userId: req.auth.user.id,
    role: req.auth.user.role,
  };
}

export function createLeaveRouter(authMiddleware: RequestHandler = requireAuth): Router {
  const router = Router();
  router.use(authMiddleware);

  router.get(
    '/',
    requireRole(...ALL_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId, role } = actor(req);
      const query = parse(leaveListQuerySchema, req.query);
      const result = await listLeaveRequests(tx, organizationId, query, {
        userId,
        role,
      });
      return { body: { success: true, data: result } };
    })
  );

  router.post(
    '/',
    requireRole(...ALL_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId, role } = actor(req);
      const input = parse(leaveCreateSchema, req.body);
      const request = await createLeaveRequest(
        tx,
        organizationId,
        { userId, role },
        input
      );
      onRequestSuccess(req, () =>
        leaveRequestsCreatedTotal.inc({ leave_type: input.leaveType })
      );
      return { status: 201, body: { success: true, data: { request } } };
    })
  );

  router.patch(
    '/:id/decision',
    requireRole(...ALL_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId, role } = actor(req);
      const idResult = z.string().uuid().safeParse(req.params.id);
      if (!idResult.success) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid leave request id');
      }
      const input = parse(leaveDecisionSchema, req.body);
      const request = await decideLeaveRequest(
        tx,
        organizationId,
        { userId, role },
        idResult.data,
        input
      );
      onRequestSuccess(req, () =>
        leaveReviewsTotal.inc({ decision: input.action })
      );
      return { body: { success: true, data: { request } } };
    })
  );

  router.post(
    '/:id/cancel',
    requireRole(...ALL_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId, role } = actor(req);
      const idResult = z.string().uuid().safeParse(req.params.id);
      if (!idResult.success) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid leave request id');
      }
      const request = await cancelLeaveRequest(
        tx,
        organizationId,
        { userId, role },
        idResult.data
      );
      onRequestSuccess(req, () => leaveCancellationsTotal.inc());
      return { body: { success: true, data: { request } } };
    })
  );

  return router;
}

export const leaveRouter = createLeaveRouter();
