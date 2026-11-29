import React, { FormEvent, useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { ArrowRight, Building2, LoaderCircle, ShieldCheck } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { useAuth } from '../contexts/AuthContext';

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';

function slugFromName(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 63)
    .replace(/-$/g, '');
}

export const OnboardingPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    authenticated,
    user,
    loading,
    provisioningRequired,
    error: authError,
    getAccessToken,
    refreshProfile,
    signOut,
  } = useAuth();
  const [organizationName, setOrganizationName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user) navigate('/', { replace: true });
  }, [user, navigate]);

  if (loading) {
    return <div className="onboarding-loading"><LoaderCircle className="animate-spin" aria-hidden="true" /><span>Checking your secure session…</span></div>;
  }

  if (!authenticated) {
    return <Navigate to="/login" state={{ from: { pathname: '/onboarding' } }} replace />;
  }

  if (!provisioningRequired) {
    return (
      <main className="onboarding-page">
        <section className="onboarding-card onboarding-pending">
          <span className="onboarding-mark"><ShieldCheck aria-hidden="true" /></span>
          <p className="auth-overline">Account access</p>
          <h1>We couldn’t confirm your PayPilot profile.</h1>
          <p>{authError || 'Please sign out and sign in again. If the issue continues, contact your organization administrator.'}</p>
          <Button type="button" variant="outline" size="lg" onClick={() => void signOut()} disabled={submitting}>Sign out securely</Button>
        </section>
      </main>
    );
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);

    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Your session expired. Sign in again to continue.');

      const response = await fetch(`${API_BASE_URL}/auth/onboarding`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ organizationName, slug }),
      });
      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(data?.error?.message || 'Workspace setup could not be completed. Please try again.');
      }

      const profileLoaded = await refreshProfile();
      if (!profileLoaded) {
        throw new Error('Your workspace is ready, but we could not load your profile. Refresh this page to continue.');
      }

      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Workspace setup could not be completed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="onboarding-page">
      <div className="onboarding-shell">
        <a className="entry-brand onboarding-brand" href="/login" aria-label="PayPilot">
          <span className="entry-brand-mark"><Building2 aria-hidden="true" /></span><span>PayPilot</span>
        </a>
        <section className="onboarding-card" aria-labelledby="onboarding-title">
          <div className="onboarding-card-head">
            <span className="onboarding-mark"><Building2 aria-hidden="true" /></span>
            <p className="auth-overline">One last step</p>
            <h1 id="onboarding-title">Set up your workspace</h1>
            <p>Your account is authenticated. Add your organization details to create a private PayPilot workspace.</p>
          </div>

          <form className="onboarding-form" onSubmit={handleSubmit}>
            <label htmlFor="organization-name">Organization name</label>
            <input
              id="organization-name"
              name="organizationName"
              type="text"
              autoComplete="organization"
              minLength={2}
              maxLength={100}
              required
              value={organizationName}
              onChange={(event) => {
                const value = event.target.value;
                setOrganizationName(value);
                if (!slugTouched) setSlug(slugFromName(value));
              }}
              placeholder="Northstar Studio"
            />

            <label htmlFor="workspace-slug">Workspace address</label>
            <div className="slug-field">
              <span aria-hidden="true">workspace /</span>
              <input
                id="workspace-slug"
                name="slug"
                type="text"
                autoComplete="off"
                minLength={3}
                maxLength={63}
                pattern="[a-zA-Z0-9]+([a-zA-Z0-9-]*[a-zA-Z0-9])?"
                required
                value={slug}
                onChange={(event) => {
                  setSlugTouched(true);
                  setSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''));
                }}
                aria-describedby="slug-help"
              />
            </div>
            <p id="slug-help" className="onboarding-help">Use 3–63 letters, numbers, or hyphens. You can share this address with your team.</p>

            {error && <p className="onboarding-error" role="alert">{error}</p>}

            <Button type="submit" variant="primary" size="lg" className="onboarding-submit" icon={submitting ? <LoaderCircle className="animate-spin" /> : <ArrowRight />} disabled={submitting}>
              {submitting ? 'Securing your workspace…' : 'Create workspace'}
            </Button>
          </form>

          <div className="onboarding-security"><ShieldCheck aria-hidden="true" /><span>Your administrator role is assigned securely by PayPilot.</span></div>
        </section>
        <p className="onboarding-footer">Your organization is separate from every other PayPilot workspace.</p>
      </div>
    </main>
  );
};
