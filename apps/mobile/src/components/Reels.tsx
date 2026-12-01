import { REEL_PLAYER_HOSTS, reelEmbedUrl, reelThumbUrl, type ReelProvider, type ReelsResponse, type ReelView } from '@qcut/shared';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Linking, Modal, Pressable, StatusBar, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import WebView, { type WebViewNavigation } from 'react-native-webview';
import { useApi, useClientConfig } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { C, R, SHADOW } from '@/lib/theme';
import { FadeIn } from './Motion';
import { Card, Icon, Row, T, type IconName } from './ui';

/*
 * Reels while you wait (My Queue). Only individual public videos, each played in its provider's own embed (YouTube
 * iframe, Instagram / Facebook embed page); never a provider feed. The salon's own reels come first, then QCut's
 * picks. Nothing loads or plays until the customer taps (many customers are on mobile data), and the player is
 * unmounted with the rest of "While you wait" the moment they are called.
 */

const PROVIDER: Record<ReelProvider, { icon: IconName; label: string; tint: string }> = {
  YOUTUBE: { icon: 'logo-youtube', label: 'YouTube', tint: '#FF0033' },
  INSTAGRAM: { icon: 'logo-instagram', label: 'Instagram', tint: '#E1306C' },
  FACEBOOK: { icon: 'logo-facebook', label: 'Facebook', tint: '#1877F2' },
};

const CARD_W = 118;
const CARD_H = 200;

export function ReelsStrip({ salonId }: { salonId: string }) {
  const { t } = useI18n();
  const cfg = useClientConfig(salonId);
  const enabled = cfg['engagement.reels.enabled'] !== false;
  const q = useApi<ReelsResponse>(['reels', salonId], enabled ? `/salons/${encodeURIComponent(salonId)}/reels` : null, { staleTime: 10 * 60_000 });
  const [open, setOpen] = useState<number | null>(null);
  const items = q.data?.items ?? [];
  if (!enabled || !items.length) return null;
  return (
    <Card>
      <Row style={{ marginBottom: 4 }}>
        <Icon name="play-circle" size={20} color={C.tealDeep} />
        <T variant="h3" style={{ flex: 1 }}>
          {t('reels.title')}
        </T>
      </Row>
      <T variant="small" style={{ marginBottom: 10 }}>
        {t('reels.hint')}
      </T>
      <FlatList
        horizontal
        data={items}
        keyExtractor={(r) => r.id}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 10, paddingRight: 4 }}
        renderItem={({ item, index }) => (
          <FadeIn delay={Math.min(index, 5) * 70} offset={10}>
            <ReelCard reel={item} onPress={() => setOpen(index)} />
          </FadeIn>
        )}
      />
      {open !== null && <ReelPlayer reels={items} start={open} onClose={() => setOpen(null)} />}
    </Card>
  );
}

