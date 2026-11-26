/**
 * Engine invariants (BR-03 I1–I8, PRD v0.5: chairs are FREE / BUSY only) plus structural checks. `checkInvariants` runs after every
 * command inside applyCommand (a violation aborts the command) and in the property tests.
 */
import type { EntryState } from '../types';
import { activeChairsList, compareLine, findEntry, isActiveEntry, isCalled, isCallable, isHeld, isLineState, isPaused, lineEntries, nextCallable } from './line';
import type { QueueDaySnapshot } from './types';

export type InvariantCode = 'I1' | 'I2' | 'I3' | 'I4' | 'I5' | 'I6' | 'I7' | 'I8' | 'S1' | 'S2' | 'S3' | 'S4' | 'S5' | 'T1' | 'T2' | 'T3' | 'T4';

export interface InvariantViolation {
  code: InvariantCode;
  message: string;
}

export function checkInvariants(s: QueueDaySnapshot): InvariantViolation[] {
  const out: InvariantViolation[] = [];
  const v = (code: InvariantCode, message: string) => out.push({ code, message });
  const now = s.updatedAt;

  // S1 chairs: stable numbers 1..chairsTotal, activeChairs matches, ≥ 1 while OPEN/CLOSING (BR-04).
  const nums = s.chairs.map((c) => c.number).sort((a, b) => a - b);
  if (nums.length !== s.chairsTotal || nums.some((n, i) => n !== i + 1)) v('S1', 'chairs must be numbered 1..chairsTotal');
  const active = activeChairsList(s);
  if (active.length !== s.activeChairs) v('S1', `activeChairs ${s.activeChairs} ≠ active chairs ${active.length}`);
  if (s.status !== 'CLOSED' && (s.activeChairs < 1 || s.activeChairs > s.chairsTotal)) v('S1', 'activeChairs out of range while open');
  for (const c of s.chairs) {
    if (c.state === 'FREE' && c.entryId !== null) v('S1', `free chair ${c.number} has an entry`);
    if (c.state === 'BUSY' && c.entryId === null) v('S1', `chair ${c.number} is BUSY without an entry`);
    if (c.state !== 'FREE' && c.state !== 'BUSY') v('S1', `chair ${c.number} has unknown state ${String(c.state)}`);
  }

  // I1 SERVING ⇔ exactly one BUSY chair.
  for (const e of s.entries.filter((x) => x.state === 'SERVING')) {
    const busy = s.chairs.filter((c) => c.entryId === e.id);
    if (busy.length !== 1 || busy[0].state !== 'BUSY' || e.chairNo !== busy[0].number) v('I1', `serving #${e.tokenNo} must hold exactly one BUSY chair`);
  }
  for (const c of s.chairs.filter((x) => x.state === 'BUSY')) {
    const e = c.entryId ? findEntry(s, c.entryId) : undefined;
    if (!e || e.state !== 'SERVING') v('I1', `BUSY chair ${c.number} without a serving entry`);
  }

  // I2 a call never binds a chair: called entries hold no chair; only SERVING entries have a chairNo.
  for (const e of s.entries) {
    if (e.state === 'WAITING' && (e.calledAt !== null || e.chairNo !== null)) v('I2', `waiting #${e.tokenNo} cannot be called`);
    if (isLineState(e.state) && e.chairNo !== null) v('I2', `#${e.tokenNo} (${e.state}) holds chair ${e.chairNo} without being served`);
    if (e.state !== 'SERVING' && e.chairNo !== null) v('I2', `#${e.tokenNo} (${e.state}) still has a chair`);
    if (e.state !== 'SERVING' && s.chairs.some((c) => c.entryId === e.id)) v('I2', `#${e.tokenNo} (${e.state}) is bound to a chair`);
  }

  // I3 BUSY + called ≤ active chairs (outstanding calls ≤ FREE active chairs); BUSY only on active chairs.
  const busy = s.chairs.filter((c) => c.state === 'BUSY');
  const called = s.entries.filter(isCalled).length;
  if (busy.length + called > s.activeChairs && s.status !== 'CLOSED') v('I3', `${busy.length} busy + ${called} called > ${s.activeChairs} active chairs`);
  if (busy.some((c) => !c.active)) v('I3', 'busy chair is inactive');
  const freeActive = active.filter((c) => c.state === 'FREE').length;

  // I4 no calls on Break or while frozen; grace is paused exactly then.
  const paused = isPaused(s);
  if (paused && s.lastCommitCalls.length) v('I4', 'a call was made on Break or while frozen');
  for (const e of s.entries.filter(isCalled)) {
    if (paused && e.graceDeadline !== null) v('I4', `grace running for #${e.tokenNo} while paused`);
    if (!paused && (e.graceDeadline === null || e.graceRemainingMs !== null)) v('I4', `grace not running for #${e.tokenNo}`);
  }

  // I5 activeLock ⇔ active; ≤ 1 active entry per customer.
  const seen = new Set<string>();
  for (const e of s.entries) {
    if (e.activeLock !== isActiveEntry(e)) v('I5', `#${e.tokenNo} activeLock=${e.activeLock} but state ${e.state}`);
    if (e.customerUserId && isActiveEntry(e)) {
      if (seen.has(e.customerUserId)) v('I5', 'customer has two active entries');
      seen.add(e.customerUserId);
    }
  }

  // I6 tokens unique and below nextTokenNo.
  const tokens = new Set<number>();
  for (const e of s.entries) {
    if (tokens.has(e.tokenNo)) v('I6', `duplicate token #${e.tokenNo}`);
    tokens.add(e.tokenNo);
    if (e.tokenNo < 1 || e.tokenNo >= s.nextTokenNo) v('I6', `token #${e.tokenNo} out of sequence`);
  }

  // I7 liveness: auto-call on, not paused, open → no FREE chair beyond the outstanding calls while an
  // uncalled callable entry waits.
  if (s.autoCall && !paused && s.status !== 'CLOSED') {
    const next = nextCallable(s, now);
    if (freeActive > called && next) v('I7', `${freeActive - called} chair(s) free beyond the calls while #${next.tokenNo} is callable`);
  }

  // I8 fairness: each call made in the last commit went to the lowest-position uncalled callable entry.
  for (const id of s.lastCommitCalls) {
    const c = findEntry(s, id);
    if (!c || !isCalled(c)) continue;
    const better = lineEntries(s).find((u) => !isCalled(u) && !isHeld(u, now) && isCallable(u, now) && compareLine(u, c) < 0);
    if (better) v('I8', `#${c.tokenNo} was called ahead of #${better.tokenNo}`);
  }

  // S2 CLOSED → nothing active, chairs free, no break.
  if (s.status === 'CLOSED') {
    if (s.entries.some(isActiveEntry)) v('S2', 'active entries on a closed day');
    if (s.chairs.some((c) => c.state !== 'FREE')) v('S2', 'non-free chair on a closed day');
    if (s.breakUntil !== null) v('S2', 'break on a closed day');
  }
  // S3 miss bookkeeping.
  for (const e of s.entries) {
    if (e.state === 'MISSED' && (e.missedAt === null || e.rejoinUntil === null)) v('S3', `missed #${e.tokenNo} lacks missedAt/rejoinUntil`);
    if (isLineState(e.state) && e.finalisedAt !== null) v('S3', `#${e.tokenNo} in line but finalised`);
  }
  // S4 terminal fields.
  for (const e of s.entries) {
    if (e.state === 'REMOVED' && e.removalReason === null) v('S4', `removed #${e.tokenNo} without reason`);
    if (e.state === 'LEFT' && e.leftReason === null) v('S4', `left #${e.tokenNo} without reason`);
    if (e.state === 'SERVING' && e.servingStartedAt === null) v('S4', `serving #${e.tokenNo} without start time`);
  }
  // S5 a break never outlives the day.
  if (s.breakUntil !== null && s.breakUntil > s.cutoverAt) v('S5', 'break past the cutover');
  return out;
}

