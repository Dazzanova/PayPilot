import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarDays,
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  RefreshCw,
  UserRound,
  Users,
  Wallet,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { useAuth } from '../contexts/AuthContext';
import { ApiError } from '../lib/api';
import { getDashboard } from '../lib/dashboard';
import { formatDate, formatMoney } from '../lib/utils';
import type { DashboardDto, LeaveStatus } from '../types';

const leaveVariant = (status: LeaveStatus) => {
  if (status === 'APPROVED') return 'success' as const;
  if (status === 'PENDING') return 'warning' as const;
  if (status === 'REJECTED') return 'danger' as const;
  return 'neutral' as const;
};

const labelFor = (value: string) =>
  value.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (character) => character.toUpperCase());

const SCOPE_COPY: Record<DashboardDto['scope'], string> = {
  ORGANIZATION: 'Organization overview',
  TEAM: 'Your team overview',
  SELF: 'Your personal overview',
};

export const HomeDashboardPage: React.FC = () => {
  const { organization } = useAuth();
  const [dashboard, setDashboard] = useState<DashboardDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await getDashboard();
      setDashboard(result.dashboard);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not load the dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !dashboard) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-500" role="status">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" />
        <span className="text-sm">Loading your dashboard…</span>
      </div>
    );
  }

  if (!dashboard) {
    return (
      <div className="max-w-2xl space-y-4">
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
          {error ?? 'Could not load the dashboard.'}
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
          Try again
        </Button>
      </div>
    );
  }

  const currency = organization?.currency ?? 'USD';
  const { attendance, leave, me, upcomingHolidays } = dashboard;
  const attendanceTotal = attendance.present + attendance.remote + attendance.halfDay + attendance.onLeave + attendance.absent;
  const attendanceFill = Math.min(100, attendance.attendanceRate);

  const metrics = dashboard.scope === 'ORGANIZATION'
    ? [
        { label: 'People', value: dashboard.headcount?.total ?? 0, detail: `${dashboard.headcount?.active ?? 0} active`, icon: Users },
        { label: 'Recorded today', value: attendance.recorded, detail: `of ${attendance.totalEmployees} people`, icon: Clock },
        { label: 'Attendance rate', value: `${attendance.attendanceRate}%`, detail: `${attendance.present + attendance.remote} present or remote`, icon: CheckCircle2 },
        { label: 'Awaiting review', value: leave.awaitingMe, detail: 'leave requests assigned to you', icon: CalendarDays },
      ]
    : dashboard.scope === 'TEAM'
      ? [
          { label: 'Team members', value: attendance.totalEmployees, detail: 'active direct reports', icon: Users },
          { label: 'Recorded today', value: attendance.recorded, detail: `of ${attendance.totalEmployees} people`, icon: Clock },
          { label: 'Attendance rate', value: `${attendance.attendanceRate}%`, detail: `${attendance.present + attendance.remote} present or remote`, icon: CheckCircle2 },
          { label: 'Awaiting review', value: leave.awaitingMe, detail: 'leave requests assigned to you', icon: CalendarDays },
        ]
      : [
          { label: 'Attendance today', value: me?.attendanceToday ? labelFor(me.attendanceToday.status) : 'Not marked', detail: me?.employeeNumber ?? 'No employee profile linked', icon: Clock },
          { label: 'Leave requests', value: me?.pendingLeave ?? 0, detail: 'waiting for a decision', icon: CalendarDays },
          { label: 'Latest net pay', value: me?.latestPayslip ? formatMoney(Number(me.latestPayslip.netPay), currency) : '—', detail: me?.latestPayslip ? formatDate(me.latestPayslip.payDate) : 'No payslip yet', icon: Wallet },
        ];

  return (
    <div className="space-y-7 sm:space-y-8">
      <section className="flex flex-col gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="mb-2 text-xs font-medium text-slate-500">{organization?.name ?? 'PayPilot'} <span className="px-1 text-slate-400">/</span> {SCOPE_COPY[dashboard.scope]}</p>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Dashboard</h1>
          <p className="mt-1.5 text-sm text-slate-500">A clear view of today’s work · {formatDate(dashboard.today)}</p>
        </div>
        <Button variant="outline" size="sm" icon={<RefreshCw className="h-4 w-4" />} onClick={() => void load()} disabled={loading}>
          Refresh
        </Button>
      </section>

      {error && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
          <span>{error}</span>
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>Retry</Button>
        </div>
      )}

      <section aria-label="Key workforce metrics" className="grid grid-cols-1 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-surface sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-4">
        {metrics.map(({ label, value, detail, icon: Icon }) => (
          <div key={label} className="flex min-h-[104px] items-start gap-3 px-4 py-4 sm:px-5">
            <span className="mt-0.5 text-slate-500"><Icon className="h-[17px] w-[17px]" aria-hidden="true" /></span>
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500">{label}</p>
              <p className="mt-1 text-2xl font-semibold leading-none tracking-tight tabular-nums text-slate-900">{value}</p>
              <p className="mt-2 truncate text-xs text-slate-500">{detail}</p>
            </div>
          </div>
        ))}
      </section>

      <section className="grid grid-cols-1 gap-5 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader>
            <div>
              <CardTitle>Attendance today</CardTitle>
              <p className="mt-1 text-xs text-slate-500">{attendance.recorded} records across {attendance.totalEmployees} people in your view</p>
            </div>
            <Link to="/attendance" className="text-sm font-medium text-brand-300 hover:text-brand-200">Open attendance</Link>
          </CardHeader>
          <CardContent>
            {attendance.recorded === 0 ? (
              <div className="flex min-h-44 flex-col items-center justify-center px-4 text-center">
                <CalendarDays className="mb-3 h-5 w-5 text-slate-400" aria-hidden="true" />
                <p className="text-sm font-medium text-slate-800">No records for today yet</p>
                <p className="mt-1 max-w-sm text-sm leading-6 text-slate-500">Today’s attendance will appear here when it has been recorded. Historical records remain available in Attendance.</p>
                <Link to="/attendance" className="mt-3 text-sm font-medium text-brand-300 hover:underline">View attendance records</Link>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-3xl font-semibold tracking-tight tabular-nums text-slate-900">{attendance.attendanceRate}%</p>
                    <p className="mt-1 text-xs text-slate-500">attendance rate from today’s records</p>
                  </div>
                  <div className="hidden text-right sm:block">
                    <p className="text-sm font-medium text-slate-700">{attendance.present + attendance.remote} present or remote</p>
                    <p className="mt-1 text-xs text-slate-500">{attendance.recorded} of {attendance.totalEmployees} recorded</p>
                  </div>
                </div>
                <div className="mt-5 h-2 overflow-hidden rounded-full bg-surface-muted" role="img" aria-label={`${attendance.attendanceRate}% attendance rate`}>
                  <div className="h-full rounded-full bg-brand-500 transition-[width] duration-300" style={{ width: `${attendanceFill}%` }} />
                </div>
                <div className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-5">
                  {[
                    { label: 'Present', value: attendance.present, color: 'bg-emerald-400' },
                    { label: 'Remote', value: attendance.remote, color: 'bg-sky-400' },
                    { label: 'Half day', value: attendance.halfDay, color: 'bg-amber-400' },
                    { label: 'On leave', value: attendance.onLeave, color: 'bg-violet-400' },
                    { label: 'Absent', value: attendance.absent, color: 'bg-rose-400' },
                  ].map((item) => (
                    <div key={item.label} className="flex items-center gap-2">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${item.color}`} aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold tabular-nums text-slate-800">{item.value}</p>
                        <p className="text-xs text-slate-500">{item.label}</p>
                      </div>
                    </div>
                  ))}
                </div>
                {attendanceTotal === 0 && <p className="mt-4 text-xs text-slate-500">No status breakdown is available for this date.</p>}
              </>
            )}
          </CardContent>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader>
            <div>
              <CardTitle>Needs your attention</CardTitle>
              <p className="mt-1 text-xs text-slate-500">Approval work assigned to your account</p>
            </div>
            <CalendarDays className="h-4 w-4 text-slate-500" aria-hidden="true" />
          </CardHeader>
          <CardContent>
            {leave.awaitingMe > 0 ? (
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-3xl font-semibold tracking-tight tabular-nums text-slate-900">{leave.awaitingMe}</p>
                  <p className="mt-1 text-sm text-slate-500">leave {leave.awaitingMe === 1 ? 'request' : 'requests'} waiting for review</p>
                </div>
                <Link to="/leave" className="inline-flex min-h-10 items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-medium text-white transition-colors hover:bg-brand-700">Review requests</Link>
              </div>
            ) : (
              <div className="flex min-h-32 items-center gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-700"><CheckCircle2 className="h-4 w-4" aria-hidden="true" /></span>
                <div>
                  <p className="text-sm font-medium text-slate-800">You’re all caught up</p>
                  <p className="mt-1 text-sm text-slate-500">No leave requests are assigned to you right now.</p>
                </div>
              </div>
            )}
            <div className="mt-5 border-t border-slate-200 pt-4">
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-500">Pending in your view</span>
                <span className="font-semibold tabular-nums text-slate-800">{leave.pending}</span>
              </div>
              <Link to="/leave" className="mt-3 inline-block text-sm font-medium text-brand-300 hover:text-brand-200">Go to leave management</Link>
            </div>
          </CardContent>
        </Card>
      </section>

      <section className="grid grid-cols-1 gap-5 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader>
            <div>
              <CardTitle>Recent leave activity</CardTitle>
              <p className="mt-1 text-xs text-slate-500">Latest requests visible in your workspace</p>
            </div>
            <Link to="/leave" className="text-sm font-medium text-brand-300 hover:text-brand-200">View all</Link>
          </CardHeader>
          <CardContent className="p-0">
            {leave.recent.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <p className="text-sm font-medium text-slate-700">No leave activity yet</p>
                <p className="mt-1 text-sm text-slate-500">Requests will appear here as people submit them.</p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-200">
                {leave.recent.map((request) => (
                  <li key={request.id} className="flex items-center justify-between gap-4 px-5 py-4">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface-raised text-xs font-semibold text-slate-300" aria-hidden="true">
                        {request.employeeName.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-800">{request.employeeName} <span className="font-normal text-slate-500">· {labelFor(request.leaveType)}</span></p>
                        <p className="mt-1 text-xs text-slate-500">{formatDate(request.startDate)} – {formatDate(request.endDate)} <span className="px-1 text-slate-400">·</span> {Number(request.totalDays)} {Number(request.totalDays) === 1 ? 'day' : 'days'}</p>
                      </div>
                    </div>
                    <Badge variant={leaveVariant(request.status)} size="sm" dot>{labelFor(request.status)}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <div className="space-y-5 xl:col-span-2">
          {dashboard.payroll && (
            <Card>
              <CardHeader>
                <div>
                  <CardTitle>Latest payroll</CardTitle>
                  <p className="mt-1 text-xs text-slate-500">Most recent run in this organization</p>
                </div>
                <Wallet className="h-4 w-4 text-slate-500" aria-hidden="true" />
              </CardHeader>
              <CardContent>
                {dashboard.payroll.latestRun ? (
                  <>
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="text-2xl font-semibold tracking-tight tabular-nums text-slate-900">{formatMoney(Number(dashboard.payroll.latestRun.totalNet), currency)}</p>
                      <Badge variant={dashboard.payroll.latestRun.status === 'PAID' ? 'success' : dashboard.payroll.latestRun.status === 'VOID' ? 'danger' : 'neutral'} size="sm" dot>{labelFor(dashboard.payroll.latestRun.status)}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">Net pay · {formatDate(dashboard.payroll.latestRun.periodStart)} – {formatDate(dashboard.payroll.latestRun.periodEnd)}</p>
                    <div className="mt-4 flex items-center justify-between border-t border-slate-200 pt-3 text-sm">
                      <span className="text-slate-500">Payslips</span>
                      <span className="font-medium tabular-nums text-slate-800">{dashboard.payroll.latestRun.payslipCount}</span>
                    </div>
                    <Link to="/payroll" className="mt-3 inline-block text-sm font-medium text-brand-300 hover:text-brand-200">Open payroll</Link>
                  </>
                ) : (
                  <div className="py-2">
                    <FileText className="mb-3 h-5 w-5 text-slate-400" aria-hidden="true" />
                    <p className="text-sm font-medium text-slate-800">No payroll run yet</p>
                    <p className="mt-1 text-sm text-slate-500">A run will appear here once payroll is prepared.</p>
                    {dashboard.scope === 'ORGANIZATION' && <Link to="/payroll" className="mt-3 inline-block text-sm font-medium text-brand-300 hover:text-brand-200">Open payroll</Link>}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {me && (
            <Card>
              <CardHeader>
                <div>
                  <CardTitle>Your account</CardTitle>
                  <p className="mt-1 text-xs text-slate-500">Personal workspace activity</p>
                </div>
                <UserRound className="h-4 w-4 text-slate-500" aria-hidden="true" />
              </CardHeader>
              <CardContent>
                <p className="text-sm font-semibold text-slate-900">{me.employeeName}</p>
                <p className="mt-1 text-xs text-slate-500">{me.employeeNumber}</p>
                <div className="mt-4 space-y-3 border-t border-slate-200 pt-4 text-sm">
                  <div className="flex items-center justify-between gap-3"><span className="text-slate-500">Attendance</span><span className="font-medium text-slate-800">{me.attendanceToday ? labelFor(me.attendanceToday.status) : 'Not marked'}</span></div>
                  <div className="flex items-center justify-between gap-3"><span className="text-slate-500">Pending leave</span><span className="font-medium tabular-nums text-slate-800">{me.pendingLeave}</span></div>
                </div>
                <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 border-t border-slate-200 pt-3 text-sm">
                  <Link to="/attendance" className="font-medium text-brand-300 hover:text-brand-200">Attendance</Link>
                  <Link to="/leave" className="font-medium text-brand-300 hover:text-brand-200">Leave</Link>
                  <Link to="/payroll/my-payslips" className="font-medium text-brand-300 hover:text-brand-200">Payslips</Link>
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <div>
                <CardTitle>Upcoming holidays</CardTitle>
                <p className="mt-1 text-xs text-slate-500">Next dates on your organization calendar</p>
              </div>
              <CalendarDays className="h-4 w-4 text-slate-500" aria-hidden="true" />
            </CardHeader>
            <CardContent>
              {upcomingHolidays.length === 0 ? (
                <p className="text-sm text-slate-500">No upcoming holidays are scheduled.</p>
              ) : (
                <ul className="space-y-4">
                  {upcomingHolidays.map((holiday) => (
                    <li key={holiday.id} className="flex items-center justify-between gap-4">
                      <span className="min-w-0 truncate text-sm font-medium text-slate-800">{holiday.name}</span>
                      <time dateTime={holiday.date} className="shrink-0 text-xs tabular-nums text-slate-500">{formatDate(holiday.date)}</time>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </section>

      {dashboard.scope === 'SELF' && !me && (
        <Card>
          <CardContent className="flex items-start gap-3">
            <UserRound className="mt-0.5 h-5 w-5 shrink-0 text-slate-500" aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-slate-800">No employee profile is linked to your account</p>
              <p className="mt-1 text-sm leading-6 text-slate-500">Ask your HR team to connect your account to an employee profile to access personal attendance, leave, and payslips.</p>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
};
