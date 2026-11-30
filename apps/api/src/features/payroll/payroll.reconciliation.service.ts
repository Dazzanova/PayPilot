import {
  PayrollImportStatus,
  PayrollReconciliationItemStatus,
  PayrollReconciliationReviewStatus,
  PayrollStatus,
  Prisma,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { HttpError } from '../../lib/httpError';
import { isPayrollReconciliationOutdated, RECONCILIATION_ALGORITHM_VERSION, reconcilePayroll } from './payroll.reconciliation';

type Tx = Prisma.TransactionClient;
const CALCULATION_VERSION = 'paypilot-payroll-v1';

const RECONCILIATION_HEADER_INCLUDE = Prisma.validator<Prisma.PayrollReconciliationInclude>()({
  payrollRun: { select: { calculationId: true, calculatedAt: true, status: true } },
});


function dateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}


function toDto<T extends {
  calculationId: string | null;
  calculatedAt: Date;
  payrollRun: { calculationId: string | null; calculatedAt: Date | null };
}>(row: T) {
  return { ...row, isOutdated: isPayrollReconciliationOutdated(row, row.payrollRun) };
}

export async function createPayrollReconciliation(
  tx: Tx,
  organizationId: string,
  userId: string,
  payrollRunId: string,
  importBatchId: string
) {
  const lockName = `${payrollRunId}:${importBatchId}`;
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${organizationId}), hashtext(${lockName}))`;

  const [run, batch, organization] = await Promise.all([
    tx.payrollRun.findFirst({
      where: { id: payrollRunId, organizationId },
      include: { payslips: { include: { employee: { select: { employeeNumber: true, firstName: true, lastName: true } }, lineItems: { orderBy: { sortOrder: 'asc' } } } } },
    }),
    tx.payrollImportBatch.findFirst({
      where: { id: importBatchId, organizationId },
      select: { id: true, status: true, currency: true, payPeriodStart: true, payPeriodEnd: true },
    }),
    tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { name: true } }),
  ]);

  if (!run) throw new HttpError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run not found');
  if (!batch) throw new HttpError(404, 'PAYROLL_IMPORT_NOT_FOUND', 'Payroll import not found');
  if (run.status !== PayrollStatus.CALCULATED && run.status !== PayrollStatus.APPROVED && run.status !== PayrollStatus.PAID) {
    throw new HttpError(409, 'PAYROLL_RUN_NOT_CALCULATED', 'Only a calculated payroll run can be reconciled');
  }
  if (!run.calculationId || !run.calculatedAt || !run.calculationEvidence) {
    throw new HttpError(409, 'PAYROLL_EVIDENCE_MISSING', 'This payroll run has no calculation evidence; recalculate it before reconciling');
  }
  if (batch.status !== PayrollImportStatus.COMPLETED) {
    throw new HttpError(409, 'IMPORT_NOT_COMPLETED', 'Only a successfully processed import batch can be reconciled');
  }
  if (
    !batch.payPeriodStart || !batch.payPeriodEnd ||
    dateOnly(batch.payPeriodStart) !== dateOnly(run.periodStart) ||
    dateOnly(batch.payPeriodEnd) !== dateOnly(run.periodEnd)
  ) {
    throw new HttpError(422, 'PAYROLL_PERIOD_MISMATCH', 'The import batch and payroll run must have exactly matching payroll periods');
  }
  const currency = run.payslips[0]?.currency ?? (run.calculationEvidence as Prisma.JsonObject).currency;
  if (typeof currency !== 'string' || !batch.currency || batch.currency !== currency ||
      run.payslips.some((payslip) => payslip.currency !== currency)) {
    throw new HttpError(422, 'PAYROLL_CURRENCY_MISMATCH', 'The import batch and payroll run must use the same currency');
  }

  const prior = await tx.payrollReconciliation.findFirst({
    where: { organizationId, payrollRunId, importBatchId, calculationId: run.calculationId },
    include: RECONCILIATION_HEADER_INCLUDE,
  });
  if (prior) return toDto(prior);

  const importedRecords = await tx.importedPayrollRecord.findMany({
    where: { organizationId, batchId: importBatchId },
    include: { employee: { select: { organizationId: true } } },
    orderBy: [{ rowNumber: 'asc' }, { id: 'asc' }],
  });
  const records = importedRecords.map((record) => ({
    ...record,
    employeeId: record.employee?.organizationId === organizationId ? record.employeeId : null,
  }));
  const evidenceByEmployeeId = new Map<string, Prisma.InputJsonValue>();
  for (const payslip of run.payslips) {
    evidenceByEmployeeId.set(payslip.employeeId, {
      inputs: payslip.calculationEvidence ?? null,
      components: payslip.lineItems.map((line) => ({
        label: line.label,
        kind: line.kind,
        amount: line.amount.toFixed(2),
        calculation: line.calculationEvidence ?? null,
      })),
    });
  }
  const result = reconcilePayroll({
    payslips: run.payslips,
    records,
    periodStart: run.periodStart,
    periodEnd: run.periodEnd,
    currency,
    evidenceByEmployeeId,
  });
  const runEvidence = run.calculationEvidence as Prisma.JsonObject;
  const key = `${run.calculationId}:${run.calculatedAt.toISOString()}`;
  const calculationVersion = typeof runEvidence.engineVersion === 'string' ? runEvidence.engineVersion : CALCULATION_VERSION;
  const id = randomUUID();

  const items = result.items.map((item) => ({
    id: randomUUID(),
    organizationId,
    reconciliationId: id,
    employeeOrganizationId: item.employeeId ? organizationId : null,
    employeeId: item.employeeId,
    employeeNumber: item.employeeNumber,
    employeeName: item.employeeName,
    importedRecordOrganizationId: item.importedRecordId ? organizationId : null,
    importedRecordId: item.importedRecordId,
    payslipId: item.payslipId,
    rowNumber: item.rowNumber,
    status: item.status,
    reasonCode: item.reasonCode,
    findings: item.findings,
    calculatedGross: item.calculatedGross,
    importedGross: item.importedGross,
    grossVariance: item.grossVariance,
    calculatedDeductions: item.calculatedDeductions,
    importedDeductions: item.importedDeductions,
    deductionsVariance: item.deductionsVariance,
    calculatedNet: item.calculatedNet,
    importedNet: item.importedNet,
    netVariance: item.netVariance,
    calculationEvidence: item.calculationEvidence ?? Prisma.JsonNull,
    reviewStatus: item.status === PayrollReconciliationItemStatus.MATCHED
      ? PayrollReconciliationReviewStatus.NOT_REQUIRED
      : PayrollReconciliationReviewStatus.OPEN,
  }));

  await tx.payrollReconciliation.create({
      data: {
        id,
        organizationId,
        payrollRunId,
        importBatchId,
        payrollCalculationKey: key,
        calculationId: run.calculationId,
        calculatedAt: run.calculatedAt,
        calculationVersion,
        algorithmVersion: RECONCILIATION_ALGORITHM_VERSION,
        periodStart: run.periodStart,
        periodEnd: run.periodEnd,
        currency,
        ...result.summary,
        createdByOrganizationId: organizationId,
        createdById: userId,
      },
  });
  if (items.length) await tx.payrollReconciliationItem.createMany({ data: items });

  await tx.auditLog.create({
    data: {
      organizationId,
      actorId: userId,
      action: 'payroll.reconciliation_created',
      entityType: 'PayrollReconciliation',
      entityId: id,
      metadata: {
        payrollRunId,
        importBatchId,
        algorithmVersion: RECONCILIATION_ALGORITHM_VERSION,
        totalEmployeesCompared: result.summary.totalEmployeesCompared,
        exactMatchCount: result.summary.exactMatchCount,
        mismatchCount: result.summary.mismatchCount,
        nonComparableCount: result.summary.notComparableCount,
      },
    },
  });

  const created = await tx.payrollReconciliation.findFirstOrThrow({
    where: { id, organizationId },
    include: RECONCILIATION_HEADER_INCLUDE,
  });
  return { ...toDto(created), organizationName: organization.name };
}

export async function getPayrollReconciliation(tx: Tx, organizationId: string, reconciliationId: string) {
  const row = await tx.payrollReconciliation.findFirst({
    where: { id: reconciliationId, organizationId },
    include: RECONCILIATION_HEADER_INCLUDE,
  });
  if (!row) throw new HttpError(404, 'RECONCILIATION_NOT_FOUND', 'Payroll reconciliation not found');
  return toDto(row);
}

export async function listPayrollReconciliations(tx: Tx, organizationId: string, page: number, pageSize: number) {
  const where = { organizationId };
  const [total, rows] = await Promise.all([
    tx.payrollReconciliation.count({ where }),
    tx.payrollReconciliation.findMany({
      where,
      include: RECONCILIATION_HEADER_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  return { reconciliations: rows.map(toDto), pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) } };
}

export async function listPayrollReconciliationItems(
  tx: Tx,
  organizationId: string,
  reconciliationId: string,
  page: number,
  pageSize: number,
  status?: PayrollReconciliationItemStatus
) {
  const reconciliation = await tx.payrollReconciliation.findFirst({
    where: { id: reconciliationId, organizationId }, select: { id: true },
  });
  if (!reconciliation) throw new HttpError(404, 'RECONCILIATION_NOT_FOUND', 'Payroll reconciliation not found');
  const where = { organizationId, reconciliationId, ...(status ? { status } : {}) };
  const [total, items] = await Promise.all([
    tx.payrollReconciliationItem.count({ where }),
    tx.payrollReconciliationItem.findMany({
      where,
      include: { reviewedBy: { select: { id: true, email: true } } },
      orderBy: [{ employeeNumber: 'asc' }, { rowNumber: 'asc' }, { id: 'asc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  return { items, pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) } };
}

export async function reviewPayrollReconciliationItem(
  tx: Tx,
  organizationId: string,
  userId: string,
  reconciliationId: string,
  itemId: string,
  input: { status: 'RESOLVED' | 'ACCEPTED_EXCEPTION'; note: string }
) {
  const item = await tx.payrollReconciliationItem.findFirst({
    where: { id: itemId, reconciliationId, organizationId },
  });
  if (!item) throw new HttpError(404, 'RECONCILIATION_ITEM_NOT_FOUND', 'Reconciliation item not found');
  if (item.status === PayrollReconciliationItemStatus.MATCHED) {
    throw new HttpError(409, 'REVIEW_NOT_REQUIRED', 'An exact-match item does not require review');
  }
  const updated = await tx.payrollReconciliationItem.update({
    where: { id: item.id },
    data: {
      reviewStatus: input.status,
      reviewNote: input.note,
      reviewedByOrganizationId: organizationId,
      reviewedById: userId,
      reviewedAt: new Date(),
    },
  });
  await tx.auditLog.create({
    data: {
      organizationId,
      actorId: userId,
      action: 'payroll.reconciliation_item_reviewed',
      entityType: 'PayrollReconciliationItem',
      entityId: item.id,
      metadata: { reconciliationId, status: input.status, reasonCode: item.reasonCode },
    },
  });
  return updated;
}

export function safePayrollReconciliationCsvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[\s]*[=+@\-]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export async function buildPayrollReconciliationExport(tx: Tx, organizationId: string, reconciliationId: string) {
  const row = await tx.payrollReconciliation.findFirst({
    where: { id: reconciliationId, organizationId },
    include: { payrollRun: { select: { id: true, periodStart: true, periodEnd: true, calculationId: true, calculatedAt: true } }, importBatch: { select: { id: true, originalFilename: true } }, items: { orderBy: [{ employeeNumber: 'asc' }, { rowNumber: 'asc' }, { id: 'asc' }] } },
  });
  if (!row) throw new HttpError(404, 'RECONCILIATION_NOT_FOUND', 'Payroll reconciliation not found');
  const organization = await tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { name: true } });
  const lines = [
    ['Organization', organization.name],
    ['Period start', dateOnly(row.periodStart)],
    ['Period end', dateOnly(row.periodEnd)],
    ['Currency', row.currency],
    ['Payroll run', row.payrollRun.id],
    ['Import batch', row.importBatch.id],
    ['Import filename', row.importBatch.originalFilename],
    ['Payroll calculation ID', row.calculationId ?? ''],
    ['Payroll calculated at', row.payrollRun.calculatedAt?.toISOString() ?? ''],
    ['Payroll calculation version', row.calculationVersion],
    ['Reconciled at', row.createdAt.toISOString()],
    ['Algorithm version', row.algorithmVersion],
    ['Snapshot status', isPayrollReconciliationOutdated(row, row.payrollRun) ? 'OUTDATED' : 'CURRENT'],
    [],
    ['Employee number', 'Employee name', 'Row', 'Status', 'Finding', 'PayPilot gross', 'Imported gross', 'Gross variance', 'PayPilot deductions', 'Imported deductions', 'Deductions variance', 'PayPilot net', 'Imported net', 'Net variance', 'Review status', 'Review note'],
    ...row.items.map((item) => [
      item.employeeNumber, item.employeeName, item.rowNumber, item.status,
      item.findings.join(';') || item.reasonCode,
      item.calculatedGross?.toFixed(2), item.importedGross?.toFixed(2), item.grossVariance?.toFixed(2),
      item.calculatedDeductions?.toFixed(2), item.importedDeductions?.toFixed(2), item.deductionsVariance?.toFixed(2),
      item.calculatedNet?.toFixed(2), item.importedNet?.toFixed(2), item.netVariance?.toFixed(2),
      item.reviewStatus, item.reviewNote,
    ]),
    [],
    ['Employees compared', row.totalEmployeesCompared],
    ['Exact matches', row.exactMatchCount],
    ['Mismatches', row.mismatchCount],
    ['Missing imported', row.missingImportCount],
    ['Missing calculated', row.missingCalculationCount],
    ['Not comparable', row.notComparableCount],
    ['Gross variance', row.grossVariance.toFixed(2)],
    ['Deductions variance', row.deductionsVariance.toFixed(2)],
    ['Net variance', row.netVariance.toFixed(2)],
  ];
  return {
    content: lines.map((line) => line.map(safePayrollReconciliationCsvCell).join(',')).join('\r\n'),
    filename: `payroll-reconciliation-${row.id}.csv`,
  };
}