/** Allowed state changes (transition table T1–T22, including undo/restore). ∅ → WAITING/NEAR on create. */
export const ALLOWED_TRANSITIONS: Readonly<Record<EntryState, readonly EntryState[]>> = {
  WAITING: ['NEAR', 'SERVING', 'LEFT', 'REMOVED'],
  NEAR: ['SERVING', 'MISSED', 'LEFT', 'REMOVED'],
  SERVING: ['COMPLETED', 'NEAR', 'WAITING', 'REMOVED'],
  COMPLETED: ['SERVING'],
  MISSED: ['NEAR', 'LEFT', 'REMOVED'],
  REMOVED: ['NEAR', 'WAITING', 'MISSED'],
  LEFT: [],
};

/**
 * Checks between two consecutive committed snapshots: tokens immutable (I6), no entry disappears,
 * every state change is in the transition table, NEAR is sticky, versions only grow.
 */
export function checkTransitionInvariants(prev: QueueDaySnapshot, next: QueueDaySnapshot): InvariantViolation[] {
  const out: InvariantViolation[] = [];
  const v = (code: InvariantCode, message: string) => out.push({ code, message });
  if (next.version < prev.version) v('T4', 'day version went backwards');
  if (next.nextTokenNo < prev.nextTokenNo) v('I6', 'token sequence went backwards');
  const byId = new Map(next.entries.map((e) => [e.id, e]));
  for (const p of prev.entries) {
    const n = byId.get(p.id);
    if (!n) {
      v('T1', `entry #${p.tokenNo} disappeared`);
      continue;
    }
    if (n.tokenNo !== p.tokenNo) v('I6', `token of ${p.id} changed`);
    if (n.version < p.version) v('T4', `entry #${p.tokenNo} version went backwards`);
    if (n.state !== p.state && !ALLOWED_TRANSITIONS[p.state].includes(n.state)) v('T2', `#${p.tokenNo} ${p.state} → ${n.state} is not in the table`);
    if (p.state === 'NEAR' && n.state === 'WAITING') v('T3', `#${p.tokenNo} left NEAR for WAITING (Near is sticky)`);
  }
  const prevIds = new Set(prev.entries.map((e) => e.id));
  for (const n of next.entries) {
    if (!prevIds.has(n.id) && !(n.state === 'WAITING' || n.state === 'NEAR')) v('T2', `new entry #${n.tokenNo} created as ${n.state}`);
  }
  return out;
}
