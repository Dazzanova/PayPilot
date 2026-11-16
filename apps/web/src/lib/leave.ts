import { api } from './api';
import type {
  Holiday,
  LeaveListResult,
  LeaveRequestDto,
  LeaveType,
} from '../types';

function query(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value));
  }
  const value = search.toString();
  return value ? `?${value}` : '';
}

export function listLeaveRequests(params: {
  page?: number;
  pageSize?: number;
  status?: string;
  leaveType?: string;
  awaiting?: 'me';
}): Promise<LeaveListResult> {
  return api.get<LeaveListResult>(`/leave-requests${query(params)}`);
}

export function createLeaveRequest(input: {
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  reason: string;
}): Promise<{ request: LeaveRequestDto }> {
  return api.post<{ request: LeaveRequestDto }>('/leave-requests', input);
}

export function decideLeaveRequest(
  id: string,
  action: 'approve' | 'reject',
  comment?: string
): Promise<{ request: LeaveRequestDto }> {
  return api.patch<{ request: LeaveRequestDto }>(`/leave-requests/${id}/decision`, {
    action,
    ...(comment ? { comment } : {}),
  });
}

export function cancelLeaveRequest(id: string): Promise<{ request: LeaveRequestDto }> {
  return api.post<{ request: LeaveRequestDto }>(`/leave-requests/${id}/cancel`, {});
}

export function listHolidays(year?: number): Promise<{ year: number; holidays: Holiday[] }> {
  return api.get<{ year: number; holidays: Holiday[] }>(`/holidays${query({ year })}`);
}

export function createHoliday(input: {
  date: string;
  name: string;
}): Promise<{ holiday: Holiday }> {
  return api.post<{ holiday: Holiday }>('/holidays', input);
}

export function updateHoliday(
  id: string,
  input: { date?: string; name?: string }
): Promise<{ holiday: Holiday }> {
  return api.patch<{ holiday: Holiday }>(`/holidays/${id}`, input);
}

export function deleteHoliday(id: string): Promise<{ deleted: boolean }> {
  return api.delete<{ deleted: boolean }>(`/holidays/${id}`);
}
