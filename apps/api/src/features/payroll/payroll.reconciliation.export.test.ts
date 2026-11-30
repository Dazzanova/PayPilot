import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { safePayrollReconciliationCsvCell } from './payroll.reconciliation.service';

describe('payroll reconciliation CSV safety', () => {
  it('quotes values and neutralizes spreadsheet formulas', () => {
    assert.equal(safePayrollReconciliationCsvCell('=SUM(A1)'), "\"'=SUM(A1)\"");
    assert.equal(safePayrollReconciliationCsvCell('  +cmd|x'), "\"'  +cmd|x\"");
    assert.equal(safePayrollReconciliationCsvCell('@value'), "\"'@value\"");
    assert.equal(safePayrollReconciliationCsvCell('D\"Angelo'), '"D""Angelo"');
    assert.equal(safePayrollReconciliationCsvCell('Employee 4'), '"Employee 4"');
  });
});
