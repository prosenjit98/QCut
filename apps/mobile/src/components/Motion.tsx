import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Modal, StyleSheet, Vibration, View, type StyleProp, type ViewStyle } from 'react-native';
import { C, GRADIENT, SHADOW } from '@/lib/theme';
import { Icon, PulseDots, T, useReducedMotion } from './ui';

/*
 * Motion kit. Everything runs on the native driver (transform / opacity only) so it stays smooth on 2 GB phones, and
 * every decorative animation is skipped when the OS "remove animations" setting is on (useReducedMotion).
 */

// ---------------------------------------------------------------- entrances

/** Fades its children in while sliding them up a few dp. `delay` staggers lists (pass index × 50). */
export function FadeIn({ children, delay = 0, duration = 320, offset = 12, style }: { children: ReactNode; delay?: number; duration?: number; offset?: number; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) {
      v.setValue(1);
      return;
    }
    const a = Animated.timing(v, { toValue: 1, duration, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [v, delay, duration, reduced]);
  const translateY = v.interpolate({ inputRange: [0, 1], outputRange: [offset, 0] });
  return <Animated.View style={[style, { opacity: v, transform: [{ translateY }] }]}>{children}</Animated.View>;
}

/** Springs its children in from a smaller scale (badges, checkmarks, hero numbers). */
export function PopIn({ children, delay = 0, from = 0.6, style }: { children: ReactNode; delay?: number; from?: number; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) {
      v.setValue(1);
      return;
    }
    const a = Animated.sequence([Animated.delay(delay), Animated.spring(v, { toValue: 1, friction: 5, tension: 140, useNativeDriver: true })]);
    a.start();
    return () => a.stop();
  }, [v, delay, reduced]);
  const scale = v.interpolate({ inputRange: [0, 1], outputRange: [from, 1] });
  const opacity = v.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] });
  return <Animated.View style={[style, { opacity, transform: [{ scale }] }]}>{children}</Animated.View>;
}

/** A gentle up-and-down float, looping (empty-state icons, the waiting chair). */
export function Float({ children, distance = 5, duration = 2400, style }: { children: ReactNode; distance?: number; duration?: number; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: duration / 2, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: duration / 2, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [v, duration, reduced]);
  const translateY = v.interpolate({ inputRange: [0, 1], outputRange: [0, -distance] });
  return <Animated.View style={[style, { transform: [{ translateY }] }]}>{children}</Animated.View>;
}

// ---------------------------------------------------------------- change feedback

/**
 * Plays a spring "pop" and an expanding ring every time `trigger` changes (not on mount): a chair turning busy, a
 * position moving up. The ring is drawn in `ringColor` around the child's rounded box.
 */
export function PopOnChange({ trigger, children, style, ringColor = C.teal, radius = 18 }: { trigger: unknown; children: ReactNode; style?: StyleProp<ViewStyle>; ringColor?: string; radius?: number }) {
  const reduced = useReducedMotion();
  const scale = useRef(new Animated.Value(1)).current;
  const ring = useRef(new Animated.Value(1)).current;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (reduced) return;
    scale.setValue(0.94);
    ring.setValue(0);
    const a = Animated.parallel([
      Animated.spring(scale, { toValue: 1, friction: 4, tension: 160, useNativeDriver: true }),
      Animated.timing(ring, { toValue: 1, duration: 750, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]);
    a.start();
    return () => a.stop();
  }, [trigger, reduced, scale, ring]);
  const ringScale = ring.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] });
  const ringOpacity = ring.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0.9, 0] });
  return (
    <Animated.View style={[style, { transform: [{ scale }] }]}>
      {children}
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { borderRadius: radius, borderWidth: 3, borderColor: ringColor, opacity: ringOpacity, transform: [{ scale: ringScale }] }]}
      />
    </Animated.View>
  );
}

// ---------------------------------------------------------------- numbers and charts

