import { PayrollReconciliationItemStatus, Prisma } from '@prisma/client';

export const RECONCILIATION_ALGORITHM_VERSION = 'payroll-reconciliation-v1';

export function isPayrollReconciliationOutdated(snapshot: {
  calculationId: string | null;
  calculatedAt: Date;
}, current: { calculationId: string | null; calculatedAt: Date | null }): boolean {
  return !snapshot.calculationId ||
    snapshot.calculationId !== current.calculationId ||
    !current.calculatedAt ||
    snapshot.calculatedAt.getTime() !== current.calculatedAt.getTime();
}

export interface ReconciliationPayslip {
  id: string;
  employeeId: string;
  grossPay: Prisma.Decimal;
  totalDeductions: Prisma.Decimal;
  netPay: Prisma.Decimal;
  currency: string;
  employee: { employeeNumber: string; firstName: string; lastName: string };
}

export interface ReconciliationImportRecord {
  id: string;
  employeeId: string | null;
  employeeNumber: string;
  rowNumber: number;
  payPeriodStart: Date | null;
  payPeriodEnd: Date | null;
  currency: string | null;
  grossPay: Prisma.Decimal | null;
  totalDeductions: Prisma.Decimal | null;
  netPay: Prisma.Decimal | null;
  isValid: boolean;
}

export interface ReconciliationDraftItem {
  employeeId: string | null;
  employeeNumber: string | null;
  employeeName: string | null;
  importedRecordId: string | null;
  payslipId: string | null;
  rowNumber: number | null;
  status: PayrollReconciliationItemStatus;
  reasonCode: string | null;
  findings: string[];
  calculatedGross: Prisma.Decimal | null;
  importedGross: Prisma.Decimal | null;
  grossVariance: Prisma.Decimal | null;
  calculatedDeductions: Prisma.Decimal | null;
  importedDeductions: Prisma.Decimal | null;
  deductionsVariance: Prisma.Decimal | null;
  calculatedNet: Prisma.Decimal | null;
  importedNet: Prisma.Decimal | null;
  netVariance: Prisma.Decimal | null;
  calculationEvidence: Prisma.InputJsonValue | null;
}

function dateOnly(value: Date | null): string | null {
  return value?.toISOString().slice(0, 10) ?? null;
}


function invalidRecordItem(record: ReconciliationImportRecord, reasonCode: string): ReconciliationDraftItem {
  return {
    employeeId: record.employeeId,
    employeeNumber: record.employeeNumber,
    employeeName: null,
    importedRecordId: record.id,
    payslipId: null,
    rowNumber: record.rowNumber,
    status: PayrollReconciliationItemStatus.NOT_COMPARABLE,
    reasonCode,
    findings: [],
    calculatedGross: null,
    importedGross: record.grossPay,
    grossVariance: null,
    calculatedDeductions: null,
    importedDeductions: record.totalDeductions,
    deductionsVariance: null,
    calculatedNet: null,
    importedNet: record.netPay,
    netVariance: null,
    calculationEvidence: null,
  };
}

