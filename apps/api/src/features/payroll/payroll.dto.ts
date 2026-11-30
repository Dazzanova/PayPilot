import { Prisma } from '@prisma/client';

export type PayslipWithRelations = Prisma.PayslipGetPayload<{
  include: {
    employee: {
      select: {
        firstName: true;
        lastName: true;
        employeeNumber: true;
        department: { select: { name: true } };
      };
    };
    payrollRun: {
      select: {
        periodStart: true;
        periodEnd: true;
        payDate: true;
        calculatedAt: true;
        calculationId: true;
        calculationEvidence: true;
      };
    };
    lineItems: true;
  };
}>;

export type PayrollRunWithPayslips = Prisma.PayrollRunGetPayload<{
  include: {
    payslips: {
      include: {
        employee: {
          select: {
            firstName: true;
            lastName: true;
            employeeNumber: true;
            department: { select: { name: true } };
          };
        };
        payrollRun: {
          select: {
            periodStart: true;
            periodEnd: true;
            payDate: true;
            calculatedAt: true;
            calculationId: true;
            calculationEvidence: true;
          };
        };
        lineItems: true;
      };
    };
  };
}>;

export type RunSummaryRow = Prisma.PayrollRunGetPayload<{
  include: { _count: { select: { payslips: true } } };
}>;

export const PAYSLIP_INCLUDE = {
  employee: {
    select: {
      firstName: true,
      lastName: true,
      employeeNumber: true,
      department: { select: { name: true } },
    },
  },
  payrollRun: {
    select: {
      periodStart: true,
      periodEnd: true,
      payDate: true,
      calculatedAt: true,
      calculationId: true,
      calculationEvidence: true,
    },
  },
  lineItems: { orderBy: { sortOrder: 'asc' as const } },
} as const;

export const RUN_INCLUDE = {
  payslips: {
    include: PAYSLIP_INCLUDE,
    orderBy: { employee: { employeeNumber: 'asc' as const } },
  },
} as const;

export interface PayslipLineItemDto {
  id: string;
  kind: 'EARNING' | 'DEDUCTION';
  label: string;
  amount: string;
  ruleId: string | null;
  sortOrder: number;
  calculationEvidence: Prisma.JsonValue | null;
}

export interface PayslipDto {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeNumber: string;
  departmentName: string | null;
  periodStart: string;
  periodEnd: string;
  payDate: string;
  baseSalary: string;
  workingDays: string;
  paidDays: string;
  unpaidDays: string;
  absentDays: string;
  grossPay: string;
  totalDeductions: string;
  netPay: string;
  currency: string;
  status: 'DRAFT' | 'ISSUED' | 'PAID';
  lines: PayslipLineItemDto[];
  calculationEvidence: {
    calculationId: string | null;
    calculatedAt: string | null;
    engineVersion: string | null;
    configuration: Prisma.JsonValue | null;
    employeeInputs: Prisma.JsonValue | null;
  } | null;
}

export interface PayrollRunSummaryDto {
  id: string;
  periodStart: string;
  periodEnd: string;
  payDate: string;
  status: 'DRAFT' | 'CALCULATING' | 'CALCULATED' | 'APPROVED' | 'PAID' | 'VOID';
  totalGross: string;
  totalDeductions: string;
  totalNet: string;
  payslipCount: number;
  createdAt: string;
  calculatedAt: string | null;
  approvedAt: string | null;
  paidAt: string | null;
  voidedAt: string | null;
  voidReason: string | null;
}

export interface PayrollRunDto extends PayrollRunSummaryDto {
  calculationId: string | null;
  calculationEvidence: Prisma.JsonValue | null;
  payslips: PayslipDto[];
}

export interface DeductionRuleDto {
  id: string;
  name: string;
  type: 'RATE' | 'FIXED';
  value: string;
  taxable: boolean;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

function dateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function jsonObject(value: Prisma.JsonValue | null): Prisma.JsonObject | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Prisma.JsonObject
    : null;
}

function getEngineVersion(evidence: Prisma.JsonValue | null): string | null {
  const object = jsonObject(evidence);
  const version = object?.engineVersion;
  return typeof version === 'string' ? version : null;
}

