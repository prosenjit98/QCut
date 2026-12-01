import { ANALYTICS_RANGES, weekdayShortLocal, type OwnerAnalytics } from '@qcut/shared';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Bars, CountUp, FadeIn, FillBar } from '@/components/Motion';
import { Card, Empty, ErrorView, Icon, IconBubble, Loading, Row, Screen, Section, Segmented, T, type IconName } from '@/components/ui';
import { dateShort, hm12 } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { C, R, SHADOW } from '@/lib/theme';

type Range = (typeof ANALYTICS_RANGES)[number];

/**
 * Owner Insights tab: served, app vs walk-in, waits, service time, misses, repeat customers, a daily trend, busiest
 * hours and weekdays, top services and rating. No PIN gate on purpose — aggregate counts only, nothing personal and
 * nothing that changes the salon (the server endpoint doesn't ask for the PIN token either).
 */
export default function Insights() {
  const { t, lang } = useI18n();
  const [days, setDays] = useState<Range>(30);
  const q = useApi<OwnerAnalytics>(['ownerAnalytics', days], `/owner/analytics?days=${days}`, { staleTime: 60_000 });
  const a = q.data;

  const range = (
    <Segmented
      value={String(days)}
      onChange={(v) => setDays(Number(v) as Range)}
      options={ANALYTICS_RANGES.map((n) => ({ value: String(n), label: t('insights.range', { n }) }))}
      style={{ marginBottom: 8 }}
    />
  );

  return (
    <Screen title={t('tab.insights')} subtitle={t('insights.subtitle')} tabs onRefresh={() => q.refetch()} refreshing={q.isRefetching}>
      {range}
      <Row gap={6} style={{ marginBottom: 12, paddingHorizontal: 2 }}>
        <Icon name="lock-open-outline" size={14} color={C.mutedText} />
        <T variant="small" style={{ flex: 1 }}>
          {t('insights.noPin')}
        </T>
      </Row>
      {q.isLoading ? (
        <Loading count={4} />
      ) : q.error || !a ? (
        <ErrorView error={q.error} onRetry={() => q.refetch()} />
      ) : a.totals.joined === 0 ? (
        <Empty icon="bar-chart-outline" title={t('insights.empty')} body={t('insights.emptyHint')} />
      ) : (
        <Body a={a} lang={lang} key={days} />
      )}
    </Screen>
  );
}

