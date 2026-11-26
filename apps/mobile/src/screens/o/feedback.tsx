import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { View } from 'react-native';
import { PinGate } from '@/components/common';
import { toast } from '@/components/Toast';
import { Badge, Button, Card, Empty, ErrorView, Icon, Loading, Row, Screen, Section, T } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { dateShort } from '@/lib/format';
import { confirm, useErrorText } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { usePinToken } from '@/lib/owner';
import type { OwnerFeedbackResponse } from '@/lib/types';
import { C } from '@/lib/theme';

/**
 * FBK-02 owner feedback (PIN-protected): average, star breakdown, tag counts and comments with a date only (never a
 * name), and Report. Publicly only the average and count are shown, from 5 ratings (L6).
 */
export default function OwnerFeedback() {
  const { t } = useI18n();
  return (
    <PinGate title={t('tab.feedback')}>
      <Body />
    </PinGate>
  );
}

function Body() {
  const { t } = useI18n();
  const pinToken = usePinToken();
  const errText = useErrorText();
  const qc = useQueryClient();
  const q = useInfiniteQuery<OwnerFeedbackResponse, ApiError>({
    queryKey: ['ownerFeedback'],
    queryFn: ({ pageParam }) => api<OwnerFeedbackResponse>(`/owner/feedback${pageParam ? `?cursor=${encodeURIComponent(String(pageParam))}` : ''}`, { pinToken }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const first = q.data?.pages[0];
  const comments = q.data?.pages.flatMap((p) => p.comments) ?? [];
  const report = async (id: string) => {
    if (!(await confirm(t('ofb.report'), t('ofb.reportConfirm')))) return;
    try {
      await api(`/owner/feedback/${id}/report`, { body: {}, pinToken });
      qc.invalidateQueries({ queryKey: ['ownerFeedback'] });
      toast(t('ofb.reported'), 'ok');
    } catch (e) {
      toast(errText(e), 'bad', 'alert-circle');
    }
  };
  const maxCount = first ? Math.max(1, ...Object.values(first.breakdown)) : 1;
  return (
    <Screen title={t('ofb.title')} tabs onRefresh={() => q.refetch()} refreshing={q.isRefetching}>
      {q.isLoading && <Loading />}
      {q.error && <ErrorView error={q.error} onRetry={() => q.refetch()} />}
      {first && (first.count === 0 ? <Empty icon="star-outline" title={t('ofb.none')} body={t('ofb.publicNote')} /> : (
        <>
          <Card>
            <Row>
              <Icon name="star" size={28} color={C.warn} />
              <T variant="h2">{first.avg != null ? first.avg.toFixed(1) : '–'}</T>
              <T style={{ flex: 1 }}>{t('ofb.average', { avg: first.avg != null ? first.avg.toFixed(1) : '–', count: first.count })}</T>
            </Row>
            {(['5', '4', '3', '2', '1'] as const).map((k) => (
              <Row key={k} style={{ marginTop: 6 }}>
                <T variant="small" style={{ width: 28 }}>
                  {k}★
                </T>
                <View style={{ flex: 1, height: 10, borderRadius: 5, backgroundColor: C.line }}>
                  <View style={{ width: `${(100 * (first.breakdown[k] ?? 0)) / maxCount}%`, height: 10, borderRadius: 5, backgroundColor: C.tealDeep }} />
                </View>
                <T variant="small" style={{ width: 36, textAlign: 'right' }}>
                  {String(first.breakdown[k] ?? 0)}
                </T>
              </Row>
            ))}
            <T variant="small" style={{ marginTop: 10 }}>
              {t('ofb.publicNote')}
            </T>
          </Card>
          {Object.keys(first.tagCounts).length > 0 && (
            <Row wrap>
              {Object.entries(first.tagCounts).map(([tag, n]) => (
                <Badge key={tag} text={`${tag} · ${n}`} tone="muted" />
              ))}
            </Row>
          )}
          <Section title={t('ofb.comments')}>
            {comments.map((c) => (
              <Card key={c.id}>
                <Row>
                  <T bold style={{ flex: 1 }}>
                    {'★'.repeat(c.rating)} · {dateShort(c.date)}
                  </T>
                  {c.reported ? <Badge text={t('ofb.reported')} tone="muted" /> : c.comment ? <Button title={t('ofb.report')} small tone="ghost" onPress={() => report(c.id)} /> : null}
                </Row>
                {!!c.tags.length && <T variant="small">{c.tags.join(', ')}</T>}
                {!!c.comment && <T style={{ marginTop: 4 }}>{c.comment}</T>}
              </Card>
            ))}
            {q.hasNextPage && <Button title={t('history.loadMore')} tone="ghost" loading={q.isFetchingNextPage} onPress={() => q.fetchNextPage()} />}
          </Section>
        </>
      ))}
    </Screen>
  );
}
