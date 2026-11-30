import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, Check, Download, Loader2, RefreshCw, Scale } from 'lucide-react';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table';
import { useAuth } from '../contexts/AuthContext';
import { ApiError } from '../lib/api';
import {
  createPayrollReconciliation,
  downloadPayrollReconciliation,
  getPayrollReconciliation,
  listPayrollReconciliationItems,
  listPayrollReconciliations,
  listPayrollRuns,
  reviewPayrollReconciliationItem,
} from '../lib/payroll';
import { listPayrollImports } from '../lib/payrollImports';
import { formatDate, formatMoney } from '../lib/utils';
import type { PayrollImportBatch, PayrollReconciliation, PayrollReconciliationItem, PayrollRunSummaryDto } from '../types';

function samePeriod(run: PayrollRunSummaryDto, batch: PayrollImportBatch) {
  return run.periodStart === batch.payPeriodStart && run.periodEnd === batch.payPeriodEnd;
}

function statusStyle(status: PayrollReconciliationItem['status']) {
  if (status === 'MATCHED') return 'success';
  if (status === 'MISMATCH') return 'danger';
  if (status === 'NOT_COMPARABLE') return 'warning';
  return 'neutral';
}

function pretty(value: string) {
  return value.split('_').join(' ').toLowerCase().replace(/\b\w/g, (character: string) => character.toUpperCase());
}

