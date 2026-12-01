import { createBottomTabNavigator, type BottomTabNavigationOptions } from '@react-navigation/bottom-tabs';
import type { ColorValue } from 'react-native';
import { View } from 'react-native';
import { TurnAlert } from '@/components/TurnAlert';
import { Icon, type IconName } from '@/components/ui';
import { useBoardModeFlag } from '@/lib/board';
import { useMyEntryLive } from '@/lib/customer';
import { useClientConfig } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { useOwnerHeartbeat, useResumeOnboarding } from '@/lib/owner';
import { C, fontFor, SHADOW } from '@/lib/theme';
import CustomerAccount from '@/screens/common/account';
import Explore from '@/screens/c/explore';
import History from '@/screens/c/history';
import MyQueue from '@/screens/c/queue';
import OwnerFeedback from '@/screens/o/feedback';
import Insights from '@/screens/o/insights';
import More from '@/screens/o/more';
import QueueTab from '@/screens/o/queue';
import SalonTab from '@/screens/o/salon';

const CTab = createBottomTabNavigator();
const OTab = createBottomTabNavigator();

function useTabOptions(): BottomTabNavigationOptions {
  const { lang } = useI18n();
  return {
    headerShown: false,
    tabBarHideOnKeyboard: true,
    tabBarActiveTintColor: C.white,
    tabBarInactiveTintColor: '#A7C4CC',
    tabBarLabelStyle: { fontSize: 11, marginTop: 2, ...fontFor(lang, true) },
    tabBarStyle: { position: 'absolute', bottom: 12, marginHorizontal: 12, height: 68, paddingTop: 8, paddingBottom: 8, borderRadius: 24, backgroundColor: C.navy950, borderWidth: 1, borderTopWidth: 1, borderColor: 'rgba(94,234,212,0.10)', elevation: 0, ...SHADOW.raised },
  };
}

/** Floating pill tab bar (reference-app pattern). Icons carry the meaning, labels can wrap to 1.3× length. */
function tab(icon: IconName, title: string): BottomTabNavigationOptions {
  return {
    title,
    tabBarAccessibilityLabel: title,
    tabBarIcon: ({ color, focused }: { color: ColorValue; focused: boolean }) => (
      <View style={{ alignItems: 'center', justifyContent: 'center', width: 48, height: 28, borderRadius: 14, backgroundColor: focused ? C.tealDeep : 'transparent' }}>
        <Icon name={(focused ? String(icon).replace(/-outline$/, '') : icon) as IconName} size={19} color={color as string} />
      </View>
    ),
  };
}

/** Customer tabs: Explore · My queue · History · Account (PRD §4.2). Mounts the live entry + "Your turn" alert. */
export function CustomerTabs() {
  const { t } = useI18n();
  const opts = useTabOptions();
  const live = useMyEntryLive();
  return (
    <>
      <CTab.Navigator screenOptions={opts}>
        <CTab.Screen name="explore" component={Explore} options={tab('compass-outline', t('tab.explore'))} />
        <CTab.Screen name="queue" component={MyQueue} options={tab('ticket-outline', t('tab.queue'))} />
        <CTab.Screen name="history" component={History} options={tab('time-outline', t('tab.history'))} />
        <CTab.Screen name="account" component={CustomerAccount} options={tab('person-circle-outline', t('tab.account'))} />
      </CTab.Navigator>
      <TurnAlert entry={live.data?.entry ?? null} salonName={live.data?.salonName ?? null} />
    </>
  );
}

/**
 * Owner tabs: Queue · Insights · Salon · Feedback · More (PRD §4.4). Salon, Feedback and More are PIN-protected (SAL-04);
 * Insights is not (read-only totals).
 * Mounts the foreground presence heartbeat (BR-16), which never depends on the socket.
 */
export function OwnerTabs() {
  const { t } = useI18n();
  const opts = useTabOptions();
  const cfg = useClientConfig();
  const boardMode = useBoardModeFlag();
  useOwnerHeartbeat(true, cfg['presence.heartbeat_sec'], boardMode);
  // Unfinished salon setup: reopen on the step the owner left (not the Queue tab).
  useResumeOnboarding();
  return (
    <OTab.Navigator screenOptions={opts}>
      <OTab.Screen name="queue" component={QueueTab} options={tab('people-outline', t('tab.ownerQueue'))} />
      <OTab.Screen name="insights" component={Insights} options={tab('bar-chart-outline', t('tab.insights'))} />
      <OTab.Screen name="salon" component={SalonTab} options={tab('storefront-outline', t('tab.salon'))} />
      <OTab.Screen name="feedback" component={OwnerFeedback} options={tab('star-outline', t('tab.feedback'))} />
      <OTab.Screen name="more" component={More} options={tab('ellipsis-horizontal-circle-outline', t('tab.more'))} />
    </OTab.Navigator>
  );
}
