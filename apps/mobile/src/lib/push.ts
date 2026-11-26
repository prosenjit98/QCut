import { getApp } from '@react-native-firebase/app';
import {
  AuthorizationStatus,
  getInitialNotification,
  getMessaging,
  getToken,
  hasPermission,
  onMessage,
  onNotificationOpenedApp,
  onTokenRefresh,
  registerDeviceForRemoteMessages,
  requestPermission,
  setBackgroundMessageHandler,
} from '@react-native-firebase/messaging';
import { PermissionsAndroid, Platform } from 'react-native';
import { api, session } from './api';
import { getDeviceId } from './storage';

/**
 * Push via Firebase Cloud Messaging (PRD §8, BR-16).
 *
 * Firebase is optional: without android/app/google-services.json or ios/QCut/GoogleService-Info.plist the default
 * Firebase app doesn't exist, every function here quietly does nothing and we log "push disabled". The app still
 * works (sockets + 15 s polling), customers tick "I'll keep QCut open" to join.
 *
 * Message data (API.md §9.1): `{ type, notificationId, entryId?, salonId?, channelId, ...vars }`, all strings. Android
 * channels `qcut_turn` (high importance) and `qcut_default` are created natively in MainApplication.kt.
 * Owner presence pings are data-only `{ type: 'PRESENCE_PING', pingId }` and are acknowledged over HTTPS even when
 * the app is in the background or killed (headless handler registered in index.js).
 */
export type PushData = Record<string, string>;

let warned = false;
function messaging() {
  try {
    return getMessaging(getApp());
  } catch {
    if (!warned) {
      warned = true;
      console.log('[QCut] Firebase is not configured (no google-services.json / GoogleService-Info.plist): push disabled.');
    }
    return null;
  }
}

export const pushAvailable = () => messaging() !== null;

function asData(raw: Record<string, unknown> | undefined): PushData {
  const out: PushData = {};
  for (const [k, v] of Object.entries(raw ?? {})) out[k] = typeof v === 'string' ? v : JSON.stringify(v);
  return out;
}

// ---------------------------------------------------------------- permission + token

async function sendToken(token: string) {
  await api('/me/push-token', { method: 'PUT', body: { deviceId: await getDeviceId(), pushToken: token } });
}

/** Are notifications allowed for QCut (CUS-01 join needs them, or "I'll keep QCut open")? */
export async function notificationsAllowed(): Promise<boolean> {
  if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
    const granted = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    if (!granted) return false;
  }
  const m = messaging();
  if (!m) return false;
  try {
    const s = await hasPermission(m);
    return s === AuthorizationStatus.AUTHORIZED || s === AuthorizationStatus.PROVISIONAL;
  } catch {
    return false;
  }
}

let tokenSub: (() => void) | null = null;

