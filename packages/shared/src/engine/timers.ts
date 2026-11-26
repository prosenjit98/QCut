/**
 * Pending deadlines (BR-03 "every deadline is a DB column"). The sweeper fires due timers as
 * idempotent `{ type: 'TIMER', timer, entryId? }` commands; a timer that is not due is a no-op.
 */
import type { ConfigValues } from '../config/catalogue';
import { arrivalConfirmed, isCalled, isFrozen, isLineState, lineEntries } from './line';
import type { QueueDaySnapshot, TimerSpec } from './types';

const MIN = 60_000;

export function computeTimers(s: QueueDaySnapshot, cfg: ConfigValues): TimerSpec[] {
  const out: TimerSpec[] = [];
  if (s.status === 'CLOSED') return out;
  const now = s.updatedAt;
  for (const e of s.entries) {
    if (isLineState(e.state) && !isCalled(e)) {
      if (e.source === 'APP' && e.trust === 'VERIFIED' && !arrivalConfirmed(e) && e.earliestCallAt > now) {
        out.push({ kind: 'EARLIEST_CALL', dueAt: e.earliestCallAt, entryId: e.id });
      }
      if (e.holdUntil !== null && e.holdUntil > now) out.push({ kind: 'HOLD_END', dueAt: e.holdUntil, entryId: e.id });
    }
    if (isCalled(e) && e.graceDeadline !== null && e.graceExpiredAt === null) out.push({ kind: 'GRACE_EXPIRY', dueAt: e.graceDeadline, entryId: e.id });
    if (e.state === 'MISSED' && e.finalisedAt === null && e.rejoinUntil !== null) out.push({ kind: 'REJOIN_WINDOW_END', dueAt: e.rejoinUntil, entryId: e.id });
  }
  if (s.breakUntil !== null) out.push({ kind: 'BREAK_END', dueAt: s.breakUntil });
  if (!isFrozen(s)) {
    if (s.presencePingSentAt === null) out.push({ kind: 'PRESENCE_CHECK', dueAt: s.ownerLastPresenceAt + cfg['presence.ping_after_min'] * MIN });
    out.push({ kind: 'PRESENCE_CHECK', dueAt: s.ownerLastPresenceAt + cfg['presence.freeze_after_min'] * MIN });
  }
  if (s.status === 'OPEN' && s.staleNotifiedAt === null && lineEntries(s).length > 0) {
    out.push({ kind: 'STALE_CHECK', dueAt: s.lastOwnerActionAt + cfg['queue.stale_after_min'] * MIN });
  }
  if (s.status === 'CLOSING' && s.closingDeadline !== null) out.push({ kind: 'CLOSING_DEADLINE', dueAt: s.closingDeadline });
  if (s.closesAt !== null) {
    if (s.status === 'OPEN' && s.afterHoursNotifiedAt === null) out.push({ kind: 'AFTER_HOURS', dueAt: s.closesAt });
    out.push({ kind: 'AUTO_CLOSE', dueAt: Math.max(s.closesAt, s.lastOwnerActionAt + cfg['queue.auto_close_idle_min'] * MIN) });
  }
  out.push({ kind: 'CUTOVER', dueAt: s.cutoverAt });
  return out.sort((a, b) => a.dueAt - b.dueAt);
}

/** Earliest pending deadline (store as QueueDay.nextTimerAt; the sweeper polls `nextTimerAt <= now`). */
export function nextTimerAt(timers: readonly TimerSpec[]): number | null {
  return timers.length ? Math.min(...timers.map((t) => t.dueAt)) : null;
}

/** Timers due at `now`, as TIMER commands to apply in order. */
export function dueTimers(timers: readonly TimerSpec[], now: number): TimerSpec[] {
  return timers.filter((t) => t.dueAt <= now);
}
