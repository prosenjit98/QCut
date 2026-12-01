import { Ionicons } from '@react-native-vector-icons/ionicons/static';
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Easing,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useErrorText } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { router } from '@/lib/nav';
import { BIG_TARGET, C, fontFor, GRADIENT, LINE_HEIGHT, R, S, SHADOW, TAB_BAR_SPACE, TONE, TYPE, type Tone } from '@/lib/theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];
export const Icon = Ionicons;

// ---------------------------------------------------------------- motion

/** OS "remove animations" setting (AccessibilityInfo). Decorative motion is skipped when it's on. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => alive && setReduced(v))
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return reduced;
}

/** A looping 0 → 1 → 0 value on the native driver (pulses, skeletons). Static at 1 when motion is reduced. */
export function useLoop(duration = 1200, enabled = true): Animated.Value {
  const v = useRef(new Animated.Value(enabled ? 0 : 1)).current;
  useEffect(() => {
    if (!enabled) {
      v.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: duration / 2, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: duration / 2, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [v, duration, enabled]);
  return v;
}

/** 0 → 1 once on mount (entrances). Already 1 when motion is reduced. */
export function useEntrance(duration = 300, delay = 0): Animated.Value {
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
  }, [v, duration, delay, reduced]);
  return v;
}

// ---------------------------------------------------------------- text

const SIZES = { display: TYPE.display, h1: TYPE.h1, h2: TYPE.h2, h3: TYPE.h3, body: TYPE.body, callout: 14, small: TYPE.small, label: TYPE.label } as const;
type Variant = keyof typeof SIZES;

/**
 * Text in the user's script: Noto Sans Bengali / Devanagari for bn / hi, system font for English, with a taller
 * line height for Bengali conjuncts (§1.6). Never fixed widths: wrap rather than truncate (1.3× rule).
 */
export function T({
  children,
  variant = 'body',
  bold,
  color,
  style,
  numberOfLines,
  center,
  selectable,
  tabular,
}: {
  children: ReactNode;
  variant?: Variant;
  bold?: boolean;
  color?: string;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  center?: boolean;
  selectable?: boolean;
  /** Tabular figures (tokens, counts, timers) so digits don't jump. */
  tabular?: boolean;
}) {
  const { lang } = useI18n();
  const size = SIZES[variant];
  const isBold = bold ?? (variant === 'display' || variant === 'h1' || variant === 'h2' || variant === 'h3' || variant === 'label');
  const isTitle = variant === 'display' || variant === 'h1' || variant === 'h2';
  return (
    <Text
      numberOfLines={numberOfLines}
      selectable={selectable}
      accessibilityRole={isTitle ? 'header' : undefined}
      style={[
        { fontSize: size, lineHeight: Math.round(size * LINE_HEIGHT[lang]), color: color ?? (variant === 'small' || variant === 'label' ? C.mutedText : C.text) },
        fontFor(lang, isBold),
        // Display / title sizes in Latin get a hair of negative tracking (the system font looks loose when large).
        lang === 'en' && isTitle && { letterSpacing: variant === 'h2' ? -0.2 : -0.5 },
        tabular && { fontVariant: ['tabular-nums'] },
        center && { textAlign: 'center' },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

// ---------------------------------------------------------------- screen

/** Navy header bar with a subtle vertical gradient. Shared by `Screen` and screens with custom headers. */
export function HeaderBar({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const insets = useSafeAreaInsets();
  return <View style={[s.header, { paddingTop: insets.top + 10 }, style]}>{children}</View>;
}

export function Screen({
  title,
  subtitle,
  back,
  right,
  children,
  scroll = true,
  onRefresh,
  refreshing = false,
  tabs = false,
  contentStyle,
  banner,
}: {
  title?: string;
  subtitle?: string;
  back?: boolean;
  right?: ReactNode;
  children: ReactNode;
  scroll?: boolean;
  onRefresh?: () => void;
  refreshing?: boolean;
  tabs?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
  /** Shown under the header, above the content (offline, salon not responding…). */
  banner?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  // Content glides up into place when the screen opens.
  const enter = useEntrance(340);
  const body = (
    <Animated.View
      style={[
        { padding: S.lg, paddingBottom: (tabs ? TAB_BAR_SPACE : S.xxxl) + insets.bottom, opacity: enter, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] },
        contentStyle,
      ]}
    >
      {children}
    </Animated.View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <HeaderBar>
        <View style={s.headerRow}>
          {back && (
            <Pressable
              onPress={() => router.back()}
              hitSlop={8}
              style={({ pressed }) => [s.backBtn, pressed && { backgroundColor: 'rgba(255,255,255,0.18)' }]}
              accessibilityRole="button"
              accessibilityLabel={t('common.back')}
            >
              <Icon name="chevron-back" size={22} color={C.white} />
            </Pressable>
          )}
          <View style={{ flex: 1 }}>
            {!!title && (
              <T variant="h2" color={C.white} numberOfLines={2}>
                {title}
              </T>
            )}
            {!!subtitle && (
              <T variant="small" color={C.onDarkMuted} numberOfLines={2}>
                {subtitle}
              </T>
            )}
          </View>
          {right}
        </View>
      </HeaderBar>
      {banner}
      {scroll ? (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.teal} colors={[C.tealDeep]} /> : undefined}
          >
            {body}
          </ScrollView>
        </KeyboardAvoidingView>
      ) : (
        <View style={{ flex: 1 }}>{body}</View>
      )}
    </View>
  );
}

// ---------------------------------------------------------------- basics

export function Card({ children, style, onPress, accessibilityLabel }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; accessibilityLabel?: string }) {
  if (onPress)
    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        style={({ pressed }) => [s.card, style, pressed && s.cardPressed]}
      >
        {children}
      </Pressable>
    );
  return <View style={[s.card, style]}>{children}</View>;
}

export function Section({ title, children, right }: { title: string; children?: ReactNode; right?: ReactNode }) {
  return (
    <View style={{ marginTop: S.xxl }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: S.sm + 2, gap: S.sm, paddingHorizontal: 2 }}>
        <T variant="h3" style={{ flex: 1 }}>
          {title}
        </T>
        {right}
      </View>
      {children}
    </View>
  );
}

