
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { getAccountProfile, getOrganizationSettings, updateAccountProfile, updateOrganizationSettings } from '../lib/accountSettings';
import { SettingsPage } from './SettingsPage';
import type { AccountProfile, OrganizationSettings } from '../types/accountSettings';

vi.mock('../contexts/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../lib/accountSettings', () => ({
  getAccountProfile: vi.fn(),
  getOrganizationSettings: vi.fn(),
  updateAccountProfile: vi.fn(),
  updateOrganizationSettings: vi.fn(),
}));
vi.mock('../lib/keycloak', () => ({ keycloak: { accountManagement: vi.fn() } }));

const profile: AccountProfile = {
  displayName: 'Alex Morgan',
  username: 'alex.morgan',
  avatarKey: 'avatar-01',
  email: 'alex@example.com',
  role: 'ADMIN',
  isActive: true,
  createdAt: '2025-01-01T00:00:00.000Z',
  lastLoginAt: '2026-11-30T09:30:00.000Z',
  organizationName: 'Northstar Payroll',
};
const organization: OrganizationSettings = {
  name: 'Northstar Payroll',
  slug: 'northstar',
  currency: 'USD',
  timezone: 'UTC',
  createdAt: '2024-05-01T00:00:00.000Z',
  updatedAt: '2026-11-30T10:00:00.000Z',
  currencyEditable: false,
  currencyLockReason: 'Currency is locked because payroll history exists.',
};
const refreshProfile = vi.fn().mockResolvedValue(true);

function renderSettings(role: string = 'ADMIN') {
  vi.mocked(useAuth).mockReturnValue({
    user: { id: 'user-1', email: profile.email, role, isActive: true, displayName: profile.displayName, username: profile.username, avatarKey: profile.avatarKey, createdAt: profile.createdAt, lastLoginAt: profile.lastLoginAt },
    organization: { id: 'private-id', name: organization.name, slug: organization.slug, currency: organization.currency, timezone: organization.timezone, createdAt: organization.createdAt, updatedAt: organization.updatedAt },
    refreshProfile,
  } as unknown as ReturnType<typeof useAuth>);
  return render(<MemoryRouter initialEntries={['/settings']}><SettingsPage /></MemoryRouter>);
}

beforeEach(() => {
  vi.clearAllMocks();
  refreshProfile.mockResolvedValue(true);
  vi.mocked(useAuth).mockReturnValue({
    user: { id: 'user-1', email: profile.email, role: 'ADMIN', isActive: true, displayName: profile.displayName, username: profile.username, avatarKey: profile.avatarKey, createdAt: profile.createdAt, lastLoginAt: profile.lastLoginAt },
    organization: { id: 'private-id', name: organization.name, slug: organization.slug, currency: organization.currency, timezone: organization.timezone, createdAt: organization.createdAt, updatedAt: organization.updatedAt },
    refreshProfile,
  } as unknown as ReturnType<typeof useAuth>);
  vi.mocked(getAccountProfile).mockResolvedValue({ profile });
  vi.mocked(getOrganizationSettings).mockResolvedValue({ settings: organization });
  vi.mocked(updateAccountProfile).mockResolvedValue({ profile: { ...profile, displayName: 'Alex M.', username: 'alex.m', avatarKey: 'avatar-03' } });
  vi.mocked(updateOrganizationSettings).mockResolvedValue({ settings: { ...organization, name: 'Northstar Group' } });
});

describe('SettingsPage profile and organization workflows', () => {
  it('shows eight selectable local avatars, previews a choice, and persists the profile', async () => {
    renderSettings();
    await screen.findByLabelText('Display name');
    const options = screen.getAllByRole('button', { name: /^Select avatar / });
    expect(options).toHaveLength(8);
    fireEvent.click(screen.getByRole('button', { name: 'Select avatar 3' }));
    expect(screen.getByRole('button', { name: 'Select avatar 3' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getAllByAltText('')).toHaveLength(9);

    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Alex M.' } });
    fireEvent.change(screen.getByLabelText('PayPilot username'), { target: { value: 'alex.m' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));

    await waitFor(() => expect(updateAccountProfile).toHaveBeenCalledWith({
      displayName: 'Alex M.', username: 'alex.m', avatarKey: 'avatar-03',
    }));
    expect(refreshProfile).toHaveBeenCalledOnce();
    expect((await screen.findByRole('status')).textContent).toContain('Profile saved');
  });

  it('keeps entered values and displays a duplicate username error', async () => {
    vi.mocked(updateAccountProfile).mockRejectedValueOnce({ message: 'That username is already used in this organization' });
    renderSettings();
    await screen.findByLabelText('PayPilot username');
    fireEvent.change(screen.getByLabelText('PayPilot username'), { target: { value: 'already.used' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));
    expect((await screen.findByRole('alert')).textContent).toContain('already used');
    expect((screen.getByLabelText('PayPilot username') as HTMLInputElement).value).toBe('already.used');
  });

  it('shows organization settings read-only to HR managers and hides currency editing after payroll history', async () => {
    renderSettings('HR_MANAGER');
    await screen.findByLabelText('Display name');
    fireEvent.click(screen.getByRole('button', { name: 'Organization' }));
    expect((await screen.findByLabelText('Organization name') as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText('Default currency') as HTMLSelectElement).disabled).toBe(true);
    expect(screen.getByText(/Currency is locked/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save organization' })).toBeNull();
    expect(screen.queryByText('private-id')).toBeNull();
  });

  it('requires confirmation before saving timezone changes and reports successful organization updates', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderSettings();
    await screen.findByLabelText('Display name');
    fireEvent.click(screen.getByRole('button', { name: 'Organization' }));
    fireEvent.change(await screen.findByLabelText('Organization name'), { target: { value: 'Northstar Group' } });
    fireEvent.change(screen.getByLabelText('Timezone'), { target: { value: 'Asia/Kolkata' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save organization' }));
    await waitFor(() => expect(confirmSpy).toHaveBeenCalledWith(expect.stringContaining('Historical timestamps will not be changed')));
    await waitFor(() => expect(updateOrganizationSettings).toHaveBeenCalledWith(expect.objectContaining({ timezone: 'Asia/Kolkata' })));
    expect((await screen.findByRole('status')).textContent).toContain('Organization settings saved');
    confirmSpy.mockRestore();
  });
});