export function reconcilePayroll(input: {
  payslips: ReconciliationPayslip[];
  records: ReconciliationImportRecord[];
  periodStart: Date;
  periodEnd: Date;
  currency: string;
  evidenceByEmployeeId: Map<string, Prisma.InputJsonValue>;
}): { items: ReconciliationDraftItem[]; summary: {
  totalEmployeesCompared: number;
  exactMatchCount: number;
  mismatchCount: number;
  missingImportCount: number;
  missingCalculationCount: number;
  notComparableCount: number;
  grossVariance: Prisma.Decimal;
  deductionsVariance: Prisma.Decimal;
  netVariance: Prisma.Decimal;
} } {
  const payslipsByEmployee = new Map(input.payslips.map((row) => [row.employeeId, row]));
  const recordsByEmployee = new Map<string, ReconciliationImportRecord[]>();
  const items: ReconciliationDraftItem[] = [];
  const consumedPayslips = new Set<string>();

  for (const record of input.records) {
    if (!record.isValid) {
      items.push(invalidRecordItem(record, 'INVALID_IMPORT_RECORD'));
      continue;
    }
    if (!record.employeeId) {
      items.push(invalidRecordItem(record, 'UNKNOWN_EMPLOYEE_REFERENCE'));
      continue;
    }
    if (
      dateOnly(record.payPeriodStart) !== dateOnly(input.periodStart) ||
      dateOnly(record.payPeriodEnd) !== dateOnly(input.periodEnd) ||
      record.currency !== input.currency
    ) {
      items.push(invalidRecordItem(record, 'RECORD_PERIOD_OR_CURRENCY_MISMATCH'));
      continue;
    }
    const list = recordsByEmployee.get(record.employeeId) ?? [];
    list.push(record);
    recordsByEmployee.set(record.employeeId, list);
  }

  for (const [employeeId, records] of recordsByEmployee) {
    const payslip = payslipsByEmployee.get(employeeId);
    if (records.length > 1) {
      for (const record of records) {
        items.push(invalidRecordItem(record, 'AMBIGUOUS_DUPLICATE_EMPLOYEE_RECORDS'));
      }
      if (payslip) {
        consumedPayslips.add(payslip.id);
        items.push({
          employeeId,
          employeeNumber: payslip.employee.employeeNumber,
          employeeName: `${payslip.employee.firstName} ${payslip.employee.lastName}`,
          importedRecordId: null,
          payslipId: payslip.id,
          rowNumber: null,
          status: PayrollReconciliationItemStatus.NOT_COMPARABLE,
          reasonCode: 'AMBIGUOUS_DUPLICATE_EMPLOYEE_RECORDS',
          findings: [],
          calculatedGross: payslip.grossPay,
          importedGross: null,
          grossVariance: null,
          calculatedDeductions: payslip.totalDeductions,
          importedDeductions: null,
          deductionsVariance: null,
          calculatedNet: payslip.netPay,
          importedNet: null,
          netVariance: null,
          calculationEvidence: input.evidenceByEmployeeId.get(employeeId) ?? null,
        });
      }
    }
  }

  for (const [employeeId, records] of recordsByEmployee) {
    if (records.length !== 1) continue;
    const record = records[0];
    const payslip = payslipsByEmployee.get(employeeId);
    if (record.grossPay === null || record.totalDeductions === null || record.netPay === null) {
      if (payslip) consumedPayslips.add(payslip.id);
      items.push({
        ...invalidRecordItem(record, 'MISSING_IMPORTED_AMOUNT'),
        ...(payslip ? {
          employeeName: `${payslip.employee.firstName} ${payslip.employee.lastName}`,
          payslipId: payslip.id,
          calculatedGross: payslip.grossPay,
          calculatedDeductions: payslip.totalDeductions,
          calculatedNet: payslip.netPay,
          calculationEvidence: input.evidenceByEmployeeId.get(employeeId) ?? null,
        } : {}),
      });
      continue;
    }
    if (!payslip) {
      items.push({
        ...invalidRecordItem(record, 'EMPLOYEE_MISSING_FROM_CALCULATION'),
        status: PayrollReconciliationItemStatus.MISSING_CALCULATION,
      });
      continue;
    }
    consumedPayslips.add(payslip.id);
    const grossVariance = record.grossPay.sub(payslip.grossPay);
    const deductionsVariance = record.totalDeductions.sub(payslip.totalDeductions);
    const netVariance = record.netPay.sub(payslip.netPay);
    const findings = [
      ...(grossVariance.isZero() ? [] : ['GROSS_PAY_MISMATCH']),
      ...(deductionsVariance.isZero() ? [] : ['DEDUCTIONS_MISMATCH']),
      ...(netVariance.isZero() ? [] : ['NET_PAY_MISMATCH']),
    ];
    items.push({
      employeeId,
      employeeNumber: payslip.employee.employeeNumber,
      employeeName: `${payslip.employee.firstName} ${payslip.employee.lastName}`,
      importedRecordId: record.id,
      payslipId: payslip.id,
      rowNumber: record.rowNumber,
      status: findings.length ? PayrollReconciliationItemStatus.MISMATCH : PayrollReconciliationItemStatus.MATCHED,
      reasonCode: null,
      findings,
      calculatedGross: payslip.grossPay,
      importedGross: record.grossPay,
      grossVariance,
      calculatedDeductions: payslip.totalDeductions,
      importedDeductions: record.totalDeductions,
      deductionsVariance,
      calculatedNet: payslip.netPay,
      importedNet: record.netPay,
      netVariance,
      calculationEvidence: input.evidenceByEmployeeId.get(employeeId) ?? null,
    });
  }

  for (const payslip of input.payslips) {
    if (consumedPayslips.has(payslip.id)) continue;
    items.push({
      employeeId: payslip.employeeId,
      employeeNumber: payslip.employee.employeeNumber,
      employeeName: `${payslip.employee.firstName} ${payslip.employee.lastName}`,
      importedRecordId: null,
      payslipId: payslip.id,
      rowNumber: null,
      status: PayrollReconciliationItemStatus.MISSING_IMPORT,
      reasonCode: 'EMPLOYEE_MISSING_FROM_IMPORT',
      findings: [],
      calculatedGross: payslip.grossPay,
      importedGross: null,
      grossVariance: null,
      calculatedDeductions: payslip.totalDeductions,
      importedDeductions: null,
      deductionsVariance: null,
      calculatedNet: payslip.netPay,
      importedNet: null,
      netVariance: null,
      calculationEvidence: input.evidenceByEmployeeId.get(payslip.employeeId) ?? null,
    });
  }

  const comparable = items.filter((item) =>
    item.status === PayrollReconciliationItemStatus.MATCHED || item.status === PayrollReconciliationItemStatus.MISMATCH
  );
  const sum = (key: 'grossVariance' | 'deductionsVariance' | 'netVariance') =>
    comparable.reduce((total, item) => total.add(item[key] ?? new Prisma.Decimal(0)), new Prisma.Decimal(0));

  return {
    items,
    summary: {
      totalEmployeesCompared: comparable.length,
      exactMatchCount: comparable.filter((item) => item.status === PayrollReconciliationItemStatus.MATCHED).length,
      mismatchCount: comparable.filter((item) => item.status === PayrollReconciliationItemStatus.MISMATCH).length,
      missingImportCount: items.filter((item) => item.status === PayrollReconciliationItemStatus.MISSING_IMPORT).length,
      missingCalculationCount: items.filter((item) => item.status === PayrollReconciliationItemStatus.MISSING_CALCULATION).length,
      notComparableCount: items.filter((item) => item.status === PayrollReconciliationItemStatus.NOT_COMPARABLE).length,
      grossVariance: sum('grossVariance'),
      deductionsVariance: sum('deductionsVariance'),
      netVariance: sum('netVariance'),
    },
  };
}
