import { formatDateShortLocal, formatTimeLocal, inLineText, istHm, localDigits, weekdayShortLocal, type HoursRange, type Millis } from '@qcut/shared';
import { getLang, type TKey, type Vars } from './i18n';

type T = (k: TKey, v?: Vars) => string;

/*
 * Times and dates follow the app language (QA bug g). Hermes' Intl depends on the device ICU data and is not
 * reliable for bn-IN / hi-IN on older Android phones, so the shared formatter is hand-written and deterministic:
 * en "1:30 PM", bn "দুপুর ১:৩০" (Bengali digits), hi "दोपहर 1:30 बजे" (Latin digits, as in Indian official use and
 * Hindi apps). Components re-render on a language change because they also read `t` from useI18n().
 */

/** IST wall time of an instant in the app language (server IST time is authoritative, NFR-11). */
export const clock = (ms: Millis | null | undefined) => (ms ? formatTimeLocal(getLang(), istHm(ms)) : '');

/** "HH:mm" wall time → "1 AM" / "রাত ১টা" / "रात 1 बजे". */
export const hm12 = (hm: string | null | undefined) => (hm ? formatTimeLocal(getLang(), hm) : '');

/** "N in line (M people)" with singular / plural forms; "No one in line" when empty (QA bug f). */
export const inLine = (count: number, people: number) => inLineText(getLang(), count, people);

/** "1 person ahead of you" / "3 people ahead of you" / "2 ahead of you (3 people)" (QA bug f). */
export function aheadText(entries: number, people: number, t: T): string {
  if (entries <= 0) return t('queue.aheadNone');
  if (people === entries) return entries === 1 ? t('queue.ahead.one') : t('queue.ahead.same', { entries });
  return t('queue.ahead', { entries, people });
}

/** Straight-line distance (MAP-01): "850 m", "3.2 km". */
export function distance(m: number | null | undefined, t: T): string {
  if (m == null) return '';
  if (m < 1000) return t('common.m', { n: Math.max(10, Math.round(m / 10) * 10) });
  return t('common.km', { n: m < 10_000 ? (m / 1000).toFixed(1) : Math.round(m / 1000) });
}

/** Wait range "10–20 min", or "No wait". */
export function waitRange(low: number | null | undefined, high: number | null | undefined, t: T): string | null {
  if (low == null || high == null) return null;
  if (high <= 0) return t('explore.noWait');
  return t('queue.waitRange', { low, high });
}

/** Countdown "4:05" (m:ss); Bengali digits in Bengali. */
export function mmss(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return localDigits(getLang(), `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
}

/** "Updated 20 s ago" from a timestamp (NFR-05: caches show their age). */
export function updatedAgo(at: number, now: number, t: T): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  return s < 120 ? t('common.updatedAgo', { s }) : t('common.updatedMinAgo', { m: Math.round(s / 60) });
}

/** Hours of one weekday as "10 AM–2 PM, 6 PM–1 AM" (ranges may cross midnight, SAL-02). */
export function dayHours(hours: readonly HoursRange[], day: number): string | null {
  const ranges = hours.filter((h) => h.day === day);
  if (!ranges.length) return null;
  return ranges.map((r) => `${hm12(r.open)}–${hm12(r.close)}`).join(', ');
}

export const weekdayShort = (d: number) => weekdayShortLocal(getLang(), d);

/** "Wed, 25 Nov" / "বুধ, ২৫ নভে" / "बुध, 25 नव॰" for an IST business date "YYYY-MM-DD" (no Intl needed). */
export function dateShort(date: string): string {
  return formatDateShortLocal(getLang(), date);
}
