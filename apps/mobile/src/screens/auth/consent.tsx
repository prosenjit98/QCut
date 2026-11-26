import { FALLBACK_CHANNELS, type FallbackChannel } from '@qcut/shared';
import { useState } from 'react';
import { Button, Card, Check, Chip, Input, Row, Screen, Section, T } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useClientConfig, useErrorText } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { router } from '@/lib/nav';
import { C } from '@/lib/theme';

const CUSTOMER_BULLETS = ['privacy.phone', 'privacy.name', 'privacy.location', 'privacy.push'] as const;
const OWNER_BULLETS = ['privacy.owner.salon', 'privacy.owner.phone', 'privacy.owner.customers', 'privacy.owner.queue', 'privacy.owner.device'] as const;

/**
 * AUTH-03: itemised privacy notice and terms in the chosen language (versioned consent), customers confirm 18+ (L7)
 * and set a display name, and may pick a turn-alert fallback (WhatsApp / SMS / None, within `notify.turn_fallback`).
 * The owner's own name stays private. The notice bullets follow the role chosen on the previous screen (`flow.role`):
 * owners see what is public about their salon and how they must treat customers' data (BR-22, §10.2).
 */
export default function Consent() {
  const { t } = useI18n();
  const { flow, signup } = useAuth();
  const cfg = useClientConfig();
  const errText = useErrorText();
  const isCustomer = flow.role === 'CUSTOMER';
  const allowed = FALLBACK_CHANNELS.filter((c) => c === 'NONE' || cfg['notify.turn_fallback'].includes(c));
  const [name, setName] = useState('');
  const [adult, setAdult] = useState(false);
  const [agree, setAgree] = useState(false);
  const [fallback, setFallback] = useState<FallbackChannel>('NONE');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const ok = agree && (!isCustomer || (adult && name.trim().length > 0));
  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      await signup({ displayName: isCustomer ? name : undefined, ageConfirmed: isCustomer ? adult : undefined, fallbackChannel: isCustomer ? fallback : 'NONE' });
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };

  if (!flow.signupToken || !flow.role) {
    return (
      <Screen title={t('auth.consentTitle')} back>
        <T>{t('error.SIGNUP_TOKEN_INVALID')}</T>
        <Button title={t('auth.changeNumber')} onPress={() => router.replace('/phone')} style={{ marginTop: 12 }} />
      </Screen>
    );
  }

  return (
    <Screen title={t('auth.consentTitle')} back>
      {isCustomer ? (
        <Card>
          <Input label={t('auth.displayName')} hint={t('auth.displayNameHint')} value={name} onChangeText={setName} maxLength={40} autoComplete="name-given" />
          <Check label={t('auth.age18')} hint={t('auth.age18Hint')} value={adult} onChange={setAdult} />
        </Card>
      ) : (
        <Card>
          <T>{t('auth.ownerNamePrivate')}</T>
        </Card>
      )}

      {isCustomer && allowed.length > 1 && (
        <Section title={t('auth.fallbackTitle')}>
          <T variant="small" style={{ marginBottom: 8 }}>
            {t('auth.fallbackHint')}
          </T>
          <Row wrap>
            {allowed.map((c) => (
              <Chip key={c} label={t(`auth.fallback.${c}`)} active={fallback === c} onPress={() => setFallback(c)} />
            ))}
          </Row>
        </Section>
      )}

      <Section title={t('privacy.title')}>
        <Card>
          {(isCustomer ? CUSTOMER_BULLETS : OWNER_BULLETS).map((k) => (
            <T key={k} variant="small" color={C.text} style={{ marginBottom: 6 }}>
              • {t(k)}
            </T>
          ))}
          <Button title={t('auth.readNotice')} tone="ghost" small onPress={() => router.push('/privacy')} />
        </Card>
        <Check label={t('auth.agreeTerms')} value={agree} onChange={setAgree} />
      </Section>

      {!!err && (
        <T color={C.badText} style={{ marginTop: 8 }}>
          {err}
        </T>
      )}
      <Button title={t('auth.createAccount')} big onPress={submit} disabled={!ok} loading={busy} style={{ marginTop: 16 }} />
    </Screen>
  );
}
