import React from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Home } from 'lucide-react';
import { Button } from '../components/ui/Button';

export const NotFoundPage: React.FC = () => {
  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center text-center p-6">
      <div className="mb-4 grid h-12 w-12 place-items-center rounded-xl border border-slate-300 bg-surface-muted text-slate-500">
        <AlertCircle className="w-6 h-6" />
      </div>
      <h2 className="text-xl font-semibold tracking-tight text-slate-900">Page not found</h2>
      <p className="mt-2 max-w-sm text-sm leading-6 text-slate-500">
        The requested module or screen does not exist in this PayPilot installation.
      </p>
      <Link to="/" className="mt-5">
        <Button variant="outline" icon={<Home className="w-4 h-4" />}>
          Back to Dashboard
        </Button>
      </Link>
    </div>
  );
};
