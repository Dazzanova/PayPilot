import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import {
  getLoginRedirectUri,
  getLogoutRedirectUri,
  getRegistrationRedirectUri,
  initKeycloak,
  keycloak,
  SESSION_EXPIRED_EVENT,
} from '../lib/keycloak';
import type { AvatarKey } from '../types/accountSettings';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string | null;
  username: string | null;
  avatarKey: AvatarKey | null;
  createdAt: string | null;
  lastLoginAt: string | null;
  role: string;
  isActive: boolean;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  currency: string;
  timezone: string;
  createdAt: string | null;
  updatedAt: string | null;
}

interface AuthContextType {
  authenticated: boolean;
  user: AuthUser | null;
  organization: Organization | null;
  loading: boolean;
  error: string | null;
  provisioningRequired: boolean;
  signIn: (destination?: string) => Promise<void>;
  signUp: () => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<boolean>;
  getAccessToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authenticated, setAuthenticated] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [provisioningRequired, setProvisioningRequired] = useState(false);

  const clearSession = useCallback(() => {
    keycloak.clearToken();
    setAuthenticated(false);
    setUser(null);
    setOrganization(null);
    setProvisioningRequired(false);
  }, []);

  useEffect(() => {
    const handleSessionExpired = () => {
      clearSession();
      setError('Your session has expired. Please sign in again.');
    };

    window.addEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
    return () =>
      window.removeEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
  }, [clearSession]);

  const loadUserProfile = useCallback(async (): Promise<boolean> => {
    if (!keycloak.token) {
      setUser(null);
      setOrganization(null);
      setError('Your session has expired. Please sign in again.');
      return false;
    }

    const response = await fetch(`${API_BASE_URL}/api/auth/me`, {
      headers: {
        Authorization: `Bearer ${keycloak.token}`,
      },
    });

    if (response.status === 401) {
      const failure = await response.json().catch(() => null);
      setUser(null);
      setOrganization(null);

      if (failure?.error?.code === 'IDENTITY_NOT_PROVISIONED') {
        setProvisioningRequired(true);
        setError(null);
      } else {
        setProvisioningRequired(false);
        setError(failure?.error?.message || 'Your session is not authorized. Please sign in again.');
      }
      return false;
    }

    if (!response.ok) {
      throw new Error('Failed to load your PayPilot profile');
    }

    const data = await response.json();

    if (!data.success || !data.data) {
      throw new Error('Invalid profile response from the server');
    }

    setUser(data.data.user);
    setOrganization(data.data.organization);
    setProvisioningRequired(false);
    setError(null);
    return true;
  }, []);

  useEffect(() => {
    let active = true;

    const initialize = async () => {
      try {
        const isAuthenticated = await initKeycloak();

        if (!active) {
          return;
        }

        setAuthenticated(isAuthenticated);

        if (isAuthenticated) {
          await keycloak.updateToken(30);
          await loadUserProfile();
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : 'Failed to initialize authentication'
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    void initialize();

    return () => {
      active = false;
    };
  }, [loadUserProfile]);

  useEffect(() => {
    if (!authenticated) {
      return;
    }

    const refresh = async () => {
      try {
        await keycloak.updateToken(60);
      } catch {
        clearSession();
        setError('Your session has expired. Please sign in again.');
      }
    };

    const interval = window.setInterval(refresh, 60_000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void refresh();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [authenticated, clearSession]);

  const signIn = async (destination?: string) => {
    setLoading(true);
    setError(null);

    try {
      await keycloak.login({ redirectUri: getLoginRedirectUri(destination) });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to sign in');
      setLoading(false);
    }
  };

  const signUp = async () => {
    setLoading(true);
    setError(null);

    try {
      await keycloak.register({ redirectUri: getRegistrationRedirectUri() });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start registration');
      setLoading(false);
    }
  };

  const refreshProfile = async (): Promise<boolean> => loadUserProfile();

  const signOut = async () => {
    setLoading(true);
    setError(null);

    try {
      await keycloak.logout({ redirectUri: getLogoutRedirectUri() });
    } finally {
      clearSession();
      setLoading(false);
    }
  };

  const getAccessToken = async (): Promise<string | null> => {
    if (!keycloak.authenticated) {
      return null;
    }

    try {
      await keycloak.updateToken(30);
      return keycloak.token ?? null;
    } catch {
      clearSession();
      return null;
    }
  };

  const value: AuthContextType = {
    authenticated,
    user,
    organization,
    loading,
    error,
    provisioningRequired,
    signIn,
    signUp,
    signOut,
    refreshProfile,
    getAccessToken,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