export const Row = ({ children, style, gap = 8, wrap }: { children: ReactNode; style?: StyleProp<ViewStyle>; gap?: number; wrap?: boolean }) => (
  <View style={[{ flexDirection: 'row', alignItems: 'center', gap }, wrap && { flexWrap: 'wrap' }, style]}>{children}</View>
);

export const Divider = () => <View style={{ height: StyleSheet.hairlineWidth * 2, backgroundColor: C.line, marginVertical: S.md }} />;

/** Ionicon on a tinted rounded square: the one icon treatment used in lists, empty states and cards. */
export function IconBubble({ name, size = 36, tone = 'teal', style }: { name: IconName; size?: number; tone?: 'teal' | 'navy' | 'bad' | 'onDark'; style?: StyleProp<ViewStyle> }) {
  const look = BUBBLE[tone];
  return (
    <View style={[{ width: size, height: size, borderRadius: size * 0.32, backgroundColor: look.bg, alignItems: 'center', justifyContent: 'center' }, style]}>
      <Icon name={name} size={Math.round(size * 0.55)} color={look.fg} />
    </View>
  );
}
const BUBBLE = {
  teal: { bg: C.tealSoft, fg: C.tealDeep },
  navy: { bg: C.navy900, fg: C.tealGlow },
  bad: { bg: C.badSoft, fg: C.bad },
  onDark: { bg: 'rgba(255,255,255,0.08)', fg: C.tealGlow },
};

/** `glass`: secondary action on navy surfaces (white text on a faint white fill, 15:1). */
type ButtonTone = 'primary' | 'outline' | 'ghost' | 'danger' | 'dark' | 'soft' | 'glass';

