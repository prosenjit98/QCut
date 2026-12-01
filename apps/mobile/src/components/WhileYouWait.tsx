import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, LayoutAnimation, Pressable, StyleSheet, View } from 'react-native';
import { useI18n } from '@/lib/i18n';
import { C, SHADOW } from '@/lib/theme';
import { BlockGame } from './BlockGame';
import { BarberChair } from './Motion';
import { ReelsStrip } from './Reels';
import { Card, Icon, Row, Section, T, useLoop, useReducedMotion } from './ui';

/*
 * CUS-02 engagement while waiting (shown on My queue while the customer is Waiting / Near, not yet called):
 *  - LineJourney: where you are in the line, the people ahead as dots that slide away as the line moves.
 *  - TipCarousel: short grooming tips that rotate on their own (tap for the next).
 *  - ReelsStrip: the salon's own reels, then QCut's picks (tap to play; unmounted when the customer is called).
 *  - BlockGame: a 12 x 12 falling-block game (move left / right, drop, clear rows) with a best score kept on the phone.
 * All of it is decorative: it never hides the token, wait or "Arrive by" above it.
 */

export function WhileYouWait({ ahead, active, salonId }: { ahead: number; active: boolean; salonId: string }) {
  const { t } = useI18n();
  return (
    <Section title={t('wait.title')}>
      <LineJourney ahead={ahead} />
      <ReelsStrip salonId={salonId} />
      <TipCarousel />
      <BlockGame enabled={active} />
    </Section>
  );
}

// ---------------------------------------------------------------- line journey

const MAX_DOTS = 7;

function LineJourney({ ahead }: { ahead: number }) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const pulse = useLoop(1400, !reduced);
  const prev = useRef(ahead);
  // The line moved: let the dots slide/shrink into their new places.
  if (prev.current !== ahead) {
    if (!reduced) LayoutAnimation.configureNext(LayoutAnimation.create(450, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.scaleXY));
    prev.current = ahead;
  }
  const shown = Math.min(ahead, MAX_DOTS);
  const more = ahead - shown;
  const youScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] });
  return (
    <Card>
      <Row style={{ marginBottom: 12 }}>
        <T variant="h3" style={{ flex: 1 }}>
          {t('wait.journey')}
        </T>
        <T bold color={ahead === 0 ? C.okText : C.tealDeep}>
          {ahead === 0 ? t('wait.nextUp') : t('wait.ahead', { n: ahead })}
        </T>
      </Row>
      <View style={jt.track}>
        <View style={jt.rail} />
        <View style={{ alignItems: 'center', gap: 4 }}>
          <Animated.View style={[jt.you, { transform: [{ scale: youScale }] }]}>
            <Icon name="person" size={18} color={C.white} />
          </Animated.View>
          <T variant="label" color={C.tealDeep}>
            {t('wait.you')}
          </T>
        </View>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-evenly', paddingBottom: 18 }}>
          {Array.from({ length: shown }, (_, i) => (
            <View key={i} style={jt.dot}>
              <Icon name="person-outline" size={12} color={C.mutedText} />
            </View>
          ))}
          {more > 0 && (
            <T variant="label" bold>
              +{more}
            </T>
          )}
        </View>
        <View style={{ alignItems: 'center', gap: 2 }}>
          <View style={jt.chairDisc}>
            <BarberChair size={34} color={C.tealDeep} accent={C.teal} />
          </View>
          <T variant="label">{t('wait.chair')}</T>
        </View>
      </View>
    </Card>
  );
}

const jt = StyleSheet.create({
  track: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 70 },
  rail: { position: 'absolute', left: 20, right: 24, top: 25, height: 3, borderRadius: 2, backgroundColor: C.line },
  you: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.tealDeep, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: C.tealSoft, ...SHADOW.glow },
  dot: { width: 24, height: 24, borderRadius: 12, backgroundColor: C.white, borderWidth: 1.5, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  chairDisc: { width: 48, height: 48, borderRadius: 24, backgroundColor: C.tealSoft, alignItems: 'center', justifyContent: 'center' },
});

// ---------------------------------------------------------------- tips

const TIP_COUNT = 8;
const TIP_MS = 7000;

function TipCarousel() {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const [i, setI] = useState(() => Math.floor(Math.random() * TIP_COUNT));
  const v = useRef(new Animated.Value(1)).current;
  const next = useCallback(() => {
    if (reduced) return setI((x) => (x + 1) % TIP_COUNT);
    Animated.timing(v, { toValue: 0, duration: 180, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(() => {
      setI((x) => (x + 1) % TIP_COUNT);
      Animated.timing(v, { toValue: 1, duration: 260, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
    });
  }, [v, reduced]);
  useEffect(() => {
    const id = setInterval(next, TIP_MS);
    return () => clearInterval(id);
  }, [next, i]);
  return (
    <Pressable onPress={next} accessibilityRole="button" accessibilityHint={t('common.continue')}>
      <Card style={{ backgroundColor: C.navy900, borderColor: C.navy900 }}>
        <Row gap={8} style={{ marginBottom: 8 }}>
          <Icon name="bulb-outline" size={18} color={C.tealGlow} />
          <T variant="label" color={C.tealGlow} style={{ flex: 1 }}>
            {t('wait.tip')}
          </T>
          <Icon name="chevron-forward" size={16} color={C.onDarkMuted} />
        </Row>
        <Animated.View style={{ opacity: v, transform: [{ translateX: v.interpolate({ inputRange: [0, 1], outputRange: [-16, 0] }) }], minHeight: 44 }}>
          <T color={C.white}>{t(`wait.tip${i + 1}` as 'wait.tip1')}</T>
        </Animated.View>
        <Row gap={5} style={{ marginTop: 12, justifyContent: 'center' }}>
          {Array.from({ length: TIP_COUNT }, (_, k) => (
            <View key={k} style={{ width: k === i ? 16 : 6, height: 6, borderRadius: 3, backgroundColor: k === i ? C.tealGlow : 'rgba(255,255,255,0.25)' }} />
          ))}
        </Row>
      </Card>
    </Pressable>
  );
}
