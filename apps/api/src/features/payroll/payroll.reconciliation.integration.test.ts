import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express, { RequestHandler } from 'express';
import { PayrollImportStatus, PayrollStatus, PrismaClient, UserRole } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { errorHandler } from '../../middleware/errorHandler';
import { AuthenticatedRequest } from '../../types/auth';
import { createPayrollReconciliationsRouter } from './payroll.reconciliation.routes';

const enabled = process.env.RUN_DB_INTEGRATION === '1';
const describeDb = enabled ? describe : describe.skip;
const orgId = '9a9fce62-9c96-4ed2-86a1-4b2daf418001';
const otherOrgId = '9a9fce62-9c96-4ed2-86a1-4b2daf418002';
const hrId = '9a9fce62-9c96-4ed2-86a1-4b2daf418011';
const managerId = '9a9fce62-9c96-4ed2-86a1-4b2daf418012';
const otherHrId = '9a9fce62-9c96-4ed2-86a1-4b2daf418013';

const fakeAuth: RequestHandler = (req, res, next) => {
  const organizationId = req.header('x-test-org') ?? orgId;
  const role = (req.header('x-test-role') ?? UserRole.HR_MANAGER) as UserRole;
  const userId = req.header('x-test-user') ?? (organizationId === otherOrgId ? otherHrId : role === UserRole.MANAGER ? managerId : hrId);
  (req as AuthenticatedRequest).auth = {
    user: { id: userId, email: `${userId}@example.com`, role, isActive: true, organizationId },
    organization: { id: organizationId, name: 'Reconciliation fixture', slug: 'reconciliation-fixture', currency: 'USD', timezone: 'UTC' },
  } as AuthenticatedRequest['auth'];
  next();
};

type ResponseData = { status: number; body: any; text: string; contentType: string };
let admin: PrismaClient;
let server: http.Server;
let baseUrl = '';
let employeeId = '';
let runId = '';
let batchId = '';
let reconciliationId = '';

async function request(method: string, path: string, options: { org?: string; role?: UserRole; body?: unknown } = {}): Promise<ResponseData> {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-test-org': options.org ?? orgId,
      'x-test-role': options.role ?? UserRole.HR_MANAGER,
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  const contentType = response.headers.get('content-type') ?? '';
  return { status: response.status, body: contentType.includes('application/json') ? JSON.parse(text) : null, text, contentType };
}

