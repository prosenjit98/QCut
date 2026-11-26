import { useQueryClient } from '@tanstack/react-query';
import type { SalonDetail } from '@qcut/shared';
import { useEffect, useState } from 'react';
import { Pressable } from 'react-native';
import { toast } from '@/components/Toast';
import { Button, Card, Chip, Icon, Input, Row, Screen, Section, T } from '@/components/ui';
import { api } from '@/lib/api';
import { useApi, useClientConfig, useErrorText } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { router, useParams } from '@/lib/nav';
import type { FeedbackTag, FeedbackView } from '@/lib/types';
import { C } from '@/lib/theme';

/**
 * FBK-01 Rate your visit (flag `feedback.enabled`): only for COMPLETED, not auto-completed app entries, within 72 h
 * (the server checks with `canRate`). 1–5 stars, optional tags for the salon type, optional private comment
 * (≤ 300; phone numbers and URLs are stripped by the server). Editable for 7 days (PATCH with the feedback id).
 */
export default function Rate() {
  const { entryId, salonId, feedbackId } = useParams<{ entryId: string; salonId?: string; feedbackId?: string }>();
  const { t, lang } = useI18n();
  const qc = useQueryClient();
  const errText = useErrorText();
  const cfg = useClientConfig(salonId);
  const salon = useApi<SalonDetail>(['salon', salonId], salonId ? `/salons/${salonId}` : null);
  const type = salon.data?.type;
  const tags = useApi<FeedbackTag[]>(['feedbackTags', type ?? 'all'], `/feedback-tags${type ? `?type=${type}` : ''}`, { staleTime: 60 * 60_000 });
  const [stars, setStars] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const max = cfg['feedback.comment_max_chars'];
  // "Change rating": pre-fill from GET /me/entries/:entryId/feedback (FBK-01, editable for 7 days). Always looked up
  // (404 = not rated yet), so opening Rate again from My queue edits the rating instead of a refused second POST.
  const existing = useApi<FeedbackView>(['myFeedback', entryId], entryId ? `/me/entries/${entryId}/feedback` : null);
  useEffect(() => {
    const f = existing.data;
    if (!f) return;
    setStars(f.rating);
    setPicked(f.tags);
    setComment(f.comment ?? '');
  }, [existing.data]);
  const editId = existing.data?.id ?? feedbackId;

  const submit = async () => {
    setBusy(true);
    try {
      // PATCH replaces the whole record, so the comment is always sent (empty = no comment).
      const body = { rating: stars, tags: picked, comment: comment.trim() };
      if (editId) await api<FeedbackView>(`/feedback/${editId}`, { method: 'PATCH', body });
      else await api<FeedbackView>(`/entries/${entryId}/feedback`, { body });
      qc.invalidateQueries({ queryKey: ['history'] });
      qc.invalidateQueries({ queryKey: ['myFeedback', entryId] });
      toast(t('rate.thanks'), 'ok', 'heart-outline');
      router.back();
    } catch (e) {
      toast(errText(e), 'bad', 'alert-circle');
    } finally {
      setBusy(false);
    }
  };

  const label = (g: FeedbackTag) => (lang === 'bn' && g.labelBn ? g.labelBn : lang === 'hi' && g.labelHi ? g.labelHi : g.label);
  return (
    <Screen title={editId ? t('rate.edit') : t('rate.title')} subtitle={salon.data?.name} back>
      <Card style={{ alignItems: 'center' }}>
        <T variant="h3" style={{ marginBottom: 10 }}>
          {t('rate.stars')}
        </T>
        <Row gap={6}>
          {[1, 2, 3, 4, 5].map((n) => (
            <Pressable key={n} onPress={() => setStars(n)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`${n} ★`} accessibilityState={{ selected: stars === n }} style={{ padding: 4 }}>
              <Icon name={n <= stars ? 'star' : 'star-outline'} size={44} color={n <= stars ? C.warn : C.muted} />
            </Pressable>
          ))}
        </Row>
      </Card>
      {!!tags.data?.length && (
        <Section title={t('rate.tags')}>
          <Row wrap>
            {tags.data.map((g) => (
              <Chip key={g.id} label={label(g)} active={picked.includes(g.code)} onPress={() => setPicked(picked.includes(g.code) ? picked.filter((x) => x !== g.code) : [...picked, g.code].slice(0, 10))} />
            ))}
          </Row>
        </Section>
      )}
      <Section title={t('rate.comment')}>
        <Input value={comment} onChangeText={(v) => setComment(v.slice(0, max))} multiline numberOfLines={4} maxLength={max} style={{ minHeight: 100, textAlignVertical: 'top' }} hint={`${comment.length}/${max}`} />
      </Section>
      <Button title={t('rate.submit')} big onPress={submit} disabled={stars === 0} loading={busy} />
    </Screen>
  );
}
