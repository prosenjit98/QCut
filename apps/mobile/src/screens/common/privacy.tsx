import { Card, Screen, T } from '@/components/ui';
import { CONSENT_VERSION } from '../../env';
import { useI18n } from '@/lib/i18n';
import { C } from '@/lib/theme';

/** AUTH-03: itemised privacy notice in the user's language (DPDP notice; retention per PRD §10.2). */
export default function Privacy() {
  const { t } = useI18n();
  const items = ['privacy.phone', 'privacy.name', 'privacy.location', 'privacy.queue', 'privacy.feedback', 'privacy.push', 'privacy.rights', 'privacy.legal'] as const;
  return (
    <Screen title={t('privacy.title')} subtitle={CONSENT_VERSION} back>
      <Card>
        <T style={{ marginBottom: 12 }}>{t('privacy.intro')}</T>
        {items.map((k) => (
          <T key={k} color={C.text} style={{ marginBottom: 10 }}>
            • {t(k)}
          </T>
        ))}
      </Card>
    </Screen>
  );
}
