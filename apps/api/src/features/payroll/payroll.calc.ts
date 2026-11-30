import { AttendanceStatus, LeaveType } from '@prisma/client';
import { roundHalfUp } from './payroll.money';
import type { CalculationEvidence } from './payroll.evidence';
import {
  calculateStatutoryDeductions,
  type StatutoryConfig,
} from './payroll.statutory';
import {
  countWorkingDays,
  isWeekday,
  isWorkingDay,
  toDateOnly,
  toHolidaySet,
  toUtcDate,
  addDays,
} from '../../lib/workingDays';

export { roundHalfUp } from './payroll.money';

export type CalcErrorCode = 'NO_WORKING_DAYS' | 'DEDUCTIONS_EXCEED_GROSS';

export class PayrollCalculationError extends Error {
  constructor(
    public readonly code: CalcErrorCode,
    message: string,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = 'PayrollCalculationError';
  }
}

export interface CalcRule {
  id: string;
  name: string;
  type: 'RATE' | 'FIXED';
  /** Percent x 100 for RATE, cents for FIXED. */
  valueCents: number;
}

export interface CalcEmployee {
  id: string;
  baseSalaryCents: number;
  joinedAt: string;
  state: string | null;
  pfApplicable: boolean;
  esiApplicable: boolean;
  attendance: Array<{ workDate: string; status: AttendanceStatus }>;
  approvedLeave: Array<{ leaveType: LeaveType; startDate: string; endDate: string }>;
}

export interface CalcInput {
  periodStart: string;
  periodEnd: string;
  payDate: string;
  currency: string;
  rules: CalcRule[];
  employees: CalcEmployee[];
  /** Resolved statutory configuration, or null for non-INR payroll. */
  statutory: StatutoryConfig | null;
  /** Organization holiday dates (YYYY-MM-DD) inside the pay period. */
  holidays?: string[];
}


export interface CalcLine {
  kind: 'EARNING' | 'DEDUCTION';
  label: string;
  amountCents: number;
  ruleId: string | null;
  sortOrder: number;
  calculationEvidence: CalculationEvidence;
}

export interface CalcPayslip {
  employeeId: string;
  baseSalaryCents: number;
  workingDays: number;
  paidDays: number;
  unpaidDays: number;
  absentDays: number;
  grossCents: number;
  totalDeductionsCents: number;
  netCents: number;
  sourceInputs: {
    baseSalaryCents: string;
    joinedAt: string;
    state: string | null;
    pfApplicable: boolean;
    esiApplicable: boolean;
    attendance: CalcEmployee['attendance'];
    approvedLeave: CalcEmployee['approvedLeave'];
    eligibleWorkingDays: number;
    fullPeriodWorkingDays: number;
  };
  lines: CalcLine[];
}

export interface CalcResult {
  payslips: CalcPayslip[];
  totalGrossCents: number;
  totalDeductionsCents: number;
  totalNetCents: number;
}

export { isWeekday };

export function workingDaysIn(
  start: string,
  end: string,
  holidays: readonly string[] = []
): number {
  return countWorkingDays(start, end, toHolidaySet(holidays));
}

function unpaidFractions(
  employee: CalcEmployee,
  start: string,
  end: string,
  holidays: ReadonlySet<string>
): Map<string, number> {
  const fractions = new Map<string, number>();
  const setMax = (date: string, value: number) => {
    fractions.set(date, Math.max(fractions.get(date) ?? 0, value));
  };

  for (const leave of employee.approvedLeave) {
    if (leave.leaveType !== LeaveType.UNPAID) continue;
    const leaveStart = leave.startDate > start ? leave.startDate : start;
    const leaveEnd = leave.endDate < end ? leave.endDate : end;
    if (leaveStart > leaveEnd) continue;
    for (
      let cursor = toUtcDate(leaveStart);
      cursor <= toUtcDate(leaveEnd);
      cursor = addDays(cursor, 1)
    ) {
      if (isWorkingDay(toDateOnly(cursor), holidays)) setMax(toDateOnly(cursor), 1);
    }
  }

  for (const record of employee.attendance) {
    if (record.workDate < start || record.workDate > end) continue;
    if (!isWorkingDay(record.workDate, holidays)) continue;
    if (record.status === AttendanceStatus.ABSENT) setMax(record.workDate, 1);
    if (record.status === AttendanceStatus.HALF_DAY) setMax(record.workDate, 0.5);
  }

  return fractions;
}

