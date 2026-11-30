import type { UserRole } from './index';

export type AvatarKey =
  | 'avatar-01'
  | 'avatar-02'
  | 'avatar-03'
  | 'avatar-04'
  | 'avatar-05'
  | 'avatar-06'
  | 'avatar-07'
  | 'avatar-08';

export interface AccountProfile {
  displayName: string | null;
  username: string | null;
  avatarKey: AvatarKey | null;
  email: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  organizationName: string;
}

export interface OrganizationSettings {
  name: string;
  slug: string;
  currency: string;
  timezone: string;
  createdAt: string;
  updatedAt: string;
  currencyEditable: boolean;
  currencyLockReason: string | null;
}
