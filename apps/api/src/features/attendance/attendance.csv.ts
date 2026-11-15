import { safeCsvCell } from '../payrollImport/export';

export interface TimesheetCsvRow {
  employeeNumber: string;
  employeeName: string;
  departmentName: string | null;
  workDate: string;
  status: string;
  checkIn: string | null;
  checkOut: string | null;
  hoursWorked: string | null;
  officeName: string | null;
  geofenceStatus: string;
  newDevice: boolean;
  deviceLabel: string | null;
  notes: string | null;
}

const HEADERS = [
  'employee_number',
  'employee_name',
  'department',
  'work_date',
  'status',
  'check_in',
  'check_out',
  'hours_worked',
  'office',
  'geofence_status',
  'new_device',
  'device_label',
  'notes',
] as const;

export function hoursBetween(checkIn: Date | null, checkOut: Date | null): string | null {
  if (!checkIn || !checkOut) {
    return null;
  }
  return ((checkOut.getTime() - checkIn.getTime()) / 3_600_000).toFixed(2);
}

export function buildTimesheetCsv(rows: readonly TimesheetCsvRow[]): string {
  const lines = [HEADERS.map(safeCsvCell).join(',')];

  for (const row of rows) {
    lines.push(
      [
        row.employeeNumber,
        row.employeeName,
        row.departmentName,
        row.workDate,
        row.status,
        row.checkIn,
        row.checkOut,
        row.hoursWorked,
        row.officeName,
        row.geofenceStatus,
        row.newDevice ? 'true' : 'false',
        row.deviceLabel,
        row.notes,
      ]
        .map(safeCsvCell)
        .join(',')
    );
  }

  return `${lines.join('\r\n')}\r\n`;
}
