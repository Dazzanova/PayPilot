import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Building, CheckCircle2, LogOut, Menu, Settings } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';

interface TopNavProps {
  onOpenMobileMenu: () => void;
}

const HR_ROLES = ['SUPER_ADMIN', 'ADMIN', 'HR_MANAGER'];

const pageTitles: Record<string, { title: string; subtitle: string }> = {
  '/': { title: 'Dashboard', subtitle: 'A live view of your people and daily operations' },
  '/employees': { title: 'Employees', subtitle: 'People, roles, and account access' },
  '/attendance': { title: 'Attendance', subtitle: 'Daily presence and time records' },
  '/leave': { title: 'Leave', subtitle: 'Requests, balances, and approvals' },
  '/payroll': { title: 'Payroll', subtitle: 'Payroll runs and payment status' },
  '/payroll/imports': { title: 'Payroll imports', subtitle: 'Upload registers and review validation' },
  '/payroll/imports/:id': { title: 'Import detail', subtitle: 'Records, findings, and exceptions' },
  '/payroll/runs/:id': { title: 'Payroll run', subtitle: 'Run totals, payslips, and lifecycle' },
  '/payroll/my-payslips': { title: 'My payslips', subtitle: 'Your pay history and deductions' },
  '/payroll/settings': { title: 'Payroll settings', subtitle: 'Deductions and statutory rates' },
  '/departments': { title: 'Departments', subtitle: 'Organization structure and teams' },
  '/settings': { title: 'Settings', subtitle: 'Organization and system information' },
};

export const TopNav: React.FC<TopNavProps> = ({ onOpenMobileMenu }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, organization, signOut } = useAuth();
  const [showUserMenu, setShowUserMenu] = useState(false);
  const isHr = Boolean(user && HR_ROLES.includes(user.role));

  useEffect(() => {
    if (!showUserMenu) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowUserMenu(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [showUserMenu]);

  const currentInfo =
    pageTitles[location.pathname] ||
    (location.pathname.startsWith('/payroll/imports/')
      ? pageTitles['/payroll/imports/:id']
      : undefined) ||
    (location.pathname.startsWith('/payroll/runs/')
      ? pageTitles['/payroll/runs/:id']
      : undefined) || { title: 'PayPilot', subtitle: 'People operations and payroll' };

  const handleSignOut = async () => {
    try {
      await signOut();
      navigate('/login');
    } catch (error) {
      console.error('Sign out error:', error);
    }
  };

  const getUserInitials = () => {
    if (!user?.email) return '??';
    const parts = user.email.split('@')[0].split('.');
    return parts.length >= 2
      ? (parts[0][0] + parts[1][0]).toUpperCase()
      : user.email.slice(0, 2).toUpperCase();
  };

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-surface px-3 backdrop-blur sm:px-6">
      <div className="flex min-w-0 items-center gap-3 sm:gap-4">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-surface-raised hover:text-slate-800 focus-visible:ring-2 focus-visible:ring-brand-400 lg:hidden"
          aria-label="Open navigation"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>
        <div className="min-w-0">
          <h1 className="truncate text-sm font-semibold tracking-tight text-slate-900 sm:text-base">
            {currentInfo.title}
          </h1>
          <p className="hidden truncate text-[11px] text-slate-500 md:block">
            {currentInfo.subtitle}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 sm:gap-4">
        {organization && (
          <div className="hidden min-w-0 items-center gap-2.5 rounded-lg border border-slate-300 bg-surface-muted px-3 py-1.5 sm:flex">
            <Building className="h-4 w-4 shrink-0 text-brand-400" aria-hidden="true" />
            <div className="min-w-0 text-left">
              <span className="block max-w-40 truncate text-xs font-medium text-slate-800">
                {organization.name}
              </span>
              <span className="block truncate text-[10px] leading-4 text-slate-500">
                {organization.slug}
              </span>
            </div>
          </div>
        )}

        <div className="relative flex items-center border-l border-slate-300 pl-2 sm:pl-4">
          <button
            type="button"
            onClick={() => setShowUserMenu((visible) => !visible)}
            className="flex min-h-10 items-center gap-2 rounded-lg px-1.5 py-1 transition-colors hover:bg-surface-raised focus-visible:ring-2 focus-visible:ring-brand-400 sm:gap-2.5 sm:px-2"
            aria-label="Open user menu"
            aria-haspopup="true"
            aria-expanded={showUserMenu}
          >
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-brand-300/30 bg-brand-100 text-xs font-semibold text-brand-300">
              {getUserInitials()}
            </span>
            <span className="hidden max-w-44 text-left xl:block">
              <span className="flex items-center gap-1 text-xs font-medium text-slate-800">
                {user?.email?.split('@')[0] || 'User'}
                {user?.isActive && (
                  <CheckCircle2 className="h-3 w-3 text-emerald-500" aria-label="Active account" />
                )}
              </span>
              <span className="block text-[10px] text-slate-500">
                {user?.role.replace(/_/g, ' ') || 'Loading'}
              </span>
            </span>
          </button>

          {showUserMenu && (
            <>
              <button
                type="button"
                className="fixed inset-0 z-40 cursor-default"
                onClick={() => setShowUserMenu(false)}
                aria-label="Close user menu"
              />
              <div

                className="absolute right-0 top-full z-50 mt-2 w-[min(18rem,calc(100vw-1.5rem))] overflow-hidden rounded-xl border border-slate-300 bg-surface shadow-popover"
              >
                <div className="border-b border-slate-200 px-4 py-3.5">
                  <p className="truncate text-sm font-medium text-slate-900">{user?.email || 'User'}</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {user?.role.replace(/_/g, ' ') || 'Loading'}
                  </p>
                  {organization && (
                    <p className="mt-2 truncate border-t border-slate-200 pt-2 text-xs text-slate-500">
                      {organization.name}
                    </p>
                  )}
                </div>
                <div className="p-1.5">
                  {isHr && (
                    <button
                      type="button"
                      className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm text-slate-600 hover:bg-surface-raised hover:text-slate-900"
                      onClick={() => {
                        setShowUserMenu(false);
                        navigate('/settings');
                      }}
                    >
                      <Settings className="h-4 w-4 text-slate-400" aria-hidden="true" />
                      Organization settings
                    </button>
                  )}
                  <button
                    type="button"
                    className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm text-rose-600 hover:bg-rose-50"
                    onClick={() => {
                      setShowUserMenu(false);
                      void handleSignOut();
                    }}
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    Sign out
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </header>
  );
};
