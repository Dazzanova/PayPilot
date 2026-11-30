import { api } from './api';
import type { AccountProfile, OrganizationSettings } from '../types/accountSettings';

export function getAccountProfile() {
  return api.get<{ profile: AccountProfile }>('/profile/me');
}

export function updateAccountProfile(input: {
  displayName?: string;
  username?: string | null;
  avatarKey?: AccountProfile['avatarKey'];
}) {
  return api.patch<{ profile: AccountProfile }>('/profile/me', input);
}

export function getOrganizationSettings() {
  return api.get<{ settings: OrganizationSettings }>('/organization/settings');
}

export function updateOrganizationSettings(input: {
  name?: string;
  currency?: string;
  timezone?: string;
  expectedUpdatedAt: string;
}) {
  return api.patch<{ settings: OrganizationSettings }>('/organization/settings', input);
}
