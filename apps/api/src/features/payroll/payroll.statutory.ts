import { roundHalfUp } from './payroll.money';
import type { CalculationEvidence } from './payroll.evidence';

export const STATUTORY_LINE_LABELS = {
  pf: 'Provident Fund (employee)',
  esi: 'ESI (employee)',
  pt: 'Professional tax',
  tds: 'Income tax (TDS)',
} as const;

export class StatutoryConfigMissingError extends Error {
  readonly code = 'STATUTORY_CONFIG_MISSING';

  constructor(message = 'No effective statutory configuration exists for the pay date') {
    super(message);
    this.name = 'StatutoryConfigMissingError';
  }
}

export interface StatutoryTaxSlab {
  lowerCents: number;
  upperCents: number | null;
  rateBps: number;
}

export interface StatutoryPtSlab {
  lowerCents: number;
  upperCents: number | null;
  amountCents: number;
  februaryAmountCents: number | null;
}

export interface StatutoryConfig {
  standardDeductionCents: number;
  rebateThresholdCents: number;
  rebateMaxCents: number;
  cessRateBps: number;
  pfEmployeeRateBps: number;
  pfWageCeilingCents: number;
  esiEmployeeRateBps: number;
  esiGrossCeilingCents: number;
  taxSlabs: StatutoryTaxSlab[];
  /** Professional-tax slabs keyed by two-letter state code. */
  ptSlabsByState: Record<string, StatutoryPtSlab[]>;
}

export interface StatutoryEmployee {
  baseSalaryCents: number;
  grossCents: number;
  state: string | null;
  pfApplicable: boolean;
  esiApplicable: boolean;
}

export interface StatutoryLine {
  label: string;
  amountCents: number;
  sortOrder: number;
  calculationEvidence: CalculationEvidence;
}

export interface StatutoryResult {
  pfCents: number;
  esiCents: number;
  ptCents: number;
  tdsCents: number;
  totalCents: number;
  lines: StatutoryLine[];
}

function calculatePf(employee: StatutoryEmployee, config: StatutoryConfig): number {
  if (!employee.pfApplicable || employee.grossCents <= 0) return 0;
  const wageCents = Math.min(employee.baseSalaryCents, config.pfWageCeilingCents);
  return roundHalfUp((wageCents * config.pfEmployeeRateBps) / 10_000);
}

function calculateEsi(employee: StatutoryEmployee, config: StatutoryConfig): number {
  if (!employee.esiApplicable || employee.grossCents <= 0) return 0;
  if (employee.grossCents > config.esiGrossCeilingCents) return 0;
  return roundHalfUp((employee.grossCents * config.esiEmployeeRateBps) / 10_000);
}

function isFebruary(payDate: string): boolean {
  return payDate.slice(5, 7) === '02';
}

function calculatePt(
  employee: StatutoryEmployee,
  config: StatutoryConfig,
  payDate: string
): {
  monthlyCents: number;
  chargedCents: number;
  slab: StatutoryPtSlab | null;
  februaryApplied: boolean;
} {
  const slabs = employee.state
    ? config.ptSlabsByState[employee.state]
    : undefined;
  if (!slabs || employee.grossCents <= 0) {
    return { monthlyCents: 0, chargedCents: 0, slab: null, februaryApplied: false };
  }

  const slab = slabs.find(
    (candidate) =>
      employee.grossCents >= candidate.lowerCents &&
      (candidate.upperCents === null || employee.grossCents < candidate.upperCents)
  );
  if (!slab) {
    return { monthlyCents: 0, chargedCents: 0, slab: null, februaryApplied: false };
  }

  const chargedCents =
    isFebruary(payDate) && slab.februaryAmountCents !== null
      ? slab.februaryAmountCents
      : slab.amountCents;

  return {
    monthlyCents: slab.amountCents,
    chargedCents,
    slab,
    februaryApplied: isFebruary(payDate) && slab.februaryAmountCents !== null,
  };
}

function calculateTds(
  employee: StatutoryEmployee,
  config: StatutoryConfig,
  monthlyPtCents: number
): { amountCents: number; calculationEvidence: CalculationEvidence } {
  const annualGrossCents = employee.baseSalaryCents * 12;
  const annualPtCents = monthlyPtCents * 12;
  const taxableCents = Math.max(
    0,
    annualGrossCents - config.standardDeductionCents - annualPtCents
  );

  let taxBeforeRebateCents = 0;
  const appliedTaxSlabs: Array<Record<string, string | null>> = [];
  for (const slab of [...config.taxSlabs].sort((a, b) => a.lowerCents - b.lowerCents)) {
    const upperCents = slab.upperCents ?? taxableCents;
    const portionCents = Math.max(
      0,
      Math.min(taxableCents, upperCents) - slab.lowerCents
    );
    if (portionCents > 0) {
      const slabTaxCents = roundHalfUp((portionCents * slab.rateBps) / 10_000);
      taxBeforeRebateCents += slabTaxCents;
      appliedTaxSlabs.push({
        lowerCents: String(slab.lowerCents),
        upperCents: slab.upperCents === null ? null : String(slab.upperCents),
        taxablePortionCents: String(portionCents),
        rateBasisPoints: String(slab.rateBps),
        taxCents: String(slabTaxCents),
      });
    }
  }

  const rebateApplied = taxableCents <= config.rebateThresholdCents;
  const rebateCents = rebateApplied
    ? Math.min(taxBeforeRebateCents, config.rebateMaxCents)
    : 0;
  const taxAfterRebateCents = Math.max(0, taxBeforeRebateCents - rebateCents);
  const cessCents = roundHalfUp((taxAfterRebateCents * config.cessRateBps) / 10_000);
  const annualTaxCents = taxAfterRebateCents + cessCents;
  const amountCents = employee.grossCents > 0 ? roundHalfUp(annualTaxCents / 12) : 0;

  return {
    amountCents,
    calculationEvidence: {
      method: 'ANNUALIZED_PROGRESSIVE_TAX',
      explanation: 'Income tax is projected from base salary over 12 months, reduced by configured standard deduction and annualized professional tax, calculated using the effective progressive slabs, rebate, and cess, then divided by 12 and rounded half-up to cents.',
      inputs: {
        baseSalaryCents: String(employee.baseSalaryCents),
        annualGrossCents: String(annualGrossCents),
        annualProfessionalTaxCents: String(annualPtCents),
        standardDeductionCents: String(config.standardDeductionCents),
        taxableIncomeCents: String(taxableCents),
        taxBeforeRebateCents: String(taxBeforeRebateCents),
        appliedTaxSlabs,
        rebateThresholdCents: String(config.rebateThresholdCents),
        rebateMaximumCents: String(config.rebateMaxCents),
        rebateApplied,
        rebateCents: String(rebateCents),
        taxAfterRebateCents: String(taxAfterRebateCents),
        cessRateBasisPoints: String(config.cessRateBps),
        cessCents: String(cessCents),
        annualTaxCents: String(annualTaxCents),
        monthlyTdsCents: String(amountCents),
        rounding: 'HALF_UP',
      },
    },
  };
}

