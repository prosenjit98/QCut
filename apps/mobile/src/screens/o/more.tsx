import { useState } from 'react';
import { PinGate } from '@/components/common';
import { toast } from '@/components/Toast';
import { Button, Card, Input, ListItem, Screen, Section } from '@/components/ui';
import { api } from '@/lib/api';
import { useErrorText } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { router } from '@/lib/nav';
import { usePinToken } from '@/lib/owner';
import { DangerSection, LanguageSection, SupportSection } from '../common/account';

/** Owner More tab (PIN-protected, SAL-04): language, PIN change / reset by OTP, support, privacy, sign out, deletion. */
export default function More() {
  const { t } = useI18n();
  return (
    <PinGate title={t('tab.more')}>
      <Body />
    </PinGate>
  );
}

function Body() {
  const { t } = useI18n();
  const errText = useErrorText();
  const pinToken = usePinToken();
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const change = async () => {
    setBusy(true);
    try {
      await api('/owner/pin', { body: { pin }, pinToken });
      setPin('');
      toast(t('pin.changed'), 'ok', 'lock-closed');
    } catch (e) {
      toast(errText(e), 'bad', 'alert-circle');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen title={t('tab.more')} tabs>
      <LanguageSection />
      <Section title={t('pin.change')}>
        <Card>
          <Input label={t('pin.newPin')} value={pin} onChangeText={(v) => setPin(v.replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" secureTextEntry maxLength={4} />
          <Button title={t('common.save')} small onPress={change} disabled={pin.length !== 4} loading={busy} />
          <ListItem icon="key-outline" title={t('pin.forgot')} onPress={() => router.push('/o/pin-reset')} />
        </Card>
      </Section>
      <Section title={t('console.boardMode')}>
        <Card>
          <ListItem icon="tablet-landscape-outline" title={t('console.boardMode')} subtitle={t('console.boardModeHint')} onPress={() => router.push('/o/board')} />
        </Card>
      </Section>
      <SupportSection />
      <DangerSection />
    </Screen>
  );
}
