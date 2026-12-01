import { istDate, type CustomerStats } from '@qcut/shared';
import { StyleSheet, View } from 'react-native';
import { dateShort } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { C, GRADIENT, R, SHADOW } from '@/lib/theme';
import { CountUp, FadeIn } from './Motion';
import { Icon, Row, T } from './ui';

/**
 * Customer "Your QCut" stats (top of History): visits, salons, average wait, favourite salon and the minutes waited
 * from anywhere instead of on a salon bench. GET /me/stats (own entries only, 12 months).
 */
export function CustomerStatsCard() {
  const { t } = useI18n();
  const q = useApi<CustomerStats>(['myStats'], '/me/stats', { staleTime: 60_000 });
  const s = q.data;
  if (!s) return null;
  return (
    <FadeIn>
      <View style={cs.card}>
        <Row gap={8} style={{ marginBottom: 12 }}>
          <Icon name="sparkles" size={16} color={C.tealGlow} />
          <T variant="label" color={C.tealGlow} style={{ flex: 1 }}>
            {t('stats.title')}
          </T>
          <T variant="label" color={C.onDarkMuted}>
            {t('stats.since', { date: dateShort(istDate(s.memberSince)) })}
          </T>
        </Row>
        {s.visits === 0 ? (
          <T color={C.white}>{t('stats.start')}</T>
        ) : (
          <>
            <Row style={{ alignItems: 'flex-start' }}>
              <Stat label={t('stats.visits')} value={s.visits} sub={t('stats.thisMonth', { n: s.visitsThisMonth })} />
              <Stat label={t('stats.salons')} value={s.salonsVisited} />
              <Stat label={t('stats.avgWait')} value={s.avgWaitMin ?? 0} format={(n) => (s.avgWaitMin == null ? '—' : t('insights.minutes', { n: Math.round(n) }))} />
            </Row>
            {s.totalWaitMin > 0 && (
              <Row gap={8} style={cs.line}>
                <Icon name="walk-outline" size={16} color={C.tealGlow} />
                <T variant="small" color={C.white} style={{ flex: 1 }}>
                  {t('stats.remote', { n: s.totalWaitMin })}
                </T>
              </Row>
            )}
            {s.favourite && (
              <Row gap={8} style={cs.line}>
                <Icon name="heart" size={16} color="#F472B6" />
                <T variant="small" color={C.white} style={{ flex: 1 }} numberOfLines={2}>
                  {t('stats.favourite', { name: s.favourite.name, n: s.favourite.visits })}
                </T>
              </Row>
            )}
          </>
        )}
      </View>
    </FadeIn>
  );
}

function Stat({ label, value, sub, format }: { label: string; value: number; sub?: string; format?: (n: number) => string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <T variant="label" color={C.onDarkMuted}>
        {label}
      </T>
      <CountUp value={value} format={format} variant="h2" color={C.white} />
      {!!sub && (
        <T variant="label" color={C.tealGlow}>
          {sub}
        </T>
      )}
    </View>
  );
}

const cs = StyleSheet.create({
  card: { borderRadius: R.card, padding: 16, marginBottom: 12, backgroundColor: C.navy900, backgroundImage: GRADIENT.navyStage, ...SHADOW.raised },
  line: { marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.08)' },
});
