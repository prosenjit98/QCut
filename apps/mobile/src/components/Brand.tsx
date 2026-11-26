import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { C } from '@/lib/theme';
import { PulseDots, T, useReducedMotion } from './ui';

/**
 * Brand art (all transparent, rendered from geometry by brand/gen_logo.py; purple / pink live only in these images):
 * - qmark-clear: the Q mark, brand gradient, for light surfaces
 * - qmark-dark: the Q mark centred in its box with the lifted on-dark gradient, for navy (splash)
 * - wordmark / wordmark-dark: "QCut" for light / navy surfaces
 */
const MARK = require('../assets/qmark-clear.png');
const MARK_DARK = require('../assets/qmark-dark.png');
const WORDMARK = require('../assets/wordmark.png');
const WORDMARK_DARK = require('../assets/wordmark-dark.png');
/** Wordmark art is 528 × 238 at 3x. */
const WORDMARK_RATIO = 238 / 528;

/** The Q mark alone. `dark` = the brighter on-navy gradient. */
export function QMark({ size = 64, dark, style }: { size?: number; dark?: boolean; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={style} accessibilityRole="image" accessibilityLabel="QCut">
      <Image source={dark ? MARK_DARK : MARK} style={{ width: size, height: size }} resizeMode="contain" />
    </View>
  );
}

/** The mark on a soft white tile (kept for list rows / legacy callers; the tile is optional art, not a background box). */
export function BrandTile({ size = 96, style }: { size?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View
      style={[{ width: size, height: size, borderRadius: size * 0.235, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' }, style]}
      accessibilityRole="image"
      accessibilityLabel="QCut"
    >
      <Image source={MARK} style={{ width: size * 0.82, height: size * 0.82 }} resizeMode="contain" />
    </View>
  );
}

/** "QCut" wordmark, transparent. Default for light backgrounds; `dark` for navy (white "Cut", brighter Q). */
export function Wordmark({ width = 180, dark }: { width?: number; dark?: boolean }) {
  return <Image source={dark ? WORDMARK_DARK : WORDMARK} style={{ width, height: Math.round(width * WORDMARK_RATIO) }} resizeMode="contain" accessibilityLabel="QCut" />;
}

/** Soft teal halo for the mark on navy, with a faint magenta core that reads as the logo's own glow. */
const HALO =
  'radial-gradient(circle 150px at 50% 50%, rgba(233,30,140,0.10) 0%, rgba(233,30,140,0) 45%), radial-gradient(circle 190px at 50% 50%, rgba(20,184,166,0.36) 0%, rgba(20,184,166,0.12) 48%, rgba(20,184,166,0) 100%)';
/** Splash stage layers, faded in over the flat navy the native splash ends on. */
const STAGE =
  'radial-gradient(circle 340px at 100% 0%, rgba(14,59,74,0.85) 0%, rgba(14,59,74,0) 100%), radial-gradient(circle 300px at 0% 100%, rgba(20,184,166,0.10) 0%, rgba(20,184,166,0) 100%), linear-gradient(180deg, #071D29 0%, #08212F 55%, #0B2A3A 100%)';

/** Same box as the native splash (brand/gen_logo.py SPLASH_BOX_DP): a 150 dp box with a ~113 dp mark, centred. */
const BOX = 150;
const HALO_SIZE = 380;

/**
 * JS launch screen while the session and language load. It starts exactly where the native splash ends (navy, the
 * same mark at the same size and place), then the glow blooms, the mark lifts and the wordmark, tagline and pulsing
 * dots fade in. Motion is native-driver only and is skipped when the OS asks for reduced motion.
 * Hand-off: on Android the root view is transparent until the mark image has loaded, so the window background
 * (drawable/splash_background: the same mark, same place) shows through and the mark never blinks.
 */
export function BrandSplash({ tagline }: { tagline?: string }) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(Platform.OS !== 'android');
  useEffect(() => {
    if (shown) return;
    const id = setTimeout(() => setShown(true), 800); // never wait on a failed image load
    return () => clearTimeout(id);
  }, [shown]);
  const enter = useRef(new Animated.Value(0)).current; // 0 → 1: glow, lift, wordmark
  const late = useRef(new Animated.Value(0)).current; // 0 → 1: tagline and dots
  const breathe = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!shown) return;
    if (reduced) {
      enter.setValue(1);
      late.setValue(1);
      return;
    }
    const seq = Animated.sequence([
      Animated.timing(enter, { toValue: 1, duration: 560, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(late, { toValue: 1, duration: 320, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]);
    const glow = Animated.loop(
      Animated.sequence([
        Animated.timing(breathe, { toValue: 1, duration: 1600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(breathe, { toValue: 0, duration: 1600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    seq.start();
    glow.start();
    return () => {
      seq.stop();
      glow.stop();
    };
  }, [shown, reduced, enter, late, breathe]);

  const lift = enter.interpolate({ inputRange: [0, 1], outputRange: [0, -44] });
  const markScale = enter.interpolate({ inputRange: [0, 0.55, 1], outputRange: [1, 1.05, 0.92] });
  const haloOpacity = Animated.multiply(
    enter.interpolate({ inputRange: [0, 1], outputRange: [0, 1] }),
    breathe.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] }),
  );
  const haloScale = enter.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] });
  const wordOpacity = enter.interpolate({ inputRange: [0, 0.45, 1], outputRange: [0, 0, 1] });
  const wordShift = enter.interpolate({ inputRange: [0, 1], outputRange: [10, 0] });

  return (
    <View style={{ flex: 1, backgroundColor: shown ? C.navy950 : 'transparent', opacity: shown ? 1 : 0 }} accessibilityLabel="QCut">
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundImage: STAGE, opacity: enter }]} />
      {/* Centre column: everything is positioned from the screen centre, where the native splash mark sits. */}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
        <Animated.View style={{ position: 'absolute', width: HALO_SIZE, height: HALO_SIZE, backgroundImage: HALO, opacity: haloOpacity, transform: [{ translateY: lift }, { scale: haloScale }] }} />
        <Animated.Image source={MARK_DARK} onLoadEnd={() => setShown(true)} fadeDuration={0} style={{ width: BOX, height: BOX, transform: [{ translateY: lift }, { scale: markScale }] }} resizeMode="contain" />
        <View style={{ position: 'absolute', top: '50%', marginTop: BOX / 2 - 30, alignItems: 'center', left: 24, right: 24 }}>
          {/* Only the big Q here: a wordmark under it would show the Q twice. Welcome shows the full wordmark next. */}
          {!!tagline && (
            <Animated.View style={{ opacity: wordOpacity, transform: [{ translateY: wordShift }], marginTop: 14 }}>
              <T color={C.onDarkMuted} center style={{ letterSpacing: 0.2 }}>
                {tagline}
              </T>
            </Animated.View>
          )}
        </View>
      </View>
      <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: '12%', alignItems: 'center', opacity: late }}>
        <PulseDots color={C.tealGlow} size={8} />
      </Animated.View>
    </View>
  );
}