function ReelCard({ reel, onPress }: { reel: ReelView; onPress: () => void }) {
  const { t } = useI18n();
  const p = PROVIDER[reel.provider];
  const thumb = reelThumbUrl(reel);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${t('reels.play')}: ${reel.title ?? p.label}`}
      style={({ pressed }) => [rc.card, pressed && { transform: [{ scale: 0.97 }] }]}
    >
      {thumb ? (
        <Image source={{ uri: thumb }} style={StyleSheet.absoluteFill} resizeMode="cover" />
      ) : (
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', paddingTop: 44, backgroundColor: p.tint, opacity: 0.18 }]} />
      )}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(7,29,41,0.28)' }]} />
      <View style={rc.play}>
        <Icon name="play" size={22} color={C.white} style={{ marginLeft: 3 }} />
      </View>
      {reel.source === 'SALON' && (
        <View style={rc.salonTag}>
          <T variant="small" bold color={C.navy950} style={{ fontSize: 11, lineHeight: 14 }}>
            {t('reels.fromSalon')}
          </T>
        </View>
      )}
      <View style={rc.foot}>
        <Row gap={5}>
          <Icon name={p.icon} size={14} color={C.white} />
          <T variant="small" bold color={C.white} style={{ fontSize: 11, lineHeight: 14 }}>
            {p.label}
          </T>
        </Row>
        {!!reel.title && (
          <T variant="small" bold color={C.white} numberOfLines={2} style={{ fontSize: 12, lineHeight: 16, marginTop: 3 }}>
            {reel.title}
          </T>
        )}
      </View>
    </Pressable>
  );
}

const rc = StyleSheet.create({
  card: { width: CARD_W, height: CARD_H, borderRadius: R.md, overflow: 'hidden', backgroundColor: C.navy900, ...SHADOW.soft },
  play: {
    position: 'absolute',
    top: CARD_H / 2 - 26,
    left: CARD_W / 2 - 22,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(7,29,41,0.55)',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.85)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  salonTag: { position: 'absolute', top: 8, left: 8, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, backgroundColor: C.tealGlow },
  foot: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 8, backgroundColor: 'rgba(7,29,41,0.62)' },
});

// ---------------------------------------------------------------- full-screen player

/** Origin the YouTube iframe is hosted under (YouTube refuses embeds that send no referrer). */
const PLAYER_ORIGIN = 'https://qcut.app/';

function youtubeHtml(src: string) {
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1"><style>html,body{margin:0;height:100%;background:#000;overflow:hidden}iframe{position:absolute;top:0;left:0;width:100%;height:100%;border:0}</style></head><body><iframe src="${src}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></body></html>`;
}

