import { LANGUAGES, type Language } from '@qcut/shared';
import { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Wordmark } from '@/components/Brand';
import { Button, Icon, Segmented, T, useReducedMotion } from '@/components/ui';
import { LANGUAGE_NAMES, useI18n } from '@/lib/i18n';
import { router } from '@/lib/nav';
import { AVATAR_SHADES, C, GRADIENT, S, SHADOW } from '@/lib/theme';

/** Navy stage: deep base, a teal bloom behind the hero, a faint magenta trace near it (logo glow), and depth low down. */
const STAGE =
  'radial-gradient(circle 300px at 50% 34%, rgba(20,184,166,0.24) 0%, rgba(20,184,166,0.07) 50%, rgba(20,184,166,0) 100%), radial-gradient(circle 160px at 78% 22%, rgba(233,30,140,0.07) 0%, rgba(233,30,140,0) 100%), radial-gradient(circle 360px at 0% 100%, rgba(14,59,74,0.9) 0%, rgba(14,59,74,0) 100%), linear-gradient(180deg, #071D29 0%, #08202D 55%, #0B2A3A 100%)';

const ENTER_STEPS = 6;

/**
 * AUTH-01 Welcome: dark wordmark, headline, a floating "live queue ticket" that shows what QCut does, the language
 * switch (Bengali preselected on Bengali-locale phones, §1.6) and Get started / I have an account.
 * Entrance: a 50 ms stagger of fade + rise (≤ 600 ms total); the ticket then floats gently. Both are skipped when
 * the OS asks for reduced motion.
 */
export default function Welcome() {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const { t, lang, setLang } = useI18n();
  const reduced = useReducedMotion();
  const copy = welcomeCopy(t);
  const enter = useRef(Array.from({ length: ENTER_STEPS }, () => new Animated.Value(0))).current;

  useEffect(() => {
    if (reduced) {
      enter.forEach((v) => v.setValue(1));
      return;
    }
    const a = Animated.stagger(
      50,
      enter.map((v) => Animated.timing(v, { toValue: 1, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true })),
    );
    a.start();
    return () => a.stop();
  }, [reduced, enter]);

  const rise = (i: number) => ({
    opacity: enter[i],
    transform: [{ translateY: enter[i].interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
  });

  // The hero gives way on short phones so the buttons stay on the first screen (≈ 37 % of the height).
  const heroH = Math.max(220, Math.min(330, Math.round(height * 0.37)));
  const langOptions = useMemo(() => LANGUAGES.map((l) => ({ value: l, label: LANGUAGE_NAMES[l] })), []);
  const scriptHeadline = lang !== 'en';

  return (
    <View style={{ flex: 1, backgroundColor: C.navy950, backgroundImage: STAGE }}>
      <ScrollView
        bounces={false}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: S.xl + 2, paddingTop: insets.top + S.md, paddingBottom: insets.bottom + S.lg }}
      >
        <Animated.View style={[{ alignItems: 'center' }, rise(0)]}>
          <Wordmark dark width={104} />
        </Animated.View>

        <Animated.View style={[{ height: heroH, marginTop: S.sm }, rise(1)]}>
          <TicketHero copy={copy} height={heroH} reduced={reduced} />
        </Animated.View>

        <Animated.View style={[{ marginTop: S.md }, rise(2)]}>
          <T variant="display" color={C.white} style={scriptHeadline ? { fontSize: 27, lineHeight: lang === 'bn' ? 40 : 38 } : { fontSize: 31, lineHeight: 37 }}>
            {copy.headline}
          </T>
          <T color={C.onDarkMuted} style={{ marginTop: S.sm, fontSize: 16, lineHeight: lang === 'bn' ? 24 : 22 }}>
            {copy.subline}
          </T>
        </Animated.View>

        <View style={{ flex: 1, minHeight: S.xl }} />

        <Animated.View style={rise(3)}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: S.sm }}>
            <Icon name="language-outline" size={15} color={C.onDarkMuted} />
            <T variant="label" color={C.onDarkMuted}>
              {t('auth.chooseLanguage')}
            </T>
          </View>
          <Segmented dark options={langOptions} value={lang} onChange={(l: Language) => setLang(l)} accessibilityLabel={t('auth.chooseLanguage')} />
        </Animated.View>

        <Animated.View style={[{ marginTop: S.lg }, rise(4)]}>
          <Button title={t('auth.getStarted')} big glow iconRight="arrow-forward" onPress={() => router.push('/phone')} style={{ minHeight: 58 }} />
        </Animated.View>
        <Animated.View style={[{ marginTop: S.sm + 2 }, rise(5)]}>
          <Button title={t('auth.haveAccount')} tone="glass" onPress={() => router.push('/phone')} />
        </Animated.View>
      </ScrollView>
    </View>
  );
}

// ---------------------------------------------------------------- hero

/**
 * A floating, slightly tilted "live queue ticket" (token, people ahead, wait, progress, the line as tokens) over a
 * frosted second card, with a teal glow, plus a small "we'll alert you" chip. Pure views: no images, no SVG.
 */
type WelcomeKey = 'headline' | 'subline' | 'token' | 'live' | 'ahead' | 'eta' | 'alert' | 'you';
type WelcomeCopy = Record<WelcomeKey, string>;
const WELCOME_KEYS: WelcomeKey[] = ['headline', 'subline', 'token', 'live', 'ahead', 'eta', 'alert', 'you'];
/** Welcome-screen copy from lib/strings.ts (`welcome.*`, en / bn / hi). */
function welcomeCopy(t: (k: `welcome.${WelcomeKey}`) => string): WelcomeCopy {
  return Object.fromEntries(WELCOME_KEYS.map((k) => [k, t(`welcome.${k}`)])) as WelcomeCopy;
}