describeDb('Payroll reconciliation PostgreSQL integration', () => {
  before(async () => {
    if (!process.env.DIRECT_URL) throw new Error('DIRECT_URL is required for database integration tests');
    admin = new PrismaClient({ datasources: { db: { url: process.env.DIRECT_URL } } });

    await admin.organization.upsert({ where: { id: orgId }, update: {}, create: { id: orgId, name: 'Reconciliation Test A', slug: 'reconciliation-test-a', currency: 'USD', timezone: 'UTC' } });
    await admin.organization.upsert({ where: { id: otherOrgId }, update: {}, create: { id: otherOrgId, name: 'Reconciliation Test B', slug: 'reconciliation-test-b', currency: 'USD', timezone: 'UTC' } });
    for (const [id, organizationId, role] of [[hrId, orgId, UserRole.HR_MANAGER], [managerId, orgId, UserRole.MANAGER], [otherHrId, otherOrgId, UserRole.HR_MANAGER]] as const) {
      await admin.user.upsert({
        where: { id }, update: {},
        create: { id, organizationId, email: `${id}@example.com`, role, identityIssuer: 'reconciliation-test', identitySubject: id },
      });
    }

    await admin.payrollReconciliation.deleteMany({ where: { organizationId: orgId } });
    await admin.payrollImportBatch.deleteMany({ where: { organizationId: orgId } });
    await admin.payrollRun.deleteMany({ where: { organizationId: orgId } });
    await admin.employee.deleteMany({ where: { organizationId: orgId } });
    await admin.auditLog.deleteMany({ where: { organizationId: orgId } });

    const employee = await admin.employee.create({
      data: {
        organizationId: orgId, employeeNumber: 'REC-1001', firstName: '=SUM(A1)', lastName: 'Tester',
        email: 'reconciliation-employee@example.com', jobTitle: 'Payroll Test', employmentType: 'FULL_TIME',
        status: 'ACTIVE', joinedAt: new Date('2020-01-01T00:00:00.000Z'), baseSalary: '1000.00',
      },
    });
    employeeId = employee.id;
    const calculatedAt = new Date('2026-10-31T10:00:00.000Z');
    const run = await admin.payrollRun.create({
      data: {
        organizationId: orgId, periodStart: new Date('2026-10-01T00:00:00.000Z'),
        periodEnd: new Date('2026-10-31T00:00:00.000Z'), payDate: new Date('2026-10-31T00:00:00.000Z'),
        status: PayrollStatus.CALCULATED, calculatedAt, calculationId: '9a9fce62-9c96-4ed2-86a1-4b2daf418101',
        calculationEvidence: { engineVersion: 'paypilot-payroll-v1', currency: 'USD' },
        totalGross: '1000.00', totalDeductions: '100.00', totalNet: '900.00',
      },
    });
    runId = run.id;
    await admin.payslip.create({
      data: {
        organizationId: orgId, payrollRunId: run.id, employeeId, baseSalary: '1000.00', workingDays: '22.0',
        paidDays: '22.0', unpaidDays: '0.0', absentDays: '0.0', grossPay: '1000.00', totalDeductions: '100.00',
        netPay: '900.00', currency: 'USD', calculationEvidence: { eligibleWorkingDays: 22, fullPeriodWorkingDays: 22 },
      },
    });
    const batch = await admin.payrollImportBatch.create({
      data: {
        organizationId: orgId, createdById: hrId, originalFilename: 'validated-register.csv', fileHash: 'reconciliation-integration-hash',
        fileSizeBytes: 100, rulesetVersion: 'test-v1', status: PayrollImportStatus.COMPLETED, rowCount: 1,
        validRowCount: 1, invalidRowCount: 0, errorCount: 0, warningCount: 0, infoCount: 0,
        currency: 'USD', payPeriodStart: new Date('2026-10-01T00:00:00.000Z'), payPeriodEnd: new Date('2026-10-31T00:00:00.000Z'),
        retentionUntil: new Date('2030-01-01T00:00:00.000Z'), completedAt: calculatedAt,
      },
    });
    batchId = batch.id;
    await admin.importedPayrollRecord.create({
      data: {
        organizationId: orgId, batchId: batch.id, employeeId, employeeNumber: employee.employeeNumber, rowNumber: 2,
        payPeriodStart: batch.payPeriodStart, payPeriodEnd: batch.payPeriodEnd, currency: 'USD',
        grossPay: '1001.00', totalDeductions: '100.00', netPay: '901.00', isValid: true,
      },
    });

    const app = express();
    app.use(express.json());
    app.use('/api/payroll-reconciliations', createPayrollReconciliationsRouter(fakeAuth));
    app.use(errorHandler);
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const address = server.address();
        if (address && typeof address === 'object') baseUrl = `http://localhost:${address.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (!enabled) return;
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    await admin.payrollReconciliation.deleteMany({ where: { organizationId: orgId } });
    await admin.payrollImportBatch.deleteMany({ where: { organizationId: orgId } });
    await admin.payrollRun.deleteMany({ where: { organizationId: orgId } });
    await admin.auditLog.deleteMany({ where: { organizationId: orgId } });
    await admin.employee.deleteMany({ where: { organizationId: orgId } });
    await admin.user.deleteMany({ where: { id: { in: [hrId, managerId, otherHrId] } } });
    await admin.organization.deleteMany({ where: { id: { in: [orgId, otherOrgId] } } });
    await admin.$disconnect();
  });

  it('persists an idempotent Decimal comparison, restricts roles/tenants, reviews and exports safely, and detects stale snapshots', async () => {
    const body = { payrollRunId: runId, importBatchId: batchId };
    const [first, concurrent] = await Promise.all([
      request('POST', '/api/payroll-reconciliations', { body }),
      request('POST', '/api/payroll-reconciliations', { body }),
    ]);
    assert.equal(first.status, 201, first.text);
    assert.equal(concurrent.status, 201, concurrent.text);
    reconciliationId = first.body.data.reconciliation.id;
    assert.equal(concurrent.body.data.reconciliation.id, reconciliationId);
    assert.equal(first.body.data.reconciliation.grossVariance.toString(), '1');
    assert.equal(first.body.data.reconciliation.netVariance.toString(), '1');

    const duplicate = await request('POST', '/api/payroll-reconciliations', { body });
    assert.equal(duplicate.body.data.reconciliation.id, reconciliationId);
    assert.equal((await request('GET', '/api/payroll-reconciliations', { role: UserRole.MANAGER })).status, 403);
    assert.equal((await request('GET', `/api/payroll-reconciliations/${reconciliationId}`, { org: otherOrgId })).status, 404);

    const items = await request('GET', `/api/payroll-reconciliations/${reconciliationId}/items`);
    assert.equal(items.body.data.items[0].status, 'MISMATCH');
    assert.equal(items.body.data.items[0].grossVariance.toString(), '1');
    const reviewed = await request('PATCH', `/api/payroll-reconciliations/${reconciliationId}/items/${items.body.data.items[0].id}/review`, {
      body: { status: 'ACCEPTED_EXCEPTION', note: 'Reviewed against approved register evidence.' },
    });
    assert.equal(reviewed.status, 200, reviewed.text);
    assert.equal(reviewed.body.data.item.reviewStatus, 'ACCEPTED_EXCEPTION');

    const exported = await request('GET', `/api/payroll-reconciliations/${reconciliationId}/export`);
    assert.equal(exported.status, 200, exported.text);
    assert.match(exported.text, /'\=SUM\(A1\) Tester/);

    await admin.payrollRun.update({
      where: { id: runId },
      data: { calculationId: '9a9fce62-9c96-4ed2-86a1-4b2daf418102', calculatedAt: new Date('2026-10-31T10:01:00.000Z') },
    });
    const stale = await request('GET', `/api/payroll-reconciliations/${reconciliationId}`);
    assert.equal(stale.body.data.reconciliation.isOutdated, true);
  });

  it('rejects import batches with an incompatible payroll period or currency', async () => {
    const wrongPeriod = await admin.payrollImportBatch.create({
      data: {
        organizationId: orgId, createdById: hrId, originalFilename: 'wrong-period.csv', fileHash: 'wrong-period-hash',
        fileSizeBytes: 1, rulesetVersion: 'test-v1', status: PayrollImportStatus.COMPLETED,
        currency: 'USD', payPeriodStart: new Date('2026-09-01T00:00:00.000Z'), payPeriodEnd: new Date('2026-09-30T00:00:00.000Z'),
        retentionUntil: new Date('2030-01-01T00:00:00.000Z'),
      },
    });
    const periodResponse = await request('POST', '/api/payroll-reconciliations', { body: { payrollRunId: runId, importBatchId: wrongPeriod.id } });
    assert.equal(periodResponse.status, 422);
    await admin.payrollImportBatch.delete({ where: { id: wrongPeriod.id } });

    const wrongCurrency = await admin.payrollImportBatch.create({
      data: {
        organizationId: orgId, createdById: hrId, originalFilename: 'wrong-currency.csv', fileHash: 'wrong-currency-hash',
        fileSizeBytes: 1, rulesetVersion: 'test-v1', status: PayrollImportStatus.COMPLETED,
        currency: 'EUR', payPeriodStart: new Date('2026-10-01T00:00:00.000Z'), payPeriodEnd: new Date('2026-10-31T00:00:00.000Z'),
        retentionUntil: new Date('2030-01-01T00:00:00.000Z'),
      },
    });
    const currencyResponse = await request('POST', '/api/payroll-reconciliations', { body: { payrollRunId: runId, importBatchId: wrongCurrency.id } });
    assert.equal(currencyResponse.status, 422);
    await admin.payrollImportBatch.delete({ where: { id: wrongCurrency.id } });
  });
});
