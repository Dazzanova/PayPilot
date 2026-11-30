import React from 'react';
import type { AvatarKey } from '../../types/accountSettings';
import { cn } from '../../lib/utils';

const AVATAR_SOURCES: Record<AvatarKey, string> = {
  'avatar-01': '/avatars/avatar-01.svg',
  'avatar-02': '/avatars/avatar-02.svg',
  'avatar-03': '/avatars/avatar-03.svg',
  'avatar-04': '/avatars/avatar-04.svg',
  'avatar-05': '/avatars/avatar-05.svg',
  'avatar-06': '/avatars/avatar-06.svg',
  'avatar-07': '/avatars/avatar-07.svg',
  'avatar-08': '/avatars/avatar-08.svg',
};

const SIZE_CLASSES = {
  sm: 'h-8 w-8',
  md: 'h-12 w-12',
  lg: 'h-20 w-20',
} as const;

export function initialsFor(name?: string | null, email?: string | null): string {
  const value = name?.trim() || email?.split('@')[0] || '';
  const parts = value.split(/[\s._-]+/).filter(Boolean);
  return parts.length > 1
    ? `${parts[0][0]}${parts[1][0]}`.toUpperCase()
    : value.slice(0, 2).toUpperCase() || '??';
}

export const UserAvatar: React.FC<{
  avatarKey?: AvatarKey | null;
  displayName?: string | null;
  email?: string | null;
  size?: keyof typeof SIZE_CLASSES;
  className?: string;
}> = ({ avatarKey, displayName, email, size = 'md', className }) => (
  <span
    className={cn('inline-grid shrink-0 place-items-center overflow-hidden rounded-full border border-slate-600 bg-surface-raised text-sm font-semibold text-slate-100', SIZE_CLASSES[size], className)}
    aria-hidden="true"
  >
    {avatarKey ? (
      <img src={AVATAR_SOURCES[avatarKey]} alt="" className="h-full w-full object-cover" />
    ) : (
      <span>{initialsFor(displayName, email)}</span>
    )}
  </span>
);
