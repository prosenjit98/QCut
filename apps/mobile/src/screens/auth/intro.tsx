import type { Language } from '@qcut/shared';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ComponentType, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { QMark } from '@/components/Brand';
import { Button, Icon, T, useReducedMotion, type IconName } from '@/components/ui';
import { LANGUAGE_NAMES, useI18n, type TKey } from '@/lib/i18n';
import { markIntroSeen } from '@/lib/intro';
import { router } from '@/lib/nav';
import { AVATAR_SHADES, C, fontFor, GRADIENT, LINE_HEIGHT, S, SHADOW } from '@/lib/theme';

/**
 * First-launch introduction: three swipeable pages before Welcome (find salons and the live line; join from
 * anywhere and get alerted; owners run their queue). Shown once per install: finishing or skipping sets the
 * `introSeen` flag (lib/intro.ts), and signed-in users never see it. A language chip (top left) switches the same
 * app language Welcome uses, so a first-time user can read it in Bengali / Hindi straight away.
 * Motion: entrance stagger, cross-fading parallax between pages and gentle floats, all on the native driver and all
 * skipped when the OS asks for reduced motion. Illustrations are plain views and gradients (no images, no SVG).
 */

type ArtProps = { k: number; p: Animated.AnimatedInterpolation<number>; float: Animated.Value; pulse: Animated.Value; reduced: boolean };
type Page = { title: TKey; body: TKey; Art: ComponentType<ArtProps> };

/** Base stage: the welcome navy, without its hero bloom (the page glows below move with the pages). */
const BASE =
  'radial-gradient(circle 360px at 0% 100%, rgba(14,59,74,0.9) 0%, rgba(14,59,74,0) 100%), linear-gradient(180deg, #071D29 0%, #08202D 55%, #0B2A3A 100%)';
/** Page glows move at this fraction of the swipe (depth). */
const GLOW_SHIFT = 0.35;
const GLOW_TINTS = ['20,184,166', '94,234,212', '16,185,129'];
/** Language chip order: Kolkata pilot, so Bengali comes right after English. */
const LANG_CYCLE: Language[] = ['en', 'bn', 'hi'];
const DESIGN = 300;
const ENTER_STEPS = 3;

