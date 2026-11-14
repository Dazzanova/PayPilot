import { RequestHandler, Router } from 'express';
import { UserRole } from '@prisma/client';
import { ZodTypeAny } from 'zod';
import { requireAuth, requireRole, tenantRouteHandler } from '../../middleware/auth';
import { HttpError } from '../../lib/httpError';
import { attendancePunchesTotal, onRequestSuccess } from '../../lib/metrics';
import { AuthenticatedRequest } from '../../types/auth';
import {
  attendanceListQuerySchema,
  attendanceOfficeAssignmentSchema,
  attendanceOfficeCreateSchema,
  attendanceOfficeIdSchema,
  attendanceOfficeUpdateSchema,
  attendancePunchSchema,
  attendanceSettingsUpdateSchema,
  attendanceTimesheetQuerySchema,
  attendanceUpsertSchema,
} from './attendance.schema';
import {
  assignEmployeeOffice,
  createOffice,
  getAttendanceSettings,
  listOffices,
  updateAttendanceSettings,
  updateOffice,
} from './attendance.offices.service';
import { buildTimesheetCsv } from './attendance.csv';
import { buildTimesheetExport, listAttendance, punchAttendance, upsertAttendance } from './attendance.service';

const HR_ROLES = [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.HR_MANAGER] as const;
const ALL_ROLES = [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.HR_MANAGER, UserRole.MANAGER, UserRole.EMPLOYEE] as const;

function parse<T extends ZodTypeAny>(schema: T, value: unknown): ReturnType<T['parse']> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid request', result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  }
  return result.data;
}

function actor(req: AuthenticatedRequest) {
  if (!req.auth) throw new HttpError(401, 'NOT_AUTHENTICATED', 'Authentication required');
  return {
    organizationId: req.auth.organization.id,
    userId: req.auth.user.id,
    role: req.auth.user.role,
    timezone: req.auth.organization.timezone,
  };
}

function isHr(role: UserRole): boolean {
  return HR_ROLES.includes(role as (typeof HR_ROLES)[number]);
}

export function createAttendanceRouter(authMiddleware: RequestHandler = requireAuth): Router {
  const router = Router();
  router.use(authMiddleware);

  router.get(
    '/',
    requireRole(...ALL_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId, role } = actor(req);
      const query = parse(attendanceListQuerySchema, req.query);
      // Employees/managers see only their own linked employee records unless they are HR+.
      if (!isHr(role)) {
        const employee = await tx.employee.findFirst({ where: { organizationId, userId }, select: { id: true } });
        if (!employee) return { body: { success: true, data: { records: [], pagination: { page: 1, pageSize: query.pageSize, total: 0, totalPages: 1 }, summary: { present: 0, remote: 0, halfDay: 0, onLeave: 0, absent: 0 } } } };
        query.employeeId = employee.id;
      }
      const result = await listAttendance(tx, organizationId, query);
      return { body: { success: true, data: result } };
    })
  );

  router.post(
    '/punch',
    requireRole(...ALL_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId, timezone } = actor(req);
      const input = parse(attendancePunchSchema, req.body);
      const record = await punchAttendance(tx, organizationId, userId, input, {
        timezone,
        userAgent: req.header('user-agent') ?? null,
      });
      onRequestSuccess(req, () =>
        attendancePunchesTotal.inc({ action: input.action })
      );
      return { body: { success: true, data: { record } } };
    })
  );

  router.post(
    '/records',
    requireRole(...HR_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId } = actor(req);
      const input = parse(attendanceUpsertSchema, req.body);
      const record = await upsertAttendance(tx, organizationId, userId, input);
      return { status: 201, body: { success: true, data: { record } } };
    })
  );

  router.get(
    '/offices',
    requireRole(...ALL_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, role } = actor(req);
      const offices = await listOffices(tx, organizationId, isHr(role));
      return { body: { success: true, data: { offices } } };
    })
  );

  router.post(
    '/offices',
    requireRole(...HR_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId } = actor(req);
      const input = parse(attendanceOfficeCreateSchema, req.body);
      const office = await createOffice(tx, organizationId, userId, input);
      return { status: 201, body: { success: true, data: { office } } };
    })
  );

  router.patch(
    '/offices/:id',
    requireRole(...HR_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId } = actor(req);
      const id = parse(attendanceOfficeIdSchema, req.params.id);
      const input = parse(attendanceOfficeUpdateSchema, req.body);
      const office = await updateOffice(tx, organizationId, userId, id, input);
      return { body: { success: true, data: { office } } };
    })
  );

  router.get(
    '/settings',
    requireRole(...HR_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId } = actor(req);
      const settings = await getAttendanceSettings(tx, organizationId);
      return { body: { success: true, data: settings } };
    })
  );

  router.patch(
    '/settings',
    requireRole(...HR_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId } = actor(req);
      const input = parse(attendanceSettingsUpdateSchema, req.body);
      const settings = await updateAttendanceSettings(tx, organizationId, userId, input);
      return { body: { success: true, data: settings } };
    })
  );

  router.patch(
    '/employees/:employeeId/office',
    requireRole(...HR_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId } = actor(req);
      const employeeId = parse(attendanceOfficeIdSchema, req.params.employeeId);
      const input = parse(attendanceOfficeAssignmentSchema, req.body);
      const result = await assignEmployeeOffice(
        tx,
        organizationId,
        userId,
        employeeId,
        input.officeLocationId
      );
      return { body: { success: true, data: result } };
    })
  );

  router.get(
    '/timesheet',
    requireRole(...ALL_ROLES),
    tenantRouteHandler(async (req, tx) => {
      const { organizationId, userId, role, timezone } = actor(req);
      const query = parse(attendanceTimesheetQuerySchema, req.query);

      let employeeId = query.employeeId;
      if (!isHr(role)) {
        const employee = await tx.employee.findFirst({
          where: { organizationId, userId },
          select: { id: true },
        });
        if (!employee) {
          return {
            file: {
              content: buildTimesheetCsv([]),
              contentType: 'text/csv; charset=utf-8',
              filename: `timesheet-${query.from}-${query.to}.csv`,
            },
          };
        }
        employeeId = employee.id;
      }

      const file = await buildTimesheetExport(
        tx,
        organizationId,
        timezone,
        query,
        employeeId
      );
      return {
        file: {
          content: file.content,
          contentType: 'text/csv; charset=utf-8',
          filename: file.filename,
        },
      };
    })
  );

  return router;
}

export const attendanceRouter = createAttendanceRouter();
