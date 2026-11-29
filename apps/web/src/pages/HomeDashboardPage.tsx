import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Calendar,
  CalendarDays,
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
import { StatCard } from '../components/ui/StatCard';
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

const attendanceLabel = (status: string) =>
  status.replace(/_/g, ' ').toLowerCase();

const SCOPE_COPY: Record<DashboardDto['scope'], string> = {
  ORGANIZATION: 'Organization-wide people, attendance, leave, and payroll.',
  TEAM: "Your team's attendance and the leave requests waiting on you.",
  SELF: 'Your attendance, leave, and latest payslip.',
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
      setError(
        caught instanceof ApiError ? caught.message : 'Could not load the dashboard.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !dashboard) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-500">
        <Loader2 className="w-5 h-5 animate-spin mr-2" />
        <span className="text-xs">Loading your dashboard…</span>
      </div>
    );
  }

  if (!dashboard) {
    return (
      <div className="space-y-4">
        <div className="px-3 py-2 rounded-lg text-xs border bg-rose-50 border-rose-200 text-rose-700">
          {error ?? 'Could not load the dashboard.'}
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          Retry
        </Button>
      </div>
    );
  }

  const currency = organization?.currency ?? 'USD';
  const { attendance, leave, me, upcomingHolidays } = dashboard;

  const cards =
    dashboard.scope === 'ORGANIZATION'
      ? [
          {
            title: 'Headcount',
            value: dashboard.headcount?.total ?? 0,
            subtext: `${dashboard.headcount?.active ?? 0} active`,
            icon: <Users className="w-5 h-5" />,
            iconBgColor: 'bg-brand-50 text-brand-600',
          },
          {
            title: 'Present today',
            value: attendance.present + attendance.remote,
            subtext: `${attendance.attendanceRate}% attendance rate`,
            icon: <Clock className="w-5 h-5" />,
            iconBgColor: 'bg-emerald-50 text-emerald-600',
          },
          {
            title: 'Pending leave',
            value: leave.pending,
            subtext: `${leave.awaitingMe} awaiting you`,
            icon: <Calendar className="w-5 h-5" />,
            iconBgColor: 'bg-amber-50 text-amber-600',
          },
          {
            title: 'Latest payroll',
            value: dashboard.payroll?.latestRun
              ? formatMoney(
                  Number(dashboard.payroll.latestRun.totalNet),
                  currency
                )
              : '—',
            subtext: dashboard.payroll?.latestRun
              ? `${formatDate(dashboard.payroll.latestRun.periodStart)} – ${formatDate(
                  dashboard.payroll.latestRun.periodEnd
                )}`
              : 'No payroll run yet',
            icon: <FileText className="w-5 h-5" />,
            iconBgColor: 'bg-sky-50 text-sky-600',
          },
        ]
      : dashboard.scope === 'TEAM'
        ? [
            {
              title: 'Team size',
              value: attendance.totalEmployees,
              subtext: 'Active direct reports',
              icon: <Users className="w-5 h-5" />,
              iconBgColor: 'bg-brand-50 text-brand-600',
            },
            {
              title: 'Present today',
              value: attendance.present + attendance.remote,
              subtext: `${attendance.attendanceRate}% attendance rate`,
              icon: <Clock className="w-5 h-5" />,
              iconBgColor: 'bg-emerald-50 text-emerald-600',
            },
            {
              title: 'Awaiting my approval',
              value: leave.awaitingMe,
              subtext: 'Leave decisions',
              icon: <Calendar className="w-5 h-5" />,
              iconBgColor: 'bg-amber-50 text-amber-600',
            },
            {
              title: 'Team leave',
              value: leave.pending,
              subtext: `${leave.approved} approved this period`,
              icon: <CalendarDays className="w-5 h-5" />,
              iconBgColor: 'bg-violet-50 text-violet-600',
            },
          ]
        : [
            {
              title: 'My attendance today',
              value: me?.attendanceToday
                ? attendanceLabel(me.attendanceToday.status).replace(/^\w/, (c) =>
                    c.toUpperCase()
                  )
                : 'Not marked',
              subtext: me?.employeeNumber ?? 'No employee profile',
              icon: <Clock className="w-5 h-5" />,
              iconBgColor: 'bg-emerald-50 text-emerald-600',
            },
            {
              title: 'My pending leave',
              value: me?.pendingLeave ?? 0,
              subtext: 'Requests awaiting a decision',
              icon: <Calendar className="w-5 h-5" />,
              iconBgColor: 'bg-amber-50 text-amber-600',
            },
            {
              title: 'Latest payslip',
              value: me?.latestPayslip
                ? formatMoney(Number(me.latestPayslip.netPay), currency)
                : '—',
              subtext: me?.latestPayslip
                ? formatDate(me.latestPayslip.payDate)
                : 'No payslip yet',
              icon: <Wallet className="w-5 h-5" />,
              iconBgColor: 'bg-sky-50 text-sky-600',
            },
            {
              title: 'Upcoming holidays',
              value: upcomingHolidays.length,
              subtext: upcomingHolidays[0]
                ? `${upcomingHolidays[0].name} · ${formatDate(
                    upcomingHolidays[0].date
                  )}`
                : 'None scheduled',
              icon: <CalendarDays className="w-5 h-5" />,
              iconBgColor: 'bg-violet-50 text-violet-600',
            },
          ];

  const attendanceTotal =
    attendance.present +
    attendance.remote +
    attendance.halfDay +
    attendance.onLeave +
    attendance.absent;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900">Dashboard</h2>
          <p className="text-xs text-slate-500 mt-1">
            {SCOPE_COPY[dashboard.scope]}{' '}
            <span className="text-slate-400">Today is {formatDate(dashboard.today)}.</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="brand" size="sm">
            {dashboard.scope === 'ORGANIZATION'
              ? 'Organization view'
              : dashboard.scope === 'TEAM'
                ? 'Manager view'
                : 'Self-service view'}
          </Badge>
          <Button
            variant="outline"
            size="sm"
            icon={<RefreshCw className="w-3.5 h-3.5" />}
            onClick={() => void load()}
            disabled={loading}
          >
            Refresh
          </Button>
        </div>
      </div>

      {error && (
        <div className="px-3 py-2 rounded-lg text-xs border bg-rose-50 border-rose-200 text-rose-700">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => (
          <StatCard key={card.title} {...card} />
        ))}
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <div>
              <CardTitle>Attendance today</CardTitle>
              <p className="text-xs text-slate-500 mt-0.5">
                {attendance.recorded} of {attendance.totalEmployees} employees
                have a record.
              </p>
            </div>
            <Badge variant="info" size="sm">
              {attendance.attendanceRate}% present
            </Badge>
          </CardHeader>
          <CardContent>
            {attendance.recorded === 0 ? (
              <div className="flex min-h-40 flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-surface-muted px-5 py-6 text-center">
                <CalendarDays className="mb-3 h-5 w-5 text-slate-400" aria-hidden="true" />
                <p className="text-sm font-medium text-slate-800">No attendance recorded</p>
                <p className="mt-1 max-w-xs text-xs leading-5 text-slate-500">
                  Attendance has not been recorded for today.
                </p>
                <Link
                  to="/attendance"
                  className="mt-3 text-xs font-medium text-brand-300 underline-offset-4 hover:underline focus-visible:rounded-sm"
                >
                  Open attendance
                </Link>
              </div>
            ) : (
              <>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface-muted">
                  <div
                    className="h-full bg-brand-500"
                    style={{
                      width: `${(attendance.present / Math.max(1, attendanceTotal)) * 100}%`,
                    }}
                  />
                </div>
                <div className="mt-5 grid grid-cols-2 gap-3 text-center sm:grid-cols-5">
                  {[
                    { label: 'Present', value: attendance.present, tone: 'text-emerald-600' },
                    { label: 'Remote', value: attendance.remote, tone: 'text-sky-600' },
                    { label: 'Half day', value: attendance.halfDay, tone: 'text-amber-600' },
                    { label: 'On leave', value: attendance.onLeave, tone: 'text-violet-600' },
                    { label: 'Absent', value: attendance.absent, tone: 'text-rose-600' },
                  ].map((item) => (
                    <div key={item.label} className="rounded-lg border border-slate-200 bg-surface-muted py-3">
                      <p className={`text-lg font-bold ${item.tone}`}>{item.value}</p>
                      <p className="mt-0.5 text-[10px] uppercase tracking-wider text-slate-500">
                        {item.label}
                      </p>
                    </div>
                  ))}
                </div>
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>My day</CardTitle>
            <UserRound className="w-4 h-4 text-slate-400" />
          </CardHeader>
          <CardContent>
            {me ? (
              <div className="space-y-4">
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    {me.employeeName}
                  </p>
                  <p className="text-[11px] text-slate-500">{me.employeeNumber}</p>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">Attendance</span>
                  {me.attendanceToday ? (
                    <Badge variant="success" size="sm">
                      {attendanceLabel(me.attendanceToday.status)}
                    </Badge>
                  ) : (
                    <Badge variant="neutral" size="sm">
                      Not marked
                    </Badge>
                  )}
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">Pending leave</span>
                  <span className="font-semibold text-slate-900">
                    {me.pendingLeave}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">Latest net pay</span>
                  <span className="font-semibold text-slate-900">
                    {me.latestPayslip
                      ? formatMoney(Number(me.latestPayslip.netPay), currency)
                      : '—'}
                  </span>
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <Link
                    to="/attendance"
                    className="text-[11px] font-medium text-brand-700 hover:text-brand-800"
                  >
                    Attendance
                  </Link>
                  <span className="text-slate-300">·</span>
                  <Link
                    to="/leave"
                    className="text-[11px] font-medium text-brand-700 hover:text-brand-800"
                  >
                    Leave
                  </Link>
                  <span className="text-slate-300">·</span>
                  <Link
                    to="/payroll/my-payslips"
                    className="text-[11px] font-medium text-brand-700 hover:text-brand-800"
                  >
                    Payslips
                  </Link>
                </div>
              </div>
            ) : (
              <div className="text-xs text-slate-500 space-y-2">
                <p className="font-medium text-slate-700">
                  No employee profile is linked to your account.
                </p>
                <p>
                  Ask HR to invite you from the Employee Directory so attendance,
                  leave, and payslips become available.
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>Recent leave</CardTitle>
            <Link
              to="/leave"
              className="text-[11px] font-medium text-brand-700 hover:text-brand-800"
            >
              View all
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            {leave.recent.length === 0 ? (
              <p className="px-6 py-8 text-xs text-slate-500">
                No leave requests in this view yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {leave.recent.map((request) => (
                  <div
                    key={request.id}
                    className="px-6 py-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 truncate">
                        {request.employeeName}
                        <span className="font-normal text-slate-500">
                          {' '}
                          · {request.leaveType.replace(/_/g, ' ')}
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {formatDate(request.startDate)} – {formatDate(request.endDate)} ·{' '}
                        {request.totalDays} day(s)
                      </p>
                    </div>
                    <Badge variant={leaveVariant(request.status)} size="sm">
                      {request.status}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <div className="space-y-6">
          {dashboard.payroll && (
            <Card>
              <CardHeader>
                <CardTitle>Latest payroll</CardTitle>
                <Wallet className="w-4 h-4 text-slate-400" />
              </CardHeader>
              <CardContent>
                {dashboard.payroll.latestRun ? (
                  <div className="space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Period</span>
                      <span className="font-medium text-slate-900">
                        {formatDate(dashboard.payroll.latestRun.periodStart)} –{' '}
                        {formatDate(dashboard.payroll.latestRun.periodEnd)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Status</span>
                      <Badge variant="brand" size="sm">
                        {dashboard.payroll.latestRun.status}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Payslips</span>
                      <span className="font-medium text-slate-900">
                        {dashboard.payroll.latestRun.payslipCount}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Net payout</span>
                      <span className="font-semibold text-emerald-700">
                        {formatMoney(
                          Number(dashboard.payroll.latestRun.totalNet),
                          currency
                        )}
                      </span>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">No payroll run yet.</p>
                )}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Upcoming holidays</CardTitle>
              <CalendarDays className="w-4 h-4 text-slate-400" />
            </CardHeader>
            <CardContent>
              {upcomingHolidays.length === 0 ? (
                <p className="text-xs text-slate-500">No holidays scheduled.</p>
              ) : (
                <div className="space-y-3">
                  {upcomingHolidays.map((holiday) => (
                    <div
                      key={holiday.id}
                      className="flex items-center justify-between gap-3"
                    >
                      <div>
                        <p className="text-xs font-semibold text-slate-800">
                          {holiday.name}
                        </p>
                        <p className="text-[10px] text-slate-500">
                          {formatDate(holiday.date)}
                        </p>
                      </div>
                      <Badge variant="neutral" size="sm">
                        Holiday
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
};