export default function Intro() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { t, lang, setLang } = useI18n();
  const reduced = useReducedMotion();
  const pager = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollX = useRef(new Animated.Value(0)).current;
  const zero = useRef(new Animated.Value(0)).current;
  const still = useMemo(() => zero.interpolate({ inputRange: [0, 1], outputRange: [0, 1] }), [zero]);
  const float = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;
  const enter = useRef(Array.from({ length: ENTER_STEPS }, () => new Animated.Value(0))).current;
  const [page, setPage] = useState(0);
  const pageRef = useRef(0);
  const last = page === PAGES.length - 1;

  // Entrance (≤ 450 ms) and the shared float / pulse loops (one pair drives every illustration).
  useEffect(() => {
    if (reduced) {
      enter.forEach((v) => v.setValue(1));
      return;
    }
    const a = Animated.stagger(
      70,
      enter.map((v) => Animated.timing(v, { toValue: 1, duration: 340, easing: Easing.out(Easing.cubic), useNativeDriver: true })),
    );
    const f = Animated.loop(
      Animated.sequence([
        Animated.timing(float, { toValue: 1, duration: 2600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(float, { toValue: 0, duration: 2600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    const p = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1600, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    a.start();
    f.start();
    p.start();
    return () => {
      a.stop();
      f.stop();
      p.stop();
    };
  }, [reduced, enter, float, pulse]);

  // Screen readers: say the new page's title when it changes (not on first render).
  const firstPage = useRef(true);
  useEffect(() => {
    if (firstPage.current) {
      firstPage.current = false;
      return;
    }
    AccessibilityInfo.announceForAccessibility(t(PAGES[page].title));
  }, [page, t]);

  const showPage = useCallback((i: number) => {
    const clamped = Math.max(0, Math.min(PAGES.length - 1, i));
    if (clamped === pageRef.current) return;
    pageRef.current = clamped;
    setPage(clamped);
  }, []);

  const onScroll = useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], {
        useNativeDriver: true,
        listener: (e: NativeSyntheticEvent<NativeScrollEvent>) => showPage(Math.round(e.nativeEvent.contentOffset.x / Math.max(1, width))),
      }),
    [scrollX, width, showPage],
  );

  const finish = useCallback(() => {
    markIntroSeen();
    router.replace('/welcome');
  }, []);

  const next = () => {
    if (last) return finish();
    const i = pageRef.current + 1;
    pager.current?.scrollTo({ x: i * width, animated: !reduced });
    showPage(i);
  };

  const cycleLang = () => setLang(LANG_CYCLE[(LANG_CYCLE.indexOf(lang) + 1) % LANG_CYCLE.length]);

  const rise = (i: number) => ({
    opacity: enter[i],
    transform: [{ translateY: enter[i].interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
  });

  // Moving page glows: one wide layer that slides at GLOW_SHIFT of the swipe.
  const n = PAGES.length;
  const glowW = width * (1 + GLOW_SHIFT * (n - 1));
  const glow = useMemo(() => {
    const at = (i: number) => (((i * GLOW_SHIFT + 0.5) * width) / glowW) * 100;
    return [
      ...GLOW_TINTS.map((c, i) => `radial-gradient(circle 300px at ${at(i).toFixed(1)}% 34%, rgba(${c},0.24) 0%, rgba(${c},0.07) 50%, rgba(${c},0) 100%)`),
      `radial-gradient(circle 160px at ${(at(0) + (0.28 * width * 100) / glowW).toFixed(1)}% 18%, rgba(233,30,140,0.07) 0%, rgba(233,30,140,0) 100%)`,
    ].join(', ');
  }, [width, glowW]);
  const glowShift = reduced ? 0 : scrollX.interpolate({ inputRange: [0, (n - 1) * width], outputRange: [0, -GLOW_SHIFT * (n - 1) * width], extrapolate: 'clamp' });
  const skipOpacity = scrollX.interpolate({ inputRange: [(n - 2) * width, (n - 1) * width], outputRange: [1, 0], extrapolate: 'clamp' });

  return (
    <View style={{ flex: 1, backgroundColor: C.navy950, backgroundImage: BASE, overflow: 'hidden' }}>
      <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: glowW, backgroundImage: glow, transform: [{ translateX: glowShift }] }} />

      {/* top bar: language (left), skip (right) */}
      <Animated.View style={[st.topBar, { paddingTop: insets.top + S.sm }, rise(0)]}>
        <Pressable
          onPress={cycleLang}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={t('intro.language', { lang: LANGUAGE_NAMES[lang] })}
          style={({ pressed }) => [st.glassPill, pressed && st.glassPressed]}
        >
          <Icon name="language" size={17} color={C.tealGlow} />
          <T variant="callout" bold color={C.white}>
            {LANGUAGE_NAMES[lang]}
          </T>
          <Icon name="swap-horizontal" size={15} color={C.onDarkMuted} />
        </Pressable>
        <View style={{ flex: 1 }} />
        <Animated.View style={{ opacity: skipOpacity }} pointerEvents={last ? 'none' : 'auto'} accessibilityElementsHidden={last} importantForAccessibility={last ? 'no-hide-descendants' : 'auto'}>
          <Pressable onPress={finish} hitSlop={6} accessibilityRole="button" accessibilityLabel={t('intro.skip')} style={({ pressed }) => [st.skip, pressed && st.glassPressed]}>
            <T variant="callout" bold color={C.onDarkMuted}>
              {t('intro.skip')}
            </T>
          </Pressable>
        </Animated.View>
      </Animated.View>

      {/* pages */}
      <Animated.View style={[{ flex: 1 }, rise(1)]}>
        <Animated.ScrollView
          ref={pager}
          horizontal
          pagingEnabled
          bounces={false}
          overScrollMode="never"
          showsHorizontalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={onScroll}
          onMomentumScrollEnd={(e: NativeSyntheticEvent<NativeScrollEvent>) => showPage(Math.round(e.nativeEvent.contentOffset.x / Math.max(1, width)))}
          style={{ flex: 1 }}
        >
          {PAGES.map((pg, i) => {
            const range = [(i - 1) * width, i * width, (i + 1) * width];
            const p = reduced ? still : scrollX.interpolate({ inputRange: range, outputRange: [-1, 0, 1], extrapolate: 'clamp' });
            return (
              <PageView key={pg.title} page={pg} width={width} p={p} float={float} pulse={pulse} reduced={reduced} current={i === page} t={t} lang={lang} />
            );
          })}
        </Animated.ScrollView>
      </Animated.View>

      {/* footer: dots + Next / Get started */}
      <Animated.View style={[{ paddingHorizontal: S.xl + 2, paddingBottom: insets.bottom + S.lg, paddingTop: S.md }, rise(2)]}>
        <Dots scrollX={scrollX} width={width} count={n} label={t('intro.page', { n: page + 1, total: n })} reduced={reduced} page={page} />
        <Button
          title={last ? t('auth.getStarted') : t('intro.next')}
          big
          glow
          iconRight="arrow-forward"
          onPress={next}
          style={{ minHeight: 58, marginTop: S.lg }}
        />
      </Animated.View>
    </View>
  );
}

// ---------------------------------------------------------------- page

function PageView({
  page,
  width,
  p,
  float,
  pulse,
  reduced,
  current,
  t,
  lang,
}: {
  page: Page;
  width: number;
  p: ArtProps['p'];
  float: Animated.Value;
  pulse: Animated.Value;
  reduced: boolean;
  current: boolean;
  t: (k: TKey) => string;
  lang: Language;
}) {
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const onLayout = (e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    setBox((b) => (b && Math.abs(b.w - w) < 1 && Math.abs(b.h - h) < 1 ? b : { w, h }));
  };
  // Illustration scale: fits the space left after the text (short phones, large fonts), capped on tall phones.
  const k = box ? Math.max(0.5, Math.min(box.h / DESIGN, (box.w - 24) / DESIGN, 1.22)) : 0;
  // Parallax: the art lags the swipe and cross-fades; the text moves a little faster than the page.
  const artStyle = {
    opacity: p.interpolate({ inputRange: [-1, 0, 1], outputRange: [0, 1, 0] }),
    transform: [
      { translateX: p.interpolate({ inputRange: [-1, 0, 1], outputRange: [-width * 0.4, 0, width * 0.4] }) },
      { scale: p.interpolate({ inputRange: [-1, 0, 1], outputRange: [0.92, 1, 0.92] }) },
    ],
  };
  const textStyle = {
    opacity: p.interpolate({ inputRange: [-1, -0.5, 0, 0.5, 1], outputRange: [0, 0.2, 1, 0.2, 0] }),
    transform: [{ translateX: p.interpolate({ inputRange: [-1, 0, 1], outputRange: [width * 0.18, 0, -width * 0.18] }) }],
  };
  const script = lang !== 'en';
  const Art = page.Art;
  return (
    <View style={{ width }} accessibilityElementsHidden={!current} importantForAccessibility={current ? 'auto' : 'no-hide-descendants'}>
      <ScrollView contentContainerStyle={{ flexGrow: 1 }} showsVerticalScrollIndicator={false} bounces={false} overScrollMode="never">
        <View style={{ flex: 1, minHeight: 170, alignItems: 'center', justifyContent: 'center' }} onLayout={onLayout} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {k > 0 && (
            <Animated.View style={[{ width: DESIGN * k, height: DESIGN * k }, artStyle]}>
              <Art k={k} p={p} float={float} pulse={pulse} reduced={reduced} />
            </Animated.View>
          )}
        </View>
        <Animated.View style={[{ paddingHorizontal: S.xl + 2, paddingTop: S.md }, textStyle]}>
          <T variant="display" color={C.white} style={script ? { fontSize: 25, lineHeight: lang === 'bn' ? 37 : 36 } : { fontSize: 28, lineHeight: 34 }}>
            {t(page.title)}
          </T>
          <T color={C.onDarkMuted} style={{ marginTop: S.sm, fontSize: 16, lineHeight: lang === 'bn' ? 25 : 23 }}>
            {t(page.body)}
          </T>
        </Animated.View>
      </ScrollView>
    </View>
  );
}

/** Page dots with a sliding teal pill (transform only, so it runs on the native driver). */
const DOT = 8;
const DOT_GAP = 10;
function Dots({ scrollX, width, count, label, reduced, page }: { scrollX: Animated.Value; width: number; count: number; label: string; reduced: boolean; page: number }) {
  const step = DOT + DOT_GAP;
  const x = reduced
    ? page * step
    : scrollX.interpolate({ inputRange: [0, Math.max(1, (count - 1) * width)], outputRange: [0, (count - 1) * step], extrapolate: 'clamp' });
  return (
    <View style={{ alignItems: 'center' }} accessible accessibilityRole="text" accessibilityLabel={label}>
      <View style={{ flexDirection: 'row', gap: DOT_GAP, height: DOT, alignItems: 'center' }}>
        {Array.from({ length: count }, (_, i) => (
          <View key={i} style={st.dot} />
        ))}
        <Animated.View style={[st.dotOn, { transform: [{ translateX: x }] }]} />
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- illustration helpers

/**
 * Text inside the illustrations. They are decorative (hidden from screen readers) and drawn to scale, so they
 * don't follow the OS font size (the page title and body do).
 */
function AT({ size, color = C.text, bold, latin, children, style, lines }: { size: number; color?: string; bold?: boolean; latin?: boolean; children: ReactNode; style?: StyleProp<TextStyle>; lines?: number }) {
  const { lang } = useI18n();
  const l: Language = latin ? 'en' : lang;
  return (
    <Text
      allowFontScaling={false}
      numberOfLines={lines}
      style={[{ fontSize: size, lineHeight: Math.round(size * LINE_HEIGHT[l]), color }, fontFor(l, !!bold), latin && bold && { fontWeight: '800' }, style]}
    >
      {children}
    </Text>
  );
}

function LiveDot({ pulse, reduced, size = 8 }: { pulse: Animated.Value; reduced: boolean; size?: number }) {
  const ring = reduced
    ? { opacity: 0 }
    : { opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) }] };
  return (
    <View style={{ width: size + 2, height: size + 2, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={[{ position: 'absolute', width: size + 2, height: size + 2, borderRadius: size, backgroundColor: C.emerald }, ring]} />
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: C.emerald }} />
    </View>
  );
}

/** Light floating chip (the welcome alert chip). */
function FloatChip({ k, icon, text, style }: { k: number; icon: IconName; text: string; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[st.chip, { gap: 7 * k, paddingVertical: 6 * k, paddingLeft: 6 * k, paddingRight: 12 * k }, style]}>
      <View style={[st.chipIcon, { width: 24 * k, height: 24 * k, borderRadius: 12 * k }]}>
        <Icon name={icon} size={13 * k} color={C.white} />
      </View>
      <AT size={12.5 * k} bold color={C.navy950} style={{ flexShrink: 1 }}>
        {text}
      </AT>
    </View>
  );
}

const bobOf = (float: Animated.Value, k: number, a: number, b: number) => float.interpolate({ inputRange: [0, 1], outputRange: [a * k, b * k] });
const shiftOf = (p: ArtProps['p'], px: number) => p.interpolate({ inputRange: [-1, 0, 1], outputRange: [-px, 0, px] });

// ---------------------------------------------------------------- page 1: find salons and the live line

function FindArt({ k, p, float, pulse, reduced }: ArtProps) {
  const { t } = useI18n();
  const pins: Array<{ x: number; y: number; n: string; main?: boolean }> = [
    { x: 168, y: 62, n: '4', main: true },
    { x: 64, y: 96, n: '2' },
    { x: 208, y: 130, n: '6' },
  ];
  return (
    <View style={{ flex: 1 }}>
      {/* dark map: river, parks, roads */}
      <View style={[st.map, { left: 22 * k, top: 26 * k, width: 256 * k, height: 196 * k, borderRadius: 28 * k }]}>
        <View style={{ position: 'absolute', left: -40 * k, top: 70 * k, width: 360 * k, height: 34 * k, backgroundColor: 'rgba(56,189,248,0.13)', transform: [{ rotate: '-28deg' }] }} />
        <View style={{ position: 'absolute', left: 150 * k, top: 150 * k, width: 70 * k, height: 40 * k, borderRadius: 12 * k, backgroundColor: 'rgba(16,185,129,0.14)' }} />
        <View style={{ position: 'absolute', left: 18 * k, top: 18 * k, width: 52 * k, height: 34 * k, borderRadius: 10 * k, backgroundColor: 'rgba(16,185,129,0.12)' }} />
        {[
          { l: -20, t: 44, w: 300, r: '0deg' },
          { l: -20, t: 132, w: 300, r: '6deg' },
          { l: 40, t: 90, w: 260, r: '90deg' },
          { l: -60, t: 96, w: 260, r: '84deg' },
          { l: 60, t: 100, w: 300, r: '-58deg' },
        ].map((r, i) => (
          <View key={i} style={[st.road, { left: r.l * k, top: r.t * k, width: r.w * k, height: (i < 2 ? 7 : 5) * k, transform: [{ rotate: r.r }] }]} />
        ))}
        {/* you are here */}
        <View style={{ position: 'absolute', left: 110 * k, top: 120 * k, alignItems: 'center', justifyContent: 'center', width: 18 * k, height: 18 * k }}>
          <Animated.View
            style={{
              position: 'absolute',
              width: 18 * k,
              height: 18 * k,
              borderRadius: 9 * k,
              backgroundColor: C.tealGlow,
              opacity: reduced ? 0.25 : pulse.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }),
              transform: [{ scale: reduced ? 1.6 : pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 3] }) }],
            }}
          />
          <View style={{ width: 16 * k, height: 16 * k, borderRadius: 8 * k, backgroundColor: C.teal, borderWidth: 3 * k, borderColor: C.white }} />
        </View>
        {pins.map((pin) => (
          <Pin key={pin.n} k={k} {...pin} />
        ))}
      </View>

      {/* "near you" chip */}
      <Animated.View style={{ position: 'absolute', left: 4 * k, top: 8 * k, transform: [{ translateY: bobOf(float, k, 2, -3) }, { translateX: shiftOf(p, -24 * k) }, { rotate: '-4deg' }] }}>
        <FloatChip k={k} icon="location" text={t('intro.1.near')} />
      </Animated.View>

      {/* salon card */}
      <Animated.View style={{ position: 'absolute', left: 26 * k, right: 26 * k, top: 182 * k, transform: [{ translateY: bobOf(float, k, 0, -5) }, { translateX: shiftOf(p, 30 * k) }] }}>
        <View style={[st.card, { borderRadius: 20 * k, padding: 12 * k, gap: 10 * k }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 * k }}>
            <View style={{ width: 40 * k, height: 40 * k, borderRadius: 12 * k, backgroundColor: AVATAR_SHADES[0].bg, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="cut" size={20 * k} color={C.white} />
            </View>
            <View style={{ flex: 1 }}>
              <AT size={15 * k} bold color={C.navy950} lines={1}>
                {t('intro.1.salon')}
              </AT>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 * k }}>
                <LiveDot pulse={pulse} reduced={reduced} size={6 * k} />
                <AT size={11.5 * k} bold color={C.okText} lines={1} style={{ flexShrink: 1 }}>
                  {t('intro.1.open')}
                </AT>
              </View>
            </View>
            <AT size={11.5 * k} color={C.mutedText}>
              {t('common.km', { n: '0.8' })}
            </AT>
          </View>
          <View style={{ flexDirection: 'row', gap: 6 * k, flexWrap: 'wrap' }}>
            <MiniStat k={k} icon="people" text={t('intro.1.line')} strong />
            <MiniStat k={k} icon="time" text={t('intro.1.wait')} />
          </View>
        </View>
      </Animated.View>
    </View>
  );
}