/** Buttons grow with their label (no fixed widths). Primary = tealDeep with white text (PRD §12, 5.5:1). */
export function Button({
  title,
  onPress,
  tone = 'primary',
  loading,
  disabled,
  icon,
  iconRight,
  big,
  small,
  glow,
  style,
  accessibilityLabel,
}: {
  title: string;
  onPress?: () => void;
  tone?: ButtonTone;
  loading?: boolean;
  disabled?: boolean;
  icon?: IconName;
  /** Trailing icon (e.g. an arrow on a "continue" CTA). */
  iconRight?: IconName;
  /** ≥ 56 dp targets for the queue console (QUE). */
  big?: boolean;
  small?: boolean;
  /** Teal glow under a primary button (hero CTAs on navy). */
  glow?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const look = BUTTON[tone];
  const off = disabled || loading;
  const isPrimary = tone === 'primary';
  const fg = disabled && !loading && isPrimary ? DISABLED_PRIMARY.fg : look.fg;
  const iconSize = big ? 22 : small ? 16 : 19;
  return (
    <Pressable
      onPress={off ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      hitSlop={small ? 4 : undefined}
      style={({ pressed }) => [
        s.btn,
        { backgroundColor: look.bg, borderColor: look.border ?? look.bg, minHeight: big ? BIG_TARGET + 4 : small ? 40 : 50 },
        isPrimary && { backgroundImage: pressed && !off ? GRADIENT.primaryPressed : GRADIENT.primary },
        isPrimary && glow && !off && SHADOW.glow,
        small && { paddingHorizontal: S.md, borderRadius: R.sm },
        big && { borderRadius: 16 },
        // Disabled primary: a calm grey-teal instead of a washed-out teal, so it never reads as "pressable".
        disabled && !loading && isPrimary && { backgroundColor: DISABLED_PRIMARY.bg, borderColor: DISABLED_PRIMARY.bg, backgroundImage: undefined },
        disabled && !loading && !isPrimary && { opacity: 0.45 },
        pressed && !off && !isPrimary && { backgroundColor: look.pressed ?? look.bg, transform: [{ scale: 0.985 }] },
        pressed && !off && isPrimary && { transform: [{ scale: 0.985 }] },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={look.fg} />
      ) : (
        <>
          {icon && <Icon name={icon} size={iconSize} color={fg} />}
          <T variant={big ? 'h3' : small ? 'small' : 'body'} bold color={fg} center style={{ flexShrink: 1 }}>
            {title}
          </T>
          {iconRight && <Icon name={iconRight} size={iconSize} color={fg} />}
        </>
      )}
    </Pressable>
  );
}
const BUTTON: Record<ButtonTone, { bg: string; fg: string; border?: string; pressed?: string }> = {
  primary: { bg: C.tealDeep, fg: C.white },
  dark: { bg: C.navy900, fg: C.white, pressed: C.navy950 },
  outline: { bg: C.white, fg: C.tealDeep, border: C.tealDeep, pressed: C.tealSoft },
  ghost: { bg: 'transparent', fg: C.tealDeep, border: 'transparent', pressed: 'rgba(10,118,108,0.08)' },
  danger: { bg: C.white, fg: C.badText, border: C.bad, pressed: C.badSoft },
  soft: { bg: C.tealSoft, fg: C.text, border: C.tealSoft, pressed: '#D3F0EB' },
  glass: { bg: 'rgba(255,255,255,0.05)', fg: C.white, border: 'rgba(255,255,255,0.16)', pressed: 'rgba(255,255,255,0.12)' },
};
const DISABLED_PRIMARY = { bg: '#DCE7E8', fg: '#5F7480' };

/** Filter / choice chip: 38 dp tall (46 dp touch area with hitSlop), 14 dp text. */
export function Chip({ label, active, onPress, icon }: { label: string; active?: boolean; onPress?: () => void; icon?: IconName }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      hitSlop={4}
      style={({ pressed }) => [s.chip, active ? s.chipOn : null, pressed && { opacity: 0.85 }]}
    >
      {icon && <Icon name={icon} size={15} color={active ? C.tealDeep : C.mutedText} />}
      <T variant="callout" bold color={active ? CHIP_ON_TEXT : C.mutedText}>
        {label}
      </T>
      {active && !icon && <Icon name="checkmark" size={14} color={C.tealDeep} />}
    </Pressable>
  );
}
/** Dark teal text on tealSoft (8:1). */
const CHIP_ON_TEXT = '#0B4F49';

/**
 * Segmented control: one choice among 2–4 (language, list / map, salon type). `dark` for navy surfaces. Segments
 * share the width and wrap their labels (1.3× rule) instead of truncating. An empty label gives an icon-only segment
 * (pass `accessibilityLabel` for it).
 */
export function Segmented<V extends string>({
  options,
  value,
  onChange,
  dark,
  small,
  style,
  accessibilityLabel,
}: {
  options: ReadonlyArray<{ value: V; label: string; icon?: IconName; accessibilityLabel?: string }>;
  value: V | null;
  onChange: (v: V) => void;
  dark?: boolean;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  return (
    <View style={[s.seg, dark ? s.segDark : s.segLight, small && { padding: 3, borderRadius: 12 }, style]} accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel}>
      {options.map((o) => {
        const on = o.value === value;
        const fg = on ? (dark ? C.navy950 : C.text) : dark ? C.onDarkMuted : C.mutedText;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on, checked: on }}
            accessibilityLabel={o.accessibilityLabel ?? o.label}
            style={({ pressed }) => [
              s.segItem,
              { minHeight: small ? 36 : 44, borderRadius: small ? 9 : 11 },
              on && (dark ? s.segOnDark : s.segOnLight),
              pressed && !on && { backgroundColor: dark ? 'rgba(255,255,255,0.06)' : 'rgba(11,42,58,0.04)' },
            ]}
          >
            {o.icon && <Icon name={o.icon} size={o.label ? (small ? 15 : 17) : 19} color={on && !dark ? C.tealDeep : fg} />}
            {!!o.label && (
              <T variant={small ? 'small' : 'callout'} bold color={fg} center style={{ flexShrink: 1 }}>
                {o.label}
              </T>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

/** Status pill: icon + text + colour (NFR-07). */
export function Badge({ text, tone = 'muted', icon }: { text: string; tone?: Tone; icon?: IconName | string }) {
  const c = TONE[tone];
  return (
    <View style={[s.badge, { backgroundColor: c.bg, borderColor: c.border ?? c.bg }]}>
      {!!icon && <Icon name={icon as IconName} size={13} color={c.fg} />}
      <T variant="label" color={c.fg}>
        {text}
      </T>
    </View>
  );
}

export function Banner({ tone = 'warn', icon = 'alert-circle', text, action, onAction }: { tone?: 'warn' | 'info' | 'bad' | 'ok'; icon?: IconName; text: string; action?: string; onAction?: () => void }) {
  const c = TONE[tone];
  const enter = useEntrance(260);
  return (
    <Animated.View style={[s.banner, { backgroundColor: c.bg, opacity: enter, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [-6, 0] }) }] }]} accessibilityRole="alert">
      <Icon name={icon} size={20} color={c.fg} />
      <T variant="small" bold color={c.fg} style={{ flex: 1 }}>
        {text}
      </T>
      {!!action && (
        <Pressable onPress={onAction} hitSlop={10} accessibilityRole="button" style={s.bannerAction}>
          <T variant="small" bold color={c.fg}>
            {action}
          </T>
        </Pressable>
      )}
    </Animated.View>
  );
}

/**
 * Text field with a teal focus ring. `left` / `leftIcon` sit inside the field (country code, search icon); `style`
 * still styles the text itself (font size, letter spacing, min height), as before.
 */
export function Input({
  label,
  hint,
  error,
  style,
  left,
  leftIcon,
  right,
  containerStyle,
  ...p
}: TextInputProps & { label?: string; hint?: string; error?: string; left?: ReactNode; leftIcon?: IconName; right?: ReactNode; containerStyle?: StyleProp<ViewStyle> }) {
  const { lang } = useI18n();
  const [focus, setFocus] = useState(false);
  return (
    <View style={[{ marginBottom: 14 }, containerStyle]}>
      {!!label && (
        <T variant="label" style={{ marginBottom: 6 }}>
          {label}
        </T>
      )}
      <View style={[s.field, focus && s.fieldFocus, !!error && s.fieldError, p.editable === false && { backgroundColor: C.mint }]}>
        {leftIcon && <Icon name={leftIcon} size={19} color={focus ? C.tealDeep : C.muted} style={{ marginLeft: 12 }} />}
        {left}
        <TextInput
          placeholderTextColor={C.faint}
          selectionColor={C.teal}
          cursorColor={C.tealDeep}
          {...p}
          onFocus={(e) => {
            setFocus(true);
            p.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocus(false);
            p.onBlur?.(e);
          }}
          style={[s.input, fontFor(lang, false), (!!leftIcon || !!left) && { paddingLeft: 10 }, style]}
        />
        {right}
      </View>
      {!!error && (
        <Row gap={6} style={{ marginTop: 6, alignItems: 'flex-start' }}>
          <Icon name="alert-circle" size={15} color={C.bad} style={{ marginTop: 1 }} />
          <T variant="small" color={C.badText} style={{ flex: 1 }}>
            {error}
          </T>
        </Row>
      )}
      {!!hint && !error && (
        <T variant="small" style={{ marginTop: 6 }}>
          {hint}
        </T>
      )}
    </View>
  );
}

export function Toggle({ label, value, onChange, hint, disabled }: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string; disabled?: boolean }) {
  return (
    <Pressable onPress={disabled ? undefined : () => onChange(!value)} style={[s.toggle, disabled && { opacity: 0.6 }]} accessibilityRole="switch" accessibilityState={{ checked: value, disabled }}>
      <View style={{ flex: 1 }}>
        <T bold>{label}</T>
        {!!hint && <T variant="small">{hint}</T>}
      </View>
      <Switch value={value} onValueChange={onChange} disabled={disabled} trackColor={{ true: C.teal, false: C.border }} thumbColor={value ? C.tealDeep : C.white} />
    </Pressable>
  );
}

export function Check({ label, value, onChange, hint }: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <Pressable onPress={() => onChange(!value)} style={s.check} accessibilityRole="checkbox" accessibilityState={{ checked: value }}>
      <Icon name={value ? 'checkbox' : 'square-outline'} size={26} color={value ? C.tealDeep : C.muted} />
      <View style={{ flex: 1 }}>
        <T bold>{label}</T>
        {!!hint && <T variant="small">{hint}</T>}
      </View>
    </Pressable>
  );
}

