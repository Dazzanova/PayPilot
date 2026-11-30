import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CalculationBreakdown } from './CalculationBreakdown';
import type { PayslipDto } from '../../types';

const payslip: PayslipDto = {
  id: 'slip-1', employeeId: 'employee-1', employeeName: 'Avery Stone', employeeNumber: 'PP-1001', departmentName: null,
  periodStart: '2026-10-01', periodEnd: '2026-10-31', payDate: '2026-10-31', baseSalary: '5000.00',
  workingDays: '22.0', paidDays: '21.0', unpaidDays: '1.0', absentDays: '1.0', grossPay: '4772.73',
  totalDeductions: '477.27', netPay: '4295.46', currency: 'USD', status: 'DRAFT',
  calculationEvidence: {
    calculationId: 'calc-1', calculatedAt: '2026-10-31T12:00:00.000Z', engineVersion: 'paypilot-payroll-v1',
    configuration: { statutory: null },
    employeeInputs: { eligibleWorkingDays: 21, fullPeriodWorkingDays: 22 },
  },
  lines: [
    { id: 'earn-1', kind: 'EARNING', label: 'Base salary (prorated)', amount: '4772.73', ruleId: null, sortOrder: 0, calculationEvidence: { method: 'PRORATED_BASE_SALARY', explanation: 'Prorated base salary using paid working days.', inputs: { baseSalaryCents: '500000', rounding: 'HALF_UP' } } },
    { id: 'ded-1', kind: 'DEDUCTION', label: 'Health cover', amount: '477.27', ruleId: 'rule-1', sortOrder: 1, calculationEvidence: { method: 'CUSTOM_RATE_ON_GROSS', explanation: 'Organization-defined percentage deduction.', inputs: { ruleType: 'RATE', rateBasisPoints: '1000', grossBasisCents: '477273' } } },
  ],
};

describe('CalculationBreakdown', () => {
  it('renders attendance basis, explanatory methods, configured rates, and net totals', () => {
    render(<CalculationBreakdown payslip={payslip} />);
    expect(screen.getByText('Base salary used')).toBeTruthy();
    expect(screen.getByText(/Eligible working days: 21 · Full-period working days: 22/)).toBeTruthy();
    expect(screen.getByText(/Prorated base salary using paid working days/)).toBeTruthy();
    expect(screen.getByText('10%')).toBeTruthy();
    expect(screen.getByText('Gross')).toBeTruthy();
    expect(screen.getByText('Net pay')).toBeTruthy();
    expect(screen.getByText(/paypilot-payroll-v1/)).toBeTruthy();
  });

  it('clearly indicates when legacy payslips have no persisted explanation', () => {
    render(<CalculationBreakdown payslip={{ ...payslip, calculationEvidence: null }} />);
    expect(screen.getByText(/Historical calculation evidence is unavailable/)).toBeTruthy();
  });
});