function Body({ a, lang }: { a: OwnerAnalytics; lang: string }) {
  const { t } = useI18n();
  const mins = (n: number | null) => (n == null ? '—' : t('insights.minutes', { n: Math.round(n) }));
  const peakHour = a.hours.reduce((best, x, i) => (x > a.hours[best] ? i : best), 0);
  const peakDay = a.weekdays.reduce((best, x, i) => (x > a.weekdays[best] ? i : best), 0);
  // Show the working part of the day only: first to last hour with any joins (at least 9 AM – 9 PM).
  const used = a.hours.map((x, i) => (x > 0 ? i : -1)).filter((i) => i >= 0);
  const h0 = Math.min(9, used[0] ?? 9);
  const h1 = Math.max(21, used[used.length - 1] ?? 21);
  const hourVals = a.hours.slice(h0, h1 + 1);
  const hourLabels: Record<number, string> = {};
  for (let i = 0; i < hourVals.length; i += 3) hourLabels[i] = hm12(`${String(h0 + i).padStart(2, '0')}:00`);
  const dayLabels: Record<number, string> = { 0: dateShort(a.from), [a.daily.length - 1]: dateShort(a.to) };
  const topMax = Math.max(1, ...a.topServices.map((s) => s.count));

  return (
    <View>
      <View style={st.grid}>
        <Tile delay={0} icon="people" label={t('insights.served')} wide>
          <CountUp value={a.totals.served} variant="display" color={C.tealDeep} />
          <T variant="small">{t('insights.appWalkIn', { app: a.totals.servedApp, walkIn: a.totals.servedWalkIn })}</T>
          {a.totals.people !== a.totals.served && <T variant="small">{t('insights.people', { n: a.totals.people })}</T>}
        </Tile>
        <Tile delay={60} icon="hourglass-outline" label={t('insights.avgWait')}>
          <CountUp value={a.avgWaitMin ?? 0} format={(n) => (a.avgWaitMin == null ? '—' : mins(n))} variant="h2" />
        </Tile>
        <Tile delay={120} icon="cut-outline" label={t('insights.avgService')}>
          <CountUp value={a.avgServiceMin ?? 0} format={(n) => (a.avgServiceMin == null ? '—' : mins(n))} variant="h2" />
        </Tile>
        <Tile delay={180} icon="alert-circle-outline" label={t('insights.missRate')}>
          <CountUp value={a.totals.missed} variant="h2" color={a.totals.missed ? C.warnText : undefined} />
          {a.missRate != null && <T variant="small">{`${Math.round(a.missRate * 100)}%`}</T>}
        </Tile>
        <Tile delay={240} icon="repeat" label={t('insights.repeat')}>
          <CountUp value={a.totals.repeatCustomers} variant="h2" />
          <T variant="small">{t('insights.repeatOf', { repeat: a.totals.repeatCustomers, unique: a.totals.uniqueCustomers })}</T>
        </Tile>
        <Tile delay={300} icon="calendar-outline" label={t('insights.daysOpen')}>
          <CountUp value={a.totals.daysOpen} format={(n) => `${Math.round(n)} / ${a.days}`} variant="h2" />
        </Tile>
      </View>

      <Section title={t('insights.daily')}>
        <FadeIn delay={150}>
          <Card>
            <Bars values={a.daily.map((d) => d.served)} highlight={a.daily.length - 1} labels={dayLabels} gap={a.days > 30 ? 1 : 3} />
          </Card>
        </FadeIn>
      </Section>

      <Section title={t('insights.hours')} right={<T variant="small" bold color={C.tealDeep}>{t('insights.peak', { time: hm12(`${String(peakHour).padStart(2, '0')}:00`) })}</T>}>
        <FadeIn delay={200}>
          <Card>
            <Bars values={hourVals} highlight={peakHour - h0} labels={hourLabels} color={C.tealGlow} />
          </Card>
        </FadeIn>
      </Section>

      <Section title={t('insights.weekdays')}>
        <FadeIn delay={250}>
          <Card>
            <Bars values={a.weekdays} highlight={peakDay} labels={Object.fromEntries(a.weekdays.map((_, i) => [i, weekdayShortLocal(lang, i)]))} gap={8} height={80} />
          </Card>
        </FadeIn>
      </Section>

      {a.topServices.length > 0 && (
        <Section title={t('insights.topServices')}>
          <Card>
            {a.topServices.map((s, i) => (
              <View key={s.name} style={{ marginBottom: i === a.topServices.length - 1 ? 0 : 12 }}>
                <Row style={{ marginBottom: 5 }}>
                  <T bold style={{ flex: 1 }} numberOfLines={1}>
                    {s.name}
                  </T>
                  <T bold color={C.tealDeep} tabular>
                    {String(s.count)}
                  </T>
                </Row>
                <FillBar fraction={s.count / topMax} delay={i * 90} />
              </View>
            ))}
          </Card>
        </Section>
      )}

      <Section title={t('insights.rating')}>
        <FadeIn delay={300}>
          <Card>
            <Row gap={12}>
              <IconBubble name="star" size={44} />
              <View style={{ flex: 1 }}>
                <T variant="h3">{a.rating.avg != null && a.rating.count > 0 ? t('insights.ratingValue', { avg: a.rating.avg.toFixed(1), count: a.rating.count }) : t('insights.noRating')}</T>
                {a.rating.inRange > 0 && <T variant="small">{t('insights.newRatings', { n: a.rating.inRange })}</T>}
              </View>
            </Row>
          </Card>
        </FadeIn>
      </Section>
    </View>
  );
}

function Tile({ icon, label, children, wide, delay }: { icon: IconName; label: string; children: ReactNode; wide?: boolean; delay: number }) {
  return (
    <FadeIn delay={delay} style={wide ? st.tileWide : st.tile}>
      <View style={st.tileInner}>
        <Row gap={6} style={{ marginBottom: 4 }}>
          <Icon name={icon} size={15} color={C.tealDeep} />
          <T variant="label" style={{ flex: 1 }} numberOfLines={2}>
            {label}
          </T>
        </Row>
        {children}
      </View>
    </FadeIn>
  );
}

const st = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexBasis: '47%', flexGrow: 1 },
  tileWide: { flexBasis: '100%' },
  tileInner: { flex: 1, backgroundColor: C.white, borderRadius: R.card, padding: 14, borderWidth: 1, borderColor: '#E6EEF0', gap: 2, ...SHADOW.card },
});
