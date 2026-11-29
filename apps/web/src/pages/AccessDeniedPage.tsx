import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ShieldX } from 'lucide-react';
import { Button } from '../components/ui/Button';

export const AccessDeniedPage: React.FC = () => (
  <section className="mx-auto flex min-h-[55vh] max-w-lg flex-col items-center justify-center px-5 text-center">
    <div className="mb-5 grid h-12 w-12 place-items-center rounded-xl border border-rose-200 bg-rose-50 text-rose-600">
      <ShieldX className="h-5 w-5" aria-hidden="true" />
    </div>
    <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-rose-600">
      Access restricted
    </p>
    <h2 className="mt-2 text-xl font-semibold tracking-tight text-slate-900">
      This area is not available to your role
    </h2>
    <p className="mt-2 max-w-sm text-sm leading-6 text-slate-500">
      Your account does not have permission to open this page. If you need access, contact your organization administrator.
    </p>
    <Link to="/" className="mt-6">
      <Button variant="outline" icon={<ArrowLeft className="h-4 w-4" />}>
        Return to dashboard
      </Button>
    </Link>
  </section>
);
