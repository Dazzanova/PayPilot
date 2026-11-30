import { RequestHandler, Router } from 'express';
import { PayrollReconciliationItemStatus, UserRole } from '@prisma/client';
import { z, ZodTypeAny } from 'zod';
import { requireAuth, requireRole, tenantRouteHandler } from '../../middleware/auth';
import { HttpError } from '../../lib/httpError';
import { AuthenticatedRequest } from '../../types/auth';
import {
  buildPayrollReconciliationExport,
  createPayrollReconciliation,
  getPayrollReconciliation,
  listPayrollReconciliationItems,
  listPayrollReconciliations,
  reviewPayrollReconciliationItem,
} from './payroll.reconciliation.service';

const HR_ROLES = [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.HR_MANAGER] as const;
const idSchema = z.string().uuid();
const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
const createSchema = z.object({ payrollRunId: idSchema, importBatchId: idSchema });
const itemQuerySchema = paginationSchema.extend({ status: z.nativeEnum(PayrollReconciliationItemStatus).optional() });
const reviewSchema = z.object({
  status: z.enum(['RESOLVED', 'ACCEPTED_EXCEPTION']),
  note: z.string().trim().min(1).max(1000),
});

function parse<T extends ZodTypeAny>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid request', result.error.issues.map((issue) => ({
      path: issue.path.join('.'), message: issue.message,
    })));
  }
  return result.data;
}

function actor(req: AuthenticatedRequest) {
  if (!req.auth) throw new HttpError(401, 'NOT_AUTHENTICATED', 'Authentication required');
  return { organizationId: req.auth.organization.id, userId: req.auth.user.id };
}

export function createPayrollReconciliationsRouter(authMiddleware: RequestHandler = requireAuth): Router {
  const router = Router();
  router.use(authMiddleware, requireRole(...HR_ROLES));

  router.get('/', tenantRouteHandler(async (req, tx) => {
    const { organizationId } = actor(req);
    const query = parse(paginationSchema, req.query);
    const result = await listPayrollReconciliations(tx, organizationId, query.page, query.pageSize);
    return { body: { success: true, data: result } };
  }));

  router.post('/', tenantRouteHandler(async (req, tx) => {
    const { organizationId, userId } = actor(req);
    const input = parse(createSchema, req.body);
    const reconciliation = await createPayrollReconciliation(tx, organizationId, userId, input.payrollRunId, input.importBatchId);
    return { status: 201, body: { success: true, data: { reconciliation } } };
  }));

  router.get('/:id/items', tenantRouteHandler(async (req, tx) => {
    const { organizationId } = actor(req);
    const id = parse(idSchema, req.params.id);
    const query = parse(itemQuerySchema, req.query);
    const result = await listPayrollReconciliationItems(tx, organizationId, id, query.page, query.pageSize, query.status);
    return { body: { success: true, data: result } };
  }));

  router.patch('/:id/items/:itemId/review', tenantRouteHandler(async (req, tx) => {
    const { organizationId, userId } = actor(req);
    const id = parse(idSchema, req.params.id);
    const itemId = parse(idSchema, req.params.itemId);
    const input = parse(reviewSchema, req.body);
    if (!input.status || !input.note) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'A review status and explanation are required');
    }
    const item = await reviewPayrollReconciliationItem(tx, organizationId, userId, id, itemId, {
      status: input.status,
      note: input.note,
    });
    return { body: { success: true, data: { item } } };
  }));

  router.get('/:id/export', tenantRouteHandler(async (req, tx) => {
    const { organizationId } = actor(req);
    const id = parse(idSchema, req.params.id);
    const file = await buildPayrollReconciliationExport(tx, organizationId, id);
    return { file: { content: file.content, contentType: 'text/csv; charset=utf-8', filename: file.filename } };
  }));

  router.get('/:id', tenantRouteHandler(async (req, tx) => {
    const { organizationId } = actor(req);
    const id = parse(idSchema, req.params.id);
    const reconciliation = await getPayrollReconciliation(tx, organizationId, id);
    return { body: { success: true, data: { reconciliation } } };
  }));

  return router;
}

export const payrollReconciliationsRouter = createPayrollReconciliationsRouter();