/** A number that counts up to `value` (stat tiles). JS-driven but only a handful run at once. */
export function CountUp({ value, format = (n) => String(Math.round(n)), duration = 900, variant = 'h1', color }: { value: number; format?: (n: number) => string; duration?: number; variant?: 'h1' | 'h2' | 'display'; color?: string }) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(0)).current;
  const [shown, setShown] = useState(reduced ? value : 0);
  useEffect(() => {
    if (reduced) {
      setShown(value);
      return;
    }
    const id = v.addListener(({ value: x }) => setShown(x));
    const a = Animated.timing(v, { toValue: value, duration, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    a.start();
    return () => {
      a.stop();
      v.removeListener(id);
    };
  }, [v, value, duration, reduced]);
  return (
    <T variant={variant} color={color} tabular>
      {format(shown)}
    </T>
  );
}

/**
 * Vertical bar chart drawn with views: bars grow up from the baseline (scaleY from the bottom, native driver),
 * staggered left to right. `highlight` marks one bar (today, the peak hour).
 */
export function Bars({
  values,
  height = 110,
  color = C.teal,
  highlight,
  highlightColor = C.tealDeep,
  labels,
  gap = 3,
}: {
  values: number[];
  height?: number;
  color?: string;
  highlight?: number | null;
  highlightColor?: string;
  /** Optional label under some bars (index → text). */
  labels?: Record<number, string>;
  gap?: number;
}) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  const key = values.join(',');
  useEffect(() => {
    if (reduced) {
      v.setValue(1);
      return;
    }
    v.setValue(0);
    const a = Animated.timing(v, { toValue: 1, duration: 800, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [v, key, reduced]);
  const max = Math.max(1, ...values);
  const n = values.length;
  return (
    <View>
      <View style={{ height, flexDirection: 'row', alignItems: 'flex-end', gap }}>
        {values.map((x, i) => {
          // Bar i starts a little after bar i-1 (stagger), all within the one 0 → 1 timeline.
          const start = n > 1 ? (i / n) * 0.5 : 0;
          const scaleY = v.interpolate({ inputRange: [0, start, Math.min(1, start + 0.5), 1], outputRange: [0, 0, 1, 1], extrapolate: 'clamp' });
          const h = x === 0 ? 3 : Math.max(4, (x / max) * height);
          return (
            <Animated.View
              key={i}
              style={{ flex: 1, height: h, borderRadius: 4, backgroundColor: x === 0 ? C.line : i === highlight ? highlightColor : color, transformOrigin: 'bottom', transform: [{ scaleY }] }}
            />
          );
        })}
      </View>
      {labels && (
        <View style={{ flexDirection: 'row', gap, marginTop: 6 }}>
          {values.map((_, i) => (
            <View key={i} style={{ flex: 1, alignItems: 'center', overflow: 'visible' }}>
              {labels[i] != null && (
                <T variant="label" numberOfLines={1} style={{ fontSize: 10, width: 44, textAlign: 'center' }}>
                  {labels[i]}
                </T>
              )}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

/** Horizontal progress bar that fills to `fraction` (0..1) on mount. */
export function FillBar({ fraction, color = C.teal, height = 10, delay = 0 }: { fraction: number; color?: string; height?: number; delay?: number }) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) return;
    const a = Animated.timing(v, { toValue: 1, duration: 700, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [v, delay, reduced]);
  const f = Math.max(0, Math.min(1, fraction));
  return (
    <View style={{ height, borderRadius: height / 2, backgroundColor: C.line, overflow: 'hidden' }}>
      <Animated.View
        style={{ width: `${f * 100}%`, height, borderRadius: height / 2, backgroundColor: color, transformOrigin: 'left', transform: [{ scaleX: v }] }}
      />
    </View>
  );
}

// ---------------------------------------------------------------- confetti

const CONFETTI_COLORS = [C.teal, C.tealGlow, C.emerald, '#F59E0B', '#A855F7', '#EC4899', '#38BDF8'];

/** One burst of confetti from the centre of its parent (absolute, ignores touches). Plays once on mount. */
export function Confetti({ count = 26, spread = 170, duration = 1500, delay = 0 }: { count?: number; spread?: number; duration?: number; delay?: number }) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(0)).current;
  // Fixed per mount: angle, distance, size, spin and colour for each piece.
  const pieces = useRef(
    Array.from({ length: count }, (_, i) => {
      const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.5;
      const dist = spread * (0.55 + Math.random() * 0.45);
      return {
        dx: Math.cos(angle) * dist,
        dy: Math.sin(angle) * dist * 0.75 - 30,
        fall: 60 + Math.random() * 70,
        w: 6 + Math.random() * 5,
        h: 9 + Math.random() * 7,
        round: Math.random() < 0.35,
        spin: (Math.random() < 0.5 ? -1 : 1) * (240 + Math.random() * 400),
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
      };
    }),
  ).current;
  useEffect(() => {
    if (reduced) return;
    const a = Animated.timing(v, { toValue: 1, duration, delay, easing: Easing.out(Easing.quad), useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [v, duration, delay, reduced]);
  if (reduced) return null;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
      {pieces.map((p, i) => (
        <Animated.View
          key={i}
          style={{
            position: 'absolute',
            width: p.round ? p.w : p.w,
            height: p.round ? p.w : p.h,
            borderRadius: p.round ? p.w / 2 : 2,
            backgroundColor: p.color,
            opacity: v.interpolate({ inputRange: [0, 0.05, 0.75, 1], outputRange: [0, 1, 1, 0] }),
            transform: [
              { translateX: v.interpolate({ inputRange: [0, 1], outputRange: [0, p.dx] }) },
              // Out fast, then drift down under "gravity".
              { translateY: v.interpolate({ inputRange: [0, 0.45, 1], outputRange: [0, p.dy, p.dy + p.fall] }) },
              { rotate: v.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${p.spin}deg`] }) },
              { scale: v.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0.3, 1, 0.8] }) },
            ],
          }}
        />
      ))}
    </View>
  );
}

// ---------------------------------------------------------------- barber chair

/** A barber chair drawn with plain views (no image asset): headrest, backrest, seat, armrest, footrest, pole, base. */
export function BarberChair({ size = 96, color = C.tealDeep, accent = C.tealGlow }: { size?: number; color?: string; accent?: string }) {
  const u = size / 100;
  const box = (x: number, y: number, w: number, h: number, r: number, bg: string): ViewStyle => ({ position: 'absolute', left: x * u, top: y * u, width: w * u, height: h * u, borderRadius: r * u, backgroundColor: bg });
  return (
    <View style={{ width: size, height: size }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={box(30, 2, 22, 10, 5, accent)} />
      <View style={box(26, 14, 30, 40, 9, color)} />
      <View style={box(22, 50, 52, 14, 7, color)} />
      <View style={box(48, 40, 30, 7, 3.5, accent)} />
      <View style={box(70, 60, 8, 14, 3, color)} />
      <View style={box(66, 72, 22, 6, 3, accent)} />
      <View style={box(43, 64, 10, 22, 2, color)} />
      <View style={box(26, 86, 44, 8, 4, color)} />
    </View>
  );
}

// ---------------------------------------------------------------- haircut scene (busy chair)

const SKIN = '#D9A27A';
const HAIR = '#1E2A33';

/** A looping 0→1 value (native driver); stays at 0 when animations are off. */
function useLoop(duration: number, reduced: boolean, easing: (t: number) => number = Easing.linear) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(Animated.timing(v, { toValue: 1, duration, easing, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [v, duration, easing, reduced]);
  return v;
}

/** One half of the scissors (ring handle, shank, blade), centred on the pivot so it rotates about the screw. */
function ScissorHalf({ u, rotate, flip }: { u: number; rotate: Animated.AnimatedInterpolation<string> | string; flip?: boolean }) {
  const p = (x: number, y: number, w: number, h: number, extra: ViewStyle): ViewStyle => ({ position: 'absolute', left: x * u, top: y * u, width: w * u, height: h * u, ...extra });
  return (
    <Animated.View style={{ position: 'absolute', left: 0, top: 0, width: 44 * u, height: 12 * u, transform: [{ rotate }, { scaleY: flip ? -1 : 1 }] }}>
      <View style={p(0, 0.5, 11, 11, { borderRadius: 6 * u, borderWidth: 2.4 * u, borderColor: C.white })} />
      <View style={p(10, 4.5, 12, 3, { borderRadius: 1.5 * u, backgroundColor: C.white })} />
      <View style={p(21, 3, 23, 5, { borderTopRightRadius: 6 * u, borderBottomRightRadius: 1 * u, borderTopLeftRadius: 1 * u, backgroundColor: '#E3F4F1' })} />
    </Animated.View>
  );
}

/**
 * Busy-chair illustration for the owner console: a little salon scene drawn with plain views. A teal-and-white barber
 * pole turns, the mirror lights twinkle, scissors snip along the customer's hairline while a comb works the other
 * side, and clippings drift down onto the cape. Static (same scene, no motion) when animations are off.
 */
export function HaircutScene({ height = 112, style }: { height?: number; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const W = 168;
  // Scale the 168 x 112 stage to fit both the height asked for and the card's width (narrow tiles on phones).
  const [boxW, setBoxW] = useState(0);
  const u = Math.min(height / 112, boxW > 0 ? boxW / W : height / 112);
  const pole = useLoop(1400, reduced);
  const snip = useLoop(520, reduced);
  const path = useLoop(3200, reduced, Easing.inOut(Easing.sin));
  const fall = useLoop(1800, reduced);
  const glow = useLoop(2600, reduced);

  const box = (x: number, y: number, w: number, h: number, extra: ViewStyle = {}): ViewStyle => ({ position: 'absolute', left: x * u, top: y * u, width: w * u, height: h * u, ...extra });
  // Snip: blades close and open twice per cycle.
  const open = snip.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [18, 3, 18, 3, 18] });
  const bladeA = reduced ? '-12deg' : open.interpolate({ inputRange: [0, 30], outputRange: ['0deg', '-30deg'] });
  const bladeB = reduced ? '12deg' : open.interpolate({ inputRange: [0, 30], outputRange: ['0deg', '30deg'] });
  // Scissors travel down the right side of the head and back; the comb mirrors on the left, half a beat behind.
  const sx = path.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -5 * u, 0] });
  const sy = path.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 16 * u, 0] });
  const cy = path.interpolate({ inputRange: [0, 0.5, 1], outputRange: [14 * u, 0, 14 * u] });
  const tilt = path.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['-2deg', '2.5deg', '-2deg'] });
  const stripesY = pole.interpolate({ inputRange: [0, 1], outputRange: [0, -12 * u] });

  const clippings = [
    { x: 64, y: 44, dx: -7, rot: 140, o: 0 },
    { x: 96, y: 40, dx: 6, rot: -120, o: 0.18 },
    { x: 70, y: 50, dx: -4, rot: 200, o: 0.36 },
    { x: 92, y: 52, dx: 8, rot: -160, o: 0.52 },
    { x: 80, y: 46, dx: -2, rot: 110, o: 0.7 },
    { x: 99, y: 48, dx: 4, rot: -90, o: 0.86 },
  ];

  return (
    <View
      style={[{ height, borderRadius: 14, overflow: 'hidden', backgroundColor: C.navy950, backgroundImage: GRADIENT.navyStage, alignItems: 'center', justifyContent: 'flex-end' }, style]}
      onLayout={(e) => setBoxW(Math.round(e.nativeEvent.layout.width))}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View style={{ width: W * u, height: 112 * u }}>
        {/* floor glow */}
        <View style={box(36, 96, 96, 22, { borderRadius: 60 * u, backgroundColor: 'rgba(20,184,166,0.16)' })} />

        {/* arched mirror with lights */}
        <View style={box(42, 6, 84, 82, { borderTopLeftRadius: 42 * u, borderTopRightRadius: 42 * u, borderBottomLeftRadius: 8 * u, borderBottomRightRadius: 8 * u, borderWidth: 2 * u, borderColor: 'rgba(94,234,212,0.38)', backgroundColor: 'rgba(255,255,255,0.045)' })} />
        {[
          { x: 50, y: 22, o: 0 },
          { x: 81, y: 3, o: 0.33 },
          { x: 112, y: 22, o: 0.66 },
        ].map((l, i) => {
          const ph = reduced ? null : Animated.modulo(Animated.add(glow, l.o), 1);
          return (
            <Animated.View
              key={i}
              style={[
                box(l.x, l.y, 6, 6, { borderRadius: 3 * u, backgroundColor: C.tealGlow }),
                ph ? { opacity: ph.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.35, 1, 0.35] }), transform: [{ scale: ph.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.8, 1.25, 0.8] }) }] } : { opacity: 0.8 },
              ]}
            />
          );
        })}

        {/* barber pole: caps, glass tube, diagonal stripes rolling upwards */}
        <View style={box(10, 14, 18, 6, { borderRadius: 3 * u, backgroundColor: C.tealGlow })} />
        <View style={box(12, 20, 14, 60, { borderRadius: 7 * u, overflow: 'hidden', backgroundColor: C.white })}>
          <View style={{ position: 'absolute', left: -8 * u, top: -10 * u, width: 30 * u, height: 84 * u, transform: [{ skewY: '-32deg' }] }}>
            <Animated.View style={{ transform: [{ translateY: stripesY }] }}>
              {Array.from({ length: 9 }, (_, i) => (
                <View key={i} style={{ height: 6 * u, marginBottom: 6 * u, backgroundColor: i % 3 === 2 ? C.navy700 : C.teal }} />
              ))}
            </Animated.View>
          </View>
          <View style={{ position: 'absolute', left: 2 * u, top: 0, bottom: 0, width: 3 * u, backgroundColor: 'rgba(255,255,255,0.45)' }} />
        </View>
        <View style={box(10, 80, 18, 6, { borderRadius: 3 * u, backgroundColor: C.tealGlow })} />

        {/* customer: cape, collar, neck, head (seen from behind, in the mirror's light) */}
        <View style={box(46, 74, 76, 48, { borderTopLeftRadius: 30 * u, borderTopRightRadius: 30 * u, backgroundColor: C.teal })} />
        <View style={box(58, 80, 52, 3, { borderRadius: 2 * u, backgroundColor: 'rgba(255,255,255,0.22)' })} />
        <View style={box(76, 62, 16, 14, { borderRadius: 4 * u, backgroundColor: '#C98F68' })} />
        <View style={box(72, 70, 24, 8, { borderRadius: 4 * u, backgroundColor: C.white })} />
        <Animated.View style={[box(66, 26, 36, 42), { transform: [{ rotate: reduced ? '0deg' : tilt }] }]}>
          <View style={box(-3, 15, 7, 10, { borderRadius: 4 * u, backgroundColor: SKIN })} />
          <View style={box(32, 15, 7, 10, { borderRadius: 4 * u, backgroundColor: SKIN })} />
          <View style={box(0, 0, 36, 42, { borderRadius: 18 * u, backgroundColor: SKIN, overflow: 'hidden' })}>
            <View style={box(-2, -4, 40, 36, { borderTopLeftRadius: 20 * u, borderTopRightRadius: 20 * u, borderBottomLeftRadius: 12 * u, borderBottomRightRadius: 12 * u, backgroundColor: HAIR })} />
            <View style={box(9, 4, 12, 4, { borderRadius: 2 * u, backgroundColor: 'rgba(255,255,255,0.16)', transform: [{ rotate: '-18deg' }] })} />
          </View>
        </Animated.View>

        {/* clippings drifting down onto the cape */}
        {!reduced &&
          clippings.map((c, i) => {
            const ph = Animated.modulo(Animated.add(fall, c.o), 1);
            return (
              <Animated.View
                key={i}
                style={[
                  box(c.x, c.y, 2.2, 7, { borderRadius: 1.2 * u, backgroundColor: HAIR }),
                  {
                    opacity: ph.interpolate({ inputRange: [0, 0.1, 0.75, 1], outputRange: [0, 1, 0.9, 0] }),
                    transform: [
                      { translateY: ph.interpolate({ inputRange: [0, 1], outputRange: [0, 34 * u] }) },
                      { translateX: ph.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, c.dx * u, c.dx * 0.4 * u] }) },
                      { rotate: ph.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${c.rot}deg`] }) },
                    ],
                  },
                ]}
              />
            );
          })}

        {/* comb on the left of the head */}
        <Animated.View style={[box(40, 30, 22, 10), { transform: [{ translateY: reduced ? 6 * u : cy }, { rotate: '24deg' }] }]}>
          <View style={box(0, 0, 22, 4.5, { borderRadius: 2 * u, backgroundColor: C.white })} />
          {Array.from({ length: 7 }, (_, i) => (
            <View key={i} style={box(1.5 + i * 3, 4, 1.4, 4.5, { borderRadius: 0.7 * u, backgroundColor: C.white })} />
          ))}
        </Animated.View>

        {/* scissors on the right, snipping as they travel */}
        <Animated.View style={[box(96, 18, 44, 12), { transform: [{ translateX: reduced ? 0 : sx }, { translateY: reduced ? 8 * u : sy }, { rotate: '152deg' }] }]}>
          <ScissorHalf u={u} rotate={bladeA} />
          <ScissorHalf u={u} rotate={bladeB} flip />
          <View style={box(20, 4, 4, 4, { borderRadius: 2 * u, backgroundColor: C.tealDeep, borderWidth: 1 * u, borderColor: C.white })} />
        </Animated.View>
      </View>
    </View>
  );
}

/** A small four-point sparkle drawn with two crossed bars. */
function Sparkle({ size, color }: { size: number; color: string }) {
  const bar = (rot: string): ViewStyle => ({ position: 'absolute', left: size / 2 - size * 0.09, top: 0, width: size * 0.18, height: size, borderRadius: size * 0.09, backgroundColor: color, transform: [{ rotate: rot }] });
  return (
    <View style={{ width: size, height: size }}>
      <View style={bar('0deg')} />
      <View style={bar('90deg')} />
    </View>
  );
}

/**
 * Free-chair illustration, the calm counterpart of HaircutScene (same default height, so the two tiles line up): an
 * empty barber chair floating gently on a mint stage, a soft glow breathing behind it and sparkles twinkling around.
 * `height` is the minimum; give it `flexGrow: 1` to fill a taller tile (the chair stays centred).
 */
export function EmptyChairScene({ height = 112, style }: { height?: number; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  // A tighter 120 x 112 stage than the haircut scene: only the chair and its sparkles, so the chair can be larger.
  const W = 120;
  // Scale from the width only (capped): scaling from the measured height would feed back into the tile's height.
  const [boxW, setBoxW] = useState(0);
  const u = boxW > 0 ? Math.min((boxW * 0.94) / W, (height / 112) * 1.2) : height / 112;
  const float = useLoop(3000, reduced, Easing.inOut(Easing.sin));
  const twinkle = useLoop(2400, reduced);
  const box = (x: number, y: number, w: number, h: number, extra: ViewStyle = {}): ViewStyle => ({ position: 'absolute', left: x * u, top: y * u, width: w * u, height: h * u, ...extra });

  const bob = float.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -4 * u, 0] });
  const shadowScale = float.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0.82, 1] });
  const haloScale = float.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.92, 1.06, 0.92] });
  const haloOpacity = float.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.55, 0.95, 0.55] });
  const sparkles = [
    { x: 6, y: 16, s: 10, o: 0 },
    { x: 100, y: 8, s: 13, o: 0.25 },
    { x: 106, y: 64, s: 9, o: 0.5 },
    { x: 2, y: 70, s: 12, o: 0.75 },
  ];

  return (
    <View
      style={[
        {
          minHeight: height,
          borderRadius: 14,
          overflow: 'hidden',
          backgroundColor: '#E7FBEF',
          backgroundImage: 'radial-gradient(circle 120px at 50% 42%, rgba(255,255,255,0.95) 0%, rgba(255,255,255,0) 100%), linear-gradient(180deg, #EEFDF4 0%, #CDF3DC 100%)',
          borderWidth: 1,
          borderColor: 'rgba(22,163,74,0.18)',
          alignItems: 'center',
          justifyContent: 'center',
        },
        style,
      ]}
      onLayout={(e) => setBoxW(Math.round(e.nativeEvent.layout.width))}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View style={{ width: W * u, height: 112 * u }}>
        {/* breathing glow behind the chair */}
        <Animated.View style={[box(16, 6, 88, 88, { borderRadius: 44 * u, backgroundColor: 'rgba(74,222,128,0.20)', borderWidth: 2 * u, borderColor: 'rgba(22,163,74,0.20)' }), reduced ? null : { opacity: haloOpacity, transform: [{ scale: haloScale }] }]} />
        {/* floor shadow shrinks as the chair lifts */}
        <Animated.View style={[box(26, 92, 68, 10, { borderRadius: 34 * u, backgroundColor: 'rgba(22,101,52,0.16)' }), reduced ? null : { transform: [{ scaleX: shadowScale }] }]} />
        <Animated.View style={[box(20, 12, 80, 80), reduced ? null : { transform: [{ translateY: bob }] }]}>
          <BarberChair size={80 * u} color={C.ok} accent="#86EFAC" />
        </Animated.View>
        {sparkles.map((sp, i) => {
          const ph = reduced ? null : Animated.modulo(Animated.add(twinkle, sp.o), 1);
          return (
            <Animated.View
              key={i}
              style={[
                box(sp.x, sp.y, sp.s, sp.s),
                ph
                  ? {
                      opacity: ph.interpolate({ inputRange: [0, 0.2, 0.45, 1], outputRange: [0, 1, 0, 0] }),
                      transform: [{ scale: ph.interpolate({ inputRange: [0, 0.2, 0.45, 1], outputRange: [0.3, 1.1, 0.3, 0.3] }) }, { rotate: ph.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '90deg'] }) }],
                    }
                  : { opacity: 0.7 },
              ]}
            >
              <Sparkle size={sp.s * u} color={i % 2 ? C.ok : '#4ADE80'} />
            </Animated.View>
          );
        })}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- booking flow