/** − value + stepper with big targets. */
export function Stepper({ value, min, max, onChange, label, disabled }: { value: number; min: number; max: number; onChange: (v: number) => void; label?: string; disabled?: boolean }) {
  return (
    <Row gap={12} style={{ marginBottom: 12 }}>
      {!!label && (
        <T bold style={{ flex: 1 }}>
          {label}
        </T>
      )}
      <Pressable
        onPress={() => onChange(Math.max(min, value - 1))}
        disabled={disabled || value <= min}
        style={({ pressed }) => [s.step, pressed && { backgroundColor: C.tealSoft }, (disabled || value <= min) && { opacity: 0.4 }]}
        accessibilityRole="button"
        accessibilityLabel="−"
      >
        <Icon name="remove" size={24} color={C.tealDeep} />
      </Pressable>
      <T variant="h2" style={{ minWidth: 32 }} center tabular>
        {String(value)}
      </T>
      <Pressable
        onPress={() => onChange(Math.min(max, value + 1))}
        disabled={disabled || value >= max}
        style={({ pressed }) => [s.step, pressed && { backgroundColor: C.tealSoft }, (disabled || value >= max) && { opacity: 0.4 }]}
        accessibilityRole="button"
        accessibilityLabel="+"
      >
        <Icon name="add" size={24} color={C.tealDeep} />
      </Pressable>
    </Row>
  );
}

