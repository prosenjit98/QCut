import type { OtpSendResponse } from '@qcut/shared';
import { useState } from 'react';
import { toast } from '@/components/Toast';
import { Button, Card, Input, Screen, T } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { IS_DEV } from '@/lib/config';
import { useErrorText } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { router } from '@/lib/nav';
import { verifyPin } from '@/lib/owner';
import { C } from '@/lib/theme';

/** SAL-04: reset the owner PIN with an OTP (purpose PIN_RESET) sent to the owner's own number (`meUser.phone`). */
export default function PinReset() {
  const { t } = useI18n();
  const { user } = useAuth();
  const errText = useErrorText();
  const [challenge, setChallenge] = useState<OtpSendResponse | null>(null);
  const [code, setCode] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const phone = user?.phone ?? null;
  const masked = phone ? `+91 ••••• ${phone.slice(-5)}` : '';

  const send = async () => {
    if (!phone) return;
    setBusy(true);
    try {
      setChallenge(await api<OtpSendResponse>('/auth/otp/send', { body: { phone, purpose: 'PIN_RESET' }, auth: false }));
    } catch (e) {
      toast(errText(e), 'bad', 'alert-circle');
    } finally {
      setBusy(false);
    }
  };
  const reset = async () => {
    if (!challenge) return;
    setBusy(true);
    try {
      await api('/owner/pin/reset', { body: { challengeId: challenge.challengeId, code, newPin: pin } });
      await verifyPin(pin).catch(() => undefined);
      toast(t('pin.changed'), 'ok', 'lock-closed');
      router.back();
    } catch (e) {
      toast(errText(e), 'bad', 'alert-circle');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title={t('pin.resetTitle')} back>
      <Card>
        <T style={{ marginBottom: 10 }}>{t('pin.resetHint')}</T>
        {!challenge ? (
          <>
            <T bold style={{ marginBottom: 10 }}>
              {masked}
            </T>
            <Button title={t('auth.sendCode')} onPress={send} disabled={!phone} loading={busy} />
          </>
        ) : (
          <>
            <T variant="small" style={{ marginBottom: 8 }}>
              {challenge.channel === 'WHATSAPP' ? t('auth.otpSentWhatsApp', { phone: masked }) : t('auth.otpSentSms', { phone: masked })}
            </T>
            {IS_DEV && !!challenge.devOtp && <T variant="small" color={C.infoText}>{t('auth.devOtp', { code: challenge.devOtp })}</T>}
            <Input label={t('auth.otpTitle')} value={code} onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" maxLength={6} autoComplete="sms-otp" />
            <Input label={t('pin.newPin')} value={pin} onChangeText={(v) => setPin(v.replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" secureTextEntry maxLength={4} />
            <Button title={t('common.save')} onPress={reset} disabled={code.length !== 6 || pin.length !== 4} loading={busy} />
          </>
        )}
      </Card>
    </Screen>
  );
}
