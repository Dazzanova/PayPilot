import { randomBytes } from 'node:crypto';
import { config } from '../config/env';
import { HttpError } from './httpError';

export interface ProvisionedAccount {
  subject: string;
  temporaryPassword: string | null;
  created: boolean;
}

export interface AccountProvisioner {
  provisionAccount(input: {
    email: string;
    firstName: string;
    lastName: string;
  }): Promise<ProvisionedAccount>;
  deleteAccount(subject: string): Promise<void>;
  setEnabled(subject: string, enabled: boolean): Promise<void>;
}

export interface KeycloakAdminOptions {
  baseUrl: string;
  realm: string;
  clientId: string;
  clientSecret: string;
  fetchImpl?: typeof fetch;
}

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
}

function unavailable(): HttpError {
  return new HttpError(
    503,
    'ACCOUNT_PROVISIONING_UNAVAILABLE',
    'Account provisioning is unavailable'
  );
}

function temporaryPassword(): string {
  return `${randomBytes(12).toString('base64url')}aA1!`;
}

export function createKeycloakAdminProvisioner(
  options: KeycloakAdminOptions
): AccountProvisioner {
  const baseUrl = options.baseUrl.replace(/\/$/, '');
  const realm = encodeURIComponent(options.realm);
  const fetchImpl = options.fetchImpl ?? fetch;
  let cached: { token: string; expiresAt: number } | null = null;

  async function getToken(force = false): Promise<string> {
    if (!force && cached && cached.expiresAt > Date.now() + 30_000) {
      return cached.token;
    }

    let response: Response;
    try {
      response = await fetchImpl(
        `${baseUrl}/realms/${realm}/protocol/openid-connect/token`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'client_credentials',
            client_id: options.clientId,
            client_secret: options.clientSecret,
          }),
        }
      );
    } catch {
      throw unavailable();
    }

    if (!response.ok) {
      throw unavailable();
    }

    const data = (await response.json()) as TokenResponse;
    if (!data.access_token) {
      throw unavailable();
    }

    cached = {
      token: data.access_token,
      expiresAt: Date.now() + Math.max(30, data.expires_in ?? 60) * 1000,
    };
    return data.access_token;
  }

  async function request(
    path: string,
    init: RequestInit = {},
    retry = true
  ): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set('authorization', `Bearer ${await getToken()}`);
    if (init.body) {
      headers.set('content-type', 'application/json');
    }

    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}/admin/realms/${realm}${path}`, {
        ...init,
        headers,
      });
    } catch {
      throw unavailable();
    }

    if (response.status === 401 && retry) {
      cached = null;
      return request(path, init, false);
    }

    return response;
  }

  async function findUser(email: string): Promise<{ id: string; username: string } | null> {
    const response = await request(
      `/users?username=${encodeURIComponent(email)}&exact=true`
    );
    if (!response.ok) {
      throw unavailable();
    }
    const users = (await response.json()) as Array<{ id: string; username: string }>;
    return (
      users.find((user) => user.username.toLowerCase() === email.toLowerCase()) ??
      null
    );
  }

  async function deleteAccount(subject: string): Promise<void> {
    const response = await request(`/users/${subject}`, { method: 'DELETE' });
    if (!response.ok && response.status !== 404) {
      throw unavailable();
    }
  }

  return {
    async provisionAccount({ email, firstName, lastName }) {
      const username = email.toLowerCase();
      let user = await findUser(username);
      let created = false;

      if (!user) {
        const response = await request('/users', {
          method: 'POST',
          body: JSON.stringify({
            username,
            email: username,
            firstName,
            lastName,
            enabled: true,
            emailVerified: false,
          }),
        });
        if (!response.ok) {
          throw unavailable();
        }
        created = true;
        user = await findUser(username);
        if (!user) {
          throw unavailable();
        }
      }

      if (!created) {
        return { subject: user.id, temporaryPassword: null, created: false };
      }

      const password = temporaryPassword();
      const reset = await request(`/users/${user.id}/reset-password`, {
        method: 'PUT',
        body: JSON.stringify({
          type: 'password',
          value: password,
          temporary: true,
        }),
      });

      if (!reset.ok) {
        await deleteAccount(user.id).catch(() => undefined);
        throw unavailable();
      }

      return { subject: user.id, temporaryPassword: password, created: true };
    },

    deleteAccount,

    async setEnabled(subject, enabled) {
      const response = await request(`/users/${subject}`, {
        method: 'PUT',
        body: JSON.stringify({ enabled }),
      });
      if (!response.ok && response.status !== 404) {
        throw unavailable();
      }
    },
  };
}

export function getKeycloakAdmin(): AccountProvisioner | null {
  if (!config.KEYCLOAK_ADMIN_CLIENT_ID || !config.KEYCLOAK_ADMIN_CLIENT_SECRET) {
    return null;
  }

  return createKeycloakAdminProvisioner({
    baseUrl: config.KEYCLOAK_URL,
    realm: config.KEYCLOAK_REALM,
    clientId: config.KEYCLOAK_ADMIN_CLIENT_ID,
    clientSecret: config.KEYCLOAK_ADMIN_CLIENT_SECRET,
  });
}

export function requireKeycloakAdmin(): AccountProvisioner {
  const provisioner = getKeycloakAdmin();
  if (!provisioner) {
    throw new HttpError(
      503,
      'ACCOUNT_PROVISIONING_UNAVAILABLE',
      'Employee invitations are not configured. Set KEYCLOAK_ADMIN_CLIENT_ID and KEYCLOAK_ADMIN_CLIENT_SECRET.'
    );
  }
  return provisioner;
}