export function calculateStatutoryDeductions(input: {
  employee: StatutoryEmployee;
  config: StatutoryConfig | null;
  payDate: string;
}): StatutoryResult {
  const { employee, config, payDate } = input;
  if (!config || config.taxSlabs.length === 0) {
    throw new StatutoryConfigMissingError();
  }

  if (employee.grossCents <= 0) {
    return {
      pfCents: 0,
      esiCents: 0,
      ptCents: 0,
      tdsCents: 0,
      totalCents: 0,
      lines: [],
    };
  }

  const pfCents = calculatePf(employee, config);
  const esiCents = calculateEsi(employee, config);
  const pt = calculatePt(employee, config, payDate);
  const ptCents = pt.chargedCents;
  const tds = calculateTds(employee, config, pt.monthlyCents);
  const tdsCents = tds.amountCents;

  const lines: StatutoryLine[] = [];
  if (pfCents > 0) {
    const wageCents = Math.min(employee.baseSalaryCents, config.pfWageCeilingCents);
    lines.push({
      label: STATUTORY_LINE_LABELS.pf,
      amountCents: pfCents,
      sortOrder: 1,
      calculationEvidence: {
        method: 'EMPLOYEE_RATE_WITH_WAGE_CEILING',
        explanation: 'Employee PF is calculated as the configured employee rate on base salary, capped at the configured PF wage ceiling, and rounded half-up to cents.',
        inputs: {
          baseSalaryCents: String(employee.baseSalaryCents),
          wageBasisCents: String(wageCents),
          rateBasisPoints: String(config.pfEmployeeRateBps),
          wageCeilingCents: String(config.pfWageCeilingCents),
          ceilingApplied: employee.baseSalaryCents > config.pfWageCeilingCents,
          amountCents: String(pfCents),
          rounding: 'HALF_UP',
        },
      },
    });
  }
  if (esiCents > 0) {
    lines.push({
      label: STATUTORY_LINE_LABELS.esi,
      amountCents: esiCents,
      sortOrder: 2,
      calculationEvidence: {
        method: 'EMPLOYEE_RATE_BELOW_GROSS_CEILING',
        explanation: 'Employee ESI is calculated as the configured employee rate on gross pay when the employee is applicable and gross pay does not exceed the configured ceiling; rounded half-up to cents.',
        inputs: {
          grossBasisCents: String(employee.grossCents),
          rateBasisPoints: String(config.esiEmployeeRateBps),
          grossCeilingCents: String(config.esiGrossCeilingCents),
          ceilingPassed: employee.grossCents <= config.esiGrossCeilingCents,
          amountCents: String(esiCents),
          rounding: 'HALF_UP',
        },
      },
    });
  }
  if (ptCents > 0 && pt.slab) {
    lines.push({
      label: STATUTORY_LINE_LABELS.pt,
      amountCents: ptCents,
      sortOrder: 3,
      calculationEvidence: {
        method: pt.februaryApplied ? 'STATE_SLAB_FEBRUARY_AMOUNT' : 'STATE_GROSS_SLAB_FIXED_AMOUNT',
        explanation: 'Professional tax is a fixed amount selected from the employee state slab using prorated gross pay; the February-specific amount is used when configured.',
        inputs: {
          state: employee.state,
          grossBasisCents: String(employee.grossCents),
          slabLowerCents: String(pt.slab.lowerCents),
          slabUpperCents: pt.slab.upperCents === null ? null : String(pt.slab.upperCents),
          regularAmountCents: String(pt.slab.amountCents),
          februaryAmountCents: pt.slab.februaryAmountCents === null ? null : String(pt.slab.februaryAmountCents),
          februaryApplied: pt.februaryApplied,
          amountCents: String(ptCents),
        },
      },
    });
  }
  if (tdsCents > 0) {
    lines.push({
      label: STATUTORY_LINE_LABELS.tds,
      amountCents: tdsCents,
      sortOrder: 4,
      calculationEvidence: tds.calculationEvidence,
    });
  }

  return {
    pfCents,
    esiCents,
    ptCents,
    tdsCents,
    totalCents: pfCents + esiCents + ptCents + tdsCents,
    lines,
  };
}
