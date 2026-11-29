import React, { useCallback, useEffect, useState } from 'react';
import {
  Calendar,

  Loader2,
  LogIn,
  LogOut,
  MapPin,
  RefreshCw,
  ShieldAlert,
  Smartphone,
} from 'lucide-react';
import { Card, CardContent } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../components/ui/Table';
import { EmptyState } from '../components/ui/EmptyState';
import { LocationsPanel } from '../components/attendance/LocationsPanel';
import { TimesheetExport } from '../components/attendance/TimesheetExport';
import { useAuth } from '../contexts/AuthContext';
import { ApiError } from '../lib/api';
import { listAttendance, punchAttendance } from '../lib/attendance';
import { getDeviceIdentity, requestLocation } from '../lib/device';
import { formatDate, formatTimeInTimeZone, todayInTimeZone } from '../lib/utils';
import type { AttendanceListResult, AttendanceStatus, GeofenceStatus } from '../types';

export const AttendancePage: React.FC = () => {
  const { user, organization } = useAuth();
  const timezone = organization?.timezone ?? 'UTC';
  const isHr =
    user?.role === 'SUPER_ADMIN' || user?.role === 'ADMIN' || user?.role === 'HR_MANAGER';

  const [workDate, setWorkDate] = useState(() => todayInTimeZone(timezone));
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [locationsOpen, setLocationsOpen] = useState(false);
  const [data, setData] = useState<AttendanceListResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState<'in' | 'out' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // The organization (and its timezone) arrives asynchronously after sign-in.
  // Re-anchor the default work date once it is known.
  useEffect(() => {
    setWorkDate(todayInTimeZone(timezone));
  }, [timezone]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setForbidden(false);
    try {
      const result = await listAttendance({
        workDate,
        page: 1,
        pageSize: 100,
        flaggedOnly,
      });
      setData(result);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 403) setForbidden(true);
      else setError(caught instanceof ApiError ? caught.message : 'Could not load attendance.');
    } finally {
      setLoading(false);
    }
  }, [workDate, flaggedOnly]);

  useEffect(() => {
    void load();
  }, [load]);

  const punch = async (action: 'in' | 'out') => {
    setActing(action);
    setError(null);
    setNotice(null);
    try {
      const device = getDeviceIdentity();
      const location = await requestLocation();
      await punchAttendance({ action, workDate, location, device });
      setNotice(action === 'in' ? 'Clocked in successfully.' : 'Clocked out successfully.');
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Punch action failed.');
    } finally {
      setActing(null);
    }
  };

  const getStatusBadge = (status: AttendanceStatus) => {
    switch (status) {
      case 'PRESENT':
        return <Badge variant="success" dot size="sm">Present</Badge>;
      case 'REMOTE':
        return <Badge variant="info" dot size="sm">Remote</Badge>;
      case 'HALF_DAY':
        return <Badge variant="warning" dot size="sm">Half Day</Badge>;
      case 'ON_LEAVE':
        return <Badge variant="danger" dot size="sm">On Leave</Badge>;
      case 'ABSENT':
        return <Badge variant="danger" size="sm">Absent</Badge>;
      default:
        return <Badge variant="neutral" size="sm">{status}</Badge>;
    }
  };

  const getGeofenceBadge = (status: GeofenceStatus) => {
    switch (status) {
      case 'INSIDE':
        return <Badge variant="success" size="sm">Inside</Badge>;
      case 'OUTSIDE':
        return <Badge variant="danger" size="sm">Outside</Badge>;
      default:
        return <Badge variant="neutral" size="sm">—</Badge>;
    }
  };

  if (forbidden) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <div className="p-3 bg-rose-50 text-rose-500 rounded-full mb-3">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h2 className="text-sm font-semibold text-slate-800">Access restricted</h2>
        <p className="text-xs text-slate-500 mt-1">You don’t have access to attendance records.</p>
      </div>
    );
  }

  const summary = data?.summary;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Attendance</h1>
          <p className="text-sm text-slate-500 mt-1">
            Daily records, attendance actions, and timesheet review.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            icon={acting === 'in' ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogIn className="w-4 h-4" />}
            onClick={() => void punch('in')}
            disabled={!!acting}
          >
            Clock In
          </Button>
          <Button
            variant="outline"
            icon={acting === 'out' ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogOut className="w-4 h-4" />}
            onClick={() => void punch('out')}
            disabled={!!acting}
          >
            Clock Out
          </Button>
          {isHr && (
            <Button
              variant="outline"
              icon={<MapPin className="w-4 h-4" />}
              onClick={() => setLocationsOpen(true)}
            >
              Locations
            </Button>
          )}
        </div>
      </div>

      {isHr && <TimesheetExport timeZone={timezone} />}

      {(error || notice) && (
        <div className={`px-3 py-2 rounded-lg text-xs border ${error ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-emerald-50 border-emerald-200 text-emerald-800'}`}>
          {error ?? notice}
        </div>
      )}

      <section aria-label="Attendance summary" className="grid grid-cols-2 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-surface sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        {[
          { label: 'Present', value: summary?.present ?? 0 },
          { label: 'Remote', value: summary?.remote ?? 0 },
          { label: 'Half day', value: summary?.halfDay ?? 0 },
          { label: 'Leave or absent', value: (summary?.onLeave ?? 0) + (summary?.absent ?? 0) },
        ].map((item) => (
          <div key={item.label} className="px-4 py-3.5 sm:px-5">
            <p className="text-xs font-medium text-slate-500">{item.label}</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">{item.value}</p>
          </div>
        ))}
      </section>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-surface-muted/70 p-4">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-slate-500" />
            <label className="text-xs font-semibold text-slate-800" htmlFor="attendance-date">Work Date</label>
            <input id="attendance-date" type="date" value={workDate} onChange={(event) => setWorkDate(event.target.value)} className="min-h-10 rounded-lg border border-slate-300 bg-surface-input px-3 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500/20" />
          </div>
          <div className="flex items-center gap-3">
            {isHr && (
              <label className="flex items-center gap-1.5 text-xs text-slate-600">
                <input type="checkbox" checked={flaggedOnly} onChange={(event) => setFlaggedOnly(event.target.checked)} />
                Flagged only
              </label>
            )}
            <Button variant="ghost" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={() => void load()} disabled={loading}>Refresh</Button>
          </div>
        </div>
        <CardContent className="p-0">
          {loading && !data ? (
            <div className="flex items-center justify-center gap-2 py-16 text-xs text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Loading attendance…</div>
          ) : !data || data.records.length === 0 ? (
            <EmptyState icon={<Calendar className="w-6 h-6" />} title="No attendance records" description="No records found for the selected date." className="m-4" />
          ) : (
            <Table>
              <TableHeader><TableRow><TableHead>Employee</TableHead><TableHead>Department</TableHead><TableHead>Date</TableHead><TableHead>Status</TableHead><TableHead>Check In</TableHead><TableHead>Check Out</TableHead><TableHead>Office</TableHead><TableHead>Geofence</TableHead><TableHead>Device</TableHead></TableRow></TableHeader>
              <TableBody>
                {data.records.map((record) => (
                  <TableRow key={record.id}>
                    <TableCell><div><p className="text-xs font-semibold text-slate-800">{record.employeeName}</p><p className="text-[10px] text-slate-400">{record.employeeNumber}</p></div></TableCell>
                    <TableCell className="text-xs text-slate-600">{record.departmentName ?? '—'}</TableCell>
                    <TableCell className="text-xs text-slate-600">{formatDate(record.workDate)}</TableCell>
                    <TableCell>{getStatusBadge(record.status)}</TableCell>
                    <TableCell className="text-xs text-slate-600">{record.checkInTime ? formatTimeInTimeZone(record.checkInTime, timezone) : '—'}</TableCell>
                    <TableCell className="text-xs text-slate-600">{record.checkOutTime ? formatTimeInTimeZone(record.checkOutTime, timezone) : '—'}</TableCell>
                    <TableCell className="text-xs text-slate-600">{record.officeName ?? '—'}</TableCell>
                    <TableCell>{getGeofenceBadge(record.geofenceStatus)}</TableCell>
                    <TableCell>
                      <div className="flex flex-col gap-1">
                        <span className="text-xs text-slate-600">{record.deviceLabel ?? '—'}</span>
                        {record.isNewDevice && <Badge variant="warning" size="sm"><Smartphone className="w-3 h-3" /> New device</Badge>}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {isHr && <LocationsPanel open={locationsOpen} onClose={() => setLocationsOpen(false)} />}
    </div>
  );
};
