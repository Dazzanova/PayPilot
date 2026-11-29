import React, { useCallback, useEffect, useState } from 'react';
import { Building2, Loader2, RefreshCw, ShieldAlert } from 'lucide-react';
import { Card, CardContent } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { EmptyState } from '../components/ui/EmptyState';
import { ApiError } from '../lib/api';
import { listDepartments } from '../lib/employees';
import type { DepartmentDto } from '../types';

export const DepartmentsPage: React.FC = () => {
  const [departments, setDepartments] = useState<DepartmentDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setForbidden(false);
    try {
      const result = await listDepartments();
      setDepartments(result.departments);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 403) setForbidden(true);
      else setError(caught instanceof ApiError ? caught.message : 'Could not load departments.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (forbidden) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <div className="p-3 bg-rose-50 text-rose-500 rounded-full mb-3"><ShieldAlert className="w-6 h-6" /></div>
        <h2 className="text-sm font-semibold text-slate-800">Access restricted</h2>
        <p className="text-xs text-slate-500 mt-1">You don’t have access to departments.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Departments</h1>
          <p className="mt-1 text-sm text-slate-500">Teams and their place in your organization.</p>
        </div>
        <Button variant="outline" icon={<RefreshCw className="w-4 h-4" />} onClick={() => void load()} disabled={loading}>Refresh</Button>
      </div>

      {error && <div className="px-3 py-2 rounded-lg text-xs border bg-rose-50 border-rose-200 text-rose-700">{error}</div>}

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-xs text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Loading departments…</div>
      ) : departments.length === 0 ? (
        <EmptyState icon={<Building2 className="w-6 h-6" />} title="No departments" description="No departments found for this organization. Run the dev seed script if needed." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {departments.map((dept) => (
            <Card key={dept.id} className="hover:border-slate-300 transition-all">
              <CardContent className="p-5">
                <div className="flex items-start justify-between">
                  <div>
                    <Badge variant="brand" size="sm" className="font-mono">{dept.code}</Badge>
                    <h3 className="text-base font-bold text-slate-900 mt-2">{dept.name}</h3>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100 text-slate-600"><Building2 className="w-4.5 h-4.5" /></div>
                </div>
                <p className="text-xs text-slate-500 mt-2.5 leading-relaxed">{dept.description || 'No description.'}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};
