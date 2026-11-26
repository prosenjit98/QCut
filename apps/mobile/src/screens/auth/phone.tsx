import { normalizeIndianPhone } from '@qcut/shared';
import { useState } from 'react';
import { View } from 'react-native';
import { Wordmark } from '@/components/Brand';
import { Button, Card, Icon, Input, Row, Screen, T } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useErrorText } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { router } from '@/lib/nav';
import { C, S } from '@/lib/theme';

/** AUTH-02: +91 mobile number. The code goes out on WhatsApp first, then SMS. */
export default function Phone() {
  const { t } = useI18n();
  const { sendOtp, flow } = useAuth();
  const errText = useErrorText();
  const [raw, setRaw] = useState(flow.phone?.replace(/^\+91/, '') ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const phone = normalizeIndianPhone(raw);
  const submit = async () => {
    if (!phone) return setErr(t('error.INVALID_PHONE'));
    setBusy(true);
    setErr(null);
    try {
      await sendOtp(phone);
      router.push('/otp');
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen title={t('auth.phoneTitle')} back>
      <View style={{ alignItems: 'center', marginTop: S.sm, marginBottom: S.xl }}>
        <Wordmark width={128} />
      </View>
      <Card style={{ padding: S.xl }}>
        <Row gap={10} style={{ alignItems: 'flex-start', marginBottom: S.lg }}>
          <Icon name="logo-whatsapp" size={20} color={C.tealDeep} style={{ marginTop: 1 }} />
          <T style={{ flex: 1 }}>{t('auth.phoneHint')}</T>
        </Row>
        <Input
          value={raw}
          onChangeText={(v) => setRaw(v.replace(/[^\d]/g, '').slice(0, 10))}
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
          maxLength={10}
          placeholder="98XXXXXXXX"
          accessibilityLabel={t('auth.phoneLabel')}
          label={t('auth.phoneLabel')}
          error={err ?? undefined}
          onSubmitEditing={submit}
          autoFocus
          style={{ fontSize: 19, letterSpacing: 1.5 }}
          left={
            <View style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch', paddingLeft: 14, paddingRight: 10, borderRightWidth: 1, borderRightColor: C.border, gap: 6 }}>
              <T bold style={{ fontSize: 17 }}>
                +91
              </T>
            </View>
          }
        />
        <Button title={t('auth.sendCode')} onPress={submit} loading={busy} disabled={!phone} big iconRight="arrow-forward" style={{ marginTop: S.xs }} />
      </Card>
    </Screen>
  );
}
