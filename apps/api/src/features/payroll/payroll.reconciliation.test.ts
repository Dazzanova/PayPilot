import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PayrollReconciliationItemStatus, Prisma } from '@prisma/client';
import { isPayrollReconciliationOutdated, reconcilePayroll, type ReconciliationImportRecord, type ReconciliationPayslip } from './payroll.reconciliation';

const periodStart = new Date('2026-10-01T00:00:00.000Z');
const periodEnd = new Date('2026-10-31T00:00:00.000Z');
const d = (value: string) => new Prisma.Decimal(value);

function slip(id: string, employeeId: string, gross: string, deductions: string, net: string): ReconciliationPayslip {
  return {
    id,
    employeeId,
    grossPay: d(gross),
    totalDeductions: d(deductions),
    netPay: d(net),
    currency: 'INR',
    employee: { employeeNumber: `E-${employeeId}`, firstName: 'Pay', lastName: 'Pilot' },
  };
}

function imported(id: string, employeeId: string | null, gross: string | null, deductions: string | null, net: string | null, overrides: Partial<ReconciliationImportRecord> = {}): ReconciliationImportRecord {
  return {
    id,
    employeeId,
    employeeNumber: employeeId ? `E-${employeeId}` : 'UNKNOWN',
    rowNumber: 2,
    payPeriodStart: periodStart,
    payPeriodEnd: periodEnd,
    currency: 'INR',
    grossPay: gross === null ? null : d(gross),
    totalDeductions: deductions === null ? null : d(deductions),
    netPay: net === null ? null : d(net),
    isValid: true,
    ...overrides,
  };
}

function run(payslips: ReconciliationPayslip[], records: ReconciliationImportRecord[]) {
  return reconcilePayroll({
    payslips,
    records,
    periodStart,
    periodEnd,
    currency: 'INR',
    evidenceByEmployeeId: new Map([['a', { engineVersion: 'v1' }]]),
  });
}

describe('payroll reconciliation snapshot currentness', () => {
  it('marks snapshots outdated when the calculation identity or timestamp changes', () => {
    const calculatedAt = new Date('2026-10-31T10:00:00.000Z');
    const snapshot = { calculationId: 'calc-1', calculatedAt };
    assert.equal(isPayrollReconciliationOutdated(snapshot, { calculationId: 'calc-1', calculatedAt }), false);
    assert.equal(isPayrollReconciliationOutdated(snapshot, { calculationId: 'calc-2', calculatedAt }), true);
    assert.equal(isPayrollReconciliationOutdated(snapshot, { calculationId: 'calc-1', calculatedAt: new Date(calculatedAt.getTime() + 1) }), true);
    assert.equal(isPayrollReconciliationOutdated(snapshot, { calculationId: null, calculatedAt: null }), true);
  });
});

describe('reconcilePayroll', () => {
  it('compares exact monetary values with signed imported-minus-calculated variances', () => {
    const result = run([slip('p1', 'a', '1000.01', '100.00', '900.01')], [
      imported('r1', 'a', '1000.01', '100.00', '900.01'),
    ]);
    assert.equal(result.items[0].status, PayrollReconciliationItemStatus.MATCHED);
    assert.equal(result.summary.totalEmployeesCompared, 1);
    assert.equal(result.summary.exactMatchCount, 1);
    assert.equal(result.summary.grossVariance.toFixed(2), '0.00');
  });

  it('reports component mismatches and preserves signed precision', () => {
    const result = run([slip('p1', 'a', '1000.00', '100.00', '900.00')], [
      imported('r1', 'a', '1000.01', '99.99', '900.02'),
    ]);
    const item = result.items[0];
    assert.equal(item.status, PayrollReconciliationItemStatus.MISMATCH);
    assert.deepEqual(item.findings, ['GROSS_PAY_MISMATCH', 'DEDUCTIONS_MISMATCH', 'NET_PAY_MISMATCH']);
    assert.equal(item.grossVariance?.toFixed(2), '0.01');
    assert.equal(item.deductionsVariance?.toFixed(2), '-0.01');
    assert.equal(item.netVariance?.toFixed(2), '0.02');
    assert.equal(result.summary.mismatchCount, 1);
  });

  it('identifies employees missing from either side', () => {
    const result = run(
      [slip('p1', 'a', '10.00', '1.00', '9.00')],
      [imported('r2', 'b', '20.00', '2.00', '18.00')]
    );
    assert.deepEqual(result.items.map((item) => item.status).sort(), [
      PayrollReconciliationItemStatus.MISSING_CALCULATION,
      PayrollReconciliationItemStatus.MISSING_IMPORT,
    ].sort());
    assert.equal(result.summary.missingImportCount, 1);
    assert.equal(result.summary.missingCalculationCount, 1);
  });

  it('excludes invalid, unknown, duplicate, wrong-period, wrong-currency, and incomplete records', () => {
    const result = run([slip('p1', 'a', '10.00', '1.00', '9.00')], [
      imported('bad', 'a', '10.00', '1.00', '9.00', { isValid: false }),
      imported('unknown', null, '10.00', '1.00', '9.00'),
      imported('dup1', 'a', '10.00', '1.00', '9.00'),
      imported('dup2', 'a', '10.00', '1.00', '9.00'),
      imported('period', 'b', '10.00', '1.00', '9.00', { payPeriodStart: new Date('2026-09-01T00:00:00.000Z') }),
      imported('currency', 'c', '10.00', '1.00', '9.00', { currency: 'USD' }),
      imported('incomplete', 'd', '10.00', null, '9.00'),
    ]);
    assert.equal(result.summary.totalEmployeesCompared, 0);
    assert.ok(result.items.filter((item) => item.status === PayrollReconciliationItemStatus.NOT_COMPARABLE).length >= 6);
    assert.equal(result.items.some((item) => item.status === PayrollReconciliationItemStatus.MISMATCH), false);
  });
});
