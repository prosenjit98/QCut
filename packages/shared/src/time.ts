/**
 * Business day and opening hours (BR-01, SAL-02, DSC-01).
 *
 * IST (Asia/Kolkata) is UTC+05:30 with no daylight saving (none since 1945), so a fixed offset is
 * exact. Server IST time is authoritative (NFR-11).
 *
 * Business day D runs from D at the cutover (02:00–05:00 IST, default 04:00) to D+1 at the cutover
 * in force for day D. A cutover change takes effect from the NEXT business day: write the new value
 * with `effectiveFrom = nextBusinessDayStart(now, currentCutover)` (see config/resolve.ts). The
 * QueueDay stores its own `cutoverAt`, so a change never shortens a running day (A26).
 *
 * Opening hours are per weekday (the weekday of the business date), at most 2 ranges per day.
 * A range opens at or after the cutover and may cross midnight ("close" < "open" = next calendar
 * day) but must end by the cutover. "24:00" means midnight.
 */
import type { Millis, Weekday } from './types';

export const IST_TIME_ZONE = 'Asia/Kolkata';
export const IST_OFFSET_MINUTES = 330;
const MIN = 60_000;
const DAY_MIN = 1440;

export const MAX_RANGES_PER_DAY = 2;

/** "HH:mm" → minutes after midnight. "24:00" → 1440. NaN when malformed. */
export function hmToMinutes(hm: string): number {
  const m = /^(\d{2}):(\d{2})$/.exec(hm);
  if (!m) return NaN;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (mi > 59 || h > 24 || (h === 24 && mi !== 0)) return NaN;
  return h * 60 + mi;
}

export function minutesToHm(mins: number): string {
  const m = ((Math.round(mins) % DAY_MIN) + DAY_MIN) % DAY_MIN;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** IST calendar parts of an instant. */
export function istParts(instant: Millis): { date: string; minutes: number; weekday: Weekday } {
  const t = new Date(instant + IST_OFFSET_MINUTES * MIN);
  const date = t.toISOString().slice(0, 10);
  return { date, minutes: t.getUTCHours() * 60 + t.getUTCMinutes(), weekday: t.getUTCDay() as Weekday };
}

/** IST calendar date (YYYY-MM-DD) of an instant. */
export function istDate(instant: Millis): string {
  return istParts(instant).date;
}

/** Instant for an IST calendar date plus minutes (minutes may exceed 1440 to roll into later days). */
export function istInstant(date: string, minutesOrHm: number | string): Millis {
  const mins = typeof minutesOrHm === 'string' ? hmToMinutes(minutesOrHm) : minutesOrHm;
  const [y, mo, d] = date.split('-').map(Number);
  return Date.UTC(y, mo - 1, d, 0, 0) + (mins - IST_OFFSET_MINUTES) * MIN;
}

export function addDays(date: string, n: number): string {
  const [y, mo, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, d + n)).toISOString().slice(0, 10);
}

/** Weekday (0 = Sunday) of a calendar date. */
export function weekdayOf(date: string): Weekday {
  const [y, mo, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, d)).getUTCDay() as Weekday;
}

/** The business date an instant belongs to (BR-01). Before the cutover it is still "yesterday". */
export function businessDateFor(instant: Millis, cutover = '04:00'): string {
  const p = istParts(instant);
  return p.minutes < hmToMinutes(cutover) ? addDays(p.date, -1) : p.date;
}

/** Start of business day `date` (its date at `cutoverAtStart`, the cutover that ended the previous day). */
export function businessDayStart(date: string, cutoverAtStart = '04:00'): Millis {
  return istInstant(date, cutoverAtStart);
}

/** End of business day `date` = next date at the cutover in force for this day. */
export function businessDayEnd(date: string, cutoverForThisDay = '04:00'): Millis {
  return istInstant(addDays(date, 1), cutoverForThisDay);
}

/** When the current business day ends = when a next-day config change takes effect. */
export function nextBusinessDayStart(now: Millis, currentCutover = '04:00'): Millis {
  return businessDayEnd(businessDateFor(now, currentCutover), currentCutover);
}

// ---------------------------------------------------------------------------
// Opening hours (SAL-02)
// ---------------------------------------------------------------------------

export interface HoursRange {
  /** Weekday of the business date: 0 = Sunday … 6 = Saturday. */
  day: Weekday;
  /** "HH:mm", at or after the cutover. */
  open: string;
  /** "HH:mm". Earlier than `open` (or "24:00") = past midnight; must end by the cutover. */
  close: string;
}

export const WEEK_ORDER: readonly Weekday[] = [1, 2, 3, 4, 5, 6, 0];
export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/** Minutes of a range relative to the start of its calendar date: [open, close) with close possibly > 1440. */
export function rangeMinutes(r: Pick<HoursRange, 'open' | 'close'>): { open: number; close: number } {
  const open = hmToMinutes(r.open);
  let close = hmToMinutes(r.close);
  if (close <= open) close += DAY_MIN;
  return { open, close };
}

