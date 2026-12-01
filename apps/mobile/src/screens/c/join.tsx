import { useQueryClient } from '@tanstack/react-query';
import { classifyJoinLocation, type CustomerEntryView, type LocationFixInput, type SalonDetail } from '@qcut/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { OfflineBanner } from '@/components/common';
import { BookedHero, BookingOverlay, FadeIn, PopIn } from '@/components/Motion';
import { Banner, Button, Card, Check, Chip, ErrorView, Input, Loading, Row, Screen, Section, Stepper, T } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { clock } from '@/lib/format';
import { useApi, useClientConfig, useErrorText, useOnline } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { getFix, requestPrecise, serverNow } from '@/lib/location';
import { router, useParams } from '@/lib/nav';
import { notificationsAllowed, registerForPush } from '@/lib/push';
import { prefs, randomId } from '@/lib/storage';
import { C } from '@/lib/theme';

type LocState = { kind: 'checking' } | { kind: 'fix'; fix: LocationFixInput } | { kind: 'none' };

/**
 * CUS-01 Join: optional services, party size, note (≤ 80). Location per BR-18 with a one-time precise prompt: the
 * fix (or null when denied / timed out) goes to the server, which decides VERIFIED / APPROXIMATE / refused. The
 * preview below uses the shared `classifyJoinLocation` only to explain what will happen. Notifications must be on,
 * or the customer ticks "I'll keep QCut open". Confirmation shows token, position, wait, Arrive by and the miss rule.
 */
