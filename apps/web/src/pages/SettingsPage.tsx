import React, { FormEvent, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertCircle, Check, CheckCircle2, ExternalLink, Loader2, LockKeyhole, RotateCcw, Save, Shield } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { ApiError } from '../lib/api';
import { getAccountProfile, getOrganizationSettings, updateAccountProfile, updateOrganizationSettings } from '../lib/accountSettings';
import { keycloak } from '../lib/keycloak';
import type { AccountProfile, AvatarKey, OrganizationSettings } from '../types/accountSettings';
import { Button } from '../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card';
import { UserAvatar } from '../components/profile/UserAvatar';
import { initialsFor } from '../components/profile/UserAvatar';

const AVATAR_OPTIONS: AvatarKey[] = [
  'avatar-01', 'avatar-02', 'avatar-03', 'avatar-04',
  'avatar-05', 'avatar-06', 'avatar-07', 'avatar-08',
];
const ORGANIZATION_ADMIN_ROLES = ['SUPER_ADMIN', 'ADMIN'];
const TIMEZONE_SUGGESTIONS = [
  'UTC', 'America/Los_Angeles', 'America/Chicago', 'America/New_York',
  'America/Toronto', 'Europe/London', 'Europe/Paris', 'Asia/Dubai',
  'Asia/Kolkata', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney',
];
const CURRENCIES = ['USD', 'INR', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY', 'CHF', 'NZD', 'SGD'];
type SettingsTab = 'profile' | 'organization' | 'security';
type ProfileDraft = { displayName: string; username: string; avatarKey: AvatarKey | null };
type OrganizationDraft = { name: string; currency: string; timezone: string };

function formatDate(value: string | null | undefined): string {
  if (!value) return 'Not available';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not available' : date.toLocaleString();
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError || error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') return error.message;
  return fallback;
}

function tabFromQuery(value: string | null): SettingsTab {
  return value === 'organization' || value === 'security' ? value : 'profile';
}

const fieldClass = 'mt-1.5 block min-h-11 w-full rounded-lg border border-slate-700 bg-surface-input px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-400/20 disabled:cursor-not-allowed disabled:opacity-60';
const labelClass = 'block text-sm font-medium text-slate-200';

export const SettingsPage: React.FC = () => {
  const { user, organization, refreshProfile } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState<SettingsTab>(() => tabFromQuery(searchParams.get('tab')));
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [profileDraft, setProfileDraft] = useState<ProfileDraft>({ displayName: '', username: '', avatarKey: null });
  const [orgSettings, setOrgSettings] = useState<OrganizationSettings | null>(null);
  const [orgDraft, setOrgDraft] = useState<OrganizationDraft>({ name: '', currency: '', timezone: '' });
  const [loading, setLoading] = useState(true);
  const [profileSaving, setProfileSaving] = useState(false);
  const [orgSaving, setOrgSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [consoleError, setConsoleError] = useState<string | null>(null);
  const [needsRefresh, setNeedsRefresh] = useState(false);

  const isOrganizationAdmin = Boolean(user && ORGANIZATION_ADMIN_ROLES.includes(user.role));
  const accountConsoleUrl = import.meta.env.VITE_KEYCLOAK_ACCOUNT_CONSOLE_URL?.trim();

  const profileChanged = useMemo(() => Boolean(profile && (
    (profile.displayName ?? '') !== profileDraft.displayName.trim() ||
    (profile.username ?? '') !== (profileDraft.username.trim().toLowerCase() || '') ||
    (profile.avatarKey ?? null) !== profileDraft.avatarKey
  )), [profile, profileDraft]);
  const organizationChanged = useMemo(() => Boolean(orgSettings && (
    orgSettings.name !== orgDraft.name.trim() ||
    orgSettings.currency !== orgDraft.currency ||
    orgSettings.timezone !== orgDraft.timezone.trim()
  )), [orgSettings, orgDraft]);

  const loadSettings = async () => {
    setLoading(true);
    setError(null);
    try {
      const [profileResult, organizationResult] = await Promise.all([
        getAccountProfile(),
        getOrganizationSettings(),
      ]);
      setProfile(profileResult.profile);
      setProfileDraft({
        displayName: profileResult.profile.displayName ?? '',
        username: profileResult.profile.username ?? '',
        avatarKey: profileResult.profile.avatarKey,
      });
      setOrgSettings(organizationResult.settings);
      setOrgDraft({
        name: organizationResult.settings.name,
        currency: organizationResult.settings.currency,
        timezone: organizationResult.settings.timezone,
      });
      setNeedsRefresh(false);
    } catch (caught) {
      setError(errorMessage(caught, 'Could not load account settings.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void loadSettings(); }, []);
  useEffect(() => { setTab(tabFromQuery(searchParams.get('tab'))); }, [searchParams]);

  const selectTab = (next: SettingsTab) => {
    setTab(next);
    setSuccess(null);
    setError(null);
    setSearchParams({ tab: next }, { replace: true });
  };

  const resetProfileDraft = () => {
    if (!profile) return;
    setProfileDraft({
      displayName: profile.displayName ?? '',
      username: profile.username ?? '',
      avatarKey: profile.avatarKey,
    });
    setError(null);
    setSuccess(null);
  };

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!profile || !profileDraft.displayName.trim()) {
      setError('Display name is required.');
      return;
    }
    if (!/^[a-z0-9](?:[a-z0-9._-]{1,30}[a-z0-9])$/i.test(profileDraft.username.trim()) && profileDraft.username.trim()) {
      setError('Username must be 3–32 characters and use letters, numbers, periods, underscores, or hyphens.');
      return;
    }
    setProfileSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const result = await updateAccountProfile({
        displayName: profileDraft.displayName.trim(),
        username: profileDraft.username.trim().toLowerCase() || null,
        avatarKey: profileDraft.avatarKey,
      });
      setProfile(result.profile);
      setProfileDraft({
        displayName: result.profile.displayName ?? '',
        username: result.profile.username ?? '',
        avatarKey: result.profile.avatarKey,
      });
      await refreshProfile();
      setSuccess('Profile saved. Your account details are updated across PayPilot.');
    } catch (caught) {
      setError(errorMessage(caught, 'Could not save your profile. Your changes are still here.'));
    } finally {
      setProfileSaving(false);
    }
  };

  const resetOrganizationDraft = () => {
    if (!orgSettings) return;
    setOrgDraft({ name: orgSettings.name, currency: orgSettings.currency, timezone: orgSettings.timezone });
    setError(null);
    setSuccess(null);
    setNeedsRefresh(false);
  };

  const saveOrganization = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!orgSettings || !isOrganizationAdmin) return;
    if (orgDraft.timezone.trim() !== orgSettings.timezone && !window.confirm('This timezone affects future operations and date/time presentation only. Historical timestamps will not be changed. Continue?')) return;
    setOrgSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const result = await updateOrganizationSettings({
        name: orgDraft.name.trim(),
        currency: orgDraft.currency,
        timezone: orgDraft.timezone.trim(),
        expectedUpdatedAt: orgSettings.updatedAt,
      });
      setOrgSettings(result.settings);
      setOrgDraft({ name: result.settings.name, currency: result.settings.currency, timezone: result.settings.timezone });
      await refreshProfile();
      setSuccess('Organization settings saved. Historical timestamps and payroll records were not changed.');
    } catch (caught) {
      setError(errorMessage(caught, 'Could not save organization settings. Your changes are still here.'));
      if (caught instanceof ApiError && caught.code === 'SETTINGS_CHANGED') setNeedsRefresh(true);
    } finally {
      setOrgSaving(false);
    }
  };

  const openAccountConsole = async () => {
    setConsoleError(null);
    try {
      await keycloak.accountManagement();
    } catch {
      setConsoleError('The Keycloak Account Console could not be opened. Ask your administrator to enable the account console or configure VITE_KEYCLOAK_ACCOUNT_CONSOLE_URL.');
    }
  };

  const tabs: Array<{ key: SettingsTab; label: string }> = [
    { key: 'profile', label: 'My Profile' },
    { key: 'organization', label: 'Organization' },
    { key: 'security', label: 'Security' },
  ];

  if (loading) return <div className="flex min-h-64 items-center justify-center text-sm text-slate-400"><Loader2 className="mr-2 h-4 w-4 animate-spin" />Loading account settings…</div>;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brand-300">Account &amp; workspace</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-100">Settings</h1>
          <p className="mt-1 text-sm text-slate-400">Manage your PayPilot profile, workspace preferences, and sign-in security.</p>
        </div>
        {organization && <span className="inline-flex w-fit items-center gap-2 rounded-full border border-slate-700 bg-surface px-3 py-1.5 text-xs text-slate-300"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />{organization.name}</span>}
      </header>

      <nav aria-label="Settings sections" className="flex gap-1 overflow-x-auto border-b border-slate-700">
        {tabs.map((item) => <button key={item.key} type="button" aria-current={tab === item.key ? 'page' : undefined} onClick={() => selectTab(item.key)} className={`min-h-11 shrink-0 border-b-2 px-4 text-sm font-medium transition-colors ${tab === item.key ? 'border-brand-400 text-slate-100' : 'border-transparent text-slate-400 hover:text-slate-200'}`}>{item.label}</button>)}
      </nav>

      {error && <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-900/70 bg-rose-950/40 px-4 py-3 text-sm text-rose-200"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
      {success && <div role="status" className="flex items-center gap-2 rounded-lg border border-emerald-900/70 bg-emerald-950/35 px-4 py-3 text-sm text-emerald-200"><CheckCircle2 className="h-4 w-4 shrink-0" />{success}</div>}

      {tab === 'profile' && profile && (
        <form onSubmit={(event) => void saveProfile(event)} className="space-y-5">
          <Card>
            <CardHeader><div><CardTitle>Profile details</CardTitle><p className="mt-1 text-xs text-slate-400">Choose how you appear to colleagues in this workspace.</p></div></CardHeader>
            <CardContent className="space-y-6">
              <div className="flex flex-col gap-4 border-b border-slate-700 pb-6 sm:flex-row sm:items-center">
                <UserAvatar avatarKey={profileDraft.avatarKey} displayName={profileDraft.displayName} email={profile.email} size="lg" className="border-slate-600" />
                <div><p className="text-sm font-semibold text-slate-100">Avatar preview</p><p className="mt-1 text-xs text-slate-400">Your selected avatar appears in the top navigation and account menu.</p></div>
              </div>
              <fieldset>
                <legend className="text-sm font-medium text-slate-200">Choose an avatar</legend>
                <div className="mt-3 grid max-w-md grid-cols-4 gap-3 sm:grid-cols-8">
                  {AVATAR_OPTIONS.map((avatarKey, index) => <button key={avatarKey} type="button" aria-label={`Select avatar ${index + 1}`} aria-pressed={profileDraft.avatarKey === avatarKey} onClick={() => setProfileDraft((draft) => ({ ...draft, avatarKey }))} className={`relative grid aspect-square min-h-12 place-items-center rounded-xl border p-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${profileDraft.avatarKey === avatarKey ? 'border-brand-400 bg-brand-400/10 ring-2 ring-brand-400/30' : 'border-slate-700 bg-surface-raised hover:border-slate-500'}`}>
                    <img src={`/avatars/${avatarKey}.svg`} alt="" className="h-full w-full rounded-lg object-cover" />
                    {profileDraft.avatarKey === avatarKey && <span className="absolute -right-1 -top-1 grid h-5 w-5 place-items-center rounded-full border border-surface bg-brand-500 text-white"><Check className="h-3 w-3" aria-hidden="true" /></span>}
                  </button>)}
                </div>
              </fieldset>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <label className={labelClass}>Display name<input required minLength={1} maxLength={80} autoComplete="name" value={profileDraft.displayName} onChange={(event) => setProfileDraft((draft) => ({ ...draft, displayName: event.target.value }))} className={fieldClass} /></label>
                <label className={labelClass}>PayPilot username<div className="relative"><span className="pointer-events-none absolute left-3 top-3 text-sm text-slate-500">@</span><input aria-label="PayPilot username" minLength={3} maxLength={32} pattern="[A-Za-z0-9][A-Za-z0-9._-]{1,30}[A-Za-z0-9]" title="3–32 characters: letters, numbers, periods, underscores, or hyphens" autoComplete="username" value={profileDraft.username} onChange={(event) => setProfileDraft((draft) => ({ ...draft, username: event.target.value }))} className={`${fieldClass} pl-7`} /></div><span className="mt-1 block text-xs font-normal text-slate-500">Lowercase letters, numbers, periods, underscores, or hyphens; unique in this workspace.</span></label>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Account information</CardTitle></CardHeader>
            <CardContent>
              <dl className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
                <div><dt className="text-xs text-slate-500">Email address</dt><dd className="mt-1 break-words text-sm text-slate-200">{profile.email}</dd></div>
                <div><dt className="text-xs text-slate-500">Account role</dt><dd className="mt-1 text-sm text-slate-200">{profile.role.replace(/_/g, ' ')}</dd></div>
                <div><dt className="text-xs text-slate-500">Organization</dt><dd className="mt-1 truncate text-sm text-slate-200">{profile.organizationName}</dd></div>
                <div><dt className="text-xs text-slate-500">Account created</dt><dd className="mt-1 text-sm text-slate-200">{formatDate(profile.createdAt)}</dd></div>
                <div><dt className="text-xs text-slate-500">Last sign-in</dt><dd className="mt-1 text-sm text-slate-200">{formatDate(profile.lastLoginAt)}</dd></div>
                <div><dt className="text-xs text-slate-500">Status</dt><dd className={`mt-1 text-sm ${profile.isActive ? 'text-emerald-300' : 'text-rose-300'}`}>{profile.isActive ? 'Active' : 'Inactive'}</dd></div>
              </dl>
              {user?.email && <p className="mt-5 border-t border-slate-700 pt-4 text-xs text-slate-500">Email, role, and sign-in identity are managed by your organization and Keycloak. Profile settings cannot change them.</p>}
            </CardContent>
          </Card>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" disabled={!profileChanged || profileSaving} onClick={resetProfileDraft}><RotateCcw className="mr-1 h-4 w-4" />Discard changes</Button>
            <Button type="submit" disabled={!profileChanged || profileSaving} icon={profileSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}>{profileSaving ? 'Saving…' : 'Save profile'}</Button>
          </div>
        </form>
      )}

      {tab === 'organization' && orgSettings && (
        <form onSubmit={(event) => void saveOrganization(event)} className="space-y-5">
          {!isOrganizationAdmin && <div className="rounded-lg border border-slate-700 bg-surface px-4 py-3 text-sm text-slate-300">Organization settings are read-only. Only organization administrators can make changes.</div>}
          <Card>
            <CardHeader><div><CardTitle>Workspace profile</CardTitle><p className="mt-1 text-xs text-slate-400">Organization-wide defaults and workspace identity.</p></div></CardHeader>
            <CardContent className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <label className={labelClass}>Organization name<input required minLength={2} maxLength={100} value={orgDraft.name} disabled={!isOrganizationAdmin} onChange={(event) => setOrgDraft((draft) => ({ ...draft, name: event.target.value }))} className={fieldClass} /></label>
              <label className={labelClass}>Workspace slug<div className="relative"><input readOnly value={orgSettings.slug} className={`${fieldClass} pr-10`} /><LockKeyhole className="absolute right-3 top-3.5 h-4 w-4 text-slate-500" aria-hidden="true" /></div><span className="mt-1 block text-xs font-normal text-slate-500">Read-only workspace identifier.</span></label>
              <label className={labelClass}>Default currency<select aria-label="Default currency" value={orgDraft.currency} disabled={!isOrganizationAdmin || !orgSettings.currencyEditable} onChange={(event) => setOrgDraft((draft) => ({ ...draft, currency: event.target.value }))} className={fieldClass}>{!CURRENCIES.includes(orgDraft.currency) && <option value={orgDraft.currency}>{orgDraft.currency}</option>}{CURRENCIES.map((currency) => <option key={currency} value={currency}>{currency}</option>)}</select>{orgSettings.currencyLockReason && <span className="mt-1 block text-xs font-normal text-amber-300">{orgSettings.currencyLockReason}</span>}</label>
              <label className={labelClass}>Timezone<input aria-label="Timezone" list="paypilot-timezones" value={orgDraft.timezone} disabled={!isOrganizationAdmin} onChange={(event) => setOrgDraft((draft) => ({ ...draft, timezone: event.target.value }))} className={fieldClass} placeholder="e.g. Asia/Kolkata" /><datalist id="paypilot-timezones">{[...new Set([...TIMEZONE_SUGGESTIONS, orgSettings.timezone])].map((timezone) => <option key={timezone} value={timezone} />)}</datalist><span className="mt-1 block text-xs font-normal text-slate-500">Use an IANA timezone identifier. Changes affect future operations and display only.</span></label>
              <div className="md:col-span-2 grid grid-cols-1 gap-4 border-t border-slate-700 pt-4 sm:grid-cols-2"><div><p className="text-xs text-slate-500">Workspace created</p><p className="mt-1 text-sm text-slate-200">{formatDate(orgSettings.createdAt)}</p></div><div><p className="text-xs text-slate-500">Workspace identifier</p><p className="mt-1 font-mono text-sm text-slate-200">{orgSettings.slug}</p></div></div>
            </CardContent>
          </Card>
          {needsRefresh && <div className="flex flex-col gap-3 rounded-lg border border-amber-800/70 bg-amber-950/30 p-4 text-sm text-amber-200 sm:flex-row sm:items-center sm:justify-between"><span>Another administrator saved settings while you were editing. Your unsaved values are preserved.</span><Button type="button" size="sm" variant="outline" onClick={() => void loadSettings()}>Reload latest settings</Button></div>}
          {isOrganizationAdmin && <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><Button type="button" variant="outline" disabled={!organizationChanged || orgSaving} onClick={resetOrganizationDraft}><RotateCcw className="mr-1 h-4 w-4" />Discard changes</Button><Button type="submit" disabled={!organizationChanged || orgSaving || !orgDraft.name.trim()} icon={orgSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}>{orgSaving ? 'Saving…' : 'Save organization'}</Button></div>}
        </form>
      )}

      {tab === 'security' && profile && (
        <div className="space-y-5">
          <Card>
            <CardHeader><div><CardTitle>Sign-in security</CardTitle><p className="mt-1 text-xs text-slate-400">Passwords and authentication methods are managed by Keycloak.</p></div><Shield className="h-5 w-5 text-brand-300" aria-hidden="true" /></CardHeader>
            <CardContent className="space-y-5">
              <div className="flex flex-col gap-4 border-b border-slate-700 pb-5 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-sm font-medium text-slate-100">Manage password</p><p className="mt-1 text-xs text-slate-400">Change your password in the identity provider. PayPilot never stores it.</p></div>{accountConsoleUrl ? <a href={accountConsoleUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-slate-600 px-3 text-sm font-medium text-slate-200 hover:bg-surface-raised">Open Keycloak <ExternalLink className="h-4 w-4" aria-hidden="true" /></a> : <Button type="button" variant="outline" onClick={() => void openAccountConsole()}>Manage password</Button>}</div>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-sm font-medium text-slate-100">MFA &amp; security methods</p><p className="mt-1 text-xs text-slate-400">Review authenticator apps, passkeys, and other methods supported by your organization.</p></div><Button type="button" variant="outline" onClick={() => void openAccountConsole()}>Manage security methods</Button></div>
              {consoleError && <p role="alert" className="rounded-lg border border-rose-900/70 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">{consoleError}</p>}
              {!accountConsoleUrl && <p className="border-t border-slate-700 pt-4 text-xs text-slate-500">Account Console opens through the configured Keycloak realm. If it is not enabled, configure VITE_KEYCLOAK_ACCOUNT_CONSOLE_URL or ask your administrator.</p>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Current account</CardTitle></CardHeader>
            <CardContent className="flex items-center gap-3"><UserAvatar avatarKey={profile.avatarKey} displayName={profile.displayName} email={profile.email} size="md" /><div><p className="text-sm font-medium text-slate-100">{profile.displayName || profile.username || initialsFor(null, profile.email)}</p><p className="mt-0.5 text-xs text-slate-400">{profile.email} · {profile.isActive ? 'Active' : 'Inactive'}</p></div></CardContent>
          </Card>
        </div>
      )}
    </div>
  );
};
