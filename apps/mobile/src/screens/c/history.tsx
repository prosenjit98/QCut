import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { istDate } from '@qcut/shared';
import { FlatList, RefreshControl, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StateChip } from '@/components/common';
import { CustomerStatsCard } from '@/components/CustomerStats';
import { FadeIn } from '@/components/Motion';
import { Banner, Button, Card, Empty, ErrorView, Loading, Row, T } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { clock, dateShort } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { router } from '@/lib/nav';
import type { HistoryResponse, MissSummary } from '@/lib/types';
import { C, TAB_BAR_SPACE } from '@/lib/theme';

/** CUS-06 History (12 months) with the customer's own 30-day miss count and the gentle warning at the threshold. */
export default function History() {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const misses = useApi<MissSummary>(['misses'], '/me/misses');
  const q = useInfiniteQuery<HistoryResponse, ApiError>({
    queryKey: ['history'],
    queryFn: ({ pageParam }) => api<HistoryResponse>(`/me/history${pageParam ? `?cursor=${encodeURIComponent(String(pageParam))}` : ''}`),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  const m = misses.data;

  const header = (
    <View>
      <CustomerStatsCard />
      {m && (
        <Card>
          <T bold>{t('history.misses', { count: m.count30d })}</T>
          {m.warning && <T variant="small" color={C.warnText}>{t('queue.missWarning', { count: m.count30d })}</T>}
        </Card>
      )}
      {m?.restrictedUntil && <Banner tone="bad" icon="ban-outline" text={t('history.restricted', { time: `${dateShort(istDate(m.restrictedUntil))} ${clock(m.restrictedUntil)}` })} />}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={{ backgroundColor: C.navy950, paddingTop: insets.top + 10, paddingHorizontal: 16, paddingBottom: 14 }}>
        <T variant="h2" color={C.white}>
          {t('history.title')}
        </T>
      </View>
      <FlatList
        data={items}
        keyExtractor={(i) => i.entryId}
        ListHeaderComponent={header}
        renderItem={({ item, index }) => (
          <FadeIn delay={Math.min(index, 8) * 45}>
          <Card>
            <Row style={{ alignItems: 'flex-start' }}>
              <View style={{ flex: 1, gap: 4 }}>
                <T variant="h3">{item.salonName}</T>
                <T variant="small">
                  {dateShort(item.businessDate)} · #{item.token}
                </T>
                <StateChip state={item.state} />
                {item.removalReason && <T variant="small">{t('queue.removedReason', { reason: t(`removal.${item.removalReason}`) })}</T>}
              </View>
              {item.canRate ? (
                <Button title={t('queue.rate')} small icon="star-outline" onPress={() => router.push(`/rate/${item.entryId}?salonId=${item.salonId}`)} />
              ) : item.feedbackId ? (
                <Button title={t('rate.edit')} small tone="ghost" onPress={() => router.push(`/rate/${item.entryId}?salonId=${item.salonId}&feedbackId=${item.feedbackId}`)} />
              ) : null}
            </Row>
          </Card>
          </FadeIn>
        )}
        ListEmptyComponent={q.isLoading ? <Loading /> : q.error ? <ErrorView error={q.error} onRetry={() => q.refetch()} /> : <Empty icon="time-outline" title={t('history.empty')} />}
        ListFooterComponent={q.hasNextPage ? <Button title={t('history.loadMore')} tone="ghost" loading={q.isFetchingNextPage} onPress={() => q.fetchNextPage()} /> : undefined}
        contentContainerStyle={{ padding: 16, paddingBottom: TAB_BAR_SPACE + insets.bottom }}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void Promise.all([q.refetch(), misses.refetch(), qc.invalidateQueries({ queryKey: ['myStats'] })])} colors={[C.tealDeep]} />}
        initialNumToRender={10}
        removeClippedSubviews
      />
    </View>
  );
}
