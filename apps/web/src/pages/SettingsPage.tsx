import React from 'react';
import { Database, KeyRound, ShieldCheck, UserRound } from 'lucide-react';
import { Badge } from '../components/ui/Badge';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card';
import { useAuth } from '../contexts/AuthContext';

export const SettingsPage: React.FC = () => {
  const { user, organization } = useAuth();

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-slate-900">Settings</h2>
        <p className="mt-1 text-sm text-slate-500">
          Read-only details for this organization and its access model.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>Organization profile</CardTitle>
            <Badge variant="neutral" size="sm">Read only</Badge>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
              <div>
                <dt className="text-xs font-medium text-slate-500">Organization</dt>
                <dd className="mt-1 text-sm font-medium text-slate-900">{organization?.name ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Organization slug</dt>
                <dd className="mt-1 font-mono text-sm text-slate-800">{organization?.slug ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Currency</dt>
                <dd className="mt-1 text-sm text-slate-800">{organization?.currency ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Time zone</dt>
                <dd className="mt-1 text-sm text-slate-800">{organization?.timezone ?? '—'}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs font-medium text-slate-500">Organization ID</dt>
                <dd className="mt-1 break-all font-mono text-xs text-slate-600">{organization?.id ?? '—'}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Access and isolation</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="flex items-start gap-3">
              <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-brand-400" aria-hidden="true" />
              <div>
                <p className="text-sm font-medium text-slate-800">Keycloak authentication</p>
                <p className="mt-1 text-xs leading-5 text-slate-500">Your identity is managed by the organization’s sign-in provider.</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-400" aria-hidden="true" />
              <div>
                <p className="text-sm font-medium text-slate-800">API authorization</p>
                <p className="mt-1 text-xs leading-5 text-slate-500">Role and organization checks are enforced by the API.</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Database className="mt-0.5 h-4 w-4 shrink-0 text-brand-400" aria-hidden="true" />
              <div>
                <p className="text-sm font-medium text-slate-800">Database tenant boundaries</p>
                <p className="mt-1 text-xs leading-5 text-slate-500">Tenant-scoped data access is reinforced by PostgreSQL row-level security.</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="xl:col-span-3">
          <CardHeader>
            <CardTitle>Signed-in account</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-3">
              <div className="grid h-10 w-10 place-items-center rounded-lg border border-slate-300 bg-surface-muted text-slate-500">
                <UserRound className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-slate-900">{user?.email ?? '—'}</p>
                <p className="mt-0.5 text-xs text-slate-500">{user?.role.replace(/_/g, ' ') ?? '—'}</p>
              </div>
            </div>
            <p className="mt-4 border-t border-slate-200 pt-4 text-xs leading-5 text-slate-500">
              Organization profile and access settings are managed outside this page; no changes are submitted here.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};