function payslipConfiguration(row: PayslipWithRelations): Prisma.JsonValue | null {
  const source = jsonObject(row.payrollRun.calculationEvidence);
  if (!source) return null;
  const appliedRuleIds = new Set(row.lineItems.map((line) => line.ruleId).filter((id): id is string => Boolean(id)));
  const customRules = Array.isArray(source.customRules)
    ? source.customRules.filter((rule) => {
        const object = jsonObject(rule);
        return typeof object?.id === 'string' && appliedRuleIds.has(object.id);
      })
    : [];
  const employeeInputs = jsonObject(row.calculationEvidence);
  const state = typeof employeeInputs?.state === 'string' ? employeeInputs.state : null;
  const statutorySource = jsonObject(source.statutory ?? null);
  const statutoryConfig = jsonObject(statutorySource?.configuration ?? null);
  const allPtSlabs = jsonObject(statutoryConfig?.ptSlabsByState ?? null);
  const allPtEffectiveDates = jsonObject(statutorySource?.professionalTaxEffectiveFromByState ?? null);
  const statutory = statutorySource
    ? {
        ...statutorySource,
        professionalTaxEffectiveFromByState:
          state && allPtEffectiveDates?.[state] !== undefined
            ? { [state]: allPtEffectiveDates[state] }
            : {},
        configuration: statutoryConfig
          ? {
              ...statutoryConfig,
              ptSlabsByState: state && allPtSlabs?.[state] !== undefined
                ? { [state]: allPtSlabs[state] }
                : {},
            }
          : null,
      }
    : null;
  return { ...source, customRules, statutory } as Prisma.JsonObject;
}

export function toPayslipDto(row: PayslipWithRelations): PayslipDto {
  return {
    id: row.id,
    employeeId: row.employeeId,
    employeeName: `${row.employee.firstName} ${row.employee.lastName}`,
    employeeNumber: row.employee.employeeNumber,
    departmentName: row.employee.department?.name ?? null,
    periodStart: dateOnly(row.payrollRun.periodStart),
    periodEnd: dateOnly(row.payrollRun.periodEnd),
    payDate: dateOnly(row.payrollRun.payDate),
    baseSalary: row.baseSalary.toFixed(2),
    workingDays: row.workingDays.toFixed(1),
    paidDays: row.paidDays.toFixed(1),
    unpaidDays: row.unpaidDays.toFixed(1),
    absentDays: row.absentDays.toFixed(1),
    grossPay: row.grossPay.toFixed(2),
    totalDeductions: row.totalDeductions.toFixed(2),
    netPay: row.netPay.toFixed(2),
    currency: row.currency,
    status: row.status,
    lines: row.lineItems.map((line) => ({
      id: line.id,
      kind: line.kind,
      label: line.label,
      amount: line.amount.toFixed(2),
      ruleId: line.ruleId,
      sortOrder: line.sortOrder,
      calculationEvidence: line.calculationEvidence,
    })),
    calculationEvidence: row.payrollRun.calculationId || row.calculationEvidence
      ? {
          calculationId: row.payrollRun.calculationId,
          calculatedAt: row.payrollRun.calculatedAt?.toISOString() ?? null,
          engineVersion: getEngineVersion(row.payrollRun.calculationEvidence),
          configuration: payslipConfiguration(row),
          employeeInputs: row.calculationEvidence,
        }
      : null,
  };
}

export function toRunSummaryDto(row: RunSummaryRow): PayrollRunSummaryDto {
  return {
    id: row.id,
    periodStart: dateOnly(row.periodStart),
    periodEnd: dateOnly(row.periodEnd),
    payDate: dateOnly(row.payDate),
    status: row.status,
    totalGross: row.totalGross.toFixed(2),
    totalDeductions: row.totalDeductions.toFixed(2),
    totalNet: row.totalNet.toFixed(2),
    payslipCount: row._count.payslips,
    createdAt: row.createdAt.toISOString(),
    calculatedAt: row.calculatedAt?.toISOString() ?? null,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    paidAt: row.paidAt?.toISOString() ?? null,
    voidedAt: row.voidedAt?.toISOString() ?? null,
    voidReason: row.voidReason,
  };
}

export function toRunDto(row: PayrollRunWithPayslips): PayrollRunDto {
  return {
    id: row.id,
    periodStart: dateOnly(row.periodStart),
    periodEnd: dateOnly(row.periodEnd),
    payDate: dateOnly(row.payDate),
    status: row.status,
    totalGross: row.totalGross.toFixed(2),
    totalDeductions: row.totalDeductions.toFixed(2),
    totalNet: row.totalNet.toFixed(2),
    payslipCount: row.payslips.length,
    createdAt: row.createdAt.toISOString(),
    calculatedAt: row.calculatedAt?.toISOString() ?? null,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    paidAt: row.paidAt?.toISOString() ?? null,
    voidedAt: row.voidedAt?.toISOString() ?? null,
    voidReason: row.voidReason,
    calculationId: row.calculationId,
    calculationEvidence: row.calculationEvidence,
    payslips: row.payslips.map(toPayslipDto),
  };
}

export function toDeductionRuleDto(
  row: Prisma.PayrollDeductionRuleGetPayload<object>
): DeductionRuleDto {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    value: row.value.toFixed(2),
    taxable: row.taxable,
    active: row.active,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
