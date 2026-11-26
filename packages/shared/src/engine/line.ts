/** Line ordering, callability and small snapshot helpers shared by the engine, ETA and views. */
import type { ConfigValues } from '../config/catalogue';
import type { EntryState, Millis } from '../types';
import type { Chair, QueueDaySnapshot, QueueEntry } from './types';

export const ACTIVE_STATES: readonly EntryState[] = ['WAITING', 'NEAR', 'SERVING', 'MISSED'];

/** Line order: sortKey, then tokenNo (fractional-rank ties). */
export function compareLine(a: Pick<QueueEntry, 'sortKey' | 'tokenNo'>, b: Pick<QueueEntry, 'sortKey' | 'tokenNo'>): number {
  return a.sortKey - b.sortKey || a.tokenNo - b.tokenNo;
}

export const isLineState = (st: EntryState) => st === 'WAITING' || st === 'NEAR';
/** Called (T4): NEAR with a running or paused call. A call never binds a chair (chairs are FREE / BUSY). */
export const isCalled = (e: QueueEntry) => e.state === 'NEAR' && e.calledAt !== null;

/** WAITING + NEAR entries in line order (BR-05). */
export function lineEntries(s: QueueDaySnapshot): QueueEntry[] {
  return s.entries.filter((e) => isLineState(e.state)).sort(compareLine);
}

/** Active per BR-11: WAITING, NEAR, SERVING, or MISSED before finalisation. */
export function isActiveEntry(e: QueueEntry): boolean {
  if (e.state === 'MISSED') return e.finalisedAt === null;
  return e.state === 'WAITING' || e.state === 'NEAR' || e.state === 'SERVING';
}

export function arrivalConfirmed(e: QueueEntry): boolean {
  return e.arrivalTrust === 'VERIFIED' || e.arrivalTrust === 'OWNER_CONFIRMED';
}

/**
 * Callable (BR-06): a walk-in; or arrival VERIFIED / OWNER_CONFIRMED; or (trust VERIFIED and
 * now ≥ earliestCallAt). APPROXIMATE entries need a confirmed arrival.
 */
export function isCallable(e: QueueEntry, now: Millis): boolean {
  if (e.source === 'WALK_IN') return true;
  if (arrivalConfirmed(e)) return true;
  return e.trust === 'VERIFIED' && now >= e.earliestCallAt;
}

export const isHeld = (e: QueueEntry, now: Millis) => e.holdUntil !== null && now < e.holdUntil;

/** The next entry fillChairs / Call next would call: lowest line position, uncalled, not held, callable. */
export function nextCallable(s: QueueDaySnapshot, now: Millis): QueueEntry | undefined {
  return lineEntries(s).find((e) => !isCalled(e) && !isHeld(e, now) && isCallable(e, now));
}

export const isOnBreak = (s: QueueDaySnapshot) => s.breakUntil !== null;
export const isFrozen = (s: QueueDaySnapshot) => s.frozenSince !== null;
/** Grace and calls are paused during Break or owner-offline freeze (BR-09, I4). */
export const isPaused = (s: QueueDaySnapshot) => isOnBreak(s) || isFrozen(s);

export function activeChairsList(s: QueueDaySnapshot): Chair[] {
  return s.chairs.filter((c) => c.active).sort((a, b) => a.number - b.number);
}

/** Active FREE chairs, lowest number first (Start takes the first one by default, BR-07). */
export function freeChairs(s: QueueDaySnapshot): Chair[] {
  return activeChairsList(s).filter((c) => c.state === 'FREE');
}

/** Outstanding calls (called entries), oldest call first; ties by line order. */
export function calledEntries(s: QueueDaySnapshot): QueueEntry[] {
  return s.entries.filter(isCalled).sort((a, b) => (a.calledAt ?? 0) - (b.calledAt ?? 0) || compareLine(a, b));
}

/** FREE active chairs not yet spoken for by an outstanding call (I3: never negative). */
export function openSlots(s: QueueDaySnapshot): number {
  return freeChairs(s).length - s.entries.filter(isCalled).length;
}

export function findEntry(s: QueueDaySnapshot, id: string): QueueEntry | undefined {
  return s.entries.find((e) => e.id === id);
}

export function chairOf(s: QueueDaySnapshot, no: number | null): Chair | undefined {
  return no === null ? undefined : s.chairs.find((c) => c.number === no);
}

/** Grace has run out (running deadline passed, or paused with nothing left). */
export function graceExpired(e: QueueEntry, now: Millis): boolean {
  if (!isCalled(e)) return false;
  if (e.graceDeadline !== null) return now >= e.graceDeadline;
  return (e.graceRemainingMs ?? 1) <= 0;
}

/** Owner considered present within `minutes`. */
export function ownerPresentWithin(s: QueueDaySnapshot, now: Millis, minutes: number): boolean {
  return now - s.ownerLastPresenceAt <= minutes * 60_000;
}

/** Owner silent long enough that remote joins are blocked ("Salon not responding", BR-16). */
export function ownerNotResponding(s: QueueDaySnapshot, now: Millis, cfg: Pick<ConfigValues, 'presence.join_block_after_min'>): boolean {
  return now - s.ownerLastPresenceAt > cfg['presence.join_block_after_min'] * 60_000;
}

/** Stale queue (BR-16): OPEN, non-empty line, no owner action for 25 min. */
export function isStale(s: QueueDaySnapshot, now: Millis, cfg: Pick<ConfigValues, 'queue.stale_after_min'>): boolean {
  return s.status === 'OPEN' && lineEntries(s).length > 0 && now - s.lastOwnerActionAt >= cfg['queue.stale_after_min'] * 60_000;
}

/** Sort key at the head of the line. */
export function headSortKey(s: QueueDaySnapshot, excludeId?: string): number {
  const line = lineEntries(s).filter((e) => e.id !== excludeId);
  return line.length ? line[0].sortKey - 1 : backSortKey(s);
}

/** Sort key at the back of the line (after every entry that ever had a key). */
export function backSortKey(s: QueueDaySnapshot): number {
  let max = 0;
  for (const e of s.entries) if (e.sortKey > max) max = e.sortKey;
  return Math.floor(max) + 1;
}

/** Midpoint rank between two keys (fractional ranks, BR-05). */
export function between(a: number, b: number): number {
  return a + (b - a) / 2;
}
