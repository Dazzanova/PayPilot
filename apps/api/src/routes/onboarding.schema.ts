import { z } from 'zod';

export const workspaceOnboardingSchema = z
  .object({
    organizationName: z.string().trim().min(2).max(100),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .min(3)
      .max(63)
      .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/, {
        message: 'Use lowercase letters, numbers, and single hyphens.',
      }),
  })
  .strict();

export const verifiedEmailSchema = z.string().trim().email().max(254);

export type WorkspaceOnboardingInput = z.infer<typeof workspaceOnboardingSchema>;
