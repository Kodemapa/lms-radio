import * as Crypto from 'expo-crypto';
import * as Device from 'expo-device';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const KEYS = {
  accessToken: 'elms_access_token',
  refreshToken: 'elms_refresh_token',
  deviceId: 'elms_device_id',
} as const;

export interface StoredTokens {
  accessToken: string;
  refreshToken: string;
}

/** Returns a stable per-install UUID stored in OS keystore/keychain. */
export async function getOrCreateDeviceId(): Promise<string> {
  const existing = await SecureStore.getItemAsync(KEYS.deviceId);
  if (existing) return existing;
  const fresh = Crypto.randomUUID();
  await SecureStore.setItemAsync(KEYS.deviceId, fresh);
  return fresh;
}

export function getDeviceLabel(): string {
  const model = Device.modelName ?? (Platform.OS === 'ios' ? 'iPhone' : 'Android Device');
  const os = Platform.OS === 'ios' ? 'iOS' : 'Android';
  const ver = Device.osVersion ? ` ${Device.osVersion}` : '';
  return `${model} · ${os}${ver}`.slice(0, 100);
}

export async function loadTokens(): Promise<StoredTokens | null> {
  const [accessToken, refreshToken] = await Promise.all([
    SecureStore.getItemAsync(KEYS.accessToken),
    SecureStore.getItemAsync(KEYS.refreshToken),
  ]);
  if (!accessToken || !refreshToken) return null;
  return { accessToken, refreshToken };
}

export async function saveTokens(tokens: StoredTokens): Promise<void> {
  await Promise.all([
    SecureStore.setItemAsync(KEYS.accessToken, tokens.accessToken),
    SecureStore.setItemAsync(KEYS.refreshToken, tokens.refreshToken),
  ]);
}

export async function clearTokens(): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(KEYS.accessToken),
    SecureStore.deleteItemAsync(KEYS.refreshToken),
  ]);
}
