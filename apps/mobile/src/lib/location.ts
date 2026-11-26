import Geolocation from '@react-native-community/geolocation';
import type { LocationFixInput } from '@qcut/shared';
import { PermissionsAndroid, Platform } from 'react-native';

/**
 * Location (MAP-03, BR-18): foreground only. Coarse for discovery; precise only at join, "I'm here" and the
 * on-site pin. The app never decides trust itself: it sends the raw fix (accuracy, age, mock flag) and the server
 * classifies it. A denied or timed-out fix is sent as `null` (APPROXIMATE, no fix).
 */
Geolocation.setRNConfiguration({ skipPermissionRequests: true, authorizationLevel: 'whenInUse', locationProvider: 'auto' });

export type LocationPermission = 'precise' | 'approximate' | 'denied';

let serverOffsetMs = 0;
/** Server time minus device time, so `takenAt` is on the server clock (NFR-11: server IST time is authoritative). */
export function setServerClockOffset(serverTime: number) {
  serverOffsetMs = serverTime - Date.now();
}
export const serverNow = () => Date.now() + serverOffsetMs;

/** Coarse permission for Explore. */
export async function requestCoarse(): Promise<LocationPermission> {
  if (Platform.OS === 'android') {
    const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION);
    return r === PermissionsAndroid.RESULTS.GRANTED ? 'approximate' : 'denied';
  }
  return new Promise((resolve) => Geolocation.requestAuthorization(() => resolve('precise'), () => resolve('denied')));
}

/**
 * Precise permission, asked at the moment it's needed (join, I'm here, pin). Android 12+ lets the user grant only
 * approximate; that is still a fix (server marks it APPROXIMATE when accuracy is poor).
 */
export async function requestPrecise(): Promise<LocationPermission> {
  if (Platform.OS === 'android') {
    const r = await PermissionsAndroid.requestMultiple([
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION,
    ]);
    if (r[PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION] === PermissionsAndroid.RESULTS.GRANTED) return 'precise';
    if (r[PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION] === PermissionsAndroid.RESULTS.GRANTED) return 'approximate';
    return 'denied';
  }
  return new Promise((resolve) => Geolocation.requestAuthorization(() => resolve('precise'), () => resolve('denied')));
}

export async function hasCoarse(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  return PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION);
}

/** One location fix, or null (denied / timed out). `maxAgeMs` lets Explore reuse a recent cached fix. */
export function getFix(opts: { precise: boolean; timeoutMs?: number; maxAgeMs?: number }): Promise<LocationFixInput | null> {
  return new Promise((resolve) => {
    Geolocation.getCurrentPosition(
      (pos) => {
        const p = pos as typeof pos & { mocked?: boolean; coords: { mocked?: boolean } };
        resolve({
          lat: p.coords.latitude,
          lng: p.coords.longitude,
          accuracyM: Math.max(0, Math.round(p.coords.accuracy ?? 100_000)),
          takenAt: Math.round((p.timestamp || Date.now()) + serverOffsetMs),
          mock: !!(p.mocked ?? p.coords.mocked),
        });
      },
      () => resolve(null),
      { enableHighAccuracy: opts.precise, timeout: opts.timeoutMs ?? 15_000, maximumAge: opts.maxAgeMs ?? 0 },
    );
  });
}

/** A precise fix for the on-site pin: watch until accuracy is good enough or the time runs out. */
export function watchForPreciseFix(onFix: (f: LocationFixInput) => void, timeoutMs = 45_000): () => void {
  const id = Geolocation.watchPosition(
    (pos) => {
      const p = pos as typeof pos & { mocked?: boolean; coords: { mocked?: boolean } };
      onFix({
        lat: p.coords.latitude,
        lng: p.coords.longitude,
        accuracyM: Math.max(0, Math.round(p.coords.accuracy ?? 100_000)),
        takenAt: Math.round((p.timestamp || Date.now()) + serverOffsetMs),
        mock: !!(p.mocked ?? p.coords.mocked),
      });
    },
    () => undefined,
    { enableHighAccuracy: true, distanceFilter: 0, interval: 2000, fastestInterval: 1000, timeout: timeoutMs, maximumAge: 0 },
  );
  const stop = setTimeout(() => Geolocation.clearWatch(id), timeoutMs);
  return () => {
    clearTimeout(stop);
    Geolocation.clearWatch(id);
  };
}
