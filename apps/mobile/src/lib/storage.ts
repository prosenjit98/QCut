import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';
import { Platform } from 'react-native';
import { v4 as uuidv4 } from 'uuid';

/** Non-secret preferences (language, area, cached board, last turn notification). */
export const prefs = {
  async get<T>(key: string, fallback: T): Promise<T> {
    try {
      const v = await AsyncStorage.getItem(`qcut.${key}`);
      return v == null ? fallback : (JSON.parse(v) as T);
    } catch {
      return fallback;
    }
  },
  async set(key: string, value: unknown) {
    try {
      await AsyncStorage.setItem(`qcut.${key}`, JSON.stringify(value));
    } catch {
      /* storage full or unavailable: preferences are best-effort */
    }
  },
  async remove(key: string) {
    try {
      await AsyncStorage.removeItem(`qcut.${key}`);
    } catch {
      /* ignore */
    }
  },
};

const SERVICE = 'com.qcut.app';

/**
 * Secrets (session tokens, device identity) in the iOS Keychain / Android Keystore, without user-presence checks
 * so a background push handler can still read them (owner presence ping-ack, BR-16).
 */
export const secure = {
  async get(key: string): Promise<string | null> {
    try {
      const r = await Keychain.getGenericPassword({ service: `${SERVICE}.${key}` });
      return r ? r.password : null;
    } catch {
      return null;
    }
  },
  async set(key: string, value: string) {
    await Keychain.setGenericPassword(key, value, {
      service: `${SERVICE}.${key}`,
      accessible: Keychain.ACCESSIBLE.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
      storage: Keychain.STORAGE_TYPE.AES_GCM_NO_AUTH,
    });
  },
  async remove(key: string) {
    try {
      await Keychain.resetGenericPassword({ service: `${SERVICE}.${key}` });
    } catch {
      /* ignore */
    }
  },
};

/** RFC 4122 v4 id (react-native-get-random-values polyfills crypto.getRandomValues; imported in index.js). */
export const randomId = () => uuidv4();

let deviceIdCache: string | null = null;

/** Stable per-install device id (sent to the API for device-bound sessions, heartbeats and ping-acks). */
export async function getDeviceId(): Promise<string> {
  if (deviceIdCache) return deviceIdCache;
  let id = await secure.get('device_id');
  if (!id) {
    id = `${Platform.OS}-${randomId()}`;
    await secure.set('device_id', id);
  }
  deviceIdCache = id;
  return id;
}