function Pin({ k, x, y, n, main }: { k: number; x: number; y: number; n: string; main?: boolean }) {
  const size = (main ? 34 : 26) * k;
  return (
    <View style={{ position: 'absolute', left: x * k - size / 2, top: y * k - size, alignItems: 'center' }}>
      <View
        style={[
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            borderBottomRightRadius: 3 * k,
            backgroundColor: main ? C.teal : C.navy700,
            borderWidth: 2 * k,
            borderColor: main ? C.white : 'rgba(255,255,255,0.55)',
            alignItems: 'center',
            justifyContent: 'center',
            transform: [{ rotate: '45deg' }],
          },
          main && SHADOW.glow,
        ]}
      >
        <View style={{ transform: [{ rotate: '-45deg' }] }}>
          <AT size={(main ? 14 : 11.5) * k} bold latin color={C.white}>
            {n}
          </AT>
        </View>
      </View>
    </View>
  );
}

function MiniStat({ k, icon, text, strong }: { k: number; icon: IconName; text: string; strong?: boolean }) {
  return (
    <View style={[st.miniStat, { gap: 5 * k, paddingHorizontal: 9 * k, paddingVertical: 4 * k, borderRadius: 999 }, strong && { backgroundColor: C.tealSoft }]}>
      <Icon name={icon} size={13 * k} color={C.tealDeep} />
      <AT size={12 * k} bold color={strong ? '#0B4F49' : C.text}>
        {text}
      </AT>
    </View>
  );
}

