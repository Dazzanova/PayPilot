import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PayrollReconciliationPage } from './PayrollReconciliationPage';
import type { PayrollReconciliation, PayrollReconciliationItem } from '../types';

const mocks = vi.hoisted(() => ({
  createPayrollReconciliation: vi.fn(),
  downloadPayrollReconciliation: vi.fn(),
  getPayrollReconciliation: vi.fn(),
  listPayrollReconciliationItems: vi.fn(),
  listPayrollReconciliations: vi.fn(),
  listPayrollRuns: vi.fn(),
  reviewPayrollReconciliationItem: vi.fn(),
  listPayrollImports: vi.fn(),
}));

vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ organization: { id: 'org-1', name: 'PayPilot', currency: 'INR' } }) }));
vi.mock('../lib/payroll', () => mocks);
vi.mock('../lib/payrollImports', () => ({ listPayrollImports: mocks.listPayrollImports }));

const reconciliation: PayrollReconciliation = {
  id: 'recon-1', payrollRunId: 'run-1', importBatchId: 'batch-1', periodStart: '2026-10-01', periodEnd: '2026-10-31',
  currency: 'INR', calculationId: 'calc-1', calculatedAt: '2026-10-31T10:00:00.000Z', calculationVersion: 'paypilot-payroll-v1',
  algorithmVersion: 'payroll-reconciliation-v1', totalEmployeesCompared: 1, exactMatchCount: 0, mismatchCount: 1,
  missingImportCount: 0, missingCalculationCount: 0, notComparableCount: 0, grossVariance: '1.00', deductionsVariance: '0.00',
  netVariance: '1.00', createdAt: '2026-10-31T10:01:00.000Z', isOutdated: false,
};
const item: PayrollReconciliationItem = {
  id: 'item-1', employeeId: 'employee-1', employeeNumber: 'PP-1001', employeeName: 'Avery Stone', importedRecordId: 'record-1',
  payslipId: 'slip-1', rowNumber: 4, status: 'MISMATCH', reasonCode: null, findings: ['GROSS_PAY_MISMATCH', 'NET_PAY_MISMATCH'],
  calculatedGross: '1000.00', importedGross: '1001.00', grossVariance: '1.00', calculatedDeductions: '100.00',
  importedDeductions: '100.00', deductionsVariance: '0.00', calculatedNet: '900.00', importedNet: '901.00', netVariance: '1.00',
  calculationEvidence: { inputs: { eligibleWorkingDays: 22 }, components: [] }, reviewStatus: 'OPEN', reviewNote: null, reviewedAt: null, reviewedBy: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listPayrollRuns.mockResolvedValue({ runs: [{ id: 'run-1', periodStart: '2026-10-01', periodEnd: '2026-10-31', payDate: '2026-10-31', status: 'CALCULATED', totalGross: '1000.00', totalDeductions: '100.00', totalNet: '900.00', payslipCount: 1, createdAt: '2026-10-01', calculatedAt: '2026-10-31T10:00:00.000Z', approvedAt: null, paidAt: null, voidedAt: null, voidReason: null }], pagination: { page: 1, pageSize: 100, total: 1, totalPages: 1 } });
  mocks.listPayrollImports.mockResolvedValue({ batches: [
    { id: 'batch-1', originalFilename: 'oct-register.csv', status: 'COMPLETED', currency: 'INR', payPeriodStart: '2026-10-01', payPeriodEnd: '2026-10-31', validRowCount: 1 },
    { id: 'batch-wrong-period', originalFilename: 'sep-register.csv', status: 'COMPLETED', currency: 'INR', payPeriodStart: '2026-09-01', payPeriodEnd: '2026-09-30', validRowCount: 1 },
  ] });
  mocks.listPayrollReconciliations.mockResolvedValue({ reconciliations: [], pagination: { page: 1, pageSize: 100, total: 0, totalPages: 1 } });
  mocks.createPayrollReconciliation.mockResolvedValue({ reconciliation });
  mocks.getPayrollReconciliation.mockResolvedValue({ reconciliation });
  mocks.listPayrollReconciliationItems.mockResolvedValue({ items: [item], pagination: { page: 1, pageSize: 100, total: 1, totalPages: 1 } });
});

describe('PayrollReconciliationPage', () => {
  it('filters incompatible imports and presents a persisted comparison after starting', async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><PayrollReconciliationPage /></MemoryRouter>);
    await screen.findByRole('heading', { name: 'Payroll reconciliation' });

    await user.selectOptions(screen.getByLabelText('Calculated payroll run'), 'run-1');
    const batchSelect = screen.getByLabelText('Completed import batch') as HTMLSelectElement;
    expect(Array.from(batchSelect.options).map((option) => option.text)).toContain('oct-register.csv · 1 valid rows · INR');
    expect(Array.from(batchSelect.options).some((option) => option.text.includes('sep-register.csv'))).toBe(false);
    await user.selectOptions(batchSelect, 'batch-1');
    await user.click(screen.getByRole('button', { name: 'Start reconciliation' }));

    await waitFor(() => expect(mocks.createPayrollReconciliation).toHaveBeenCalledWith({ payrollRunId: 'run-1', importBatchId: 'batch-1' }));
    expect(await screen.findByRole('heading', { name: 'Comparison results' })).toBeTruthy();
    expect(await screen.findByText('Avery Stone')).toBeTruthy();
    expect(screen.getByText(/Gross Pay Mismatch/)).toBeTruthy();
    expect(screen.getByText(/Variance is imported value minus PayPilot value/)).toBeTruthy();
  });
});
