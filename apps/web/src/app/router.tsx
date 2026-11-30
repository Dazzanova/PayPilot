import { createBrowserRouter, Navigate } from 'react-router-dom';
import { lazy, Suspense } from 'react';
import { ProtectedRoute } from '../components/auth/ProtectedRoute';
import { AppLayout } from '../components/layout/AppLayout';
import { LoginPage } from '../pages/LoginPage';
import { OnboardingPage } from '../pages/OnboardingPage';
import { NotFoundPage } from '../pages/NotFoundPage';

const HR_ROLES = ['SUPER_ADMIN', 'ADMIN', 'HR_MANAGER'] as const;
const PAYROLL_READ_ROLES = [...HR_ROLES, 'MANAGER'] as const;

// Lazy load pages for code splitting
const HomeDashboardPage = lazy(() => import('../pages/HomeDashboardPage').then(m => ({ default: m.HomeDashboardPage })));
const EmployeesPage = lazy(() => import('../pages/EmployeesPage').then(m => ({ default: m.EmployeesPage })));
const AttendancePage = lazy(() => import('../pages/AttendancePage').then(m => ({ default: m.AttendancePage })));
const LeavePage = lazy(() => import('../pages/LeavePage').then(m => ({ default: m.LeavePage })));
const PayrollPage = lazy(() => import('../pages/PayrollPage').then(m => ({ default: m.PayrollPage })));
const PayrollImportsPage = lazy(() => import('../pages/PayrollImportsPage').then(m => ({ default: m.PayrollImportsPage })));
const PayrollImportDetailPage = lazy(() => import('../pages/PayrollImportDetailPage').then(m => ({ default: m.PayrollImportDetailPage })));
const PayrollRunDetailPage = lazy(() => import('../pages/PayrollRunDetailPage').then(m => ({ default: m.PayrollRunDetailPage })));
const PayrollReconciliationPage = lazy(() => import('../pages/PayrollReconciliationPage').then(m => ({ default: m.PayrollReconciliationPage })));
const MyPayslipsPage = lazy(() => import('../pages/MyPayslipsPage').then(m => ({ default: m.MyPayslipsPage })));
const PayrollSettingsPage = lazy(() => import('../pages/PayrollSettingsPage').then(m => ({ default: m.PayrollSettingsPage })));
const DepartmentsPage = lazy(() => import('../pages/DepartmentsPage').then(m => ({ default: m.DepartmentsPage })));
const SettingsPage = lazy(() => import('../pages/SettingsPage').then(m => ({ default: m.SettingsPage })));

const LoadingFallback = () => (
  <div className="flex items-center justify-center h-screen">
    <div className="animate-spin w-8 h-8 border-4 border-brand-200 border-t-brand-600 rounded-full" />
  </div>
);

export const router = createBrowserRouter([
  {
    path: '/login',
    element: <LoginPage />,
  },
  {
    path: '/onboarding',
    element: <OnboardingPage />,
  },
  {
    path: '/',
    element: (
      <ProtectedRoute>
        <AppLayout />
      </ProtectedRoute>
    ),
    children: [
      {
        index: true,
        element: (
          <Suspense fallback={<LoadingFallback />}>
            <HomeDashboardPage />
          </Suspense>
        ),
      },
      {
        path: 'employees',
        element: (
          <Suspense fallback={<LoadingFallback />}>
            <ProtectedRoute allowedRoles={HR_ROLES}><EmployeesPage /></ProtectedRoute>
          </Suspense>
        ),
      },
      {
        path: 'attendance',
        element: (
          <Suspense fallback={<LoadingFallback />}>
            <AttendancePage />
          </Suspense>
        ),
      },
      {
        path: 'leave',
        element: (
          <Suspense fallback={<LoadingFallback />}>
            <LeavePage />
          </Suspense>
        ),
      },
      {
        path: 'payroll',
        element: (
          <Suspense fallback={<LoadingFallback />}>
            <ProtectedRoute allowedRoles={PAYROLL_READ_ROLES}><PayrollPage /></ProtectedRoute>
          </Suspense>
        ),
      },
      {
        path: 'payroll/imports',
        element: (
          <Suspense fallback={<LoadingFallback />}>
            <ProtectedRoute allowedRoles={HR_ROLES}><PayrollImportsPage /></ProtectedRoute>
          </Suspense>
        ),
      },
      {
        path: 'payroll/imports/:id',
        element: (
          <Suspense fallback={<LoadingFallback />}>
            <ProtectedRoute allowedRoles={HR_ROLES}><PayrollImportDetailPage /></ProtectedRoute>
          </Suspense>
        ),
      },
      {
        path: 'payroll/reconciliation',
        element: (
          <Suspense fallback={<LoadingFallback />}>
            <ProtectedRoute allowedRoles={HR_ROLES}><PayrollReconciliationPage /></ProtectedRoute>
          </Suspense>
        ),
      },
      {
        path: 'payroll/runs/:id',
        element: (
          <Suspense fallback={<LoadingFallback />}>
            <ProtectedRoute allowedRoles={PAYROLL_READ_ROLES}><PayrollRunDetailPage /></ProtectedRoute>
          </Suspense>
        ),
      },
      {
        path: 'payroll/my-payslips',
        element: (
          <Suspense fallback={<LoadingFallback />}>
            <MyPayslipsPage />
          </Suspense>
        ),
      },
      {
        path: 'payroll/settings',
        element: (
          <Suspense fallback={<LoadingFallback />}>
            <ProtectedRoute allowedRoles={HR_ROLES}><PayrollSettingsPage /></ProtectedRoute>
          </Suspense>
        ),
      },
      {
        path: 'payroll/deduction-rules',
        element: <Navigate to="/payroll/settings?tab=deductions" replace />,
      },
      {
        path: 'departments',
        element: (
          <Suspense fallback={<LoadingFallback />}>
            <ProtectedRoute allowedRoles={HR_ROLES}><DepartmentsPage /></ProtectedRoute>
          </Suspense>
        ),
      },
      {
        path: 'settings',
        element: (
          <Suspense fallback={<LoadingFallback />}>
            <ProtectedRoute allowedRoles={HR_ROLES}><SettingsPage /></ProtectedRoute>
          </Suspense>
        ),
      },
      {
        path: '*',
        element: <NotFoundPage />,
      },
    ],
  },
]);