// ---------------------------------------------------------------- page 2: join from anywhere, get alerted

function JoinArt({ k, p, float, pulse, reduced }: ArtProps) {
  const { t } = useI18n();
  const W = 214 * k;
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      {/* back card */}
      <View style={[st.ghost, { position: 'absolute', top: 122 * k, width: W * 0.92, height: 150 * k, borderRadius: 24 * k, transform: [{ translateX: 26 * k }, { rotate: '7deg' }] }]} />
      {/* ticket */}
      <Animated.View style={{ position: 'absolute', top: 110 * k, transform: [{ translateY: bobOf(float, k, 0, -6) }, { translateX: shiftOf(p, 18 * k) }, { rotate: '-5deg' }] }}>
        <View style={[st.card, { width: W, borderRadius: 22 * k, padding: 14 * k }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 * k }}>
            <LiveDot pulse={pulse} reduced={reduced} size={7 * k} />
            <AT size={11.5 * k} bold color={C.okText}>
              {t('welcome.live')}
            </AT>
          </View>
          <AT size={12 * k} color={C.mutedText} style={{ marginTop: 4 * k }}>
            {t('welcome.token')}
          </AT>
          <AT size={46 * k} bold latin color={C.navy950} style={{ letterSpacing: -1.5, lineHeight: 52 * k }}>
            #12
          </AT>
          <View style={{ height: 14 * k, justifyContent: 'center', marginHorizontal: -14 * k }}>
            <View style={{ marginHorizontal: 16 * k, borderTopWidth: 1.5, borderStyle: 'dashed', borderColor: '#D5E2E5' }} />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 * k }}>
            <Icon name="people" size={14 * k} color={C.tealDeep} />
            <AT size={13 * k} bold color={C.text} style={{ flexShrink: 1 }}>
              {t('welcome.ahead')}
            </AT>
          </View>
          <View style={[st.track, { height: 7 * k, borderRadius: 4 * k, marginTop: 10 * k }]}>
            <View style={[st.fill, { width: '82%', height: 7 * k, borderRadius: 4 * k }]} />
          </View>
        </View>
      </Animated.View>

      {/* push notification */}
      <Animated.View style={{ position: 'absolute', top: 14 * k, left: 10 * k, right: 10 * k, transform: [{ translateY: bobOf(float, k, -3, 2) }, { translateX: shiftOf(p, -28 * k) }] }}>
        <View style={[st.notif, { borderRadius: 20 * k, padding: 12 * k, gap: 10 * k }]}>
          <View style={{ width: 38 * k, height: 38 * k, borderRadius: 11 * k, backgroundColor: C.navy950, alignItems: 'center', justifyContent: 'center' }}>
            <QMark dark size={30 * k} />
          </View>
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 * k }}>
              <AT size={11 * k} bold latin color={C.mutedText}>
                QCut
              </AT>
              <AT size={11 * k} color={C.mutedText}>
                {'· ' + t('intro.2.now')}
              </AT>
              <View style={{ flex: 1 }} />
              <Icon name="notifications" size={14 * k} color={C.tealDeep} />
            </View>
            <AT size={14 * k} bold color={C.navy950} lines={1}>
              {t('intro.2.notifTitle')}
            </AT>
            <AT size={12 * k} color={C.mutedText} lines={2}>
              {t('intro.2.notifBody')}
            </AT>
          </View>
        </View>
      </Animated.View>

      {/* where you are */}
      <Animated.View style={{ position: 'absolute', left: 8 * k, top: 258 * k, transform: [{ translateY: bobOf(float, k, 3, -2) }, { translateX: shiftOf(p, 36 * k) }, { rotate: '-3deg' }] }}>
        <FloatChip k={k} icon="home" text={t('intro.2.home')} />
      </Animated.View>
    </View>
  );
}