export default function Join() {
  const { id } = useParams<{ id: string }>();
  const { t } = useI18n();
  const qc = useQueryClient();
  const online = useOnline();
  const errText = useErrorText();
  const cfg = useClientConfig(id);
  const salon = useApi<SalonDetail>(['salon', id], id ? `/salons/${id}` : null);
  const [services, setServices] = useState<string[]>([]);
  const [party, setParty] = useState(1);
  const [note, setNote] = useState('');
  const [loc, setLoc] = useState<LocState>({ kind: 'checking' });
  const [notif, setNotif] = useState<boolean | null>(null);
  const [keepOpen, setKeepOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [joined, setJoined] = useState<CustomerEntryView | null>(null);
  const [firstJoin, setFirstJoin] = useState(false);
  // One key per join attempt: a retry after a lost response returns the stored result (no double join).
  const idemKey = useRef(randomId());

  const locate = useCallback(async () => {
    setLoc({ kind: 'checking' });
    const perm = await requestPrecise();
    if (perm === 'denied') return setLoc({ kind: 'none' });
    const fix = await getFix({ precise: true, timeoutMs: 15_000 });
    setLoc(fix ? { kind: 'fix', fix } : { kind: 'none' });
  }, []);

  useEffect(() => {
    locate();
    notificationsAllowed().then(setNotif);
    prefs.get('joinedBefore', false).then((v) => setFirstJoin(!v));
  }, [locate]);

  const s = salon.data;
  if (!s) return <Screen title={t('join.title')} back>{salon.error ? <ErrorView error={salon.error} onRetry={() => salon.refetch()} /> : <Loading />}</Screen>;

  const preview = loc.kind === 'fix' ? classifyJoinLocation(loc.fix, { lat: s.lat, lng: s.lng }, serverNow(), cfg) : null;
  const partyMax = cfg['queue.party_size_max'];
  const noteMax = cfg['queue.note_max_chars'];
  const notifOk = notif === true || keepOpen;
  const canJoin = online !== false && loc.kind !== 'checking' && notifOk && !preview?.refused;

  const enableNotif = async () => {
    const ok = await registerForPush();
    setNotif(ok || (await notificationsAllowed()));
  };

  const join = async () => {
    setBusy(true);
    setErr(null);
    // The booking animation stays up at least this long, so a fast response doesn't just flash it.
    const minShow = new Promise<void>((r) => setTimeout(r, 1600));
    try {
      // Re-take a fix if the one we have is older than the server's freshness window (2 min, D-24).
      let fix = loc.kind === 'fix' ? loc.fix : null;
      if (fix && serverNow() - fix.takenAt > (cfg['location.fix_max_age_sec'] - 15) * 1000) fix = await getFix({ precise: true, timeoutMs: 10_000 });
      const r = await api<{ entry: CustomerEntryView }>(`/salons/${s.id}/queue/join`, {
        idempotent: idemKey.current,
        body: { partySize: party, serviceIds: services, note: note.trim() || undefined, fix, notificationsOk: notifOk },
      });
      await prefs.set('joinedBefore', true);
      await minShow;
      qc.setQueryData(['myEntry'], { entry: r.entry, salonName: s.name });
      qc.invalidateQueries({ queryKey: ['salon', s.id] });
      qc.invalidateQueries({ queryKey: ['myStats'] });
      setJoined(r.entry);
    } catch (e) {
      if (!(e instanceof ApiError && e.code === 'NETWORK')) idemKey.current = randomId();
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };

  if (joined) {
    return (
      <Screen title={t('join.joinedTitle')} subtitle={s.name}>
        <Card style={{ alignItems: 'center', gap: 6, overflow: 'visible' }}>
          <BookedHero title={t('join.booked')} />
          <FadeIn delay={450}>
            <T variant="label" center>
              {t('queue.token')}
            </T>
          </FadeIn>
          <PopIn delay={520} from={0.3}>
            <T variant="h1" style={{ fontSize: 64, lineHeight: 72, fontVariant: ['tabular-nums'] }}>
              #{joined.token}
            </T>
          </PopIn>
          <FadeIn delay={650} style={{ alignItems: 'center', gap: 6 }}>
            {joined.position != null && <T variant="h3">{t('queue.position', { position: joined.position })}</T>}
            {joined.waitFrom != null && joined.waitTo != null && <T>{t('queue.wait', { from: clock(joined.waitFrom), to: clock(joined.waitTo) })}</T>}
            {joined.arriveBy != null && (
              <T variant="h3" color={C.tealDeep}>
                {t('queue.arriveBy', { time: clock(joined.arriveBy) })}
              </T>
            )}
            <T variant="small" center>
              {t('queue.missedRule', { graceMin: cfg['queue.missed_grace_min'] })}
            </T>
          </FadeIn>
        </Card>
        {joined.trust === 'APPROXIMATE' && <Banner tone="info" icon="location-outline" text={t('join.locationApprox')} />}
        <FadeIn delay={800}>
          <Button title={t('salon.seeMyQueue')} big glow iconRight="arrow-forward" onPress={() => router.replace('/c/queue')} style={{ marginTop: 12 }} />
        </FadeIn>
      </Screen>
    );
  }

  const queueable = s.services.filter((x) => x.queueable);
  return (
    <Screen title={t('join.title')} subtitle={s.name} back banner={<OfflineBanner />}>
      {queueable.length > 0 && (
        <Section title={t('join.services')}>
          <Row wrap>
            {queueable.map((sv) => (
              <Chip
                key={sv.id}
                label={`${sv.name} · ${t('common.min', { n: sv.durationMin })}`}
                active={services.includes(sv.id)}
                onPress={() => setServices(services.includes(sv.id) ? services.filter((x) => x !== sv.id) : [...services, sv.id])}
              />
            ))}
          </Row>
        </Section>
      )}

      {partyMax > 1 && (
        <Section title={t('join.party')}>
          <Stepper value={party} min={1} max={partyMax} onChange={setParty} />
          <T variant="small">{t('queue.bringingChild')}</T>
        </Section>
      )}

      <Section title={t('join.note')}>
        <Input value={note} onChangeText={(v) => setNote(v.slice(0, noteMax))} placeholder={t('join.notePlaceholder')} maxLength={noteMax} hint={`${note.length}/${noteMax}`} />
      </Section>

      <Section title={t('join.location')}>
        <Card>
          {loc.kind === 'checking' ? (
            <Row>
              <ActivityIndicator color={C.tealDeep} />
              <T>{t('join.locationChecking')}</T>
            </Row>
          ) : loc.kind === 'none' ? (
            <T>{t('join.locationDenied')}</T>
          ) : preview?.refused ? (
            <T bold color={C.badText}>
              {t('join.tooFar', { km: cfg['queue.join_radius_km'] })}
            </T>
          ) : preview?.trust === 'VERIFIED' ? (
            <T>{t('join.locationVerified')}</T>
          ) : (
            <T>{t('join.locationApprox')}</T>
          )}
          <T variant="small" style={{ marginTop: 6 }}>
            {t('join.preciseWhy')}
          </T>
          {loc.kind !== 'checking' && <Button title={t('join.locationRetry')} tone="ghost" small onPress={locate} />}
        </Card>
      </Section>

      <Section title={t('join.notifications')}>
        <Card>
          {notif ? (
            <T>{t('join.notifOn')}</T>
          ) : (
            <View>
              <T>{t('join.notifOff')}</T>
              <Button title={t('join.enableNotif')} tone="outline" small onPress={enableNotif} style={{ marginVertical: 8 }} />
              <Check label={t('queue.keepOpen')} value={keepOpen} onChange={setKeepOpen} />
            </View>
          )}
          {firstJoin && (
            <T variant="small" style={{ marginTop: 6 }}>
              {t('join.battery')}
            </T>
          )}
        </Card>
      </Section>

      <T variant="small" style={{ marginTop: 12 }}>
        {t('queue.missedRule', { graceMin: cfg['queue.missed_grace_min'] })}
      </T>
      {!!err && (
        <Banner tone="bad" icon="alert-circle" text={err} />
      )}
      {online === false && <T variant="small">{t('join.offline')}</T>}
      <Button title={t('join.confirm')} big glow onPress={join} loading={busy} disabled={!canJoin} style={{ marginTop: 12 }} />
      <BookingOverlay visible={busy} title={t('join.booking')} hint={t('join.bookingHint')} />
    </Screen>
  );
}
