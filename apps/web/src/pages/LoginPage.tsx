import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BadgeCheck,
  Building2,
  CalendarCheck2,
  CircleDollarSign,
  Fingerprint,
  LogIn,
  ShieldCheck,
  UsersRound,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { Button } from '../components/ui/Button';

interface LoginLocationState {
  from?: {
    pathname?: string;
    search?: string;
    hash?: string;
  };
}

type EntryMode = 'sign-in' | 'create';

export const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    authenticated,
    user,
    signIn,
    signUp,
    loading,
    error: authError,
    provisioningRequired,
  } = useAuth();
  const [mode, setMode] = useState<EntryMode>('sign-in');
  const [localError, setLocalError] = useState<string | null>(null);

  const destination =
    (location.state as LoginLocationState | null)?.from?.pathname || '/';

  useEffect(() => {
    if (authenticated && user) {
      navigate(destination, { replace: true });
    } else if (authenticated && provisioningRequired) {
      navigate('/onboarding', { replace: true });
    }
  }, [authenticated, user, provisioningRequired, destination, navigate]);

  const handleContinue = async () => {
    setLocalError(null);

    try {
      if (mode === 'create') {
        await signUp();
      } else {
        const state = location.state as LoginLocationState | null;
        const returnTo = state?.from
          ? `${state.from.pathname || '/'}${state.from.search || ''}${state.from.hash || ''}`
          : '/';
        await signIn(returnTo);
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to continue');
    }
  };

  const displayError = localError || authError;

  return (
    <main className="entry-page">
      <section className="entry-intro" aria-labelledby="entry-title">
        <div className="entry-intro-inner">
          <a className="entry-brand" href="/login" aria-label="PayPilot home">
            <span className="entry-brand-mark"><Building2 aria-hidden="true" /></span>
            <span>PayPilot</span>
          </a>

          <div className="entry-copy" data-entry="intro">
            <p className="entry-eyebrow"><span /> Workforce operations, in one place</p>
            <h1 id="entry-title">People operations,<br /><span>without the guesswork.</span></h1>
            <p className="entry-lede">
              From employee records and attendance to leave and payroll, keep the work that supports your people moving in one secure workspace.
            </p>
          </div>

          <div className="workflow-card" aria-label="Illustrative PayPilot workflow" role="img">
            <div className="workflow-head">
              <div>
                <span className="workflow-kicker">A connected workflow</span>
                <strong>One clear view of the work</strong>
              </div>
              <span className="workflow-sample">Illustrative</span>
            </div>
            <div className="workflow-steps" aria-hidden="true">
              <article className="workflow-step workflow-people">
                <span className="workflow-icon"><UsersRound /></span>
                <span className="workflow-step-title">People</span>
                <span className="workflow-step-meta">Employee records</span>
                <span className="workflow-person"><i>MC</i><b>Maya Chen</b><small>Operations</small></span>
              </article>
              <span className="workflow-connector"><i /></span>
              <article className="workflow-step workflow-attendance">
                <span className="workflow-icon"><CalendarCheck2 /></span>
                <span className="workflow-step-title">Attendance</span>
                <span className="workflow-step-meta">Daily overview</span>
                <span className="workflow-status"><i /> Present <b>09:02</b></span>
              </article>
              <span className="workflow-connector"><i /></span>
              <article className="workflow-step workflow-approval">
                <span className="workflow-icon"><BadgeCheck /></span>
                <span className="workflow-step-title">Approvals</span>
                <span className="workflow-step-meta">Leave requests</span>
                <span className="workflow-approval-state"><i /> Ready for review</span>
              </article>
              <span className="workflow-connector"><i /></span>
              <article className="workflow-step workflow-payroll">
                <span className="workflow-icon"><CircleDollarSign /></span>
                <span className="workflow-step-title">Payroll</span>
                <span className="workflow-step-meta">Pay run status</span>
                <span className="workflow-progress"><i /></span>
              </article>
            </div>
          </div>

          <div className="entry-capabilities" aria-label="PayPilot capabilities">
            <div><UsersRound aria-hidden="true" /><span>Workforce management</span></div>
            <div><BadgeCheck aria-hidden="true" /><span>Streamlined approvals</span></div>
            <div><ShieldCheck aria-hidden="true" /><span>Secure payroll operations</span></div>
          </div>
          <p className="entry-footer">PayPilot <span>·</span> People operations, clearly connected</p>
        </div>
      </section>

      <section className="entry-auth" aria-labelledby="auth-title">
        <div className="entry-auth-inner">
          <div className="entry-mobile-brand entry-brand" aria-hidden="true">
            <span className="entry-brand-mark"><Building2 /></span><span>PayPilot</span>
          </div>
          <div className="auth-heading">
            <p className="auth-overline">Your workspace starts here</p>
            <h2 id="auth-title">{mode === 'sign-in' ? 'Welcome back' : 'Create your workspace'}</h2>
            <p>{mode === 'sign-in' ? 'Sign in securely to continue to PayPilot.' : 'Create your PayPilot account, then set up your organization.'}</p>
          </div>

          <div className="entry-tabs" role="group" aria-label="Choose an account action">
            <button
              type="button"
              aria-pressed={mode === 'sign-in'}
              className={mode === 'sign-in' ? 'is-active' : ''}
              onClick={() => { setMode('sign-in'); setLocalError(null); }}
            >Sign in</button>
            <button
              type="button"
              aria-pressed={mode === 'create'}
              className={mode === 'create' ? 'is-active' : ''}
              onClick={() => { setMode('create'); setLocalError(null); }}
            >Create workspace</button>
          </div>

          {displayError && (
            <div className="entry-error" role="alert">
              <span>{displayError}</span>
              {authenticated && !provisioningRequired && <span className="entry-error-note">Try signing out, then sign in again.</span>}
            </div>
          )}

          <Button
            type="button"
            variant="primary"
            size="lg"
            className="entry-submit"
            icon={mode === 'sign-in' ? <LogIn /> : <ArrowRight />}
            onClick={() => void handleContinue()}
            disabled={loading}
          >
            {loading ? 'Connecting securely…' : mode === 'sign-in' ? 'Continue with PayPilot' : 'Create your account'}
          </Button>

          <div className="entry-divider"><span>Protected access</span></div>
          <div className="entry-security">
            <span className="security-icon"><Fingerprint aria-hidden="true" /></span>
            <p><strong>Identity stays protected</strong><br />Sign-in and registration are handled securely by Keycloak.</p>
          </div>
          <p className="entry-legal">By continuing, you’ll be redirected to PayPilot’s secure identity provider.</p>
        </div>
      </section>
    </main>
  );
};