export function ListItem({ icon, title, subtitle, right, onPress, danger }: { icon?: IconName; title: string; subtitle?: string; right?: ReactNode; onPress?: () => void; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [s.item, pressed && { backgroundColor: C.mint }]} accessibilityRole={onPress ? 'button' : undefined}>
      {icon && <IconBubble name={icon} tone={danger ? 'bad' : 'teal'} />}
      <View style={{ flex: 1 }}>
        <T bold color={danger ? C.badText : C.text}>
          {title}
        </T>
        {!!subtitle && <T variant="small">{subtitle}</T>}
      </View>
      {right ?? (onPress ? <Icon name="chevron-forward" size={18} color={C.faint} /> : null)}
    </Pressable>
  );
}

export function KV({ k, v }: { k: string; v: ReactNode }) {
  return (
    <Row style={{ paddingVertical: 6, alignItems: 'flex-start' }}>
      <T variant="small" style={{ flex: 1 }}>
        {k}
      </T>
      <View style={{ flex: 2 }}>{typeof v === 'string' || typeof v === 'number' ? <T>{String(v)}</T> : v}</View>
    </Row>
  );
}

/** Empty state: the icon on soft concentric halos, a title, a hint and an optional action. */
export function Empty({ icon = 'sparkles-outline', title, body, action, onAction }: { icon?: IconName; title: string; body?: string; action?: string; onAction?: () => void }) {
  const reduced = useReducedMotion();
  const float = useLoop(2600, !reduced);
  const enter = useEntrance(420);
  return (
    <Animated.View style={{ alignItems: 'center', paddingVertical: 40, paddingHorizontal: 16, gap: 8, opacity: enter, transform: [{ scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }] }}>
      <Animated.View style={[s.emptyHalo2, { transform: [{ scale: float.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] }) }] }]}>
        <View style={s.emptyHalo1}>
          <Animated.View style={[s.emptyIcon, { transform: [{ translateY: float.interpolate({ inputRange: [0, 1], outputRange: [2, -3] }) }] }]}>
            <Icon name={icon} size={30} color={C.tealDeep} />
          </Animated.View>
        </View>
      </Animated.View>
      <T variant="h3" center style={{ marginTop: 6 }}>
        {title}
      </T>
      {!!body && (
        <T center color={C.mutedText} style={{ maxWidth: 320 }}>
          {body}
        </T>
      )}
      {!!action && <Button title={action} onPress={onAction} style={{ marginTop: 10, alignSelf: 'stretch' }} />}
    </Animated.View>
  );
}