// ---------------------------------------------------------------- page 3: owners run their queue

function OwnerArt({ k, p, float, pulse, reduced }: ArtProps) {
  const { t } = useI18n();
  const freeGlow = reduced ? 0.6 : pulse.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.25, 1, 0.25] });
  const nudge = reduced ? 0 : float.interpolate({ inputRange: [0, 1], outputRange: [0, -4 * k] });
  const chairs: Array<{ n: number; busy?: string }> = [{ n: 1 }, { n: 2, busy: '7' }, { n: 3, busy: '8' }];
  return (
    <View style={{ flex: 1 }}>
      <Animated.View style={{ position: 'absolute', left: 12 * k, right: 12 * k, top: 30 * k, transform: [{ translateX: shiftOf(p, 16 * k) }] }}>
        <View style={[st.card, { borderRadius: 24 * k, padding: 14 * k }]}>
          {/* header */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 * k }}>
            <QMark size={22 * k} />
            <AT size={14.5 * k} bold color={C.navy950} lines={1} style={{ flex: 1 }}>
              {t('intro.3.queue')}
            </AT>
            <View style={[st.livePill, { gap: 5 * k, paddingHorizontal: 8 * k, paddingVertical: 3 * k }]}>
              <LiveDot pulse={pulse} reduced={reduced} size={6 * k} />
              <AT size={10.5 * k} bold color={C.okText}>
                {t('welcome.live')}
              </AT>
            </View>
          </View>
          {/* chairs */}
          <View style={{ flexDirection: 'row', gap: 7 * k, marginTop: 12 * k }}>
            {chairs.map((c) => (
              <View
                key={c.n}
                style={[
                  st.chair,
                  { borderRadius: 14 * k, paddingVertical: 9 * k, paddingHorizontal: 6 * k, gap: 3 * k },
                  c.busy ? { backgroundColor: C.navy900 } : { backgroundColor: C.tealSoft, borderWidth: 1.5 * k, borderColor: C.teal, borderStyle: 'dashed' },
                ]}
              >
                {!c.busy && <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: 14 * k, boxShadow: '0px 0px 14px rgba(20,184,166,0.65)', opacity: freeGlow }]} />}
                <Icon name={c.busy ? 'cut' : 'checkmark-circle'} size={17 * k} color={c.busy ? C.tealGlow : C.tealDeep} />
                <AT size={11 * k} bold color={c.busy ? C.white : C.navy950} lines={1}>
                  {t('chair.label', { chair: c.n })}
                </AT>
                <AT size={10.5 * k} bold color={c.busy ? C.onDarkMuted : C.tealDeep} lines={1}>
                  {c.busy ? t('chair.BUSY', { token: c.busy }) : t('chair.FREE')}
                </AT>
              </View>
            ))}
          </View>
          {/* up next: #9 goes to the free chair */}
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 12 * k, gap: 6 * k }}>
            <Animated.View style={{ transform: [{ translateY: nudge }] }}>
              <View style={[st.nextPill, { borderRadius: 13 * k, paddingHorizontal: 10 * k, height: 34 * k, gap: 4 * k }]}>
                <Icon name="arrow-up" size={14 * k} color={C.white} />
                <AT size={14 * k} bold latin color={C.white}>
                  #9
                </AT>
              </View>
            </Animated.View>
            <AT size={11 * k} bold color={C.mutedText} lines={1} style={{ flexShrink: 1 }}>
              {t('intro.3.upNext')}
            </AT>
            <View style={{ flex: 1 }} />
            {['10', '11', '12'].map((n, i) => (
              <View key={n} style={[st.token, { width: 30 * k, height: 30 * k, borderRadius: 15 * k, marginLeft: i ? -7 * k : 0, backgroundColor: AVATAR_SHADES[i + 1].bg, zIndex: 3 - i }]}>
                <AT size={10.5 * k} bold latin color={AVATAR_SHADES[i + 1].fg}>
                  {n}
                </AT>
              </View>
            ))}
          </View>
        </View>
      </Animated.View>

      {/* walk-in button chip */}
      <Animated.View style={{ position: 'absolute', right: 8 * k, top: 4 * k, transform: [{ translateY: bobOf(float, k, -2, 3) }, { translateX: shiftOf(p, -26 * k) }, { rotate: '4deg' }] }}>
        <View style={[st.walkIn, { gap: 6 * k, paddingHorizontal: 12 * k, paddingVertical: 7 * k }]}>
          <Icon name="person-add" size={14 * k} color={C.white} />
          <AT size={12.5 * k} bold color={C.white}>
            {t('intro.3.walkIn')}
          </AT>
        </View>
      </Animated.View>

      {/* fair order */}
      <Animated.View style={{ position: 'absolute', left: 22 * k, top: 236 * k, transform: [{ translateY: bobOf(float, k, 2, -3) }, { translateX: shiftOf(p, 34 * k) }, { rotate: '-3deg' }] }}>
        <FloatChip k={k} icon="shield-checkmark" text={t('intro.3.fair')} />
      </Animated.View>
    </View>
  );
}

