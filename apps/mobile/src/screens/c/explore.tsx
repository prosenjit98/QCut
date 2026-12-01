import { useFocusEffect } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import { SALON_TYPES, type DiscoveryResponse, type PublicQueueSummary, type SalonCard as SalonCardT, type SalonType } from '@qcut/shared';
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Wordmark } from '@/components/Brand';
import { OfflineBanner, SalonCard } from '@/components/common';
import { SalonsMap } from '@/components/SalonMap';
import { Banner, Button, Chip, Empty, ErrorView, HeaderBar, Icon, Input, Loading, Row, Segmented, T } from '@/components/ui';
import { useApi, useClientConfig, useDebounced } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { getFix, hasCoarse, requestCoarse } from '@/lib/location';
import { useMapsConfigured } from '@/lib/maps';
import { router } from '@/lib/nav';
import { isNewer, useRooms } from '@/lib/socket';
import { prefs } from '@/lib/storage';
import { C, S, TAB_BAR_SPACE } from '@/lib/theme';

const KM_OPTIONS = [1, 3, 6, 15];
const qs = (p: Record<string, string>) => Object.entries(p).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
const WAIT_OPTIONS = [15, 30, 60];

/**
 * DSC-01 Explore list and DSC-02 map. Open anywhere in India: salons near the coarse location, or — when location is
 * off — every listed salon across India (best rated first; the name search narrows it).
 * Filters: type, open now, distance (server) and "wait under" (client-side on the returned wait range). Refreshes on
 * pull and every 60 s; the first cards also get live `public` events (status, line, wait).
 */
