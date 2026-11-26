import { Platform, type TextStyle, type ViewStyle } from 'react-native';
import type { EntryState, Language } from '@qcut/shared';

/**
 * QCut design tokens (PRD §12): the reference app's navy / teal palette, unchanged.
 * Purple and pink appear only in the logo artwork, never in the UI.
 */
export const C = {
  navy950: '#071D29',
  navy900: '#0B2A3A',
  navy800: '#0E3B4A',
  navy700: '#134B5C',
  teal: '#14B8A6',
  tealDark: '#0D9488',
  /** Primary CTA background with white text (5.5:1). */
  tealDeep: '#0A766C',
  tealSoft: '#E6F7F4',
  tealGlow: '#5EEAD4',
  emerald: '#10B981',
  mint: '#F3FAF9',
  bg: '#F2F7F7',
  white: '#FFFFFF',
  text: '#0F172A',
  /** Large text / icons only. Small text uses `mutedText` (PRD §12: #64748B isn't used for small text). */
  muted: '#64748B',
  mutedText: '#475569',
  faint: '#94A3B8',
  border: '#E2E8F0',
  line: '#E8EFF1',
  ok: '#16A34A',
  okSoft: '#DCFCE7',
  okText: '#166534',
  warn: '#D97706',
  warnSoft: '#FEF3C7',
  warnText: '#92400E',
  bad: '#DC2626',
  badSoft: '#FEE2E2',
  badText: '#991B1B',
  info: '#0284C7',
  infoSoft: '#E0F2FE',
  infoText: '#075985',
  /** Text on dark (navy) surfaces */
  onDark: '#FFFFFF',
  onDarkMuted: '#A7C4CC',
};

export const R = { card: 18, lg: 22, pill: 999, sm: 12, md: 14, xl: 28 };
export const TAB_BAR_SPACE = 96;
/** Minimum touch target for the queue console (QUE: ≥ 56 dp). */
export const BIG_TARGET = 56;
/** Minimum touch target everywhere else (WCAG / Android 48 dp guidance; never below 44). */
export const MIN_TARGET = 44;

/** Spacing scale (4 dp grid). Screens use these instead of one-off numbers. */
export const S = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32, huge: 48 } as const;

/**
 * Type scale (dp). `display` is for hero headlines and token figures, h1–h3 for titles, body 15, small 13, label 12.
 * Line height comes from LINE_HEIGHT per script, so Bengali conjuncts never clip.
 */
export const TYPE = { display: 30, h1: 26, h2: 20, h3: 17, body: 15, small: 13, label: 12 } as const;

/**
 * Layered shadows. CSS `boxShadow` (Fabric) gives a soft two-layer shadow; it needs Android 9+ (API 28), so older
 * phones fall back to a plain elevation. Never combine the two (double shadow).
 */
const BOX_SHADOW_OK = Platform.OS !== 'android' || (typeof Platform.Version === 'number' && Platform.Version >= 28);
const shadow = (box: string, elevation: number): ViewStyle => (BOX_SHADOW_OK ? { boxShadow: box } : { elevation });
export const SHADOW: Record<'card' | 'raised' | 'soft' | 'float' | 'glow', ViewStyle> = {
  /** Resting cards: a hairline contact shadow plus a wide, faint ambient one. */
  card: shadow('0px 1px 2px rgba(11,42,58,0.06), 0px 6px 16px -4px rgba(11,42,58,0.10)', 2),
  /** Sheets, menus, floating bars. */
  raised: shadow('0px 2px 6px rgba(11,42,58,0.08), 0px 18px 36px -10px rgba(11,42,58,0.24)', 8),
  /** Inputs and small controls. */
  soft: shadow('0px 1px 2px rgba(11,42,58,0.05)', 1),
  /** Hero objects on navy (welcome ticket). */
  float: shadow('0px 24px 48px -12px rgba(0,0,0,0.55), 0px 0px 40px rgba(20,184,166,0.22)', 12),
  /** Primary CTA glow on navy. */
  glow: shadow('0px 10px 28px -6px rgba(20,184,166,0.55)', 6),
};

/**
 * Gradients (CSS strings for `backgroundImage`, Fabric). White text only ever sits on the deep-teal end, so the
 * primary gradient stays between tealDeep and a slightly lighter deep teal (white text ≥ 4.7:1 everywhere).
 */
