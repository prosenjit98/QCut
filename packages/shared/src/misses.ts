/**
 * Miss counting and optional auto-block (BR-19, ADM-05, L3). Finalisation itself happens in the
 * engine (MISS_RECORDED events → Miss rows); this module evaluates counts over Miss rows.
 */
import type { ConfigValues } from './config/catalogue';
import type { Millis } from './types';

const DAY = 86_400_000;

export interface MissRecord {
  at: Millis;
  voided: boolean;
}

/** Non-voided misses in the rolling window (default 30 days) before `now`. */
export function missCount(misses: readonly MissRecord[], now: Millis, cfg: Pick<ConfigValues, 'abuse.window_days'>): number {
  const from = now - cfg['abuse.window_days'] * DAY;
  return misses.filter((m) => !m.voided && m.at > from && m.at <= now).length;
}

/** The gentle warning at 2 (CUS-06). */
export function missWarning(count: number, cfg: Pick<ConfigValues, 'misses.warning_at'>): boolean {
  return count >= cfg['misses.warning_at'];
}

export interface AutoBlockDecision {
  block: boolean;
  /** Cool-off end (remote joins only; walk-ins still allowed). */
  until: Millis | null;
}

/**
 * After a miss is recorded: with `abuse.auto_block.enabled` (default OFF), `miss_limit` misses in
 * 30 days → a 7-day remote-join cool-off (JoinRestriction reason AUTO). An existing active
 * restriction is not extended.
 */
export function evaluateAutoBlock(
  count30d: number,
  now: Millis,
  activeRestrictionUntil: Millis | null,
  cfg: Pick<ConfigValues, 'abuse.auto_block.enabled' | 'abuse.miss_limit' | 'abuse.cooloff_days'>,
): AutoBlockDecision {
  if (!cfg['abuse.auto_block.enabled']) return { block: false, until: null };
  if (activeRestrictionUntil !== null && activeRestrictionUntil > now) return { block: false, until: null };
  if (count30d < cfg['abuse.miss_limit']) return { block: false, until: null };
  return { block: true, until: now + cfg['abuse.cooloff_days'] * DAY };
}

/** App missed rate over a window (ADM-01 tile, ADM-03, the §14.1 auto-block trigger). */
export function missedRate(appMissed: number, appEntries: number): number {
  return appEntries > 0 ? appMissed / appEntries : 0;
}
