import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Building2, LogIn, AlertCircle, LogOut } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { Button } from '../components/ui/Button';

interface LoginLocationState {
  from?: {
    pathname?: string;
    search?: string;
    hash?: string;
  };
}

export const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    authenticated,
    user,
    signIn,
    signOut,
    loading,
    error: authError,
  } = useAuth();
  const [localError, setLocalError] = useState<string | null>(null);

  const destination =
    (location.state as LoginLocationState | null)?.from?.pathname || '/';

  useEffect(() => {
    if (authenticated && user) {
      navigate(destination, { replace: true });
    }
  }, [authenticated, user, destination, navigate]);

  const handleSignIn = async () => {
    setLocalError(null);

    try {
      await signIn();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Failed to sign in');
    }
  };

  const handleSignOut = async () => {
    setLocalError(null);

    try {
      await signOut();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Failed to sign out');
    }
  };

  const displayError = localError || authError;
  const needsProvisioning = authenticated && !user && !loading;

  return (
    <div className="min-h-screen bg-app flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-[420px]">
        <div className="mb-7 text-center">
          <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-xl border border-brand-400/30 bg-brand-600/15 text-brand-300">
            <Building2 className="h-6 w-6" />
          </div>
          <h1 className="mb-1.5 text-2xl font-semibold tracking-tight text-slate-900">PayPilot</h1>
          <p className="text-slate-600 text-sm">
            Enterprise HRMS &amp; Payroll Platform
          </p>
        </div>

        <div className="rounded-xl border border-slate-300 bg-surface p-5 shadow-panel sm:p-7">
          <div className="mb-6">
            <h2 className="mb-1 text-lg font-semibold tracking-tight text-slate-900">
              Sign in to your account
            </h2>
            <p className="text-sm text-slate-500">
              Continue to the secure PayPilot sign-in page.
            </p>
          </div>

          {displayError && (
            <div className="mb-6 flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4">
              <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="mb-0.5 text-sm font-medium text-red-900">
                  Authentication failed
                </p>
                <p className="text-sm text-red-700">{displayError}</p>
              </div>
            </div>
          )}

          {needsProvisioning ? (
            <div className="space-y-4">
              <p className="text-sm text-slate-600">
                You are signed in with Keycloak, but this identity has not been
                linked to a PayPilot user. An administrator must provision the
                account before access is granted.
              </p>
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="w-full"
                icon={<LogOut className="w-5 h-5" />}
                onClick={handleSignOut}
                disabled={loading}
              >
                Sign out
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              variant="primary"
              size="lg"
              className="w-full"
              icon={<LogIn className="w-5 h-5" />}
              onClick={handleSignIn}
              disabled={loading}
            >
              {loading ? 'Checking session...' : 'Continue with Keycloak'}
            </Button>
          )}

          <div className="mt-6 border-t border-slate-200 pt-5">
            <p className="text-xs text-slate-500 text-center">
              Access is managed by your organization administrator.
            </p>
          </div>
        </div>

        <div className="mt-6 text-center">
          <p className="text-xs text-slate-500">
            PayPilot © 2026 · Secure authentication powered by Keycloak
          </p>
        </div>
      </div>
    </div>
  );
};