export const GRADIENT = {
  header: 'linear-gradient(180deg, #071D29 0%, #0B2A3A 100%)',
  primary: 'linear-gradient(180deg, #0C8276 0%, #0A766C 55%, #096A61 100%)',
  primaryPressed: 'linear-gradient(180deg, #096A61 0%, #085E56 100%)',
  progress: 'linear-gradient(90deg, #14B8A6 0%, #10B981 100%)',
  /** Navy launch / welcome surface: deep base, a teal glow up top and a faint second glow low on the left. */
  navyStage:
    'radial-gradient(circle 420px at 50% 30%, rgba(20,184,166,0.20) 0%, rgba(20,184,166,0.06) 45%, rgba(20,184,166,0) 100%), radial-gradient(circle 300px at 0% 100%, rgba(14,59,74,0.9) 0%, rgba(14,59,74,0) 100%), linear-gradient(180deg, #071D29 0%, #08212F 60%, #0B2A3A 100%)',
};

/** Deterministic avatar shades for salons without a photo: navy / teal family only (no gender coding). */
export const AVATAR_SHADES: ReadonlyArray<{ bg: string; fg: string }> = [
  { bg: '#0A766C', fg: '#FFFFFF' },
  { bg: '#0E3B4A', fg: '#FFFFFF' },
  { bg: '#134B5C', fg: '#FFFFFF' },
  { bg: '#115E59', fg: '#FFFFFF' },
  { bg: '#CCF0EA', fg: '#0B4F49' },
  { bg: '#DCEBEF', fg: '#0E3B4A' },
];
export function avatarShade(seed: string): { bg: string; fg: string } {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return AVATAR_SHADES[Math.abs(h) % AVATAR_SHADES.length];
}
/** Initials for an avatar, any script: first letters of the first two words (one letter for a single word). */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = (w: string) => Array.from(w)[0] ?? '';
  return (words.length > 1 ? first(words[0]) + first(words[1]) : first(words[0] ?? '?')).toUpperCase();
}

export type Tone = 'info' | 'warn' | 'bad' | 'ok' | 'muted' | 'turn' | 'serving';

/** Chip colours (all AA pairs from PRD §12). */
export const TONE: Record<Tone, { bg: string; fg: string; border?: string }> = {
  info: { bg: C.infoSoft, fg: C.infoText },
  warn: { bg: C.warnSoft, fg: C.warnText },
  bad: { bg: C.badSoft, fg: C.badText },
  ok: { bg: C.okSoft, fg: C.okText },
  muted: { bg: C.white, fg: C.mutedText, border: C.border },
  turn: { bg: C.tealDeep, fg: C.white },
  serving: { bg: C.white, fg: C.tealDeep, border: C.tealDeep },
};

/** Entry state → chip tone + Ionicons name (PRD §12 state table). Status is always icon + text + colour (NFR-07). */
export function stateLook(state: EntryState, called = false): { tone: Tone; icon: string } {
  if (called) return { tone: 'turn', icon: 'notifications' };
  switch (state) {
    case 'WAITING':
      return { tone: 'info', icon: 'hourglass-outline' };
    case 'NEAR':
      return { tone: 'warn', icon: 'walk-outline' };
    case 'SERVING':
      return { tone: 'serving', icon: 'cut-outline' };
    case 'COMPLETED':
      return { tone: 'ok', icon: 'checkmark-circle-outline' };
    case 'MISSED':
      return { tone: 'bad', icon: 'time-outline' };
    default:
      return { tone: 'muted', icon: 'remove-circle-outline' };
  }
}

/**
 * Script fonts (§1.6): Noto Sans Bengali / Devanagari subsets bundled in assets/fonts (OFL). Bengali gets a line
 * height of at least 1.4 for conjuncts. English uses the system font (lighter on 2 GB phones).
 */
export function fontFor(lang: Language, bold: boolean): TextStyle {
  if (lang === 'bn') return { fontFamily: bold ? 'NotoSansBengali-Bold' : 'NotoSansBengali-Regular' };
  if (lang === 'hi') return { fontFamily: bold ? 'NotoSansDevanagari-Bold' : 'NotoSansDevanagari-Regular' };
  return bold ? { fontWeight: '700' } : {};
}

export const LINE_HEIGHT: Record<Language, number> = { bn: 1.45, hi: 1.4, en: 1.3 };
