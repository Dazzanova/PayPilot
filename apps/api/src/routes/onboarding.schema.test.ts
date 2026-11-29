import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { verifiedEmailSchema, workspaceOnboardingSchema } from './onboarding.schema';

describe('workspace onboarding input', () => {
  it('trims the organization name and normalizes the slug', () => {
    assert.deepEqual(
      workspaceOnboardingSchema.parse({
        organizationName: '  Northstar Studio  ',
        slug: '  NorthStar-Works  ',
      }),
      { organizationName: 'Northstar Studio', slug: 'northstar-works' }
    );
  });

  it('accepts only a usable email claim for provisioning', () => {
    assert.equal(verifiedEmailSchema.safeParse('  founder@example.test  ').success, true);
    assert.equal(verifiedEmailSchema.safeParse('not-an-email').success, false);
  });

  it('rejects malformed slugs and short organization names', () => {
    assert.equal(
      workspaceOnboardingSchema.safeParse({ organizationName: 'A', slug: 'bad slug' }).success,
      false
    );
  });

  it('rejects client-supplied identity, role, or organization identifiers', () => {
    assert.equal(
      workspaceOnboardingSchema.safeParse({
        organizationName: 'Northstar Studio',
        slug: 'northstar-studio',
        role: 'SUPER_ADMIN',
        organizationId: 'another-tenant',
        email: 'spoofed@example.com',
      }).success,
      false
    );
  });
});
