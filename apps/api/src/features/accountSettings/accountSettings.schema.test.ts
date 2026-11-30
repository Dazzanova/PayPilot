import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AVATAR_KEYS,
  organizationSettingsPatchSchema,
  profilePatchSchema,
  usernameSchema,
} from './accountSettings.schema';

describe('account profile validation', () => {
  it('normalizes valid usernames and enforces the documented format', () => {
    assert.equal(usernameSchema.parse('  Pay.Pilot_1  '), 'pay.pilot_1');
    for (const value of ['ab', '-invalid', 'invalid-', 'with space', 'x'.repeat(33)]) {
      assert.equal(usernameSchema.safeParse(value).success, false, value);
    }
  });

  it('allows exactly the eight stable avatar keys and null fallback', () => {
    assert.equal(AVATAR_KEYS.length, 8);
    assert.equal(profilePatchSchema.safeParse({ avatarKey: 'avatar-08' }).success, true);
    assert.equal(profilePatchSchema.safeParse({ avatarKey: null }).success, true);
    assert.equal(profilePatchSchema.safeParse({ avatarKey: 'remote-image-url' }).success, false);
  });

  it('rejects identity, role, account status, and tenant overrides', () => {
    for (const field of ['email', 'role', 'isActive', 'identityIssuer', 'identitySubject', 'organizationId']) {
      assert.equal(profilePatchSchema.safeParse({ [field]: 'attacker-value' }).success, false, field);
    }
    assert.equal(profilePatchSchema.safeParse({}).success, false);
  });
});

describe('organization settings validation', () => {
  const expectedUpdatedAt = '2026-11-30T10:00:00.000Z';

  it('normalizes currency and accepts valid IANA timezone identifiers', () => {
    const result = organizationSettingsPatchSchema.parse({
      currency: ' inr ',
      timezone: 'Asia/Kolkata',
      expectedUpdatedAt,
    });
    assert.equal(result.currency, 'INR');
    assert.equal(result.timezone, 'Asia/Kolkata');
  });

  it('rejects invalid timezones, malformed currency, slug changes, and missing update timestamps', () => {
    assert.equal(organizationSettingsPatchSchema.safeParse({ timezone: 'Mars/Olympus', expectedUpdatedAt }).success, false);
    assert.equal(organizationSettingsPatchSchema.safeParse({ currency: 'US', expectedUpdatedAt }).success, false);
    assert.equal(organizationSettingsPatchSchema.safeParse({ slug: 'new-slug', expectedUpdatedAt }).success, false);
    assert.equal(organizationSettingsPatchSchema.safeParse({ name: 'New Name' }).success, false);
  });
});
