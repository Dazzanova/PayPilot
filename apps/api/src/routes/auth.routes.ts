import { Router, Response } from 'express';
import { requireAuth, requireVerifiedIdentity } from '../middleware/auth';
import { AuthenticatedRequest } from '../types/auth';
import { config } from '../config/env';
import { prisma } from '../lib/prisma';
import { verifiedEmailSchema, workspaceOnboardingSchema } from './onboarding.schema';

export const authRouter = Router();

/**
 * GET /api/auth/me
 * Returns the authenticated user's profile, role, and organization information
 * 
 * This endpoint:
 * - Requires valid authentication (JWT token)
 * - Returns only safe, non-sensitive user profile data
 * - Provides the user's organization context and role
 * - Never exposes internal IDs that could be used to forge tenant context
 */
authRouter.post(
  '/onboarding',
  requireVerifiedIdentity,
  async (req: AuthenticatedRequest, res: Response, next) => {
    const input = workspaceOnboardingSchema.safeParse(req.body);

    if (!input.success) {
      res.status(400).json({
        success: false,
        error: {
          code: 'INVALID_ONBOARDING_DETAILS',
          message: 'Check the organization name and workspace address.',
          fields: input.error.flatten().fieldErrors,
        },
      });
      return;
    }

    const identity = req.verifiedIdentity;
    const parsedEmail = identity?.email ? verifiedEmailSchema.safeParse(identity.email) : null;
    const email = parsedEmail?.success ? parsedEmail.data.toLowerCase() : null;

    if (!identity || !email) {
      res.status(403).json({
        success: false,
        error: {
          code: 'EMAIL_REQUIRED',
          message: 'Your Keycloak account must have an email address before creating a workspace.',
        },
      });
      return;
    }

    if (config.NODE_ENV === 'production' && !identity.emailVerified) {
      res.status(403).json({
        success: false,
        error: {
          code: 'EMAIL_VERIFICATION_REQUIRED',
          message: 'Verify your email address before creating a workspace.',
        },
      });
      return;
    }

    try {
      const result = await prisma.$queryRaw<
        Array<{ outcome: string; organization_id: string | null; user_id: string | null }>
      >`
        SELECT outcome, organization_id, user_id
        FROM public.paypilot_provision_workspace(
          ${identity.issuer},
          ${identity.subject},
          ${email},
          ${input.data.organizationName},
          ${input.data.slug}
        )
      `;
      const outcome = result[0]?.outcome;

      if (outcome === 'created') {
        res.status(201).json({ success: true, data: { status: 'created' } });
        return;
      }

      if (outcome === 'identity_exists') {
        res.status(200).json({ success: true, data: { status: 'already_provisioned' } });
        return;
      }

      if (outcome === 'email_exists') {
        res.status(409).json({
          success: false,
          error: {
            code: 'EMAIL_ALREADY_IN_USE',
            message: 'This email is already associated with a PayPilot account. Sign in or contact your organization administrator.',
          },
        });
        return;
      }

      if (outcome === 'slug_exists') {
        res.status(409).json({
          success: false,
          error: {
            code: 'WORKSPACE_ADDRESS_TAKEN',
            message: 'That workspace address is already in use. Choose another one.',
          },
        });
        return;
      }

      throw new Error('Workspace provisioning returned an unexpected result');
    } catch (error) {
      next(error);
    }
  }
);

authRouter.get(
  '/me',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    if (!req.auth) {
      res.status(401).json({
        success: false,
        error: {
          code: 'NOT_AUTHENTICATED',
          message: 'Authentication required',
        },
      });
      return;
    }

    res.json({
      success: true,
      data: {
        user: {
          id: req.auth.user.id,
          email: req.auth.user.email,
          displayName: req.auth.user.displayName ?? null,
          username: req.auth.user.username ?? null,
          avatarKey: req.auth.user.avatarKey ?? null,
          createdAt: req.auth.user.createdAt?.toISOString() ?? null,
          lastLoginAt: req.auth.user.lastLoginAt?.toISOString() ?? null,
          role: req.auth.user.role,
          isActive: req.auth.user.isActive,
        },
        organization: {
          id: req.auth.organization.id,
          name: req.auth.organization.name,
          slug: req.auth.organization.slug,
          currency: req.auth.organization.currency,
          timezone: req.auth.organization.timezone,
          createdAt: req.auth.organization.createdAt?.toISOString() ?? null,
          updatedAt: req.auth.organization.updatedAt?.toISOString() ?? null,
        },
      },
    });
  }
);
