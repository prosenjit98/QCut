import { useQueryClient } from '@tanstack/react-query';
import { parseReelUrl, type ReelProvider, type ReelsResponse } from '@qcut/shared';
import { useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import { PinGate } from '@/components/common';
import { FadeIn } from '@/components/Motion';
import { toast } from '@/components/Toast';
import { Button, Card, Empty, Icon, Input, Loading, Row, Screen, Section, T, type IconName } from '@/components/ui';
import { api } from '@/lib/api';
import { useApi, useErrorText } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { usePinToken } from '@/lib/owner';
import { C, R } from '@/lib/theme';

const MAX_REELS = 10;
const PROVIDER: Record<ReelProvider, { icon: IconName; label: string; tint: string }> = {
  YOUTUBE: { icon: 'logo-youtube', label: 'YouTube', tint: '#FF0033' },
  INSTAGRAM: { icon: 'logo-instagram', label: 'Instagram', tint: '#C13584' },
  FACEBOOK: { icon: 'logo-facebook', label: 'Facebook', tint: '#1877F2' },
};

/**
 * Owner reels: paste links to the salon's own public videos (YouTube Shorts / videos, Instagram or Facebook reels).
 * Customers see them first in "While you wait" on My Queue, followed by QCut's picks. PIN-gated like Services.
 */
export default function Reels() {
  const { t } = useI18n();
  return (
    <PinGate title={t('reels.ownerTitle')}>
      <Body />
    </PinGate>
  );
}

function Body() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const pinToken = usePinToken();
  const errText = useErrorText();
  const q = useApi<ReelsResponse>(['ownerReels'], '/owner/salon/reels');
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const parsed = url.trim() ? parseReelUrl(url) : null;
  const items = q.data?.items ?? [];
  const full = items.length >= MAX_REELS;

  const add = async () => {
    if (!parsed) return;
    setBusy('add');
    try {
      qc.setQueryData(['ownerReels'], await api<ReelsResponse>('/owner/salon/reels', { body: { url: url.trim(), title: title.trim() || null }, pinToken }));
      qc.invalidateQueries({ queryKey: ['reels'] });
      setUrl('');
      setTitle('');
      toast(t('reels.added'), 'ok', 'checkmark');
    } catch (e) {
      toast(errText(e), 'bad', 'alert-circle');
    } finally {
      setBusy(null);
    }
  };
  const remove = async (id: string) => {
    setBusy(id);
    try {
      qc.setQueryData(['ownerReels'], await api<ReelsResponse>(`/owner/salon/reels/${encodeURIComponent(id)}`, { method: 'DELETE', pinToken }));
      qc.invalidateQueries({ queryKey: ['reels'] });
    } catch (e) {
      toast(errText(e), 'bad', 'alert-circle');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen title={t('reels.ownerTitle')} back>
      <Card>
        <Row style={{ alignItems: 'flex-start' }}>
          <Icon name="play-circle-outline" size={22} color={C.tealDeep} />
          <T style={{ flex: 1 }}>{t('reels.ownerHint')}</T>
        </Row>
      </Card>

      <Section title={t('reels.addTitle')}>
        <Card>
          <Input
            label={t('reels.link')}
            value={url}
            onChangeText={setUrl}
            placeholder="https://youtube.com/shorts/…"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            maxLength={500}
            leftIcon="link-outline"
            error={url.trim() && !parsed ? t('reels.badLink') : undefined}
            editable={!full}
          />
          {parsed && (
            <FadeIn offset={6}>
              <Row style={{ marginTop: -6, marginBottom: 12 }}>
                <Icon name={PROVIDER[parsed.provider].icon} size={18} color={PROVIDER[parsed.provider].tint} />
                <T variant="small" bold color={C.okText}>
                  {t('reels.recognised', { app: PROVIDER[parsed.provider].label })}
                </T>
              </Row>
            </FadeIn>
          )}
          <Input label={t('reels.caption')} value={title} onChangeText={setTitle} placeholder={t('reels.captionHint')} maxLength={80} editable={!full} />
          <Button title={t('reels.add')} icon="add" onPress={add} loading={busy === 'add'} disabled={!parsed || full || busy !== null} />
          {full && (
            <T variant="small" style={{ marginTop: 8 }}>
              {t('reels.full', { n: MAX_REELS })}
            </T>
          )}
        </Card>
      </Section>

      <Section title={t('reels.yours', { n: items.length })}>
        {q.isLoading ? (
          <Loading />
        ) : !items.length ? (
          <Empty icon="film-outline" title={t('reels.none')} body={t('reels.noneHint')} />
        ) : (
          items.map((r, i) => {
            const p = PROVIDER[r.provider];
            return (
              <FadeIn key={r.id} delay={Math.min(i, 6) * 50}>
                <Card>
                  <Row>
                    <View style={{ width: 54, height: 72, borderRadius: R.sm, overflow: 'hidden', backgroundColor: C.navy900, alignItems: 'center', justifyContent: 'center' }}>
                      {r.provider === 'YOUTUBE' ? (
                        <Image source={{ uri: `https://i.ytimg.com/vi/${r.videoId}/default.jpg` }} style={{ width: 96, height: 72 }} resizeMode="cover" />
                      ) : (
                        <Icon name={p.icon} size={26} color={C.white} />
                      )}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Row gap={5}>
                        <Icon name={p.icon} size={15} color={p.tint} />
                        <T variant="small" bold color={C.text}>
                          {p.label}
                        </T>
                      </Row>
                      <T bold numberOfLines={2}>
                        {r.title ?? t('reels.untitled')}
                      </T>
                      <T variant="small" numberOfLines={1}>
                        {r.url.replace(/^https:\/\/(www\.)?/, '')}
                      </T>
                    </View>
                    <Pressable
                      onPress={() => remove(r.id)}
                      disabled={busy !== null}
                      hitSlop={10}
                      accessibilityRole="button"
                      accessibilityLabel={t('reels.remove')}
                      style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: busy === r.id ? 0.4 : 1 }}
                    >
                      <Icon name="trash-outline" size={22} color={C.bad} />
                    </Pressable>
                  </Row>
                </Card>
              </FadeIn>
            );
          })
        )}
      </Section>
      <T variant="small" center style={{ marginTop: 8 }}>
        {t('reels.qcutPicks')}
      </T>
    </Screen>
  );
}
