import { type OtpVerify, type PasswordLogin, type Signup, type TokenPair, type UserProfile } from '@obgyn/types';
import * as SplashScreen from 'expo-splash-screen';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  clearTokens,
  getDeviceLabel,
  getOrCreateDeviceId,
  loadTokens,
  saveTokens,
} from '../api/auth-storage';
import { refreshTokensShared, subscribeSessionExpired } from '../api/client';
import { authApi, userApi } from '../api/endpoints';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

interface AuthContextValue {
  status: AuthStatus;
  user: UserProfile | null;
  authBanner: string | null;
  clearBanner: () => void;
  signInWithPassword: (identifier: string, password: string) => Promise<void>;
  signInWithOtp: (input: Omit<OtpVerify, 'deviceId' | 'deviceLabel'>) => Promise<void>;
  signUp: (input: Omit<Signup, 'deviceId' | 'deviceLabel'>) => Promise<void>;
  refreshUser: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authBanner, setAuthBanner] = useState<string | null>(null);

  const applyTokenPair = useCallback(async (pair: TokenPair) => {
    await saveTokens({ accessToken: pair.accessToken, refreshToken: pair.refreshToken });
    const profile = await userApi.me();
    setUser(profile);
    setAuthBanner(null);
    setStatus('authenticated');
  }, []);

  useEffect(() => {
    return subscribeSessionExpired((reason) => {
      setUser(null);
      setStatus('unauthenticated');
      if (reason) setAuthBanner(reason);
    });
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await getOrCreateDeviceId();
        const existing = await loadTokens();
        if (!existing) {
          if (active) setStatus('unauthenticated');
          return;
        }
        try {
          await authApi.checkSession();
        } catch {
          const refreshed = await refreshTokensShared();
          if (!refreshed) {
            if (active) setStatus('unauthenticated');
            return;
          }
        }
        const profile = await userApi.me();
        if (active) {
          setUser(profile);
          setStatus('authenticated');
        }
      } catch {
        await clearTokens();
        if (active) {
          setUser(null);
          setStatus('unauthenticated');
        }
      } finally {
        await SplashScreen.hideAsync().catch(() => undefined);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const signInWithPassword = useCallback(
    async (identifier: string, password: string) => {
      const deviceId = await getOrCreateDeviceId();
      const body: PasswordLogin = {
        identifier: identifier.trim(),
        password,
        deviceId,
        deviceLabel: getDeviceLabel(),
      };
      const pair = await authApi.login(body);
      await applyTokenPair(pair);
    },
    [applyTokenPair],
  );

  const signInWithOtp = useCallback(
    async (input: Omit<OtpVerify, 'deviceId' | 'deviceLabel'>) => {
      const deviceId = await getOrCreateDeviceId();
      const pair = await authApi.verifyOtp({
        ...input,
        deviceId,
        deviceLabel: getDeviceLabel(),
      });
      await applyTokenPair(pair);
    },
    [applyTokenPair],
  );

  const signUp = useCallback(
    async (input: Omit<Signup, 'deviceId' | 'deviceLabel'>) => {
      const deviceId = await getOrCreateDeviceId();
      const pair = await authApi.signup({
        ...input,
        deviceId,
        deviceLabel: getDeviceLabel(),
      });
      await applyTokenPair(pair);
    },
    [applyTokenPair],
  );

  const refreshUser = useCallback(async () => {
    const profile = await userApi.me();
    setUser(profile);
  }, []);

  const signOut = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // Clear local session even if the server already revoked it.
    } finally {
      await clearTokens();
      setUser(null);
      setStatus('unauthenticated');
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      authBanner,
      clearBanner: () => setAuthBanner(null),
      signInWithPassword,
      signInWithOtp,
      signUp,
      refreshUser,
      signOut,
    }),
    [authBanner, refreshUser, signInWithOtp, signInWithPassword, signOut, signUp, status, user],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