/** Three softly pulsing dots: the app's loader (replaces the spinner). One native loop drives all three. */
export function PulseDots({ color = C.tealDeep, size = 9, style }: { color?: string; size?: number; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(Animated.timing(v, { toValue: 1, duration: 1200, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [v, reduced]);
  return (
    <View style={[{ flexDirection: 'row', gap: size * 0.9, alignItems: 'center', justifyContent: 'center', height: size * 2 }, style]} accessibilityRole="progressbar" accessibilityLabel="Loading">
      {[0, 1, 2].map((i) => {
        // Dot i peaks at 25 / 45 / 65 % of the cycle.
        const t = 0.25 + i * 0.2;
        const inputRange = [0, t - 0.2, t, t + 0.2, 1];
        const opacity = reduced ? 0.85 : v.interpolate({ inputRange, outputRange: [0.3, 0.3, 1, 0.3, 0.3] });
        const scale = reduced ? 1 : v.interpolate({ inputRange, outputRange: [0.8, 0.8, 1.2, 0.8, 0.8] });
        return <Animated.View key={i} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color, opacity, transform: [{ scale }] }} />;
      })}
    </View>
  );
}

/** Skeleton block (grey shape that gently breathes while content loads). Share one `pulse` across a group. */
export function Skeleton({ width, height = 12, radius = 6, style, pulse }: { width?: number | `${number}%`; height?: number; radius?: number; style?: StyleProp<ViewStyle>; pulse?: Animated.Value }) {
  const opacity = pulse ? pulse.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }) : 1;
  return <Animated.View style={[{ width: width ?? '100%', height, borderRadius: radius, backgroundColor: '#E3ECEE', opacity }, style]} />;
}

/** A card-shaped skeleton: avatar, title and two lines (lists of salons, entries, history). */
export function SkeletonCard({ pulse }: { pulse?: Animated.Value }) {
  return (
    <View style={[s.card, { flexDirection: 'row', gap: 12 }]}>
      <Skeleton width={56} height={56} radius={16} pulse={pulse} />
      <View style={{ flex: 1, gap: 9, paddingTop: 4 }}>
        <Skeleton width="62%" height={15} pulse={pulse} />
        <Skeleton width="40%" height={11} pulse={pulse} />
        <Skeleton width="78%" height={11} pulse={pulse} />
      </View>
    </View>
  );
}

/** Loading state. Default: a few skeleton cards (cheap: one native loop). `dots` for small inline areas. */
export function Loading({ variant = 'cards', count = 3 }: { variant?: 'cards' | 'dots'; count?: number } = {}) {
  const reduced = useReducedMotion();
  const pulse = useLoop(1400, !reduced && variant === 'cards');
  if (variant === 'dots')
    return (
      <View style={{ paddingVertical: 48, alignItems: 'center' }}>
        <PulseDots />
      </View>
    );
  return (
    <View accessibilityRole="progressbar" accessibilityLabel="Loading" style={{ paddingTop: 4 }}>
      {Array.from({ length: count }, (_, i) => (
        <SkeletonCard key={i} pulse={pulse} />
      ))}
    </View>
  );
}

