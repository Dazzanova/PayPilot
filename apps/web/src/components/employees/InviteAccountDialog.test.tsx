import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InviteAccountDialog } from './InviteAccountDialog';
import { inviteEmployee } from '../../lib/employees';
import type { EmployeeDto, EmployeeInviteResult } from '../../types';

vi.mock('../../lib/employees', () => ({
  inviteEmployee: vi.fn(),
}));

const employee: EmployeeDto = {
  id: 'employee-1',
  employeeNumber: 'PP-1001',
  firstName: 'Avery',
  lastName: 'Stone',
  email: 'avery@example.com',
  phone: null,
  jobTitle: 'Analyst',
  employmentType: 'FULL_TIME',
  status: 'ACTIVE',
  joinedAt: '2025-01-01',
  baseSalary: '72000.00',
  state: null,
  pfApplicable: false,
  esiApplicable: false,
  departmentId: null,
  departmentName: null,
  officeLocationId: null,
  userId: null,
  accountEmail: null,
  accountRole: null,
  accountActive: null,
  managerId: null,
  managerName: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
};

function inviteResult(temporaryPassword: string | null): EmployeeInviteResult {
  return {
    employee,
    account: {
      userId: 'user-1',
      email: employee.email,
      role: 'EMPLOYEE',
      temporaryPassword,
    },
  };
}

describe('InviteAccountDialog', () => {
  beforeEach(() => {
    vi.mocked(inviteEmployee).mockReset();
  });

  it('creates an account, displays the one-time password, then refreshes on close', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onInvited = vi.fn();
    vi.mocked(inviteEmployee).mockResolvedValue(inviteResult('one-time-secret'));

    render(
      <InviteAccountDialog employee={employee} onClose={onClose} onInvited={onInvited} />
    );

    await user.click(screen.getByRole('button', { name: 'Send invite' }));

    expect(inviteEmployee).toHaveBeenCalledWith('employee-1', { role: 'EMPLOYEE' });
    expect(screen.getByRole('dialog', { name: 'Account created' })).toBeTruthy();
    expect(screen.getByText('one-time-secret')).toBeTruthy();
    expect(screen.getByText(/shown once/i)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Done' }));

    expect(onInvited).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('links an existing account without exposing or changing a password', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onInvited = vi.fn();
    vi.mocked(inviteEmployee).mockResolvedValue(inviteResult(null));

    render(
      <InviteAccountDialog employee={employee} onClose={onClose} onInvited={onInvited} />
    );

    await user.selectOptions(screen.getByLabelText('Account role'), 'MANAGER');
    await user.click(screen.getByRole('button', { name: 'Send invite' }));

    expect(inviteEmployee).toHaveBeenCalledWith('employee-1', { role: 'MANAGER' });
    expect(screen.getByRole('dialog', { name: 'Account linked' })).toBeTruthy();
    expect(screen.getByText(/linked to an existing sign-in account/i)).toBeTruthy();
    expect(screen.queryByText('Temporary password')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(onInvited).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
