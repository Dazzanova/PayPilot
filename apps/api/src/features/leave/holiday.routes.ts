import { RequestHandler, Router } from 'express';
import { UserRole } from '@prisma/client';
import { ZodTypeAny, z } from 'zod';
import { requireAuth, requireRole, tenantRouteHandler } from '../../middleware/auth';
import { HttpError } from '../../lib/httpError';
import { AuthenticatedRequest } from '../../types/auth';
import {
  holidayCreateSchema,
  holidayListQuerySchema,
  holidayUpdateSchema,
} from './leave.schema';
import {
  createHoliday,
  deleteHoliday,
  listHolidays,
  updateHoliday,
} from './holiday.service';

const HR_ROLES = [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.HR_MANAGER] as const;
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
    timezone: req.auth.organization.timezone,
    userId: req.auth.user.id,
  };
}

export function createHolidayRouter(authMiddleware: RequestHandler = requireAuth): Router {
  const router = Router();
  router.use(authMiddleware);

  router.get(
    '/',
    requireRole(...ALL_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, timezone } = actor(req);
      const query = parse(holidayListQuerySchema, req.query);
      const result = await listHolidays(tx, organizationId, query.year, timezone);
      return { body: { success: true, data: result } };
    })
  );

  router.post(
    '/',
    requireRole(...HR_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId } = actor(req);
      const input = parse(holidayCreateSchema, req.body);
      const holiday = await createHoliday(tx, organizationId, userId, input);
      return { status: 201, body: { success: true, data: { holiday } } };
    })
  );

  router.patch(
    '/:id',
    requireRole(...HR_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId } = actor(req);
      const id = parse(z.string().uuid(), req.params.id);
      const input = parse(holidayUpdateSchema, req.body);
      const holiday = await updateHoliday(tx, organizationId, userId, id, input);
      return { body: { success: true, data: { holiday } } };
    })
  );

  router.delete(
    '/:id',
    requireRole(...HR_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId } = actor(req);
      const id = parse(z.string().uuid(), req.params.id);
      await deleteHoliday(tx, organizationId, userId, id);
      return { body: { success: true, data: { deleted: true } } };
    })
  );

  return router;
}

export const holidayRouter = createHolidayRouter();
