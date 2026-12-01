import { useQueryClient } from '@tanstack/react-query';
import type { CustomerBanner, CustomerEntryView } from '@qcut/shared';
import { useState } from 'react';
import { View } from 'react-native';
import { OfflineBanner, StateChip } from '@/components/common';
import { PopOnChange } from '@/components/Motion';
import { WhileYouWait } from '@/components/WhileYouWait';
import { toast } from '@/components/Toast';
import { Banner, Button, Card, Empty, ErrorView, Loading, Row, Screen, T } from '@/components/ui';
import { api } from '@/lib/api';
import { isActiveEntry } from '@/lib/customer';
import { aheadText, clock, mmss, updatedAgo } from '@/lib/format';
import { confirm, useApi, useClientConfig, useErrorText, useNow, useOnline } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { getFix, requestPrecise } from '@/lib/location';
import { router } from '@/lib/nav';
import type { MyEntryResponse } from '@/lib/types';
import { C } from '@/lib/theme';

const BANNER_TONE: Record<CustomerBanner, 'warn' | 'bad' | 'info'> = { NOT_RESPONDING: 'bad', BREAK: 'warn', STALE: 'warn', ARRIVAL_UNCONFIRMED: 'info' };

/**
 * CUS-02..06 My queue: big token, state, position, entries ahead, wait (the later of ETA and Arrive-by, computed by
 * the server), "Updated N s ago", banners (salon not responding = updates delayed, break, stale, arrival
 * unconfirmed), I'm here with a fresh fix (Waiting onwards and when Missed), Leave / Give up, Missed + rejoin, and
 * the outcomes (completed → Rate, removed / day closed → reason + nearby salons). Live data comes from
 * useMyEntryLive() in the customer tabs.
 */
