import { z } from 'zod';

export const AVATAR_KEYS = [
  'avatar-01',
  'avatar-02',
  'avatar-03',
  'avatar-04',
  'avatar-05',
  'avatar-06',
  'avatar-07',
  'avatar-08',
] as const;

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'Username must be at least 3 characters')
  .max(32, 'Username cannot exceed 32 characters')
  .regex(/^[a-z0-9](?:[a-z0-9._-]{1,30}[a-z0-9])$/, 'Use lowercase letters, numbers, periods, underscores, or hyphens; start and end with a letter or number');

export const profilePatchSchema = z.object({
  displayName: z.string().trim().min(1).max(80).optional(),
  username: usernameSchema.nullable().optional(),
  avatarKey: z.enum(AVATAR_KEYS).nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, {
  message: 'Provide at least one profile field to update',
});

function validTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const organizationSettingsPatchSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'Currency must be a three-letter ISO code').optional(),
  timezone: z.string().trim().min(1).max(100).refine(validTimezone, 'Use a valid IANA timezone').optional(),
  expectedUpdatedAt: z.string().datetime({ offset: true }),
}).strict().refine(({ name, currency, timezone }) =>
  name !== undefined || currency !== undefined || timezone !== undefined,
  { message: 'Provide at least one organization setting to update' }
);

export type ProfilePatchInput = z.infer<typeof profilePatchSchema>;
export type OrganizationSettingsPatchInput = z.infer<typeof organizationSettingsPatchSchema>;
