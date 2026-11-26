import type { LinkingOptions, ParamListBase } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useEffect, useState, type ComponentType } from 'react';
import { Linking } from 'react-native';
import { BrandSplash } from '@/components/Brand';
import { useReducedMotion } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { markIntroSeen, useIntroSeen } from '@/lib/intro';
import { router } from '@/lib/nav';
import { C } from '@/lib/theme';
import Consent from '@/screens/auth/consent';
import Intro from '@/screens/auth/intro';
import Otp from '@/screens/auth/otp';
import Phone from '@/screens/auth/phone';
import Role from '@/screens/auth/role';
import Welcome from '@/screens/auth/welcome';
import AreaPicker from '@/screens/c/area';
import Join from '@/screens/c/join';
import Rate from '@/screens/c/rate';
import SalonPage from '@/screens/c/salon';
import Privacy from '@/screens/common/privacy';
import BoardMode from '@/screens/o/board';
import EditDetails from '@/screens/o/details';
import Drafts from '@/screens/o/drafts';
import Hours from '@/screens/o/hours';
import Photos from '@/screens/o/photos';
import PinLocation from '@/screens/o/pin-location';
import PinReset from '@/screens/o/pin-reset';
import RegisterSalon from '@/screens/o/register';
import Services from '@/screens/o/services';
import Settings from '@/screens/o/settings';
import { CustomerTabs, OwnerTabs } from './tabs';

const Stack = createNativeStackNavigator();

/** `intro` is the first screen only on the very first launch (lib/intro.ts); everyone else starts on `welcome`. */
const AUTH: Record<string, ComponentType> = { intro: Intro, welcome: Welcome, phone: Phone, otp: Otp, role: Role, consent: Consent, privacy: Privacy };

/** Customer stack (one role per number: owners never see these, §2.1). */
const CUSTOMER: Record<string, ComponentType> = { c: CustomerTabs, 'salon/:id': SalonPage, 'join/:id': Join, 'rate/:entryId': Rate, area: AreaPicker, privacy: Privacy };

const OWNER: Record<string, ComponentType> = {
  o: OwnerTabs,
  'o/register': RegisterSalon,
  'o/drafts': Drafts,
  'o/details': EditDetails,
  'o/pin-location': PinLocation,
  'o/photos': Photos,
  'o/hours': Hours,
  'o/services': Services,
  'o/settings': Settings,
  'o/board': BoardMode,
  'o/pin-reset': PinReset,
  privacy: Privacy,
};

const screenOptions = { headerShown: false, contentStyle: { backgroundColor: C.bg }, animation: 'slide_from_right' as const };

/** Owner decision: the launch animation always plays in full (about 1.2 s), unless the OS asks for reduced motion. */
const MIN_SPLASH_MS = 1200;
function useMinimumSplash(): boolean {
  const reduced = useReducedMotion();
  const [done, setDone] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setDone(true), MIN_SPLASH_MS);
    return () => clearTimeout(id);
  }, []);
  return done || reduced;
}

/**
 * Auth-gated root stack. The navigator is keyed by status + role, so signing in or out always lands on the right
 * first screen: welcome / customer tabs / owner console (or salon registration when the owner has no salon yet).
 * Signed out, the first launch starts on the one-time intro instead of welcome. The "intro seen" flag is read before
 * the first route is chosen (the splash stays up meanwhile), so returning users never see it flash.
 */
export function RootNavigator() {
  const { status, user } = useAuth();
  const { ready, t } = useI18n();
  useDeepLinkGate(status === 'signedIn');
  const splashDone = useMinimumSplash();
  const introSeen = useIntroSeen();
  // Anyone who has been signed in on this install is past the intro, even after signing out later.
  useEffect(() => {
    if (status === 'signedIn') markIntroSeen();
  }, [status]);
  if (status === 'loading' || !ready || !splashDone || introSeen === null) return <BrandSplash tagline={ready ? t('app.tagline') : undefined} />;
  if (status === 'signedIn' && user) {
    const screens = user.role === 'OWNER' ? OWNER : CUSTOMER;
    const initial = user.role === 'OWNER' ? (user.salonId ? 'o' : 'o/register') : 'c';
    return (
      <Stack.Navigator key={`app-${user.role}`} initialRouteName={initial} screenOptions={screenOptions}>
        {Object.entries(screens).map(([name, component]) => (
          <Stack.Screen key={name} name={name} component={component} />
        ))}
      </Stack.Navigator>
    );
  }
  return (
    <Stack.Navigator key="auth" initialRouteName={introSeen ? 'welcome' : 'intro'} screenOptions={screenOptions}>
      {Object.entries(AUTH).map(([name, component]) => (
        <Stack.Screen key={name} name={name} component={component} />
      ))}
    </Stack.Navigator>
  );
}

// ---------------------------------------------------------------- deep links

/**
 * Link targets exist only in the signed-in stack. A link that arrives while signed out (cold start from a
 * notification tap or a shared link) is held and opened right after sign-in instead of being dropped.
 */
let linkGateOpen = false;
let heldUrl: string | null = null;

function useDeepLinkGate(open: boolean) {
  useEffect(() => {
    linkGateOpen = open;
    if (!open || !heldUrl) return;
    const id = requestAnimationFrame(() => {
      const url = heldUrl;
      heldUrl = null;
      if (url) router.push(url.replace(/^qcut:\/\//, '/'));
    });
    return () => cancelAnimationFrame(id);
  }, [open]);
}

/** Deep links: qcut://salon/<id>, qcut://c/queue, qcut://rate/<entryId>, qcut://o/queue. */
export const linking: LinkingOptions<ParamListBase> = {
  prefixes: ['qcut://'],
  config: {
    screens: {
      'salon/:id': 'salon/:id',
      'rate/:entryId': 'rate/:entryId',
      c: { path: 'c', screens: { explore: 'explore', queue: 'queue', history: 'history', account: 'account' } },
      o: { path: 'o', screens: { queue: 'queue', salon: 'salon', feedback: 'feedback', more: 'more' } },
    },
  } as unknown as LinkingOptions<ParamListBase>['config'],
  async getInitialURL() {
    const url = await Linking.getInitialURL();
    if (url && !linkGateOpen) {
      heldUrl = url;
      return null;
    }
    return url;
  },
  subscribe(listener) {
    const sub = Linking.addEventListener('url', ({ url }) => {
      if (linkGateOpen) listener(url);
      else heldUrl = url;
    });
    return () => sub.remove();
  },
};
