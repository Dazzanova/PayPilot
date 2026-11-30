import React from 'react';
import type { PayslipDto } from '../../types';
import { formatMoney } from '../../lib/utils';

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function displayInput(key: string, value: unknown, currency: string): string {
  if (value === null || value === undefined) return '—';
  if (key === 'appliedTaxSlabs' && Array.isArray(value)) {
    return value.map((slab) => {
      const detail = record(slab);
      if (!detail) return String(slab);
      const amount = typeof detail.taxablePortionCents === 'string'
        ? formatMoney(Number(detail.taxablePortionCents) / 100, currency)
        : '—';
      const rate = typeof detail.rateBasisPoints === 'string'
        ? `${Number(detail.rateBasisPoints) / 100}%`
        : '—';
      const tax = typeof detail.taxCents === 'string'
        ? formatMoney(Number(detail.taxCents) / 100, currency)
        : '—';
      return `${amount} at ${rate} = ${tax}`;
    }).join('; ');
  }
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'string' && key.toLowerCase().endsWith('cents') && /^-?\d+$/.test(value)) {
    return formatMoney(Number(value) / 100, currency);
  }
  if (typeof value === 'string' && key.toLowerCase().includes('basispoints') && /^-?\d+$/.test(value)) {
    return `${Number(value) / 100}%`;
  }
  return String(value);
}

function humanize(value: string): string {
  return value.split('_').join(' ').toLowerCase().replace(/\b\w/g, (character: string) => character.toUpperCase());
}

export const CalculationBreakdown: React.FC<{ payslip: PayslipDto }> = ({ payslip }) => {
  const evidence = payslip.calculationEvidence;
  const employeeInputs = record(evidence?.employeeInputs);
  const configuration = record(evidence?.configuration);
  const statutory = record(configuration?.statutory);
  const ptEffectiveByState = record(statutory?.professionalTaxEffectiveFromByState);
  const employeeState = typeof employeeInputs?.state === 'string' ? employeeInputs.state : null;
  const ptEffectiveFrom = employeeState && typeof ptEffectiveByState?.[employeeState] === 'string'
    ? ptEffectiveByState[employeeState]
    : null;

  const renderLines = (kind: 'EARNING' | 'DEDUCTION', title: string) => {
    const lines = payslip.lines.filter((line) => line.kind === kind);
    if (lines.length === 0) return null;
    return (
      <section aria-label={title}>
        <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{title}</h3>
        <div className="divide-y divide-slate-100">
          {lines.map((line) => {
            const detail = record(line.calculationEvidence);
            const inputs = record(detail?.inputs);
            const isCustom = line.ruleId !== null;
            return (
              <div key={line.id} className="py-3 first:pt-0 last:pb-0">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-800">{line.label}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {isCustom ? 'Organization-defined deduction' : kind === 'EARNING' ? 'Base payroll earning' : 'Statutory deduction'}
                      {typeof detail?.method === 'string' ? ` · ${humanize(detail.method)}` : ''}
                    </p>
                  </div>
                  <p className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">
                    {formatMoney(Number(line.amount), payslip.currency)}
                  </p>
                </div>
                {typeof detail?.explanation === 'string' && (
                  <p className="mt-1 max-w-3xl text-xs leading-5 text-slate-600">{detail.explanation}</p>
                )}
                {inputs && Object.keys(inputs).length > 0 && (
                  <dl className="mt-2 grid grid-cols-1 gap-x-5 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
                    {Object.entries(inputs).map(([key, value]) => (
                      <div key={key} className="flex justify-between gap-3 text-[11px]">
                        <dt className="text-slate-500">{humanize(key)}</dt>
                        <dd className="text-right font-medium tabular-nums text-slate-700">
                          {displayInput(key, value, payslip.currency)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            );
          })}
        </div>
      </section>
    );
  };

  return (
    <div className="space-y-5 border-t border-slate-200 bg-slate-50/70 px-4 py-4 sm:px-6">
      <div className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
        {[
          ['Base salary used', payslip.baseSalary],
          ['Working days', payslip.workingDays],
          ['Paid days', payslip.paidDays],
          ['Unpaid days', payslip.unpaidDays],
          ['Absent days', payslip.absentDays],
          ['Pay date', payslip.payDate],
        ].map(([label, value]) => (
          <div key={label}>
            <p className="text-[11px] text-slate-500">{label}</p>
            <p className="mt-0.5 text-sm font-medium tabular-nums text-slate-800">
              {label === 'Base salary used' ? formatMoney(Number(value), payslip.currency) : value}
            </p>
          </div>
        ))}
      </div>

      {employeeInputs && (
        <div className="rounded-md border-l-2 border-brand-500 bg-white/70 px-3 py-2 text-xs text-slate-600">
          <span className="font-medium text-slate-800">Salary basis:</span> Base salary × paid days ÷ full-period working days, rounded half-up to the currency minor unit.
          {' '}Eligible working days: {String(employeeInputs.eligibleWorkingDays ?? '—')} · Full-period working days: {String(employeeInputs.fullPeriodWorkingDays ?? '—')}.
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {renderLines('EARNING', 'Earnings')}
        {renderLines('DEDUCTION', 'Deductions')}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3">
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs">
          <span><span className="text-slate-500">Gross </span><strong className="tabular-nums text-slate-800">{formatMoney(Number(payslip.grossPay), payslip.currency)}</strong></span>
          <span><span className="text-slate-500">Deductions </span><strong className="tabular-nums text-slate-800">{formatMoney(Number(payslip.totalDeductions), payslip.currency)}</strong></span>
          <span><span className="text-slate-500">Net pay </span><strong className="tabular-nums text-slate-900">{formatMoney(Number(payslip.netPay), payslip.currency)}</strong></span>
        </div>
        {evidence ? (
          <p className="text-[11px] text-slate-500">
            {evidence.engineVersion ?? 'Calculation version unavailable'}
            {evidence.calculatedAt ? ` · Calculated ${new Date(evidence.calculatedAt).toLocaleString()}` : ''}
            {typeof statutory?.settingEffectiveFrom === 'string' ? ` · Statutory settings from ${statutory.settingEffectiveFrom}` : ''}
            {typeof statutory?.taxSlabSetEffectiveFrom === 'string' ? ` · Tax slabs from ${statutory.taxSlabSetEffectiveFrom}` : ''}
            {ptEffectiveFrom ? ` · ${employeeState} professional tax from ${ptEffectiveFrom}` : ''}
          </p>
        ) : (
          <p className="text-[11px] text-amber-700">Historical calculation evidence is unavailable for this payslip.</p>
        )}
      </div>
    </div>
  );
};
