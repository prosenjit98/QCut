import { NavigationContainer } from '@react-navigation/native';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { notificationText } from '@qcut/shared';
import { useEffect, useState } from 'react';
import { StatusBar } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { toast, ToastHost } from '@/components/Toast';
import { api, ApiError } from '@/lib/api';
import { AuthProvider, useAuth } from '@/lib/auth';
import { getDeviceId } from '@/lib/storage';
import { I18nProvider, tr, useI18n, type TKey } from '@/lib/i18n';
import { setServerClockOffset } from '@/lib/location';
import { MapsProvider } from '@/lib/maps';
import { flushPendingNavigation, navigationRef, router } from '@/lib/nav';
import {
  ackNotification,
  notificationsAllowed,
  onForegroundPush,
  onNotificationOpened,
  pushAvailable,
  pushVars,
  registerForPush,
  routeForNotification,
  startForegroundPush,
  stopForegroundPush,
} from '@/lib/push';
import { disconnectSocket, isSocketConnected, refreshSocketAuth, useRooms } from '@/lib/socket';
import { C } from '@/lib/theme';
import { linking, RootNavigator } from '@/navigation/RootNavigator';

/** Pushes also delivered as socket `notice` events (API.md §9) while the app is open. */
const SOCKET_MIRRORED = new Set(['CALL_WITHDRAWN', 'UNDO_CORRECTION', 'BACK_IN_LINE_RESTORED', 'OWNER_IM_HERE_UNCONFIRMED', 'OWNER_MISSED_CUSTOMER_BACK', 'OWNER_STALE_QUEUE']);

const navTheme = {
  dark: false,
  colors: { primary: C.tealDeep, background: C.bg, card: C.white, text: C.text, border: C.border, notification: C.bad },
  fonts: {
    regular: { fontFamily: 'System', fontWeight: '400' as const },
    medium: { fontFamily: 'System', fontWeight: '500' as const },
    bold: { fontFamily: 'System', fontWeight: '700' as const },
    heavy: { fontFamily: 'System', fontWeight: '800' as const },
  },
};

/**
 * Session side-effects: push registration and taps (§8 deep links), foreground pushes as in-app toasts, the
 * `user:<id>` room (forced logout ADM-05, live config), the server clock offset, and teardown on sign-out.
 */
function SessionEffects() {
  const { status, user, forget } = useAuth();
  const { lang } = useI18n();
  const qc = useQueryClient();
  const signedIn = status === 'signedIn' && !!user;

  useEffect(() => {
    if (!signedIn) {
      disconnectSocket();
      stopForegroundPush();
      qc.clear();
      return;
    }
    refreshSocketAuth();
    api<{ serverTime: number }>('/config/client', { auth: false })
      .then((r) => setServerClockOffset(r.serverTime))
      .catch(() => undefined);
    if (!pushAvailable()) {
      console.log('[QCut] push disabled: Firebase config files are not in this build.');
    } else if (user!.role === 'OWNER') {
      // Owners need push for presence pings (BR-16): ask at sign-in.
      registerForPush();
    } else {
      // Customers are asked at their first join (§8); refresh the token if already allowed.
      notificationsAllowed().then((ok) => ok && registerForPush());
    }
    startForegroundPush();
    const offFg = onForegroundPush((d, title, body) => {
      const text = notificationText(lang, d.type ?? '', pushVars(d, (code) => tr(lang, `removal.${code}` as TKey)));
      const line = text ? `${text.title}. ${text.body}` : [title, body].filter(Boolean).join('. ');
      // YOUR_TURN has its own full-screen alert; socket-mirrored notices were already shown as toasts.
      const mirrored = isSocketConnected() && SOCKET_MIRRORED.has(d.type ?? '');
      if (line && d.type !== 'YOUR_TURN' && !mirrored) toast(line, 'info', 'notifications');
      qc.invalidateQueries({ queryKey: user!.role === 'OWNER' ? ['board'] : ['myEntry'] });
    });
    const offOpen = onNotificationOpened((d) => {
      ackNotification(d.notificationId);
      const route = routeForNotification(d, user!.role);
      if (route) router.push(route);
    });
    return () => {
      offFg();
      offOpen();
    };
  }, [signedIn, user?.role]); // eslint-disable-line react-hooks/exhaustive-deps

  useRooms(signedIn ? [`user:${user!.id}`] : [], ['session.revoked', 'config'], async (event, p) => {
    if (event === 'session.revoked') {
      const mine = await getDeviceId();
      if (!p?.deviceId || p.deviceId === mine) forget();
    } else qc.invalidateQueries({ queryKey: ['config'] });
  });
  return null;
}

export default function App(props: { mapsKeyConfigured?: boolean }) {
  const [qc] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 10_000,
            gcTime: 10 * 60_000,
            retry: (n, e) => !(e instanceof ApiError && e.status > 0 && e.status < 500) && n < 2,
          },
        },
      }),
  );
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={qc}>
        <MapsProvider configured={!!props.mapsKeyConfigured}>
          <I18nProvider>
            <AuthProvider>
              <StatusBar barStyle="light-content" />
              <NavigationContainer ref={navigationRef} linking={linking} theme={navTheme} onReady={flushPendingNavigation}>
                <SessionEffects />
                <RootNavigator />
              </NavigationContainer>
              <ToastHost />
            </AuthProvider>
          </I18nProvider>
        </MapsProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