function allowedHost(url: string) {
  if (url.startsWith('about:') || url.startsWith('data:') || url.startsWith(PLAYER_ORIGIN)) return true;
  const m = /^https:\/\/([^/?#:]+)/i.exec(url);
  if (!m) return false;
  const host = m[1]!.toLowerCase();
  return REEL_PLAYER_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}

function ReelPlayer({ reels, start, onClose }: { reels: ReelView[]; start: number; onClose: () => void }) {
  const { t } = useI18n();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [current, setCurrent] = useState(start);
  // The pager sits between our own top and bottom bars, so they never cover the provider's controls.
  const [pageH, setPageH] = useState(0);
  const viewable = useRef(({ viewableItems }: { viewableItems: Array<{ index?: number | null; isViewable: boolean }> }) => {
    const first = viewableItems.find((v) => v.isViewable);
    if (first?.index != null) setCurrent(first.index);
  }).current;
  const getItemLayout = useCallback((_: unknown, index: number) => ({ length: pageH, offset: pageH * index, index }), [pageH]);
  const reel = reels[current];

  return (
    <Modal visible animationType="slide" statusBarTranslucent onRequestClose={onClose} supportedOrientations={['portrait']}>
      <StatusBar barStyle="light-content" />
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        <View style={[pl.top, { paddingTop: insets.top + 6 }]}>
          <View style={pl.counter}>
            <T variant="small" bold color={C.white}>
              {t('reels.count', { n: current + 1, total: reels.length })}
            </T>
          </View>
          {!!reel?.title && (
            <T bold color={C.white} numberOfLines={1} style={{ flex: 1, marginHorizontal: 10 }}>
              {reel.title}
            </T>
          )}
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.close')} hitSlop={10} style={pl.close}>
            <Icon name="close" size={24} color={C.white} />
          </Pressable>
        </View>

        <View style={{ flex: 1 }} onLayout={(e) => setPageH(Math.round(e.nativeEvent.layout.height))}>
          {pageH > 0 && (
            <FlatList
              data={reels}
              keyExtractor={(r) => r.id}
              pagingEnabled
              initialScrollIndex={start}
              getItemLayout={getItemLayout}
              showsVerticalScrollIndicator={false}
              onViewableItemsChanged={viewable}
              viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
              windowSize={3}
              renderItem={({ item, index }) => (
                <View style={{ width, height: pageH, justifyContent: 'center' }}>
                  {/* Only the reel on screen gets a live player: swiping away unmounts it, which stops its audio. */}
                  {index === current ? <ReelWeb reel={item} /> : <Poster reel={item} />}
                </View>
              )}
            />
          )}
        </View>

        {reel && (
          <View style={[pl.bottom, { paddingBottom: insets.bottom + 12 }]}>
            <Pressable onPress={() => Linking.openURL(reel.url).catch(() => undefined)} accessibilityRole="link" style={pl.openBtn}>
              <Icon name={PROVIDER[reel.provider].icon} size={16} color={C.white} />
              <T variant="small" bold color={C.white}>
                {t('reels.openIn', { app: PROVIDER[reel.provider].label })}
              </T>
            </Pressable>
            <View style={{ flex: 1 }} />
            {current < reels.length - 1 && (
              <Row gap={4}>
                <Icon name="chevron-up" size={16} color="rgba(255,255,255,0.75)" />
                <T variant="small" color="rgba(255,255,255,0.75)">
                  {t('reels.swipe')}
                </T>
              </Row>
            )}
          </View>
        )}
      </View>
    </Modal>
  );
}

function Poster({ reel }: { reel: ReelView }) {
  const thumb = reelThumbUrl(reel);
  return thumb ? (
    <Image source={{ uri: thumb }} style={{ width: '100%', aspectRatio: 4 / 3, opacity: 0.6 }} resizeMode="cover" />
  ) : (
    <View style={{ alignItems: 'center' }}>
      <Icon name={PROVIDER[reel.provider].icon} size={64} color="rgba(255,255,255,0.25)" />
    </View>
  );
}

function ReelWeb({ reel }: { reel: ReelView }) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  const embed = reelEmbedUrl(reel);
  const source = reel.provider === 'YOUTUBE' ? { html: youtubeHtml(embed), baseUrl: PLAYER_ORIGIN } : { uri: embed };
  const onNav = (req: WebViewNavigation) => {
    if (allowedHost(req.url)) return true;
    // Links inside the embed (channel, "Watch on …") leave the app instead of navigating the player.
    Linking.openURL(req.url).catch(() => undefined);
    return false;
  };
  if (failed) {
    return (
      <View style={{ alignItems: 'center', padding: 24, gap: 12 }}>
        <Icon name="cloud-offline-outline" size={40} color="rgba(255,255,255,0.7)" />
        <T color={C.white} center>
          {t('reels.failed')}
        </T>
        <Pressable onPress={() => Linking.openURL(reel.url).catch(() => undefined)} style={pl.openBtn} accessibilityRole="link">
          <Icon name={PROVIDER[reel.provider].icon} size={16} color={C.white} />
          <T variant="small" bold color={C.white}>
            {t('reels.openIn', { app: PROVIDER[reel.provider].label })}
          </T>
        </Pressable>
      </View>
    );
  }
  return (
    <WebView
      source={source}
      style={{ flex: 1, backgroundColor: '#000' }}
      containerStyle={{ flex: 1, backgroundColor: '#000' }}
      originWhitelist={['https://*', 'about:*', 'data:*']}
      javaScriptEnabled
      domStorageEnabled
      allowsInlineMediaPlayback
      allowsFullscreenVideo
      mediaPlaybackRequiresUserAction={false}
      setSupportMultipleWindows={false}
      onShouldStartLoadWithRequest={onNav}
      onError={() => setFailed(true)}
      startInLoadingState
      renderLoading={() => (
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', backgroundColor: '#000' }]}>
          <ActivityIndicator color={C.tealGlow} size="large" />
        </View>
      )}
    />
  );
}

const pl = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingBottom: 8, backgroundColor: '#000' },
  counter: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.5)' },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)' },
  bottom: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 10, backgroundColor: '#000' },
  openBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, minHeight: 40, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(255,255,255,0.6)' },
});