export function ErrorView({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const errText = useErrorText();
  const { t } = useI18n();
  return <Empty icon="cloud-offline-outline" title={errText(error)} action={onRetry ? t('common.retry') : undefined} onAction={onRetry} />;
}

/** Bottom sheet (plain Modal: no extra native dependency, light on 2 GB phones). */
export function Sheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title?: string; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const [kb, setKb] = useState(0);
  useEffect(() => {
    if (!visible || Platform.OS !== 'android') return;
    const a = Keyboard.addListener('keyboardDidShow', (e) => setKb(e.endCoordinates.height));
    const b = Keyboard.addListener('keyboardDidHide', () => setKb(0));
    return () => {
      a.remove();
      b.remove();
    };
  }, [visible]);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(7,29,41,0.5)' }} onPress={onClose} accessibilityLabel={t('common.close')} />
        <View style={[s.sheet, { paddingBottom: 16 + insets.bottom + kb }]}>
          <View style={s.grab} />
          {!!title && (
            <Row style={{ marginBottom: 12 }}>
              <T variant="h3" style={{ flex: 1 }}>
                {title}
              </T>
              <Pressable onPress={onClose} hitSlop={8} style={s.sheetClose} accessibilityRole="button" accessibilityLabel={t('common.close')}>
                <Icon name="close" size={22} color={C.mutedText} />
              </Pressable>
            </Row>
          )}
          <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 560 }}>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  header: { backgroundColor: C.navy950, backgroundImage: GRADIENT.header, paddingHorizontal: S.lg, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: 'rgba(94,234,212,0.08)' },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  backBtn: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.09)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  card: { backgroundColor: C.white, borderRadius: R.card, padding: S.lg, marginBottom: S.md, borderWidth: 1, borderColor: '#E6EEF0', ...SHADOW.card },
  cardPressed: { backgroundColor: '#FAFDFD', transform: [{ scale: 0.99 }] },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: R.md, paddingHorizontal: 18, paddingVertical: 10, borderWidth: 1.5 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, minHeight: 38, borderRadius: R.pill, borderWidth: 1, borderColor: C.border, backgroundColor: C.white },
  chipOn: { backgroundColor: C.tealSoft, borderColor: C.teal, borderWidth: 1.5, paddingHorizontal: 13.5 },
  seg: { flexDirection: 'row', padding: 4, borderRadius: 15, gap: 4 },
  segLight: { backgroundColor: '#E6EEF0' },
  segDark: { backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)' },
  segItem: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 6 },
  segOnLight: { backgroundColor: C.white, ...SHADOW.soft },
  segOnDark: { backgroundColor: C.white },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 3, minHeight: 24, borderRadius: R.pill, borderWidth: 1, alignSelf: 'flex-start' },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: S.lg, paddingVertical: 11 },
  bannerAction: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: R.pill, backgroundColor: 'rgba(255,255,255,0.65)' },
  field: { flexDirection: 'row', alignItems: 'center', minHeight: 52, borderWidth: 1.5, borderColor: C.border, borderRadius: R.md, backgroundColor: C.white },
  fieldFocus: { borderColor: C.teal, boxShadow: '0px 0px 0px 4px rgba(20,184,166,0.16)' },
  fieldError: { borderColor: C.bad, boxShadow: '0px 0px 0px 4px rgba(220,38,38,0.10)' },
  input: { flex: 1, minHeight: 49, paddingHorizontal: 14, paddingVertical: 10, fontSize: 16, color: C.text },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, minHeight: 56 },
  check: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 10, minHeight: 48 },
  step: { width: 52, height: 52, borderRadius: 14, borderWidth: 1.5, borderColor: C.tealDeep, alignItems: 'center', justifyContent: 'center', backgroundColor: C.white },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 4, minHeight: 56, borderBottomWidth: 1, borderBottomColor: C.line },
  emptyHalo2: { width: 120, height: 120, borderRadius: 60, backgroundColor: 'rgba(20,184,166,0.06)', alignItems: 'center', justifyContent: 'center' },
  emptyHalo1: { width: 92, height: 92, borderRadius: 46, backgroundColor: 'rgba(20,184,166,0.10)', alignItems: 'center', justifyContent: 'center' },
  emptyIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center', ...SHADOW.card },
  sheet: { backgroundColor: C.white, borderTopLeftRadius: R.xl, borderTopRightRadius: R.xl, paddingHorizontal: S.lg, paddingTop: 8, ...SHADOW.raised },
  sheetClose: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg },
  grab: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: C.border, marginBottom: 12 },
});
