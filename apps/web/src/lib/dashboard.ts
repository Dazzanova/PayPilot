import { api } from './api';
import type { DashboardDto } from '../types';

export function getDashboard(): Promise<{ dashboard: DashboardDto }> {
  return api.get<{ dashboard: DashboardDto }>('/dashboard');
}
