import { Request } from 'express';
import { UserRole } from '@prisma/client';
import type { VerifiedKeycloakIdentity } from '../middleware/auth';

export interface AuthenticatedUser {
  id: string;
  identityIssuer: string;
  identitySubject: string;
  email: string;
  displayName?: string | null;
  username?: string | null;
  avatarKey?: string | null;
  createdAt?: Date;
  lastLoginAt?: Date | null;
  role: UserRole;
  isActive: boolean;
  organizationId: string;
}

export interface OrganizationContext {
  id: string;
  name: string;
  slug: string;
  currency: string;
  timezone: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface AuthContext {
  user: AuthenticatedUser;
  organization: OrganizationContext;
}

export interface AuthenticatedRequest extends Request {
  auth?: AuthContext;
  verifiedIdentity?: VerifiedKeycloakIdentity;
}