function PulseRings({ size, color }: { size: number; color: string }) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(Animated.timing(v, { toValue: 1, duration: 2000, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [v, reduced]);
  if (reduced) return null;
  return (
    <>
      {[0, 0.5].map((offset) => {
        // Two rings half a cycle apart: each grows from the chair and fades out.
        const p = Animated.modulo(Animated.add(v, offset), 1);
        return (
          <Animated.View
            key={offset}
            pointerEvents="none"
            style={{
              position: 'absolute',
              width: size,
              height: size,
              borderRadius: size / 2,
              borderWidth: 2,
              borderColor: color,
              opacity: p.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 0.7, 0] }),
              transform: [{ scale: p.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1.5] }) }],
            }}
          />
        );
      })}
    </>
  );
}

/** Scissors circling the chair while the booking is in flight. */
function OrbitScissors({ radius }: { radius: number }) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(Animated.timing(v, { toValue: 1, duration: 1800, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [v, reduced]);
  if (reduced) return null;
  const rotate = v.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const snip = v.interpolate({ inputRange: [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1], outputRange: [1, 0.8, 1, 0.8, 1, 0.8, 1, 0.8, 1] });
  return (
    <Animated.View pointerEvents="none" style={{ position: 'absolute', width: radius * 2, height: radius * 2, transform: [{ rotate }] }}>
      <Animated.View style={{ position: 'absolute', left: radius - 16, top: -16, width: 32, height: 32, borderRadius: 16, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center', ...SHADOW.soft, transform: [{ scale: snip }] }}>
        <Icon name="cut" size={18} color={C.tealDeep} style={{ transform: [{ rotate: '90deg' }] }} />
      </Animated.View>
    </Animated.View>
  );
}

/**
 * Full-screen "booking your place" overlay shown while the join request is in flight: the chair bobbing inside pulse
 * rings, scissors orbiting it, and loading dots. Transparent modal so it also covers the header.
 */
export function BookingOverlay({ visible, title, hint }: { visible: boolean; title: string; hint?: string }) {
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={() => undefined}>
      <View style={mo.overlay} accessibilityRole="progressbar" accessibilityLabel={title} accessibilityLiveRegion="polite">
        <View style={mo.stage}>
          <PulseRings size={220} color={C.tealGlow} />
          <View style={mo.disc}>
            <Float distance={6} duration={1400}>
              <BarberChair size={92} color={C.white} accent={C.tealGlow} />
            </Float>
          </View>
          <OrbitScissors radius={96} />
        </View>
        <FadeIn delay={120}>
          <T variant="h2" color={C.white} center>
            {title}
          </T>
        </FadeIn>
        {!!hint && (
          <FadeIn delay={220}>
            <T color={C.onDarkMuted} center style={{ marginTop: 6, maxWidth: 300 }}>
              {hint}
            </T>
          </FadeIn>
        )}
        <PulseDots color={C.tealGlow} style={{ marginTop: 22 }} />
      </View>
    </Modal>
  );
}

/**
 * The "booked" moment at the top of the join confirmation: the chair pops in on a glowing disc, a check badge
 * springs onto it, a ring bursts outward and confetti flies. One short buzz (VIBRATE is already granted).
 */
export function BookedHero({ title }: { title: string }) {
  const reduced = useReducedMotion();
  const burst = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Vibration.vibrate(60);
    if (reduced) return;
    const a = Animated.timing(burst, { toValue: 1, duration: 900, delay: 150, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [burst, reduced]);
  return (
    <View style={{ alignItems: 'center', paddingTop: 8, paddingBottom: 4 }}>
      <View style={{ width: 200, height: 170, alignItems: 'center', justifyContent: 'center' }}>
        {!reduced && (
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute',
              width: 150,
              height: 150,
              borderRadius: 75,
              borderWidth: 4,
              borderColor: C.teal,
              opacity: burst.interpolate({ inputRange: [0, 0.1, 1], outputRange: [0, 0.8, 0] }),
              transform: [{ scale: burst.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1.6] }) }],
            }}
          />
        )}
        <PopIn from={0.4}>
          <View style={mo.heroDisc}>
            <BarberChair size={84} color={C.tealDeep} accent={C.teal} />
          </View>
        </PopIn>
        <PopIn delay={380} from={0.2} style={mo.check}>
          <Icon name="checkmark" size={26} color={C.white} />
        </PopIn>
        <Confetti delay={200} />
      </View>
      <FadeIn delay={300}>
        <T variant="h2" center color={C.tealDeep}>
          {title}
        </T>
      </FadeIn>
    </View>
  );
}

const mo = StyleSheet.create({
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: C.navy950, backgroundImage: GRADIENT.navyStage },
  stage: { width: 240, height: 240, alignItems: 'center', justifyContent: 'center', marginBottom: 24 },
  disc: { width: 150, height: 150, borderRadius: 75, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(20,184,166,0.16)', borderWidth: 1, borderColor: 'rgba(94,234,212,0.35)' },
  heroDisc: { width: 132, height: 132, borderRadius: 66, alignItems: 'center', justifyContent: 'center', backgroundColor: C.tealSoft, borderWidth: 2, borderColor: '#BFEDE5', ...SHADOW.glow },
  check: { position: 'absolute', right: 42, bottom: 22, width: 44, height: 44, borderRadius: 22, backgroundColor: C.ok, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: C.white, ...SHADOW.card },
});
