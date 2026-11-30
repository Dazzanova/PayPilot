import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, ChevronDown, LogOut, Menu, Shield, UserRound } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { UserAvatar } from '../profile/UserAvatar';

interface TopNavProps {
  onOpenMobileMenu: () => void;
}

const ORGANIZATION_ADMIN_ROLES = ['SUPER_ADMIN', 'ADMIN'];

export const TopNav: React.FC<TopNavProps> = ({ onOpenMobileMenu }) => {
  const navigate = useNavigate();
  const { user, organization, signOut } = useAuth();
  const [showUserMenu, setShowUserMenu] = useState(false);
  const isOrganizationAdmin = Boolean(user && ORGANIZATION_ADMIN_ROLES.includes(user.role));
  const displayName = user?.displayName || user?.username || user?.email?.split('@')[0] || 'Account';

  useEffect(() => {
    if (!showUserMenu) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowUserMenu(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [showUserMenu]);

  const goTo = (tab: 'profile' | 'security' | 'organization') => {
    setShowUserMenu(false);
    navigate(`/settings?tab=${tab}`);
  };

  const handleSignOut = async () => {
    try {
      await signOut();
      navigate('/login');
    } catch (error) {
      console.error('Sign out error:', error);
    }
  };

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-slate-700/70 bg-surface px-4 sm:px-6">
      <div className="flex min-w-0 items-center gap-3 sm:gap-4">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-surface-raised hover:text-slate-100 focus-visible:ring-2 focus-visible:ring-brand-400 lg:hidden"
          aria-label="Open navigation"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>
        <div className="min-w-0">
          <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-slate-500">Workspace</p>
          <p className="max-w-[min(42vw,22rem)] truncate text-sm font-semibold tracking-tight text-slate-100">
            {organization?.name ?? 'PayPilot'}
          </p>
        </div>
      </div>

      <div className="relative flex shrink-0 items-center border-l border-slate-700 pl-2 sm:pl-4">
        <button
          type="button"
          onClick={() => setShowUserMenu((visible) => !visible)}
          className="flex min-h-10 items-center gap-2 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-surface-raised focus-visible:ring-2 focus-visible:ring-brand-400 sm:gap-2.5 sm:px-2"
          aria-label={`Open user menu for ${displayName}`}
          aria-haspopup="menu"
          aria-expanded={showUserMenu}
        >
          <UserAvatar avatarKey={user?.avatarKey} displayName={user?.displayName} email={user?.email} size="sm" />
          <span className="hidden max-w-44 xl:block">
            <span className="block truncate text-xs font-medium text-slate-100">{displayName}</span>
            <span className="block text-[10px] text-slate-400">{user?.role.replace(/_/g, ' ') || 'Loading'}</span>
          </span>
          <ChevronDown className="hidden h-3.5 w-3.5 text-slate-500 xl:block" aria-hidden="true" />
        </button>

        {showUserMenu && (
          <>
            <button
              type="button"
              className="fixed inset-0 z-40 cursor-default"
              onClick={() => setShowUserMenu(false)}
              aria-label="Close user menu"
            />
            <div className="absolute right-0 top-full z-50 mt-2 w-[min(20rem,calc(100vw-1.5rem))] overflow-hidden rounded-xl border border-slate-700 bg-surface shadow-popover" role="menu" aria-label="Account menu">
              <div className="border-b border-slate-700 px-4 py-4">
                <div className="flex min-w-0 items-center gap-3">
                  <UserAvatar avatarKey={user?.avatarKey} displayName={user?.displayName} email={user?.email} size="md" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-100">{displayName}</p>
                    {user?.username && <p className="truncate text-xs text-slate-400">@{user.username}</p>}
                    <p className="truncate text-xs text-slate-400">{user?.email ?? '—'}</p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-brand-400/25 bg-brand-400/10 px-2.5 py-1 text-[10px] font-semibold text-brand-200">
                    {user?.role.replace(/_/g, ' ') || 'Loading'}
                  </span>
                  {user?.isActive ? (
                    <span className="inline-flex items-center gap-1 text-[10px] text-emerald-300"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />Active account</span>
                  ) : (
                    <span className="text-[10px] text-rose-300">Inactive account</span>
                  )}
                </div>
                {organization && <p className="mt-3 flex items-center gap-2 border-t border-slate-700 pt-3 text-xs text-slate-400"><Building2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{organization.name}</span></p>}
              </div>
              <div className="space-y-0.5 p-1.5">
                <button type="button" role="menuitem" className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm text-slate-300 hover:bg-surface-raised hover:text-slate-100" onClick={() => goTo('profile')}>
                  <UserRound className="h-4 w-4 text-slate-400" aria-hidden="true" />My profile
                </button>
                <button type="button" role="menuitem" className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm text-slate-300 hover:bg-surface-raised hover:text-slate-100" onClick={() => goTo('security')}>
                  <Shield className="h-4 w-4 text-slate-400" aria-hidden="true" />Account security
                </button>
                {isOrganizationAdmin && <button type="button" role="menuitem" className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm text-slate-300 hover:bg-surface-raised hover:text-slate-100" onClick={() => goTo('organization')}>
                  <Building2 className="h-4 w-4 text-slate-400" aria-hidden="true" />Organization settings
                </button>}
                <div className="my-1 border-t border-slate-700" />
                <button type="button" role="menuitem" className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm text-rose-300 hover:bg-rose-950/40" onClick={() => { setShowUserMenu(false); void handleSignOut(); }}>
                  <LogOut className="h-4 w-4" aria-hidden="true" />Sign out
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </header>
  );
};