function TicketHero({ copy, height, reduced }: { copy: WelcomeCopy; height: number; reduced: boolean }) {
  const float = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) return;
    const f = Animated.loop(
      Animated.sequence([
        Animated.timing(float, { toValue: 1, duration: 2600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(float, { toValue: 0, duration: 2600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    const p = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1600, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    f.start();
    p.start();
    return () => {
      f.stop();
      p.stop();
    };
  }, [reduced, float, pulse]);

  // Scale the whole composition with the hero height (designed at 300 dp).
  const k = height / 300;
  const W = 252 * k;
  const bob = float.interpolate({ inputRange: [0, 1], outputRange: [0, -6 * k] });
  const bobChip = float.interpolate({ inputRange: [0, 1], outputRange: [-4 * k, 3 * k] });

  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {/* back card: frosted, tilted the other way */}
      <View style={[st.ghost, { width: W * 0.92, height: 196 * k, borderRadius: 26 * k, transform: [{ translateX: 22 * k }, { translateY: -14 * k }, { rotate: '7deg' }] }]} />
      <Animated.View style={{ transform: [{ translateY: bob }, { rotate: '-5deg' }] }}>
        <View style={[st.ticket, { width: W, borderRadius: 24 * k, padding: 16 * k }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <LiveDot pulse={pulse} reduced={reduced} />
            <T variant="label" color={C.okText} style={{ marginLeft: 6 }}>
              {copy.live}
            </T>
          </View>
          <T variant="small" color={C.mutedText} style={{ marginTop: 6 * k }}>
            {copy.token}
          </T>
          <T variant="display" color={C.navy950} tabular style={{ fontSize: 52 * k, lineHeight: 58 * k, fontWeight: '800', letterSpacing: -1.5, fontFamily: undefined }}>
            #12
          </T>
          <Perforation />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <Stat icon="people" text={copy.ahead} />
            <Stat icon="time" text={copy.eta} />
          </View>
          <View style={st.track}>
            <View style={st.fill} />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 12 * k }}>
            {['9', '10', '11'].map((n, i) => (
              <View key={n} style={[st.dot, { backgroundColor: AVATAR_SHADES[i + 1].bg, marginLeft: i ? -8 : 0, zIndex: 3 - i }]}>
                <T variant="label" color={AVATAR_SHADES[i + 1].fg} tabular style={{ fontFamily: undefined, fontWeight: '700' }}>
                  {n}
                </T>
              </View>
            ))}
            <Icon name="arrow-forward" size={14} color={C.faint} style={{ marginHorizontal: 6 }} />
            <View style={st.youPill}>
              <T variant="label" color={C.white}>
                {copy.you}
              </T>
            </View>
          </View>
        </View>
      </Animated.View>
      {/* floating alert chip */}
      <Animated.View style={[st.alertChip, { top: height * 0.03, right: -10, transform: [{ translateY: bobChip }, { rotate: '4deg' }] }]}>
        <View style={st.bell}>
          <Icon name="notifications" size={14} color={C.white} />
        </View>
        <T variant="small" bold color={C.navy950} style={{ flexShrink: 1 }}>
          {copy.alert}
        </T>
      </Animated.View>
    </View>
  );
}

function Stat({ icon, text }: { icon: 'people' | 'time'; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <Icon name={icon} size={15} color={C.tealDeep} />
      <T variant="callout" bold color={C.text}>
        {text}
      </T>
    </View>
  );
}

/** Ticket perforation: side notches in the colour behind them (stage on the left, the frosted back card on the right). */
function Perforation() {
  return (
    <View style={{ height: 22, justifyContent: 'center', marginHorizontal: -16 }}>
      <View style={[st.notch, { left: -9, backgroundColor: '#083037' }]} />
      <View style={{ marginHorizontal: 18, borderTopWidth: 1.5, borderStyle: 'dashed', borderColor: '#D5E2E5' }} />
      <View style={[st.notch, { right: -9, backgroundColor: '#11313B' }]} />
    </View>
  );
}

function LiveDot({ pulse, reduced }: { pulse: Animated.Value; reduced: boolean }) {
  const ring = reduced
    ? { opacity: 0 }
    : { opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) }] };
  return (
    <View style={{ width: 10, height: 10, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={[{ position: 'absolute', width: 10, height: 10, borderRadius: 5, backgroundColor: C.emerald }, ring]} />
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: C.emerald }} />
    </View>
  );
}

const st = StyleSheet.create({
  ghost: { position: 'absolute', backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  ticket: { backgroundColor: C.white, ...SHADOW.float },
  notch: { position: 'absolute', width: 18, height: 18, borderRadius: 9 },
  track: { height: 8, borderRadius: 4, backgroundColor: '#E3F2EF', marginTop: 12, overflow: 'hidden' },
  fill: { width: '68%', height: 8, borderRadius: 4, backgroundColor: C.teal, backgroundImage: GRADIENT.progress },
  dot: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: C.white },
  youPill: { paddingHorizontal: 10, minHeight: 26, borderRadius: 13, backgroundColor: C.tealDeep, alignItems: 'center', justifyContent: 'center' },
  alertChip: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    maxWidth: 190,
    paddingVertical: 7,
    paddingLeft: 7,
    paddingRight: 12,
    borderRadius: 999,
    backgroundColor: '#E9FBF7',
    ...SHADOW.raised,
  },
  bell: { width: 26, height: 26, borderRadius: 13, backgroundColor: C.tealDeep, alignItems: 'center', justifyContent: 'center' },
});
