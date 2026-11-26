/**
 * Wait estimate (BR-15) and service durations.
 *
 * work = Σ line entries ahead (partySize × d)                       [called entries ahead included once]
 *      + Σ serving entries max(1, partySize × d − elapsed)
 * Unconfirmed APPROXIMATE entries ahead are left out of `work` but each adds its service to the
 * upper bound.
 * eta   = work ÷ activeChairs + remaining break
 * range = [0.8 eta, 1.3 eta + 3], rounded to 5; widened 50% while the owner is offline.
 * My queue shows the LATER of this range and Arrive-by.
 */
import type { ConfigValues } from './config/catalogue';
import { arrivalConfirmed, compareLine, isCalled, isFrozen, lineEntries } from './engine/line';
import type { QueueDaySnapshot, QueueEntry } from './engine/types';
import type { Millis, SalonType } from './types';

const MIN = 60_000;

/** Type defaults (minutes) to validate in the pilot [S5–S7]. Keys are service-template codes. */
export const DEFAULT_SERVICE_MINUTES: Record<SalonType, Record<string, number>> = {
  MALE: { haircut: 20, shave: 15, haircut_shave: 35, kids_haircut: 15, default: 20 },
  FEMALE: { threading: 10, haircut: 35, waxing: 25, cleanup: 30, facial: 50, mehendi: 30, default: 25 },
  UNISEX: { default: 25 },
};

export function typeDefaultMinutes(type: SalonType): number {
  return DEFAULT_SERVICE_MINUTES[type].default;
}

/**
 * Learned per-person minutes from the last N completions (BR-15): samples outside 3–120 min are
 * ignored; active once there are ≥ 8. Median (robust to a forgotten Done). Returns null if inactive.
 * Callers pass only eligible samples (not auto-completed, undone, returned, walked-out or offline-spanning).
 */
export function learnedMinutes(
  samplesOldestFirst: readonly number[],
  cfg: Pick<ConfigValues, 'eta.learn_samples' | 'eta.learn_min_service_min' | 'eta.learn_max_service_min' | 'eta.learn_active_after'>,
): number | null {
  const valid = samplesOldestFirst
    .filter((m) => m >= cfg['eta.learn_min_service_min'] && m <= cfg['eta.learn_max_service_min'])
    .slice(-cfg['eta.learn_samples']);
  if (valid.length < cfg['eta.learn_active_after']) return null;
  const s = [...valid].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return Math.round(s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2);
}

/** d for one person: chosen services' total, else learned, else type default (BR-15). */
export function resolveDurationMin(input: { chosenServiceMinutes?: readonly number[]; learnedMin?: number | null; salonType: SalonType }): number {
  const chosen = (input.chosenServiceMinutes ?? []).filter((m) => m > 0);
  if (chosen.length) return chosen.reduce((a, b) => a + b, 0);
  if (input.learnedMin && input.learnedMin > 0) return input.learnedMin;
  return typeDefaultMinutes(input.salonType);
}

export interface EtaRange {
  /** Point estimate, minutes from now. */
  etaMin: number;
  lowMin: number;
  highMin: number;
  /** Line entries ahead (position = ahead + 1). */
  aheadEntries: number;
  aheadPeople: number;
  ownerOffline: boolean;
}

const round5 = (x: number) => Math.max(0, Math.round(x / 5) * 5);

function unconfirmedApprox(e: QueueEntry): boolean {
  return e.source === 'APP' && e.trust === 'APPROXIMATE' && !arrivalConfirmed(e) && !isCalled(e);
}

/** Core: ETA for a position defined by the set of line entries ahead of it. */
export function etaFromAhead(
  s: QueueDaySnapshot,
  ahead: readonly QueueEntry[],
  now: Millis,
  cfg: Pick<ConfigValues, 'eta.offline_widen_pct'>,
): EtaRange {
  const chairs = Math.max(1, s.activeChairs);
  let work = 0;
  let extra = 0;
  let people = 0;
  for (const e of ahead) {
    people += e.partySize;
    const w = e.partySize * e.durationMin;
    if (unconfirmedApprox(e)) extra += w;
    else work += w;
  }
  for (const e of s.entries) {
    if (e.state !== 'SERVING') continue;
    const elapsed = e.servingStartedAt !== null ? (now - e.servingStartedAt) / MIN : 0;
    work += Math.max(1, e.partySize * e.durationMin - elapsed);
  }
  const breakMin = s.breakUntil !== null ? Math.max(0, (s.breakUntil - now) / MIN) : 0;
  const eta = work / chairs + breakMin;
  const lowRaw = 0.8 * eta;
  let highRaw = 1.3 * eta + 3 + extra / chairs;
  const offline = isFrozen(s);
  if (offline) highRaw = lowRaw + (highRaw - lowRaw) * (1 + cfg['eta.offline_widen_pct'] / 100);
  const lowMin = round5(lowRaw);
  const highMin = Math.max(lowMin, round5(highRaw));
  return { etaMin: Math.round(eta), lowMin, highMin, aheadEntries: ahead.length, aheadPeople: people, ownerOffline: offline };
}

/** ETA for an entry in the line. Called / serving entries get zeros. */
export function etaForEntry(s: QueueDaySnapshot, entry: QueueEntry, now: Millis, cfg: Pick<ConfigValues, 'eta.offline_widen_pct'>): EtaRange {
  const line = lineEntries(s);
  if (isCalled(entry) || entry.state === 'SERVING') {
    const idx = line.findIndex((e) => e.id === entry.id);
    return { etaMin: 0, lowMin: 0, highMin: 0, aheadEntries: Math.max(0, idx), aheadPeople: 0, ownerOffline: isFrozen(s) };
  }
  const ahead = line.filter((e) => compareLine(e, entry) < 0);
  return etaFromAhead(s, ahead, now, cfg);
}

/** ETA for someone joining now at the back (join sheet, public card "wait range"). */
export function etaForNewJoin(s: QueueDaySnapshot, now: Millis, cfg: Pick<ConfigValues, 'eta.offline_widen_pct'>): EtaRange {
  return etaFromAhead(s, lineEntries(s), now, cfg);
}

/**
 * What My queue shows (CUS-02): the later of the ETA range and Arrive-by.
 * Arrive-by applies to APP entries that are not yet callable by arrival (earliestCallAt in the future).
 */
export function customerWaitWindow(
  s: QueueDaySnapshot,
  entry: QueueEntry,
  now: Millis,
  cfg: Pick<ConfigValues, 'eta.offline_widen_pct'>,
): { from: Millis; to: Millis; arriveBy: Millis | null; eta: EtaRange } {
  const eta = etaForEntry(s, entry, now, cfg);
  const arriveBy = entry.source === 'APP' && !arrivalConfirmed(entry) && entry.earliestCallAt > entry.joinedAt ? entry.earliestCallAt : null;
  const from = Math.max(now + eta.lowMin * MIN, arriveBy ?? 0);
  const to = Math.max(now + eta.highMin * MIN, arriveBy ?? 0);
  return { from, to, arriveBy, eta };
}