export default function Explore() {
  const { t, lang } = useI18n();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const cfg = useClientConfig();
  const mapsKey = useMapsConfigured();
  const [loc, setLoc] = useState<{ lat: number; lng: number } | null>(null);
  const [locState, setLocState] = useState<'pending' | 'ok' | 'off'>('pending');
  const [type, setType] = useState<SalonType | null>(null);
  const [openNow, setOpenNow] = useState(false);
  const [maxKm, setMaxKm] = useState<number | null>(null);
  const [waitUnder, setWaitUnder] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const qDebounced = useDebounced(q);
  const [mode, setMode] = useState<'list' | 'map'>('list');
  const [mapNotice, setMapNotice] = useState<string | null>(null);
  const [selected, setSelected] = useState<SalonCardT | null>(null);

  const locate = useCallback(async (ask: boolean) => {
    const granted = (await hasCoarse()) || (ask && (await requestCoarse()) !== 'denied');
    if (!granted) return setLocState('off');
    const fix = await getFix({ precise: false, timeoutMs: 10_000, maxAgeMs: 10 * 60_000 });
    if (fix) {
      setLoc({ lat: fix.lat, lng: fix.lng });
      setLocState('ok');
    } else setLocState('off');
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (locState === 'pending') {
        prefs.get('askedLocation', false).then((asked) => {
          prefs.set('askedLocation', true);
          locate(!asked);
        });
      }
    }, [locState, locate]),
  );

  const params: Record<string, string> = {};
  if (loc && locState === 'ok') {
    params.lat = loc.lat.toFixed(4);
    params.lng = loc.lng.toFixed(4);
  }
  if (type) params.type = type;
  if (openNow) params.openNow = 'true';
  // The API defaults to 10 km; QCut's default is the join radius (`queue.join_radius_km`, 6 km, L4), sent explicitly.
  if (params.lat) params.maxKm = String(maxKm ?? cfg['queue.join_radius_km']);
  // "Wait under" is a server filter on the wait lower bound (API.md §3), so it applies to every page.
  if (waitUnder != null) params.maxWaitMin = String(waitUnder);
  if (mode === 'map') params.view = 'map';
  if (qDebounced.trim()) params.q = qDebounced.trim();
  params.limit = '30';
  // Wait for the first location answer, then always search: with a point (nearby) or without (all of India).
  const ready = locState !== 'pending';
  const path = ready ? `/discovery/salons?${qs(params)}` : null;
  const key = useMemo(() => ['discovery', path], [path]);
  const query = useApi<DiscoveryResponse>(key, path, { refetchInterval: 60_000 });

  // Live card status for the first cards (public rooms, versioned payloads).
  const versions = useRef(new Map<string, number>());
  const liveIds = (query.data?.items ?? []).slice(0, 10).map((s) => `salon:${s.id}:public`);
  useRooms(
    liveIds,
    ['public'],
    (_e, p: { salonId: string; version: number; summary: PublicQueueSummary }) => {
      if (!p?.summary) return;
      const cur = versions.current.get(p.salonId);
      if (!isNewer(p, cur != null ? { version: cur } : null)) return;
      versions.current.set(p.salonId, p.version);
      qc.setQueryData<DiscoveryResponse>(key, (old) =>
        old
          ? {
              ...old,
              items: old.items.map((s) =>
                s.id === p.salonId
                  ? { ...s, status: p.summary.status, inLine: p.summary.inLine, people: p.summary.people, waitLowMin: p.summary.waitLowMin, waitHighMin: p.summary.waitHighMin, breakUntil: p.summary.breakUntil }
                  : s,
              ),
            }
          : old,
      );
    },
    () => query.refetch(),
  );

  const items = query.data?.items ?? [];
  const enabledTypes = SALON_TYPES.filter((x) => cfg['salon_types.enabled'].includes(x));
  const mapAllowed = cfg['discovery.map.enabled'] && mapsKey;
  const center = loc ?? (items[0] ? { lat: items[0].lat, lng: items[0].lng } : null);

  const toggleMap = (m: 'list' | 'map') => {
    if (m === 'map' && !mapAllowed) {
      setMapNotice(mapsKey ? t('explore.mapOff') : t('explore.mapUnavailable'));
      setMode('list');
      return;
    }
    setMapNotice(null);
    setMode(m);
  };

  const filtered = !!type || openNow || waitUnder != null || maxKm != null || !!qDebounced.trim();
  const clearFilters = () => {
    setType(null);
    setOpenNow(false);
    setWaitUnder(null);
    setMaxKm(null);
    setQ('');
  };
  const km = maxKm ?? cfg['queue.join_radius_km'];

  // Two compact scroll rows: salon type, then every other filter (open now · wait · distance) in one row.
  const header = (
    <View>
      <ChipRow>
        <Chip label={t('explore.filterAll')} active={!type} onPress={() => setType(null)} />
        {enabledTypes.map((x) => (
          <Chip key={x} label={t(`salonType.${x}`)} active={type === x} onPress={() => setType(type === x ? null : x)} />
        ))}
      </ChipRow>
      <ChipRow>
        <Chip label={t('explore.openNow')} icon="time-outline" active={openNow} onPress={() => setOpenNow(!openNow)} />
        {WAIT_OPTIONS.map((n) => (
          <Chip key={`w${n}`} label={t('explore.waitUnder', { n })} active={waitUnder === n} onPress={() => setWaitUnder(waitUnder === n ? null : n)} />
        ))}
        {locState === 'ok' && <View style={{ width: 1, height: 22, backgroundColor: C.border, marginHorizontal: 2 }} />}
        {locState === 'ok' &&
          KM_OPTIONS.map((n) => <Chip key={`k${n}`} label={t('explore.within', { n })} icon={km === n ? 'navigate' : undefined} active={km === n} onPress={() => setMaxKm(n)} />)}
      </ChipRow>
      {locState === 'off' && (
        <Banner tone="info" icon="location-outline" text={t('explore.allIndia')} action={t('explore.useLocation')} onAction={() => locate(true)} />
      )}
      {!!mapNotice && <Banner tone="info" icon="map-outline" text={mapNotice} />}
      {mode === 'map' && mapAllowed && center && (
        <View>
          <SalonsMap salons={items} center={center} onSelect={setSelected} style={{ height: 360, marginVertical: 8 }} />
          {selected && <SalonCard s={selected} onPress={() => router.push(`/salon/${selected.id}`)} />}
        </View>
      )}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <HeaderBar style={{ paddingBottom: S.md }}>
        <Row gap={12}>
          <View style={{ flex: 1 }}>
            <View style={{ minHeight: 26, justifyContent: 'center' }}>
              <Wordmark dark width={58} />
            </View>
            <T variant="h2" color={C.white} numberOfLines={2} style={{ fontSize: 22, lineHeight: lang === 'en' ? 28 : 32 }}>
              {t('explore.title')}
            </T>
          </View>
          <Segmented
            dark
            small
            style={{ width: 104 }}
            value={mode}
            onChange={toggleMap}
            options={[
              { value: 'list', label: '', icon: 'list', accessibilityLabel: t('explore.list') },
              { value: 'map', label: '', icon: 'map-outline', accessibilityLabel: t('explore.map') },
            ]}
          />
        </Row>
        <Input
          value={q}
          onChangeText={setQ}
          placeholder={t('explore.search')}
          returnKeyType="search"
          accessibilityLabel={t('explore.search')}
          leftIcon="search"
          containerStyle={{ marginTop: S.md, marginBottom: 0 }}
          right={
            q ? (
              <Pressable onPress={() => setQ('')} hitSlop={8} style={{ padding: 10 }} accessibilityRole="button" accessibilityLabel={t('common.close')}>
                <Icon name="close-circle" size={18} color={C.faint} />
              </Pressable>
            ) : undefined
          }
        />
      </HeaderBar>
      <OfflineBanner />
      <FlatList
          data={mode === 'list' ? items : []}
          keyExtractor={(s) => s.id}
          renderItem={({ item, index }) => <SalonCard s={item} index={index} onPress={() => router.push(`/salon/${item.id}`)} />}
          ListHeaderComponent={header}
          ListEmptyComponent={
            mode === 'map' ? undefined : query.isLoading || locState === 'pending' ? (
              <Loading />
            ) : query.error ? (
              <ErrorView error={query.error} onRetry={() => query.refetch()} />
            ) : (
              <Empty
                icon="storefront-outline"
                title={t('explore.empty')}
                body={t('explore.emptyHint')}
                action={filtered ? t('explore.clearFilters') : undefined}
                onAction={clearFilters}
              />
            )
          }
          contentContainerStyle={{ paddingHorizontal: S.lg, paddingTop: S.md, paddingBottom: TAB_BAR_SPACE + insets.bottom }}
          refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} colors={[C.tealDeep]} />}
          initialNumToRender={8}
          windowSize={7}
          removeClippedSubviews
          keyboardShouldPersistTaps="handled"
        />
    </View>
  );
}

/** One horizontally scrolling row of filter chips, so the filters don't push the list/map off screen on small phones. */
function ChipRow({ children }: { children: ReactNode }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ marginBottom: S.sm + 2, flexGrow: 0, marginHorizontal: -S.lg }}
      contentContainerStyle={{ gap: S.sm, paddingHorizontal: S.lg, alignItems: 'center', paddingVertical: 2 }}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}