export function calculatePayroll(input: CalcInput): CalcResult {
  const holidays = toHolidaySet(input.holidays ?? []);
  const fullWorkingDays = workingDaysIn(
    input.periodStart,
    input.periodEnd,
    input.holidays ?? []
  );
  if (fullWorkingDays === 0) {
    throw new PayrollCalculationError(
      'NO_WORKING_DAYS',
      'The pay period contains no working days'
    );
  }

  const rules = [...input.rules].sort((a, b) => a.name.localeCompare(b.name));
  const payslips: CalcPayslip[] = [];

  for (const employee of input.employees) {
    const eligibleStart =
      employee.joinedAt > input.periodStart ? employee.joinedAt : input.periodStart;
    if (eligibleStart > input.periodEnd) continue;

    const eligibleWorkingDays = workingDaysIn(
      eligibleStart,
      input.periodEnd,
      input.holidays ?? []
    );
    if (eligibleWorkingDays === 0) continue;

    const fractions = unpaidFractions(
      employee,
      eligibleStart,
      input.periodEnd,
      holidays
    );
    let unpaidDays = 0;
    for (const value of fractions.values()) unpaidDays += value;
    unpaidDays = Math.min(unpaidDays, eligibleWorkingDays);

    const absentDays = employee.attendance.filter(
      (record) =>
        record.status === AttendanceStatus.ABSENT &&
        record.workDate >= eligibleStart &&
        record.workDate <= input.periodEnd &&
        isWorkingDay(record.workDate, holidays)
    ).length;

    const paidDays = eligibleWorkingDays - unpaidDays;
    const grossCents = roundHalfUp(
      (employee.baseSalaryCents * paidDays) / fullWorkingDays
    );

    const lines: CalcLine[] = [
      {
        kind: 'EARNING',
        label: 'Base salary (prorated)',
        amountCents: grossCents,
        ruleId: null,
        sortOrder: 0,
        calculationEvidence: {
          method: 'PRORATED_BASE_SALARY',
          explanation: 'Base salary prorated by paid working days over the full payroll period; rounded half-up to cents.',
          inputs: {
            baseSalaryCents: String(employee.baseSalaryCents),
            paidDays: String(paidDays),
            eligibleWorkingDays: String(eligibleWorkingDays),
            fullPeriodWorkingDays: String(fullWorkingDays),
            rounding: 'HALF_UP',
          },
        },
      },
    ];

    let totalDeductionsCents = 0;

    const statutory = input.statutory
      ? calculateStatutoryDeductions({
          employee: {
            baseSalaryCents: employee.baseSalaryCents,
            grossCents,
            state: employee.state,
            pfApplicable: employee.pfApplicable,
            esiApplicable: employee.esiApplicable,
          },
          config: input.statutory,
          payDate: input.payDate,
        })
      : null;

    if (statutory) {
      for (const line of statutory.lines) {
        totalDeductionsCents += line.amountCents;
        lines.push({
          kind: 'DEDUCTION',
          label: line.label,
          amountCents: line.amountCents,
          ruleId: null,
          sortOrder: line.sortOrder,
          calculationEvidence: line.calculationEvidence,
        });
      }
    }

    const customOffset = statutory ? 5 : 1;
    if (grossCents > 0) {
      rules.forEach((rule, index) => {
        const amountCents =
          rule.type === 'RATE'
            ? roundHalfUp((grossCents * rule.valueCents) / 10_000)
            : rule.valueCents;
        totalDeductionsCents += amountCents;
        lines.push({
          kind: 'DEDUCTION',
          label: rule.name,
          amountCents,
          ruleId: rule.id,
          sortOrder: customOffset + index,
          calculationEvidence: {
            method: rule.type === 'RATE' ? 'CUSTOM_RATE_ON_GROSS' : 'CUSTOM_FIXED_AMOUNT',
            explanation:
              rule.type === 'RATE'
                ? 'Organization-defined percentage deduction applied to gross pay and rounded half-up to cents.'
                : 'Organization-defined fixed deduction amount.',
            inputs: {
              ruleId: rule.id,
              ruleType: rule.type,
              valueCents: String(rule.valueCents),
              rateBasisPoints: rule.type === 'RATE' ? String(rule.valueCents) : null,
              grossBasisCents: rule.type === 'RATE' ? String(grossCents) : null,
              taxableFlagApplied: false,
              rounding: rule.type === 'RATE' ? 'HALF_UP' : null,
            },
          },
        });
      });
    }

    if (grossCents > 0 && totalDeductionsCents > grossCents) {
      throw new PayrollCalculationError(
        'DEDUCTIONS_EXCEED_GROSS',
        `Deductions exceed gross pay for employee ${employee.id}`,
        { employeeId: employee.id, grossCents, totalDeductionsCents }
      );
    }

    payslips.push({
      employeeId: employee.id,
      baseSalaryCents: employee.baseSalaryCents,
      workingDays: fullWorkingDays,
      paidDays,
      unpaidDays,
      absentDays,
      grossCents,
      totalDeductionsCents,
      netCents: grossCents - totalDeductionsCents,
      sourceInputs: {
        baseSalaryCents: String(employee.baseSalaryCents),
        joinedAt: employee.joinedAt,
        state: employee.state,
        pfApplicable: employee.pfApplicable,
        esiApplicable: employee.esiApplicable,
        attendance: employee.attendance.map((record) => ({ ...record })),
        approvedLeave: employee.approvedLeave.map((leave) => ({ ...leave })),
        eligibleWorkingDays,
        fullPeriodWorkingDays: fullWorkingDays,
      },
      lines,
    });
  }

  return {
    payslips,
    totalGrossCents: payslips.reduce((sum, payslip) => sum + payslip.grossCents, 0),
    totalDeductionsCents: payslips.reduce(
      (sum, payslip) => sum + payslip.totalDeductionsCents,
      0
    ),
    totalNetCents: payslips.reduce((sum, payslip) => sum + payslip.netCents, 0),
  };
}
