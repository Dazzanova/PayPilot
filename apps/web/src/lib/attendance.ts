import { api } from './api';
import type {
  AttendanceListResult,
  AttendanceRecordDto,
  AttendanceSettingsDto,
  OfficeLocationDto,
  PunchDeviceInput,
  PunchLocationInput,
} from '../types';

export interface OfficeLocationInput {
  name: string;
  latitude: number;
  longitude: number;
  radiusMeters?: number;
}

function query(params: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value));
  }
  const value = search.toString();
  return value ? `?${value}` : '';
}

export function listAttendance(params: {
  page?: number;
  pageSize?: number;
  workDate?: string;
  from?: string;
  to?: string;
  status?: string;
  employeeId?: string;
  flaggedOnly?: boolean;
}): Promise<AttendanceListResult> {
  return api.get<AttendanceListResult>(`/attendance${query(params)}`);
}

export function punchAttendance(input: {
  action: 'in' | 'out';
  workDate?: string;
  notes?: string | null;
  location?: PunchLocationInput | null;
  device?: PunchDeviceInput | null;
}): Promise<{ record: AttendanceRecordDto }> {
  return api.post<{ record: AttendanceRecordDto }>('/attendance/punch', input);
}

export function listOffices(): Promise<{ offices: OfficeLocationDto[] }> {
  return api.get<{ offices: OfficeLocationDto[] }>('/attendance/offices');
}

export function createOffice(input: OfficeLocationInput): Promise<{ office: OfficeLocationDto }> {
  return api.post<{ office: OfficeLocationDto }>('/attendance/offices', input);
}

export function updateOffice(
  id: string,
  input: Partial<OfficeLocationInput> & { isActive?: boolean }
): Promise<{ office: OfficeLocationDto }> {
  return api.patch<{ office: OfficeLocationDto }>(`/attendance/offices/${id}`, input);
}

export function getAttendanceSettings(): Promise<AttendanceSettingsDto> {
  return api.get<AttendanceSettingsDto>('/attendance/settings');
}

export function updateAttendanceSettings(input: {
  geofenceEnabled: boolean;
}): Promise<AttendanceSettingsDto> {
  return api.patch<AttendanceSettingsDto>('/attendance/settings', input);
}

export function assignEmployeeOffice(
  employeeId: string,
  officeLocationId: string | null
): Promise<{ employeeId: string; officeLocationId: string | null }> {
  return api.patch<{ employeeId: string; officeLocationId: string | null }>(
    `/attendance/employees/${employeeId}/office`,
    { officeLocationId }
  );
}

export function downloadTimesheet(params: {
  from: string;
  to: string;
  status?: string;
  employeeId?: string;
}): Promise<{ blob: Blob; filename: string | null }> {
  return api.download(`/attendance/timesheet${query(params)}`);
}
