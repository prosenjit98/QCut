import { useQueryClient } from '@tanstack/react-query';
import { errorText, WEEK_ORDER, type HoursRange, type PublicQueueSummary, type SalonDetail } from '@qcut/shared';
import { Image, Linking, ScrollView, View } from 'react-native';
import { OfflineBanner, SalonStatusChip, TypeBadge } from '@/components/common';
import { MiniMap } from '@/components/SalonMap';
import { Badge, Banner, Button, Card, ErrorView, Icon, KV, Loading, Row, Screen, Section, T } from '@/components/ui';
import { dayHours, distance, inLine, waitRange, weekdayShort } from '@/lib/format';
import { useApi, useOnline } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { openDirections, useMapsConfigured } from '@/lib/maps';
import { router, useParams } from '@/lib/nav';
import { isNewer, useRooms } from '@/lib/socket';
import type { MyEntryResponse } from '@/lib/types';
import { C } from '@/lib/theme';

/**
 * DSC-03 Salon detail: photos, type, address, mini-map + Directions, hours by day (past midnight too), today's
 * live snapshot, services with durations and "from ₹" (non-queueable → "Call to book"), rating (≥ 5, L6), phone if
 * the owner chose to show it, and Join or the reason it isn't available (server-computed `join`).
 */
export default function SalonPage() {
  const { id } = useParams<{ id: string }>();
  const { t, lang } = useI18n();
  const qc = useQueryClient();
  const online = useOnline();
  const mapsKey = useMapsConfigured();
  const key = ['salon', id];
  const q = useApi<SalonDetail>(key, id ? `/salons/${id}` : null, { refetchInterval: 60_000 });
  const mine = useApi<MyEntryResponse>(['myEntry'], '/me/entry');

  useRooms(
    [id ? `salon:${id}:public` : null],
    ['public'],
    (_e, p: { salonId: string; version: number; summary: PublicQueueSummary }) => {
      if (p?.salonId !== id) return;
      // publicEvent.version is the QueueDay version, same as `today.version` (gaps are normal, API.md §9).
      qc.setQueryData<SalonDetail>(key, (old) =>
        old && (!old.today || old.today.queueDayId !== p.summary.queueDayId || isNewer(p, old.today))
          ? { ...old, today: p.summary, status: p.summary.status, inLine: p.summary.inLine, people: p.summary.people, waitLowMin: p.summary.waitLowMin, waitHighMin: p.summary.waitHighMin, breakUntil: p.summary.breakUntil }
          : old,
      );
    },
    () => q.refetch(),
  );

  const s = q.data;
  if (!s) return <Screen title="" back>{q.error ? <ErrorView error={q.error} onRetry={() => q.refetch()} /> : <Loading />}</Screen>;

  const active = mine.data?.entry && ['WAITING', 'NEAR', 'SERVING', 'MISSED'].includes(mine.data.entry.state) && !mine.data.entry.finalised ? mine.data.entry : null;
  const activeHere = active?.salonId === s.id;
  const wait = waitRange(s.waitLowMin, s.waitHighMin, t);
  // `join.reason` is an ERROR_CODES value (API.md §3), localised with errorText.
  const reasonText = s.join.reason ? errorText(lang, s.join.reason) : t('salon.joinUnavailable');

  return (
    <Screen title={s.name} subtitle={s.areaName ?? undefined} back banner={<OfflineBanner />} onRefresh={() => q.refetch()} refreshing={q.isRefetching}>
      {s.photos.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }} contentContainerStyle={{ gap: 8 }}>
          {s.photos.slice(0, 6).map((p) => (
            <Image key={p.id} source={{ uri: p.url }} style={{ width: 220, height: 140, borderRadius: 14, backgroundColor: C.line }} resizeMode="cover" />
          ))}
        </ScrollView>
      )}
      <Row wrap gap={6} style={{ marginBottom: 10 }}>
        <TypeBadge type={s.type} />
        {s.infoOnly ? <Badge text={t('salon.infoOnly')} tone="muted" icon="information-circle-outline" /> : <SalonStatusChip status={s.status} breakUntil={s.breakUntil} />}
        {s.womenKidsOnly && <Badge text={t('salon.womenKidsOnly')} tone="info" icon="people-outline" />}
        {s.rating && s.rating.count >= 5 && <Badge text={t('salon.rating', { avg: s.rating.avg.toFixed(1), count: s.rating.count })} tone="muted" icon="star" />}
      </Row>

      {s.infoOnly ? (
        // Listed by QCut for information: not onboarded, so no queue and no online joins.
        <Card style={{ backgroundColor: C.mint }}>
          <Row style={{ alignItems: 'flex-start' }}>
            <Icon name="information-circle" size={24} color={C.tealDeep} />
            <View style={{ flex: 1, gap: 4 }}>
              <T variant="h3">{t('salon.infoOnlyTitle')}</T>
              <T>{t('salon.infoOnlyBody')}</T>
            </View>
          </Row>
          <Row wrap style={{ marginTop: 12 }}>
            {!!s.phone && <Button title={t('salon.call')} icon="call" onPress={() => Linking.openURL(`tel:${s.phone}`)} />}
            <Button title={t('salon.directions')} icon="navigate-outline" tone="outline" onPress={() => openDirections(s.lat, s.lng, s.name)} />
          </Row>
        </Card>
      ) : (
      <Card>
        <T variant="h3" style={{ marginBottom: 4 }}>
          {t('salon.today')}
        </T>
        {s.closedToday ? (
          <T>{[t('salon.closedToday'), s.closedTodayReason].filter(Boolean).join(': ')}</T>
        ) : (
          <T bold>{[inLine(s.inLine, s.people), wait].filter(Boolean).join(' · ')}</T>
        )}
        {s.today?.stale && <T variant="small" color={C.warnText}>{t('banner.STALE')}</T>}
        <View style={{ marginTop: 12 }}>
          {activeHere ? (
            <Button title={t('salon.seeMyQueue')} big icon="ticket-outline" onPress={() => router.push('/c/queue')} />
          ) : active ? (
            <>
              <Banner tone="info" icon="information-circle" text={t('salon.alreadyInLine', { salon: mine.data?.salonName ?? '' })} />
              <Button title={t('salon.seeMyQueue')} tone="outline" onPress={() => router.push('/c/queue')} style={{ marginTop: 8 }} />
            </>
          ) : s.join.available ? (
            <Button title={t('action.join')} big icon="enter-outline" disabled={online === false} onPress={() => router.push(`/join/${s.id}`)} />
          ) : (
            <Banner tone="warn" icon="pause-circle-outline" text={reasonText} />
          )}
          {online === false && <T variant="small" style={{ marginTop: 6 }}>{t('join.offline')}</T>}
        </View>
      </Card>
      )}

      <Card>
        <T>{s.address}</T>
        <T variant="small">{[s.pinCode, s.distanceM != null ? distance(s.distanceM, t) : null].filter(Boolean).join(' · ')}</T>
        {mapsKey && <MiniMap lat={s.lat} lng={s.lng} style={{ marginTop: 10 }} />}
        {/* Info-only salons already show Call / Directions in the "Not on QCut yet" card above. */}
        {!s.infoOnly && (
          <Row wrap style={{ marginTop: 10 }}>
            <Button title={t('salon.directions')} icon="navigate-outline" tone="outline" small onPress={() => openDirections(s.lat, s.lng, s.name)} />
            {!!s.phone && <Button title={t('salon.call')} icon="call-outline" tone="outline" small onPress={() => Linking.openURL(`tel:${s.phone}`)} />}
          </Row>
        )}
      </Card>

      {/* Info-only listings usually have no hours on file: hide the table rather than show "Closed" every day. */}
      {!(s.infoOnly && !s.hours.length) && (
        <Section title={t('salon.hours')}>
          <Card>
            {WEEK_ORDER.map((d) => (
              <KV key={d} k={weekdayShort(d)} v={dayHours(s.hours as HoursRange[], d) ?? t('salon.closedDay')} />
            ))}
          </Card>
        </Section>
      )}

      {s.services.length > 0 && (
        <Section title={t('salon.services')}>
          <Card>
            {s.services.map((sv) => (
              <Row key={sv.id} style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: C.line }}>
                <View style={{ flex: 1 }}>
                  <T bold>{sv.name}</T>
                  <T variant="small">
                    {[t('common.min', { n: sv.durationMin }), sv.priceFrom != null ? t('salon.from', { price: sv.priceFrom }) : null].filter(Boolean).join(' · ')}
                  </T>
                </View>
                {!sv.queueable && <Badge text={t('queue.callToBook')} tone="warn" icon="call-outline" />}
              </Row>
            ))}
          </Card>
        </Section>
      )}
      <Row style={{ marginTop: 8 }}>
        <Icon name="information-circle-outline" size={16} color={C.muted} />
        <T variant="small">{s.code}</T>
      </Row>
    </Screen>
  );
}
