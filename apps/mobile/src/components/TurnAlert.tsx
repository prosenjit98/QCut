import type { CustomerEntryView } from '@qcut/shared';
import { useEffect, useRef, useState } from 'react';
import { Modal, Vibration, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { mmss } from '@/lib/format';
import { useNow } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { router } from '@/lib/nav';
import { C } from '@/lib/theme';
import { Button, Icon, T } from './ui';

/**
 * CUS-03 "Your turn": full screen, vibration and the grace countdown. Shown once per call (keyed by the call's
 * grace deadline), on whichever tab the customer is. No chair number: a call never reserves a chair (PRD v0.5),
 * the customer takes whichever chair is free when they come in.
 */
export function TurnAlert({ entry, salonName }: { entry: CustomerEntryView | null; salonName: string | null }) {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const shownFor = useRef<string | null>(null);
  const callKey = entry?.called && entry.state === 'NEAR' ? `${entry.entryId}:${entry.graceDeadline ?? entry.graceRemainingMs ?? ''}` : null;
  const now = useNow(1000, open);

  useEffect(() => {
    if (callKey && shownFor.current !== callKey) {
      shownFor.current = callKey;
      setOpen(true);
      Vibration.vibrate([0, 600, 300, 600, 300, 900]);
    }
    if (!callKey) setOpen(false);
  }, [callKey]);

  if (!open || !entry) return null;
  const left = entry.graceDeadline ? entry.graceDeadline - now : entry.graceRemainingMs;
  const close = () => {
    Vibration.cancel();
    setOpen(false);
    router.push('/c/queue');
  };
  return (
    <Modal visible animationType="fade" onRequestClose={close} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: C.tealDeep, padding: 24, paddingTop: insets.top + 40, paddingBottom: insets.bottom + 24, justifyContent: 'space-between' }}>
        <View style={{ alignItems: 'center', gap: 14 }}>
          <View style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="notifications" size={52} color={C.white} />
          </View>
          <T variant="h1" color={C.white} center style={{ fontSize: 34, lineHeight: 44 }}>
            {t('queue.turnTitle')}
          </T>
          {!!salonName && (
            <T color={C.white} center>
              {t('queue.at', { salon: salonName })}
            </T>
          )}
          <T variant="h2" color={C.white} center>
            {t('queue.turnBody', { token: entry.token })}
          </T>
          {left != null && (
            <T variant="h1" color={C.white} center style={{ fontSize: 56, lineHeight: 64, fontVariant: ['tabular-nums'] }}>
              {mmss(left)}
            </T>
          )}
          {left != null && (
            <T color={C.white} center>
              {t('queue.turnGrace', { time: mmss(left) })}
            </T>
          )}
        </View>
        <Button title={t('queue.turnOk')} tone="outline" big onPress={close} />
      </View>
    </Modal>
  );
}