export default function MyQueue() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const online = useOnline();
  const errText = useErrorText();
  const q = useApi<MyEntryResponse>(['myEntry'], '/me/entry');
  const e = q.data?.entry ?? null;
  const cfg = useClientConfig(e?.salonId);
  const ticking = !!e && (e.called || e.state === 'MISSED');
  const now = useNow(ticking ? 1000 : 10_000);
  const [busy, setBusy] = useState<'here' | 'leave' | null>(null);
  const [askedOwner, setAskedOwner] = useState(false);

  const put = (v: CustomerEntryView) => qc.setQueryData<MyEntryResponse>(['myEntry'], (old) => ({ entry: v, salonName: old?.salonName ?? null }));

  const imHere = async () => {
    if (!e) return;
    setBusy('here');
    try {
      toast(t('queue.imHereChecking'), 'info', 'locate-outline');
      const perm = await requestPrecise();
      const fix = perm === 'denied' ? null : await getFix({ precise: true, timeoutMs: 15_000 });
      const v = await api<CustomerEntryView>(`/entries/${e.entryId}/im-here`, { body: { fix } });
      put(v);
      if (v.state === 'MISSED') setAskedOwner(true);
      else toast(v.arrival === 'VERIFIED' ? t('queue.imHereVerified') : t('queue.salonWillConfirm'), v.arrival === 'VERIFIED' ? 'ok' : 'info');
    } catch (err) {
      toast(errText(err), 'bad', 'alert-circle');
    } finally {
      setBusy(null);
    }
  };

  const leave = async (giveUp: boolean) => {
    if (!e) return;
    if (!(await confirm(t(giveUp ? 'action.giveUp' : 'action.leave'), t(giveUp ? 'queue.giveUpConfirm' : 'queue.leaveConfirm'), t(giveUp ? 'action.giveUp' : 'action.leave'), true))) return;
    setBusy('leave');
    try {
      put(await api<CustomerEntryView>(`/entries/${e.entryId}/${giveUp ? 'give-up' : 'leave'}`, { body: {} }));
      qc.invalidateQueries({ queryKey: ['history'] });
    } catch (err) {
      toast(errText(err), 'bad', 'alert-circle');
    } finally {
      setBusy(null);
    }
  };

  if (q.isLoading) return <Screen title={t('tab.queue')} tabs><Loading /></Screen>;
  if (!e) {
    return (
      <Screen title={t('tab.queue')} tabs banner={<OfflineBanner />} onRefresh={() => q.refetch()} refreshing={q.isRefetching}>
        {q.error ? <ErrorView error={q.error} onRetry={() => q.refetch()} /> : <Empty icon="ticket-outline" title={t('queue.empty')} body={t('queue.emptyHint')} action={t('queue.findSalon')} onAction={() => router.push('/c/explore')} />}
      </Screen>
    );
  }

  const active = isActiveEntry(e);
  const called = e.called && e.state === 'NEAR';
  const graceLeft = e.graceDeadline ? e.graceDeadline - now : e.graceRemainingMs;
  const banners = (
    <>
      <OfflineBanner />
      {active &&
        e.banners.map((b) => (
          <Banner key={b} tone={BANNER_TONE[b]} icon={b === 'BREAK' ? 'cafe-outline' : b === 'ARRIVAL_UNCONFIRMED' ? 'location-outline' : 'alert-circle'} text={b === 'NOT_RESPONDING' ? `${t('queue.salonOffline')} ${t('banner.NOT_RESPONDING')}` : t(`banner.${b}`, { time: clock(e.breakUntil) })} />
        ))}
    </>
  );

  return (
    <Screen title={t('tab.queue')} subtitle={q.data?.salonName ?? undefined} tabs banner={banners} onRefresh={() => q.refetch()} refreshing={q.isRefetching}>
      {/* The token card pops when the line moves you up, gets called, or starts serving. */}
      <PopOnChange trigger={`${e.state}:${e.called}:${e.position}`} radius={18} style={{ marginBottom: 12 }}>
      <Card style={[{ alignItems: 'center', gap: 6, paddingVertical: 20, marginBottom: 0 }, called && { backgroundColor: C.tealDeep, borderColor: C.tealDeep }]}>
        <T variant="label" color={called ? C.white : undefined}>
          {t('queue.token')}
        </T>
        <T variant="h1" color={called ? C.white : C.text} style={{ fontSize: 72, lineHeight: 80, fontVariant: ['tabular-nums'] }}>
          #{e.token}
        </T>
        <StateChip state={e.state} called={e.called} />
        {called && (
          <>
            <T variant="h2" color={C.white} center>
              {t('queue.yourTurn')}
            </T>
            {graceLeft != null && (
              <T variant="h3" color={C.white} center>
                {t('queue.graceLeft', { time: mmss(graceLeft) })}
              </T>
            )}
          </>
        )}
        {e.state === 'SERVING' && <T variant="h3">{t('queue.serving')}</T>}
        {(e.state === 'WAITING' || (e.state === 'NEAR' && !called)) && (
          <>
            {e.position != null && <T variant="h3">{t('queue.position', { position: e.position })}</T>}
            <T>{aheadText(e.aheadEntries, e.aheadPeople, t)}</T>
            {e.waitFrom != null && e.waitTo != null && (
              <T bold>{e.waitTo - e.waitFrom < 60_000 ? t('queue.waitAt', { time: clock(e.waitFrom) }) : t('queue.wait', { from: clock(e.waitFrom), to: clock(e.waitTo) })}</T>
            )}
            {e.arriveBy != null && (
              <T bold color={C.tealDeep}>
                {t('queue.arriveBy', { time: clock(e.arriveBy) })}
              </T>
            )}
          </>
        )}
        {active && (
          <T variant="small" color={called ? C.onDarkMuted : undefined}>
            {updatedAgo(q.dataUpdatedAt, now, t)}
          </T>
        )}
      </Card>
      </PopOnChange>

      {e.state === 'MISSED' && (
        <Card>
          <T bold>{t('queue.missedExplain')}</T>
          {!e.finalised && e.rejoinUntil != null ? <T style={{ marginTop: 6 }}>{t('queue.missedRejoin', { time: clock(e.rejoinUntil) })}</T> : <T style={{ marginTop: 6 }}>{t('queue.missedNoRejoin')}</T>}
          {askedOwner && <Banner tone="ok" icon="checkmark-circle" text={t('queue.missedAskedOwner')} />}
        </Card>
      )}

      {active && (
        <View style={{ gap: 10, marginTop: 4 }}>
          {e.canImHere && <Button title={t('action.imHere')} icon="location" big onPress={imHere} loading={busy === 'here'} disabled={online === false} />}
          {e.canLeave && <Button title={t('action.leave')} tone="danger" onPress={() => leave(false)} loading={busy === 'leave'} disabled={online === false} />}
          {e.canGiveUp && <Button title={t('action.giveUp')} tone="danger" onPress={() => leave(true)} loading={busy === 'leave'} disabled={online === false} />}
          {e.state !== 'SERVING' && (
            <T variant="small" center>
              {t('queue.missedRule', { graceMin: cfg['queue.missed_grace_min'] })}
            </T>
          )}
        </View>
      )}

      {(e.state === 'WAITING' || (e.state === 'NEAR' && !called)) && <WhileYouWait ahead={e.aheadEntries} active={!called} salonId={e.salonId} />}

      {!active && <Outcome e={e} />}
    </Screen>
  );
}

/** CUS-06 outcomes. Completed (not auto-completed) → Rate; Removed / Day closed → reason category + nearby salons. */
function Outcome({ e }: { e: CustomerEntryView }) {
  const { t } = useI18n();
  const cfg = useClientConfig(e.salonId);
  const dayClosed = e.state === 'REMOVED' && e.removalReason === 'DAY_CLOSED';
  return (
    <Card>
      {e.state === 'COMPLETED' && <T variant="h3">{t('queue.completed')}</T>}
      {e.state === 'REMOVED' && !dayClosed && (
        <>
          <T variant="h3">{t('queue.removed')}</T>
          {e.removalReason && <T>{t('queue.removedReason', { reason: t(`removal.${e.removalReason}`) })}</T>}
        </>
      )}
      {dayClosed && <T variant="h3">{t('queue.dayClosed')}</T>}
      {e.state === 'LEFT' && <T variant="h3">{t('queue.left')}</T>}
      {e.state === 'MISSED' && <T variant="h3">{t('queue.missedNoRejoin')}</T>}
      <Row wrap style={{ marginTop: 12 }}>
        {e.state === 'COMPLETED' && !e.autoCompleted && cfg['feedback.enabled'] && <Button title={t('queue.rate')} icon="star-outline" onPress={() => router.push(`/rate/${e.entryId}?salonId=${e.salonId}`)} />}
        {(e.state === 'REMOVED' || e.state === 'LEFT' || e.state === 'MISSED') && <Button title={t('queue.nearby')} tone="outline" icon="search" onPress={() => router.push('/c/explore')} />}
      </Row>
    </Card>
  );
}
