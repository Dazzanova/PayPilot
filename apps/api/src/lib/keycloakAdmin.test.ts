import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createKeycloakAdminProvisioner } from './keycloakAdmin';

interface Call {
  url: string;
  init?: RequestInit;
}

function fakeFetch(handler: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = { url: String(input), init };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
  return { fetchImpl, calls };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('keycloakAdmin', () => {
  it('creates a user with a temporary password without verifying the email', async () => {
    let created = false;
    const { fetchImpl, calls } = fakeFetch((call) => {
      if (call.url.endsWith('/protocol/openid-connect/token')) {
        return json({ access_token: 'token', expires_in: 300 });
      }
      if (call.url.includes('/users?') && !created) {
        return json([]);
      }
      if (call.url.endsWith('/users') && call.init?.method === 'POST') {
        created = true;
        return new Response(null, { status: 201 });
      }
      if (call.url.includes('/users?')) {
        return json([{ id: 'kc-1', username: 'new@example.com' }]);
      }
      if (call.url.endsWith('/users/kc-1/reset-password')) {
        return new Response(null, { status: 204 });
      }
      throw new Error(`unexpected ${call.init?.method} ${call.url}`);
    });

    const provisioner = createKeycloakAdminProvisioner({
      baseUrl: 'http://kc',
      realm: 'paypilot',
      clientId: 'paypilot-admin',
      clientSecret: 'secret',
      fetchImpl,
    });

    const result = await provisioner.provisionAccount({
      email: 'new@example.com',
      firstName: 'New',
      lastName: 'Hire',
    });

    assert.equal(result.subject, 'kc-1');
    assert.equal(result.created, true);
    assert.ok(result.temporaryPassword && result.temporaryPassword.length >= 12);

    const reset = calls.find((call) => call.url.endsWith('/reset-password'));
    assert.ok(reset);
    const body = JSON.parse(String(reset.init?.body));
    assert.equal(body.temporary, true);
    assert.equal(body.value, result.temporaryPassword);
    const create = calls.find((call) => call.init?.method === 'POST' && call.url.endsWith('/users'));
    assert.ok(create);
    assert.equal(JSON.parse(String(create.init?.body)).emailVerified, false);
    assert.equal(calls.filter((call) => call.url.endsWith('/token')).length, 1);
  });

  it('reuses an existing Keycloak user instead of creating a duplicate', async () => {
    const { fetchImpl, calls } = fakeFetch((call) => {
      if (call.url.endsWith('/protocol/openid-connect/token')) {
        return json({ access_token: 'token', expires_in: 300 });
      }
      if (call.url.includes('/users?')) {
        return json([{ id: 'kc-existing', username: 'existing@example.com' }]);
      }
      throw new Error(`unexpected ${call.init?.method} ${call.url}`);
    });

    const provisioner = createKeycloakAdminProvisioner({
      baseUrl: 'http://kc',
      realm: 'paypilot',
      clientId: 'paypilot-admin',
      clientSecret: 'secret',
      fetchImpl,
    });

    const result = await provisioner.provisionAccount({
      email: 'existing@example.com',
      firstName: 'Existing',
      lastName: 'User',
    });

    assert.equal(result.created, false);
    assert.equal(result.subject, 'kc-existing');
    assert.equal(result.temporaryPassword, null);
    assert.equal(
      calls.some((call) => call.url.includes('/reset-password')),
      false
    );
    assert.equal(
      calls.some((call) => call.init?.method === 'POST' && call.url.endsWith('/users')),
      false
    );
  });
});