function evidenceValue(key: string, value: unknown, currency: string): string {
  if (value === null || value === undefined) return '—';
  if (key === 'appliedTaxSlabs' && Array.isArray(value)) {
    return value.map((slab) => {
      if (!slab || typeof slab !== 'object') return String(slab);
      const detail = slab as Record<string, unknown>;
      const portion = typeof detail.taxablePortionCents === 'string' ? formatMoney(Number(detail.taxablePortionCents) / 100, currency) : '—';
      const rate = typeof detail.rateBasisPoints === 'string' ? `${Number(detail.rateBasisPoints) / 100}%` : '—';
      const tax = typeof detail.taxCents === 'string' ? formatMoney(Number(detail.taxCents) / 100, currency) : '—';
      return `${portion} at ${rate} = ${tax}`;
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

function Evidence({ value, currency }: { value: unknown; currency: string }) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return <p className="text-xs text-slate-500">No calculation evidence was captured for this item.</p>;
  const evidence = value as { inputs?: unknown; components?: unknown };
  const inputs = evidence.inputs && typeof evidence.inputs === 'object' && !Array.isArray(evidence.inputs)
    ? evidence.inputs as Record<string, unknown>
    : null;
  const components = Array.isArray(evidence.components) ? evidence.components : [];
  return (
    <div className="space-y-3">
      {inputs && <div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
        {Object.entries(inputs).map(([key, item]) => (
          <div key={key} className="flex justify-between gap-4 text-[11px]">
            <span className="text-slate-500">{pretty(key)}</span>
            <span className="text-right text-slate-700">{evidenceValue(key, item, currency)}</span>
          </div>
        ))}
      </div>}
      {components.map((component, index) => {
        if (!component || typeof component !== 'object') return null;
        const line = component as { label?: string; amount?: string; calculation?: { method?: string; explanation?: string; inputs?: Record<string, unknown> } };
        return (
          <div key={`${line.label ?? 'component'}-${index}`} className="border-t border-slate-200 pt-2">
            <div className="flex justify-between gap-4 text-xs font-medium text-slate-800">
              <span>{line.label ?? 'Payroll component'}</span>
              <span className="tabular-nums">{line.amount ? formatMoney(Number(line.amount), currency) : '—'}</span>
            </div>
            {line.calculation?.method && <p className="mt-1 text-[11px] text-slate-500">{pretty(line.calculation.method)}</p>}
            {line.calculation?.explanation && <p className="mt-1 text-xs leading-5 text-slate-600">{line.calculation.explanation}</p>}
            {line.calculation?.inputs && <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
              {Object.entries(line.calculation.inputs).map(([key, item]) => (
                <div key={key} className="flex justify-between gap-4 text-[11px]">
                  <dt className="text-slate-500">{pretty(key)}</dt>
                  <dd className="text-right text-slate-700">{evidenceValue(key, item, currency)}</dd>
                </div>
              ))}
            </dl>}
          </div>
        );
      })}
    </div>
  );
}

export const PayrollReconciliationPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const { organization } = useAuth();
  const currency = organization?.currency ?? 'USD';
  const [runs, setRuns] = useState<PayrollRunSummaryDto[]>([]);
  const [batches, setBatches] = useState<PayrollImportBatch[]>([]);
  const [history, setHistory] = useState<PayrollReconciliation[]>([]);
  const [runId, setRunId] = useState(searchParams.get('runId') ?? '');
  const [batchId, setBatchId] = useState('');
  const [selected, setSelected] = useState<PayrollReconciliation | null>(null);
  const [items, setItems] = useState<PayrollReconciliationItem[]>([]);
  const [itemPage, setItemPage] = useState(1);
  const [itemPages, setItemPages] = useState(1);
  const [filter, setFilter] = useState('ALL');
  const [expandedItem, setExpandedItem] = useState<string | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadOptions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [runResult, importResult, reconciliationResult] = await Promise.all([
        listPayrollRuns({ page: 1, pageSize: 100 }),
        listPayrollImports({ page: 1, pageSize: 100, status: 'COMPLETED' }),
        listPayrollReconciliations({ page: 1, pageSize: 100 }),
      ]);
      setRuns(runResult.runs.filter((run) => ['CALCULATED', 'APPROVED', 'PAID'].includes(run.status)));
      setBatches(importResult.batches.filter((batch) => batch.status === 'COMPLETED'));
      setHistory(reconciliationResult.reconciliations);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not load reconciliation options.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadItems = useCallback(async (id: string, page = 1, append = false, status?: string) => {
    const result = await listPayrollReconciliationItems(id, { page, pageSize: 100, status });
    setItems((current) => append ? [...current, ...result.items] : result.items);
    setItemPage(page);
    setItemPages(result.pagination.totalPages);
  }, []);

  const openReconciliation = useCallback(async (id: string) => {
    setError(null);
    try {
      const [{ reconciliation }, itemResult] = await Promise.all([
        getPayrollReconciliation(id),
        listPayrollReconciliationItems(id, { page: 1, pageSize: 100 }),
      ]);
      setSelected(reconciliation);
      setItems(itemResult.items);
      setItemPage(1);
      setItemPages(itemResult.pagination.totalPages);
      setExpandedItem(null);
      setReviewNote('');
      return true;
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not load reconciliation details.');
      return false;
    }
  }, []);

  useEffect(() => { void loadOptions(); }, [loadOptions]);

  const selectedRun = runs.find((run) => run.id === runId);
  const compatibleBatches = useMemo(() => batches.filter((batch) =>
    selectedRun && samePeriod(selectedRun, batch) && batch.currency === currency
  ), [batches, currency, selectedRun]);

  useEffect(() => {
    if (batchId && !compatibleBatches.some((batch) => batch.id === batchId)) setBatchId('');
  }, [batchId, compatibleBatches]);

  const create = async () => {
    if (!runId || !batchId) return;
    setStarting(true);
    setError(null);
    setNotice(null);
    try {
      const { reconciliation } = await createPayrollReconciliation({ payrollRunId: runId, importBatchId: batchId });
      const opened = await openReconciliation(reconciliation.id);
      if (opened) setNotice('Reconciliation saved. It is a comparison only; payroll and imported source values were not changed.');
      await loadOptions();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not create the reconciliation.');
    } finally {
      setStarting(false);
    }
  };

  const exportReport = async () => {
    if (!selected) return;
    try {
      const { blob, filename } = await downloadPayrollReconciliation(selected.id);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename ?? `payroll-reconciliation-${selected.id}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not export this report.');
    }
  };

  const review = async (item: PayrollReconciliationItem, status: 'RESOLVED' | 'ACCEPTED_EXCEPTION') => {
    if (!selected || !reviewNote.trim()) return;
    setReviewing(item.id);
    setError(null);
    try {
      await reviewPayrollReconciliationItem(selected.id, item.id, { status, note: reviewNote.trim() });
      const opened = await openReconciliation(selected.id);
      if (opened) setNotice(status === 'RESOLVED' ? 'Investigation marked resolved.' : 'Exception acceptance recorded.');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not record the review decision.');
    } finally {
      setReviewing(null);
    }
  };

  const visibleItems = filter === 'ALL' ? items : items.filter((item) => item.status === filter);

  if (loading) return <div className="flex items-center justify-center py-20 text-slate-500"><Loader2 className="mr-2 h-5 w-5 animate-spin" />Loading reconciliation data…</div>;

  return (
    <div className="space-y-6">
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-600">Payroll controls</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Payroll reconciliation</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">Compare a calculated PayPilot run with an already validated register. Reconciliation never changes either source.</p>
        </div>
        <Button variant="outline" icon={<RefreshCw className="h-4 w-4" />} onClick={() => void loadOptions()} disabled={loading}>Refresh</Button>
      </header>

      {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>}
      {notice && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</div>}

      <Card>
        <CardHeader><CardTitle>Start a comparison</CardTitle></CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] md:items-start">
          <label className="block text-sm font-medium text-slate-700">
            Calculated payroll run
            <select value={runId} onChange={(event) => setRunId(event.target.value)} className="mt-1.5 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20">
              <option value="">Choose a calculated run</option>
              {runs.map((run) => <option key={run.id} value={run.id}>{formatDate(run.periodStart)} – {formatDate(run.periodEnd)} · {run.status}</option>)}
            </select>
            {runs.length === 0 && <span className="mt-1 block text-xs text-slate-500">No calculated or finalized payroll runs are available.</span>}
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Completed import batch
            <select value={batchId} onChange={(event) => setBatchId(event.target.value)} disabled={!runId || compatibleBatches.length === 0} className="mt-1.5 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 disabled:bg-slate-100">
              <option value="">{runId ? 'Choose a compatible register' : 'Choose a run first'}</option>
              {compatibleBatches.map((batch) => <option key={batch.id} value={batch.id}>{batch.originalFilename} · {batch.validRowCount} valid rows · {batch.currency}</option>)}
            </select>
            {runId && compatibleBatches.length === 0 && <span className="mt-1 block text-xs text-amber-700">No completed import matches this period and {currency} currency.</span>}
          </label>
          <Button className="md:mt-[26px]" icon={starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Scale className="h-4 w-4" />} disabled={!runId || !batchId || starting} onClick={() => void create()}>{starting ? 'Reconciling…' : 'Start reconciliation'}</Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Previous reconciliations</CardTitle></CardHeader>
        <CardContent className="p-0">
          {history.length === 0 ? <div className="px-5 pb-5 text-sm text-slate-500">No reconciliation snapshots yet.</div> : (
            <div className="overflow-x-auto"><Table>
              <TableHeader><TableRow><TableHead>Period</TableHead><TableHead>Snapshot created</TableHead><TableHead className="text-right">Compared</TableHead><TableHead className="text-right">Mismatches</TableHead><TableHead>Status</TableHead><TableHead /></TableRow></TableHeader>
              <TableBody>{history.map((entry) => <TableRow key={entry.id}>
                <TableCell><div className="font-medium">{formatDate(entry.periodStart)} – {formatDate(entry.periodEnd)}</div><div className="mt-1 text-[10px] text-slate-500">Run {entry.payrollRunId.slice(0, 8)} · Batch {entry.importBatchId.slice(0, 8)}</div></TableCell>
                <TableCell>{new Date(entry.createdAt).toLocaleString()}</TableCell>
                <TableCell className="text-right tabular-nums">{entry.totalEmployeesCompared}</TableCell>
                <TableCell className="text-right tabular-nums">{entry.mismatchCount}</TableCell>
                <TableCell>{entry.isOutdated ? <Badge variant="warning" size="sm">Outdated</Badge> : <Badge variant="success" size="sm">Current</Badge>}</TableCell>
                <TableCell className="text-right"><Button size="sm" variant="outline" onClick={() => void openReconciliation(entry.id)}>Open report</Button></TableCell>
              </TableRow>)}</TableBody>
            </Table></div>
          )}
        </CardContent>
      </Card>

      {selected && <section className="space-y-4" aria-labelledby="reconciliation-results-title">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div><h2 id="reconciliation-results-title" className="text-lg font-semibold text-slate-900">Comparison results</h2><p className="mt-1 text-xs text-slate-500">Period {formatDate(selected.periodStart)} – {formatDate(selected.periodEnd)} · {selected.currency} · {selected.algorithmVersion}</p></div>
          <Button variant="outline" icon={<Download className="h-4 w-4" />} onClick={() => void exportReport()}>Export CSV</Button>
        </div>
        {selected.isOutdated && <div role="alert" className="flex gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-3 text-sm text-amber-900"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span>This snapshot is outdated because the payroll run was recalculated after it was created. Review the latest reconciliation before relying on this report.</span></div>}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            ['Compared', selected.totalEmployeesCompared], ['Exact matches', selected.exactMatchCount], ['Mismatches', selected.mismatchCount], ['Not comparable', selected.notComparableCount],
          ].map(([label, count]) => <Card key={String(label)} className="p-4"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">{count}</p></Card>)}
        </div>
        <Card className="p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[
              ['Gross variance', selected.grossVariance], ['Deduction variance', selected.deductionsVariance], ['Net variance', selected.netVariance],
            ].map(([label, value]) => <div key={String(label)}><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{formatMoney(Number(value), selected.currency)}</p></div>)}
          </div>
          <p className="mt-3 text-[11px] text-slate-500">Variance is imported value minus PayPilot value. Totals include only employees with all three comparable amounts in the same currency and period.</p>
        </Card>
        <Card>
          <CardHeader className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <CardTitle>Employee comparisons</CardTitle>
            <label className="flex items-center gap-2 text-xs text-slate-500">Show
              <select value={filter} onChange={(event) => setFilter(event.target.value)} className="min-h-10 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-800">
                <option value="ALL">All findings</option><option value="MISMATCH">Mismatches</option><option value="MISSING_IMPORT">Missing import</option><option value="MISSING_CALCULATION">Missing calculation</option><option value="NOT_COMPARABLE">Not comparable</option><option value="MATCHED">Exact matches</option>
              </select>
            </label>
          </CardHeader>
          <CardContent className="p-0">
            {items.length === 0 ? <EmptyState icon={<Scale className="h-5 w-5" />} title="No comparison rows" description="This reconciliation contains no employee records." /> : visibleItems.length === 0 ? <p className="p-5 text-sm text-slate-500">No records in this finding category.</p> : (
              <div className="overflow-x-auto"><Table>
                <TableHeader><TableRow><TableHead>Employee</TableHead><TableHead>Status / finding</TableHead><TableHead className="text-right">Gross · PayPilot / imported</TableHead><TableHead className="text-right">Deductions · PayPilot / imported</TableHead><TableHead className="text-right">Net · PayPilot / imported</TableHead><TableHead>Review</TableHead><TableHead /></TableRow></TableHeader>
                <TableBody>{visibleItems.map((item) => <React.Fragment key={item.id}>
                  <TableRow>
                    <TableCell><div className="font-medium text-slate-900">{item.employeeName ?? 'Unmatched employee reference'}</div><div className="text-[11px] text-slate-500">{item.employeeNumber ?? 'No employee number'}{item.rowNumber ? ` · Import row ${item.rowNumber}` : ''}</div></TableCell>
                    <TableCell><Badge variant={statusStyle(item.status) as 'success' | 'danger' | 'warning' | 'neutral'} size="sm">{pretty(item.status)}</Badge><div className="mt-1 max-w-48 text-[11px] text-slate-500">{item.findings.length ? item.findings.map(pretty).join(', ') : item.reasonCode ? pretty(item.reasonCode) : 'All compared values match'}</div></TableCell>
                    <TableCell className="text-right text-xs tabular-nums"><span>{item.calculatedGross === null ? '—' : formatMoney(Number(item.calculatedGross), selected.currency)}</span><span className="mx-1 text-slate-400">/</span><span>{item.importedGross === null ? '—' : formatMoney(Number(item.importedGross), selected.currency)}</span>{item.grossVariance !== null && <div className="mt-1 text-[11px] text-slate-500">Δ {formatMoney(Number(item.grossVariance), selected.currency)}</div>}</TableCell>
                    <TableCell className="text-right text-xs tabular-nums"><span>{item.calculatedDeductions === null ? '—' : formatMoney(Number(item.calculatedDeductions), selected.currency)}</span><span className="mx-1 text-slate-400">/</span><span>{item.importedDeductions === null ? '—' : formatMoney(Number(item.importedDeductions), selected.currency)}</span>{item.deductionsVariance !== null && <div className="mt-1 text-[11px] text-slate-500">Δ {formatMoney(Number(item.deductionsVariance), selected.currency)}</div>}</TableCell>
                    <TableCell className="text-right text-xs tabular-nums"><span>{item.calculatedNet === null ? '—' : formatMoney(Number(item.calculatedNet), selected.currency)}</span><span className="mx-1 text-slate-400">/</span><span>{item.importedNet === null ? '—' : formatMoney(Number(item.importedNet), selected.currency)}</span>{item.netVariance !== null && <div className="mt-1 text-[11px] text-slate-500">Δ {formatMoney(Number(item.netVariance), selected.currency)}</div>}</TableCell>
                    <TableCell className="text-xs">{item.reviewStatus === 'NOT_REQUIRED' ? <span className="text-slate-400">—</span> : <><Badge variant={item.reviewStatus === 'OPEN' ? 'warning' : 'success'} size="sm">{pretty(item.reviewStatus)}</Badge>{item.reviewedAt && <div className="mt-1 text-[11px] text-slate-500">{new Date(item.reviewedAt).toLocaleDateString()}{item.reviewedBy ? ` · ${item.reviewedBy.email}` : ''}</div>}</>}</TableCell>
                    <TableCell className="text-right"><Button variant="ghost" size="sm" onClick={() => { setExpandedItem(expandedItem === item.id ? null : item.id); setReviewNote(item.reviewNote ?? ''); }}>Details</Button></TableCell>
                  </TableRow>
                  {expandedItem === item.id && <TableRow><TableCell colSpan={7} className="bg-slate-50/80">
                    <div className="space-y-4 py-2">
                      <div><h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">PayPilot calculation evidence</h3><Evidence value={item.calculationEvidence} currency={selected.currency} /></div>
                      {item.reviewStatus !== 'NOT_REQUIRED' && <div className="max-w-2xl border-t border-slate-200 pt-3">
                        <label className="block text-xs font-medium text-slate-700">Investigation / resolution explanation
                          <textarea value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} maxLength={1000} rows={2} disabled={selected.isOutdated} className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 disabled:bg-slate-100" placeholder="Record the evidence reviewed and why this item is resolved or accepted as an exception." />
                        </label>
                        {item.reviewNote && item.reviewStatus !== 'OPEN' && <p className="mt-2 text-xs text-slate-600">Previous note: {item.reviewNote}</p>}
                        <div className="mt-2 flex flex-wrap gap-2">
                          <Button size="sm" icon={reviewing === item.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} disabled={!reviewNote.trim() || Boolean(reviewing) || selected.isOutdated} onClick={() => void review(item, 'RESOLVED')}>Mark resolved</Button>
                          <Button size="sm" variant="outline" disabled={!reviewNote.trim() || Boolean(reviewing) || selected.isOutdated} onClick={() => void review(item, 'ACCEPTED_EXCEPTION')}>Accept as exception</Button>
                        </div>
                      </div>}
                    </div>
                  </TableCell></TableRow>}
                </React.Fragment>)}</TableBody>
              </Table></div>
            )}
            {selected && itemPage < itemPages && <div className="border-t border-slate-200 p-3 text-center"><Button variant="outline" size="sm" onClick={() => void loadItems(selected.id, itemPage + 1, true)}>Load more</Button></div>}
          </CardContent>
        </Card>
        <p className="text-[11px] text-slate-500">Snapshot {selected.id} · Calculated {new Date(selected.calculatedAt).toLocaleString()} · Run version {selected.calculationVersion}. Reconciliation does not approve, pay, or modify payroll.</p>
      </section>}
    </div>
  );
};