/** Ask for permission (Android 13+ / iOS) and register the FCM token with the API. Best-effort. */
export async function registerForPush(): Promise<boolean> {
  try {
    const m = messaging();
    if (!m) return false;
    if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
      const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
      if (r !== PermissionsAndroid.RESULTS.GRANTED) return false;
    }
    if (Platform.OS === 'ios') {
      const status = await requestPermission(m);
      if (status !== AuthorizationStatus.AUTHORIZED && status !== AuthorizationStatus.PROVISIONAL) return false;
      await registerDeviceForRemoteMessages(m);
    }
    await sendToken(await getToken(m));
    tokenSub?.();
    tokenSub = onTokenRefresh(m, (t) => {
      sendToken(t).catch(() => undefined);
    });
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- acknowledgements

/** BR-16: acknowledge an opened notification by id (POST /notifications/ack). The turn alert is also acked by entry. */
export async function ackNotification(notificationId: string | undefined) {
  if (!notificationId) return;
  try {
    await api('/notifications/ack', { body: { notificationId } });
  } catch {
    /* NOT_FOUND or offline: the server's fallback timer decides */
  }
}

/** Owner presence ping (BR-16, A10): ack over HTTPS. Works headless: tokens come from the Keychain/Keystore. */
export async function ackPresencePing(pingId: string) {
  if (!session.get()) await session.load();
  if (!session.get()) return;
  try {
    await api('/owner/presence/ping-ack', { body: { deviceId: await getDeviceId(), pingId } });
  } catch {
    /* offline: the server freezes calls after 5 min, which is the intended behaviour */
  }
}

// ---------------------------------------------------------------- handlers

const foregroundListeners = new Set<(d: PushData, title?: string, body?: string) => void>();

/** Foreground messages (the OS doesn't show them): presence pings are acked, the rest go to in-app listeners. */
export function onForegroundPush(fn: (d: PushData, title?: string, body?: string) => void) {
  foregroundListeners.add(fn);
  return () => {
    foregroundListeners.delete(fn);
  };
}

let foregroundSub: (() => void) | null = null;
export function startForegroundPush() {
  const m = messaging();
  if (!m || foregroundSub) return;
  foregroundSub = onMessage(m, async (msg) => {
    const d = asData(msg.data as Record<string, unknown> | undefined);
    if (d.type === 'PRESENCE_PING' && d.pingId) return ackPresencePing(d.pingId);
    for (const l of foregroundListeners) l(d, msg.notification?.title, msg.notification?.body);
  });
}

export function stopForegroundPush() {
  foregroundSub?.();
  foregroundSub = null;
}

/** Notification taps (background → foreground, and cold start). Returns an unsubscribe function. */
export function onNotificationOpened(handler: (data: PushData) => void) {
  const m = messaging();
  if (!m) return () => undefined;
  getInitialNotification(m)
    .then((msg) => {
      if (msg) handler(asData(msg.data as Record<string, unknown> | undefined));
    })
    .catch(() => undefined);
  return onNotificationOpenedApp(m, (msg) => handler(asData(msg.data as Record<string, unknown> | undefined)));
}

/** Registered in index.js, outside React: data messages while backgrounded or killed. */
export function registerBackgroundPushHandler() {
  const m = messaging();
  if (!m) return;
  setBackgroundMessageHandler(m, async (msg) => {
    const d = asData(msg.data as Record<string, unknown> | undefined);
    // Visible pushes are shown by the OS on their channel; only the silent presence ping needs work here.
    if (d.type === 'PRESENCE_PING' && d.pingId) await ackPresencePing(d.pingId);
  });
}

/** Customer push types (API.md §9.1) that open My queue; outcomes too, since /me/entry keeps the last 6 h's entry. */
const CUSTOMER_QUEUE_TYPES = new Set([
  'JOINED', 'NEAR', 'YOUR_TURN', 'CALL_WITHDRAWN', 'UNDO_CORRECTION', 'BACK_IN_LINE_RESTORED', 'NUDGE',
  'MISSED', 'WELCOME_BACK', 'REMOVED', 'DAY_CLOSED', 'BREAK_STARTED', 'BREAK_ENDED',
]);

/** App path to open for a tapped notification (§8 / API.md §9.1 deep links). */
export function routeForNotification(d: PushData, role: 'CUSTOMER' | 'OWNER' | undefined): string | null {
  const type = d.type ?? '';
  if (role === 'OWNER') {
    if (type === 'SALON_VERIFIED' || type === 'SALON_CHANGES_REQUESTED' || type === 'SALON_SUSPENDED') return '/o/salon';
    return '/o/queue'; // OWNER_IM_HERE_UNCONFIRMED, OWNER_MISSED_CUSTOMER_BACK, OWNER_STALE_QUEUE, OWNER_OPEN_AFTER_HOURS
  }
  if (type === 'RATE_VISIT') return d.entryId ? `/rate/${d.entryId}${d.salonId ? `?salonId=${d.salonId}` : ''}` : '/c/history';
  if (type === 'MISS_WARNING' || type === 'COOL_OFF') return '/c/history';
  if (CUSTOMER_QUEUE_TYPES.has(type)) return '/c/queue';
  return '/c/queue';
}

/**
 * Vars for the in-app copy of a push (`notificationText`): the payload carries codes, the templates want text
 * (REMOVED → reasonText). Times arrive already formatted as HH:mm IST.
 */
export function pushVars(d: PushData, removalText: (code: string) => string): Record<string, string> {
  const v: Record<string, string> = { ...d };
  if (d.type === 'REMOVED' && d.reason) v.reasonText = removalText(d.reason);
  return v;
}
