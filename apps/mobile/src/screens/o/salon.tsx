import { useQueryClient } from '@tanstack/react-query';
import type { OwnerSalonView, SalonStatus } from '@qcut/shared';
import { useState } from 'react';
import { PinGate, TypeBadge } from '@/components/common';
import { toast } from '@/components/Toast';
import { Badge, Banner, Button, Card, ErrorView, Icon, Input, ListItem, Loading, Row, Screen, Section, T, Toggle } from '@/components/ui';
import { api } from '@/lib/api';
import { useErrorText, confirm } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { router } from '@/lib/nav';
import { useOwnerSalon, usePinToken } from '@/lib/owner';
import { C, type Tone } from '@/lib/theme';

const STATUS_TONE: Record<SalonStatus, Tone> = {
  DRAFT: 'muted',
  SUBMITTED: 'info',
  VERIFIED: 'ok',
  CHANGES_REQUESTED: 'warn',
  REJECTED: 'bad',
  SUSPENDED: 'bad',
  ARCHIVED: 'muted',
};

/**
 * Owner Salon tab (PIN-protected, SAL-04): verification status (SAL-05: an unverified salon runs walk-in queues
 * but isn't listed), the setup checklist (on-site pin, shop-front photo, hours, services, submit), privacy options,
 * Closed today, and the 3 owner-editable queue settings.
 */
export default function SalonTab() {
  const { t } = useI18n();
  return (
    <PinGate title={t('tab.salon')}>
      <SalonBody />
    </PinGate>
  );
}

function SalonBody() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const pinToken = usePinToken();
  const errText = useErrorText();
  const q = useOwnerSalon();
  const [reason, setReason] = useState('');
  const s = q.data;
  if (!s) return <Screen title={t('tab.salon')} tabs>{q.error ? <ErrorView error={q.error} onRetry={() => q.refetch()} /> : <Loading />}</Screen>;

  const save = async (path: string, body: unknown, method = 'POST') => {
    try {
      qc.setQueryData(['ownerSalon'], await api<OwnerSalonView>(path, { method, body, pinToken }));
      toast(t('common.saved'), 'ok', 'checkmark');
    } catch (e) {
      toast(errText(e), 'bad', 'alert-circle');
    }
  };

  const hasPin = s.lat != null && s.lng != null;
  const hasShopFront = s.photos.some((p) => p.isShopFront);
  const hasHours = s.hours.length > 0;
  const hasServices = s.services.length > 0;
  const canSubmit = (s.status === 'DRAFT' || s.status === 'CHANGES_REQUESTED') && hasPin && hasShopFront;
  const step = (done: boolean, title: string, href: string) => (
    <ListItem icon={done ? 'checkmark-circle' : 'ellipse-outline'} title={title} onPress={() => router.push(href)} />
  );

  return (
    <Screen title={s.name} subtitle={s.code} tabs onRefresh={() => q.refetch()} refreshing={q.isRefetching}>
      <Card>
        <Row wrap gap={6} style={{ marginBottom: 8 }}>
          <Badge text={t(`owner.status.${s.status}`)} tone={STATUS_TONE[s.status]} icon={s.status === 'VERIFIED' ? 'shield-checkmark' : 'shield-outline'} />
          <TypeBadge type={s.type} />
        </Row>
        {!!s.statusNote && <T style={{ marginBottom: 6 }}>{s.statusNote}</T>}
        <T variant="small">{s.listed ? t('owner.listed') : t('owner.unlistedNote')}</T>
      </Card>

      {s.status !== 'VERIFIED' && (
        <Section title={t('owner.checklist')}>
          <Card>
            {step(hasPin, t('owner.step.pin'), '/o/pin-location')}
            {step(hasShopFront, t('owner.step.photo'), '/o/photos')}
            {step(hasHours, t('owner.step.hours'), '/o/hours')}
            {step(hasServices, t('owner.step.services'), '/o/services')}
            {(s.status === 'DRAFT' || s.status === 'CHANGES_REQUESTED') && (
              <Button
                title={t('owner.step.submit')}
                icon="send-outline"
                disabled={!canSubmit}
                onPress={async () => (await confirm(t('owner.step.submit'), t('owner.submitConfirm'))) && save('/owner/salon/submit', {})}
                style={{ marginTop: 12 }}
              />
            )}
          </Card>
        </Section>
      )}

      <Section title={t('owner.details')}>
        <Card>
          <ListItem icon="create-outline" title={t('owner.details')} subtitle={s.address} onPress={() => router.push('/o/details')} />
          <ListItem icon="location-outline" title={t('owner.pinTitle')} subtitle={hasPin ? t('owner.pinSaved') : undefined} onPress={() => router.push('/o/pin-location')} />
          <ListItem icon="images-outline" title={t('owner.photos')} subtitle={String(s.photos.length)} onPress={() => router.push('/o/photos')} />
          <ListItem icon="time-outline" title={t('owner.hoursTitle')} onPress={() => router.push('/o/hours')} />
          <ListItem icon="list-outline" title={t('owner.servicesTitle')} subtitle={String(s.services.length)} onPress={() => router.push('/o/services')} />
          <ListItem icon="play-circle-outline" title={t('reels.ownerTitle')} subtitle={t('reels.rowHint')} onPress={() => router.push('/o/reels')} />
          <ListItem icon="options-outline" title={t('owner.queueSettings')} onPress={() => router.push('/o/settings')} />
        </Card>
      </Section>

      <Section title={t('owner.closedToday')}>
        <Card>
          {s.closedToday ? (
            <>
              <Banner tone="warn" icon="moon-outline" text={[t('salon.closedToday'), s.closedTodayReason].filter(Boolean).join(': ')} />
              <Button title={t('console.openNew')} tone="outline" small onPress={() => save('/owner/salon/closed-today', { closed: false })} style={{ marginTop: 8 }} />
            </>
          ) : (
            <>
              <Input label={t('owner.closedTodayReason')} value={reason} onChangeText={setReason} maxLength={60} />
              <Button title={t('owner.closedToday')} tone="outline" icon="moon-outline" onPress={() => save('/owner/salon/closed-today', { closed: true, reason: reason.trim() || undefined })} />
            </>
          )}
        </Card>
      </Section>

      <Section title={t('owner.privacy')}>
        <Card>
          <Toggle label={t('owner.showPhone')} value={s.showPhone} disabled={!s.phone} onChange={(v) => save('/owner/salon', { showPhone: v }, 'PATCH')} />
          <Toggle label={t('owner.privacyBoard')} hint={t('owner.privacyBoardHint')} value={s.privacyBoard} onChange={(v) => save('/owner/salon', { privacyBoard: v }, 'PATCH')} />
          <Toggle label={t('owner.womenKidsOnly')} value={s.womenKidsOnly} onChange={(v) => save('/owner/salon', { womenKidsOnly: v }, 'PATCH')} />
        </Card>
      </Section>
      <Row style={{ marginTop: 10 }}>
        <Icon name="information-circle-outline" size={16} color={C.muted} />
        <T variant="small">{s.code}</T>
      </Row>
    </Screen>
  );
}