const PAGES: Page[] = [
  { title: 'intro.1.title', body: 'intro.1.body', Art: FindArt },
  { title: 'intro.2.title', body: 'intro.2.body', Art: JoinArt },
  { title: 'intro.3.title', body: 'intro.3.body', Art: OwnerArt },
];

const st = StyleSheet.create({
  topBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: S.lg, paddingBottom: S.xs, zIndex: 2 },
  glassPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  glassPressed: { backgroundColor: 'rgba(255,255,255,0.14)' },
  skip: { minHeight: 44, minWidth: 64, paddingHorizontal: 16, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2, backgroundColor: 'rgba(255,255,255,0.22)' },
  dotOn: { position: 'absolute', left: -5, width: DOT + 10, height: DOT, borderRadius: DOT / 2, backgroundColor: C.tealGlow },
  map: { position: 'absolute', overflow: 'hidden', backgroundColor: '#0D3341', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', backgroundImage: 'linear-gradient(160deg, #11404F 0%, #0B2C39 100%)' },
  road: { position: 'absolute', borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.09)' },
  card: { backgroundColor: C.white, ...SHADOW.float },
  notif: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.97)', ...SHADOW.raised },
  ghost: { backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  track: { backgroundColor: '#E3F2EF', overflow: 'hidden' },
  fill: { backgroundColor: C.teal, backgroundImage: GRADIENT.progress },
  chip: { flexDirection: 'row', alignItems: 'center', borderRadius: 999, backgroundColor: '#E9FBF7', ...SHADOW.raised },
  chipIcon: { backgroundColor: C.tealDeep, alignItems: 'center', justifyContent: 'center' },
  miniStat: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.bg },
  livePill: { flexDirection: 'row', alignItems: 'center', borderRadius: 999, backgroundColor: C.okSoft },
  chair: { flex: 1, alignItems: 'center' },
  nextPill: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.tealDeep, backgroundImage: GRADIENT.primary },
  token: { alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: C.white },
  walkIn: { flexDirection: 'row', alignItems: 'center', borderRadius: 999, backgroundColor: C.tealDeep, backgroundImage: GRADIENT.primary, ...SHADOW.glow },
});
