import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  Banknote,
  Building2,
  CalendarCheck,
  CalendarOff,
  FileUp,
  LayoutDashboard,
  Receipt,
  Scale,
  ShieldCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { useAuth } from '../../contexts/AuthContext';

const HR_ROLES = ['SUPER_ADMIN', 'ADMIN', 'HR_MANAGER'] as const;
const PAYROLL_READ_ROLES = [...HR_ROLES, 'MANAGER'] as const;

type NavItem = {
  label: string;
  path: string;
  icon: React.ElementType;
  allowedRoles?: readonly string[];
};

type NavSection = {
  label: string;
  items: NavItem[];
};

const navSections: NavSection[] = [
  {
    label: 'Overview',
    items: [{ label: 'Dashboard', path: '/', icon: LayoutDashboard }],
  },
  {
    label: 'People',
    items: [
      { label: 'Employees', path: '/employees', icon: Users, allowedRoles: HR_ROLES },
      { label: 'Departments', path: '/departments', icon: Building2, allowedRoles: HR_ROLES },
    ],
  },
  {
    label: 'Operations',
    items: [
      { label: 'Attendance', path: '/attendance', icon: CalendarCheck },
      { label: 'Leave', path: '/leave', icon: CalendarOff },
    ],
  },
  {
    label: 'Pay',
    items: [
      { label: 'Payroll', path: '/payroll', icon: Banknote, allowedRoles: PAYROLL_READ_ROLES },
      { label: 'My payslips', path: '/payroll/my-payslips', icon: Receipt },
      { label: 'Payroll imports', path: '/payroll/imports', icon: FileUp, allowedRoles: HR_ROLES },
      { label: 'Reconciliation', path: '/payroll/reconciliation', icon: Scale, allowedRoles: HR_ROLES },
      { label: 'Payroll settings', path: '/payroll/settings', icon: Wallet, allowedRoles: HR_ROLES },
    ],
  },
  {
    label: 'Administration',
    items: [{ label: 'Settings', path: '/settings', icon: ShieldCheck, allowedRoles: HR_ROLES }],
  },
];

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ isOpen, onClose }) => {
  const { user } = useAuth();
  const visibleSections = navSections
    .map((section) => ({
      ...section,
      items: section.items.filter(
        (item) => !item.allowedRoles || (user && item.allowedRoles.includes(user.role))
      ),
    }))
    .filter((section) => section.items.length > 0);

  return (
    <>
      {isOpen && (
        <button
          type="button"
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm lg:hidden"
          onClick={onClose}
          aria-label="Close navigation"
        />
      )}

      <aside
        aria-label="Primary navigation"
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex w-[248px] flex-col border-r border-slate-200 bg-sidebar text-slate-300 transition-transform duration-200 ease-out lg:static lg:translate-x-0',
          isOpen ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
          <NavLink to="/" className="group flex items-center gap-3" onClick={onClose}>
            <div className="grid h-9 w-9 place-items-center rounded-lg bg-brand-600 transition-colors group-hover:bg-brand-500">
              <img className="h-7 w-7" src="/paypilot-mark.svg" alt="" />
            </div>
            <div>
              <div className="text-sm font-semibold tracking-tight text-white">PayPilot</div>
              <div className="mt-0.5 text-[10px] font-medium uppercase tracking-[0.14em] text-slate-400">
                HRMS &amp; Payroll
              </div>
            </div>
          </NavLink>

          <button
            type="button"
            className="grid h-10 w-10 place-items-center rounded-lg text-slate-400 hover:bg-sidebar-raised hover:text-white focus-visible:ring-2 focus-visible:ring-brand-400 lg:hidden"
            onClick={onClose}
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <nav className="dark-scrollbar flex-1 space-y-5 overflow-y-auto px-3 py-5">
          {visibleSections.map((section) => (
            <section key={section.label} aria-label={section.label}>
              <h2 className="px-3 pb-2 text-[10px] font-semibold tracking-wide text-slate-500">
                {section.label}
              </h2>
              <div className="space-y-1">
                {section.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.path}
                      to={item.path}
                      onClick={onClose}
                      end={item.path === '/' || item.path === '/payroll'}
                      className={({ isActive }) =>
                        cn(
                          'group relative flex min-h-9 items-center gap-3 rounded-md px-3 text-[13px] font-medium transition-colors',
                          isActive
                            ? 'bg-sidebar-raised text-slate-100 before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-brand-400'
                            : 'text-slate-400 hover:bg-sidebar-raised/70 hover:text-slate-100'
                        )
                      }
                    >
                      <Icon className="h-[17px] w-[17px] shrink-0 opacity-85" aria-hidden="true" />
                      <span>{item.label}</span>
                    </NavLink>
                  );
                })}
              </div>
            </section>
          ))}
        </nav>

        <div className="m-3 border-t border-slate-200 px-3 pt-4">
          <div className="mb-1.5 flex items-center gap-2 text-[11px] font-semibold text-slate-200">
            <ShieldCheck className="h-3.5 w-3.5 text-brand-400" aria-hidden="true" />
            <span>{user?.role.replace(/_/g, ' ') ?? 'No role'}</span>
          </div>
          <p className="truncate text-[11px] leading-5 text-slate-400">
            {user?.email ?? 'Not signed in'}
          </p>
        </div>
      </aside>
    </>
  );
};
