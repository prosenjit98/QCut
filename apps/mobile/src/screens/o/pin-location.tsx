import { useQueryClient } from '@tanstack/react-query';
import { pinFixAcceptable, type LocationFixInput, type OwnerSalonView } from '@qcut/shared';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { MiniMap } from '@/components/SalonMap';
import { toast } from '@/components/Toast';
import { Banner, Button, Card, Row, Screen, T } from '@/components/ui';
import { api } from '@/lib/api';
import { useApi, useClientConfig, useErrorText } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { requestPrecise, serverNow, watchForPreciseFix } from '@/lib/location';
import { useMapsConfigured } from '@/lib/maps';
import { router } from '@/lib/nav';
import { C } from '@/lib/theme';

/**
 * SAL-01 / MAP-01 on-site pin: "I'm at my shop now" needs a fresh, non-mock fix of 50 m or better (the server checks
 * with `pinFixAcceptable`; the same helper only enables the button here). Otherwise the salon stays unlisted until a
 * QCut agent sets the pin (ADM-04). No geocoding: the pin is the owner's device fix (MAP-02).
 */
export default function PinLocation() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const cfg = useClientConfig();
  const errText = useErrorText();
  const mapsKey = useMapsConfigured();
  const salon = useApi<OwnerSalonView>(['ownerSalon'], '/owner/salon');
  const [fix, setFix] = useState<LocationFixInput | null>(null);
  const [watching, setWatching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [denied, setDenied] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  const need = cfg['location.pin_accuracy_m'];

  const start = async () => {
    const p = await requestPrecise();
    if (p !== 'precise') return setDenied(true);
    setDenied(false);
    setWatching(true);
    stop.current?.();
    stop.current = watchForPreciseFix((f) => setFix((old) => (!old || f.accuracyM <= old.accuracyM || serverNow() - old.takenAt > 20_000 ? f : old)));
    setTimeout(() => setWatching(false), 45_000);
  };
  useEffect(() => {
    start();
    return () => stop.current?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const good = !!fix && pinFixAcceptable(fix, serverNow(), cfg);
  const save = async () => {
    if (!fix) return;
    setBusy(true);
    try {
      qc.setQueryData(['ownerSalon'], await api<OwnerSalonView>('/owner/salon/pin', { body: { fix } }));
      toast(t('owner.pinSaved'), 'ok', 'location');
      stop.current?.();
      router.back();
    } catch (e) {
      toast(errText(e), 'bad', 'alert-circle');
    } finally {
      setBusy(false);
    }
  };

  const s = salon.data;
  return (
    <Screen title={t('owner.pinTitle')} subtitle={s?.name} back>
      <Card>
        <T>{t('owner.pinHint', { m: need })}</T>
      </Card>
      {denied && <Banner tone="bad" icon="location-outline" text={t('join.preciseWhy')} action={t('common.retry')} onAction={start} />}
      <Card>
        {fix ? (
          <>
            <T variant="h3" color={good ? C.okText : C.warnText}>
              {t('owner.pinAccuracy', { m: fix.accuracyM })}
            </T>
            {fix.mock && <T color={C.badText}>{t('owner.pinMock')}</T>}
            {!good && !fix.mock && <T variant="small">{t('owner.pinTooPoor', { m: fix.accuracyM })}</T>}
            {mapsKey && <MiniMap key={`${fix.lat.toFixed(5)},${fix.lng.toFixed(5)}`} lat={fix.lat} lng={fix.lng} style={{ marginTop: 10 }} />}
          </>
        ) : (
          <Row>
            {watching && <ActivityIndicator color={C.tealDeep} />}
            <T>{t('owner.pinWaiting')}</T>
          </Row>
        )}
      </Card>
      <Button title={t('owner.pinHere')} icon="location" big disabled={!good} loading={busy} onPress={save} />
      {!watching && <Button title={t('common.retry')} tone="ghost" onPress={start} style={{ marginTop: 8 }} />}
      <T variant="small" center style={{ marginTop: 12 }}>
        {t('owner.pinAgent')}
      </T>
    </Screen>
  );
}
