
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { TopNav } from './TopNav';

vi.mock('../../contexts/AuthContext', () => ({ useAuth: vi.fn() }));

function renderNav(role: string) {
  vi.mocked(useAuth).mockReturnValue({
    user: {
      id: 'user-1', email: 'jordan@example.com', role, isActive: true,
      displayName: 'Jordan Lee', username: 'jordan.lee', avatarKey: 'avatar-05',
      createdAt: null, lastLoginAt: null,
    },
    organization: { id: 'not-for-display', name: 'Northstar', slug: 'northstar', currency: 'USD', timezone: 'UTC', createdAt: null, updatedAt: null },
    signOut: vi.fn(),
  } as unknown as ReturnType<typeof useAuth>);
  return render(<MemoryRouter><TopNav onOpenMobileMenu={vi.fn()} /></MemoryRouter>);
}

beforeEach(() => vi.clearAllMocks());

describe('TopNav account menu', () => {
  it('shows the selected local avatar and profile identity, with organization settings for admins', () => {
    renderNav('ADMIN');
    fireEvent.click(screen.getByRole('button', { name: 'Open user menu for Jordan Lee' }));
    expect(within(screen.getByRole('menu', { name: 'Account menu' })).getByText('Jordan Lee')).toBeTruthy();
    expect(screen.getByText('@jordan.lee')).toBeTruthy();
    expect(screen.getByText('jordan@example.com')).toBeTruthy();
    expect(within(screen.getByRole('menu', { name: 'Account menu' })).getByText('Northstar')).toBeTruthy();
    const profileMenu = screen.getByRole('menu', { name: 'Account menu' });
    expect(screen.getByRole('menuitem', { name: 'My profile' }).className).toContain('text-slate-600');
    expect(screen.getByRole('menuitem', { name: 'Account security' }).className).toContain('text-slate-600');
    expect(screen.getByRole('menuitem', { name: 'Organization settings' }).className).toContain('text-slate-600');
    expect(screen.getByRole('menuitem', { name: 'Sign out' }).className).toContain('text-rose-800');
    expect(within(profileMenu).getByText('ADMIN').className).toContain('text-brand-800');
    expect(screen.getByText('Active account').className).toContain('text-emerald-800');
    expect(document.querySelector('img[src="/avatars/avatar-05.svg"]')).toBeTruthy();
  });

  it('does not expose organization administration to HR managers', () => {
    renderNav('HR_MANAGER');
    fireEvent.click(screen.getByRole('button', { name: 'Open user menu for Jordan Lee' }));
    expect(screen.getByRole('menuitem', { name: 'My profile' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Organization settings' })).toBeNull();
  });
});
