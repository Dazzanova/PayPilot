import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient, UserRole } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { withOrganizationContext } from '../lib/tenant';
import { loadAuthContext, AuthenticationError } from '../middleware/auth';

const dbIntegration = process.env.RUN_DB_INTEGRATION === '1';
const describeDb = dbIntegration ? describe : describe.skip;
const issuer = process.env.KEYCLOAK_ISSUER || 'http://localhost:8080/realms/paypilot';
const subject = 'workspace-onboarding-integration-identity';
const email = 'workspace-onboarding-integration@example.test';
const slug = 'workspace-onboarding-integration';
const collisionSlug = 'workspace-onboarding-slug-collision';
const concurrentSlug = 'workspace-onboarding-concurrent';
const organizationId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const otherOrganizationId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

let adminPrisma: PrismaClient;

interface ProvisioningResult {
  outcome: string;
  organization_id: string | null;
  user_id: string | null;
}

async function provision(
  identitySubject: string,
  identityEmail: string,
  organizationName: string,
  organizationSlug: string
): Promise<ProvisioningResult> {
  const rows = await prisma.$queryRaw<ProvisioningResult[]>`
    SELECT outcome, organization_id, user_id
    FROM public.paypilot_provision_workspace(
      ${issuer}, ${identitySubject}, ${identityEmail}, ${organizationName}, ${organizationSlug}
    )
  `;
  return rows[0];
}

before(async () => {
  if (!dbIntegration) return;
  if (!process.env.DIRECT_URL) throw new Error('DIRECT_URL is required for onboarding integration tests');

  adminPrisma = new PrismaClient({ datasources: { db: { url: process.env.DIRECT_URL } } });
  await adminPrisma.organization.deleteMany({ where: { slug: { in: [slug, collisionSlug, concurrentSlug, 'workspace-onboarding-other'] } } });
  await adminPrisma.user.deleteMany({ where: { email: { in: [email, 'workspace-onboarding-existing@example.test', 'workspace-onboarding-concurrent@example.test'] } } });
  await adminPrisma.organization.upsert({
    where: { id: organizationId },
    update: {},
    create: { id: organizationId, name: 'Onboarding Integration Tenant', slug: collisionSlug },
  });
  await adminPrisma.organization.upsert({
    where: { id: otherOrganizationId },
    update: {},
    create: { id: otherOrganizationId, name: 'Other Onboarding Tenant', slug: 'workspace-onboarding-other' },
  });
  await adminPrisma.user.create({
    data: {
      organizationId,
      email: 'workspace-onboarding-existing@example.test',
      role: UserRole.EMPLOYEE,
      isActive: true,
    },
  });
});

after(async () => {
  if (!dbIntegration) return;
  await adminPrisma.organization.deleteMany({ where: { slug: { in: [slug, collisionSlug, concurrentSlug, 'workspace-onboarding-other'] } } });
  await adminPrisma.user.deleteMany({ where: { email: { in: [email, 'workspace-onboarding-existing@example.test', 'workspace-onboarding-concurrent@example.test'] } } });
  await adminPrisma.$disconnect();
});

describeDb('Public first-workspace provisioning', () => {
  it('requires the exact identity mapping before provisioning, then creates one organization-scoped ADMIN', async () => {
    await assert.rejects(
      () => loadAuthContext(issuer, subject),
      (error: unknown) => error instanceof AuthenticationError && error.code === 'IDENTITY_NOT_PROVISIONED'
    );

    const result = await provision(subject, email, 'Workspace Onboarding Integration', slug);
    assert.equal(result.outcome, 'created');
    assert.ok(result.organization_id);
    assert.ok(result.user_id);

    const context = await loadAuthContext(issuer, subject);
    assert.equal(context.organization.id, result.organization_id);
    assert.equal(context.organization.slug, slug);
    assert.equal(context.user.email, email);
    assert.equal(context.user.role, UserRole.ADMIN);
    assert.notEqual(context.user.role, UserRole.SUPER_ADMIN);
  });

  it('serializes concurrent retries so only one organization is created', async () => {
    const [first, second] = await Promise.all([
      provision('workspace-onboarding-concurrent-identity', 'workspace-onboarding-concurrent@example.test', 'Concurrent Workspace', concurrentSlug),
      provision('workspace-onboarding-concurrent-identity', 'workspace-onboarding-concurrent@example.test', 'Concurrent Workspace', concurrentSlug),
    ]);
    assert.deepEqual([first.outcome, second.outcome].sort(), ['created', 'identity_exists']);
    assert.equal(await adminPrisma.organization.count({ where: { slug: concurrentSlug } }), 1);
  });

  it('makes retries idempotent and cannot move an existing identity into another workspace', async () => {
    const first = await provision(subject, email, 'Ignored Retry Name', 'ignored-retry-slug');
    assert.equal(first.outcome, 'identity_exists');
    assert.equal(first.organization_id, (await loadAuthContext(issuer, subject)).organization.id);
    assert.equal(await adminPrisma.organization.count({ where: { slug } }), 1);
  });

  it('does not auto-link by email and does not leave an organization after a slug collision', async () => {
    const emailConflict = await provision(
      'workspace-onboarding-email-conflict',
      'workspace-onboarding-existing@example.test',
      'Must Not Be Created',
      'workspace-onboarding-email-conflict'
    );
    assert.equal(emailConflict.outcome, 'email_exists');
    assert.equal(await adminPrisma.organization.count({ where: { slug: 'workspace-onboarding-email-conflict' } }), 0);

    const slugConflict = await provision(
      'workspace-onboarding-slug-conflict',
      'workspace-onboarding-slug-conflict@example.test',
      'Must Roll Back',
      collisionSlug
    );
    assert.equal(slugConflict.outcome, 'slug_exists');
    assert.equal(await adminPrisma.organization.count({ where: { slug: collisionSlug } }), 1);
    assert.equal(await adminPrisma.user.count({ where: { email: 'workspace-onboarding-slug-conflict@example.test' } }), 0);
  });

  it('keeps a newly provisioned profile invisible in a different tenant context', async () => {
    const visible = await withOrganizationContext(otherOrganizationId, (tx) =>
      tx.user.findFirst({ where: { identityIssuer: issuer, identitySubject: subject } })
    );
    assert.equal(visible, null);

    const ownTenant = await withOrganizationContext(
      (await loadAuthContext(issuer, subject)).organization.id,
      (tx) => tx.user.findFirst({ where: { identityIssuer: issuer, identitySubject: subject } })
    );
    assert.ok(ownTenant);
  });
});