export type HoursProblem =
  | { code: 'BAD_TIME'; day: Weekday }
  | { code: 'TOO_MANY_RANGES'; day: Weekday }
  | { code: 'OPENS_BEFORE_CUTOVER'; day: Weekday }
  | { code: 'ENDS_AFTER_CUTOVER'; day: Weekday }
  | { code: 'EMPTY_RANGE'; day: Weekday }
  | { code: 'OVERLAP'; day: Weekday };

/** Validate weekly hours against the cutover (SAL-02). Empty array = valid. */
export function validateHours(hours: readonly HoursRange[], cutover = '04:00'): HoursProblem[] {
  const out: HoursProblem[] = [];
  const cut = hmToMinutes(cutover);
  for (const day of WEEK_ORDER) {
    const rs = hours.filter((r) => r.day === day);
    if (rs.length > MAX_RANGES_PER_DAY) out.push({ code: 'TOO_MANY_RANGES', day });
    const spans: { open: number; close: number }[] = [];
    for (const r of rs) {
      if (!Number.isFinite(hmToMinutes(r.open)) || !Number.isFinite(hmToMinutes(r.close)) || r.open === '24:00') {
        out.push({ code: 'BAD_TIME', day });
        continue;
      }
      if (r.open === r.close) {
        out.push({ code: 'EMPTY_RANGE', day });
        continue;
      }
      const m = rangeMinutes(r);
      if (m.open < cut) out.push({ code: 'OPENS_BEFORE_CUTOVER', day });
      else if (m.close > DAY_MIN + cut) out.push({ code: 'ENDS_AFTER_CUTOVER', day });
      spans.push(m);
    }
    spans.sort((a, b) => a.open - b.open);
    for (let i = 1; i < spans.length; i++) if (spans[i].open < spans[i - 1].close) out.push({ code: 'OVERLAP', day });
  }
  return out;
}

export interface Interval {
  start: Millis;
  end: Millis;
}

export interface DayOverride {
  /** Business date the salon marked "Closed today" (SAL-02), if any. */
  closedTodayDate?: string | null;
}

/** Scheduled opening intervals of one business date (empty = closed / weekly off / Closed today). */
export function hoursForBusinessDate(hours: readonly HoursRange[], businessDate: string, override: DayOverride = {}): Interval[] {
  if (override.closedTodayDate === businessDate) return [];
  const wd = weekdayOf(businessDate);
  return hours
    .filter((r) => r.day === wd)
    .map((r) => {
      const m = rangeMinutes(r);
      return { start: istInstant(businessDate, m.open), end: istInstant(businessDate, m.close) };
    })
    .sort((a, b) => a.start - b.start);
}

/** Scheduled closing instant of a business date (end of its last range), or null when closed. */
export function scheduledCloseAt(hours: readonly HoursRange[], businessDate: string, override: DayOverride = {}): Millis | null {
  const iv = hoursForBusinessDate(hours, businessDate, override);
  return iv.length ? iv[iv.length - 1].end : null;
}

export interface OpenNow {
  /** Inside a scheduled range right now (hours only; the QUEUE is opened only by the owner, BR-01). */
  open: boolean;
  /** End of the current range when open. */
  closesAt: Millis | null;
  /** Next range start (searching up to 7 days ahead) when closed. */
  opensAt: Millis | null;
  businessDate: string;
}

/** "Open now" per the salon's hours (DSC-01 filter, "Open till 1 AM"). */
export function isOpenNow(hours: readonly HoursRange[], now: Millis, cutover = '04:00', override: DayOverride = {}): OpenNow {
  const bd = businessDateFor(now, cutover);
  const today = hoursForBusinessDate(hours, bd, override);
  const cur = today.find((iv) => now >= iv.start && now < iv.end);
  if (cur) return { open: true, closesAt: cur.end, opensAt: null, businessDate: bd };
  for (let i = 0; i < 8; i++) {
    const d = addDays(bd, i);
    const next = hoursForBusinessDate(hours, d, override).find((iv) => iv.start > now);
    if (next) return { open: false, closesAt: null, opensAt: next.start, businessDate: bd };
  }
  return { open: false, closesAt: null, opensAt: null, businessDate: bd };
}

/** "01:00" → "1 AM", "13:30" → "1:30 PM", "24:00"/"00:00" → "12 AM" (UI adds the words, e.g. "Open till {time}"). */
export function formatHm12(hm: string): string {
  const mins = hmToMinutes(hm) % DAY_MIN;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h >= 12 ? 'PM' : 'AM'}`;
}

/** IST "HH:mm" of an instant (for "Arrive by HH:MM", "Break till 2:30"). */
export function istHm(instant: Millis): string {
  return minutesToHm(istParts(instant).minutes);
}
