/**
 * The QCut queue engine (PRD §7): a pure, deterministic reducer.
 *
 *   applyCommand(snapshot, command, ctx) → CommandOk | QueueError
 *
 * Commit cycle (BR-03): settle clock (break end, owner-offline freeze, cutover) → apply the command
 * → fillChairs → near rule → closing check → check invariants → bump versions → return events,
 * timers and notifications (to publish AFTER the DB commit). Anything not in the transition table
 * (T1–T22) is rejected with a typed QueueError.
 *
 * Chairs (PRD v0.5, D-40): a chair is never reserved for anyone. Chairs are FREE or BUSY; a call is
 * a claim on "the next chair that is free", so outstanding calls <= FREE active chairs (I3), and
 * whichever chair is free when the called person arrives is the one they take (Start, BR-07).
 */
import type { ConfigValues } from '../config/catalogue';
import { classifyArrival, travelMinutes } from '../geo';
import { SALON_STATUSES_CAN_OPEN, OWNER_REMOVAL_REASONS } from '../types';
import type { ActorKind, CloseReason, EntryState, Millis, MissFinaliseCause, RemovalReason } from '../types';
import { istHm } from '../time';
import { etaFromAhead } from '../eta';
import { checkInvariants } from './invariants';
import { checkJoinGuards } from './join';
import {
  activeChairsList,
  arrivalConfirmed,
  backSortKey,
  between,
  calledEntries,
  chairOf,
  compareLine,
  findEntry,
  freeChairs,
  graceExpired,
  headSortKey,
  isActiveEntry,
  isCalled,
  isFrozen,
  isLineState,
  isOnBreak,
  isPaused,
  isStale,
  lineEntries,
  nextCallable,
  openSlots,
  ownerPresentWithin,
} from './line';
import { computeTimers } from './timers';
import type {
  Actor,
  Chair,
  CommandOk,
  CommandResult,
  EngineContext,
  NotificationIntent,
  NotificationType,
  OpenQueueDayInput,
  QueueCommand,
  QueueCommandType,
  QueueDaySnapshot,
  QueueEntry,
  QueueError,
  QueueErrorCode,
  QueueEvent,
  QueueEventType,
  UndoRecord,
} from './types';

const MIN = 60_000;
const SEC = 1000;

// ---------------------------------------------------------------------------
// Transaction context
// ---------------------------------------------------------------------------

export interface Tx {
  s: QueueDaySnapshot;
  now: Millis;
  cfg: ConfigValues;
  actor: Actor;
  events: QueueEvent[];
  notes: NotificationIntent[];
  calls: string[];
  /** Entries created by this command (their Joined message covers an immediate Near). */
  created: Set<string>;
  newUndo: UndoRecord | null;
}

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

function fail(code: QueueErrorCode, details?: QueueError['details']): QueueError {
  return { ok: false, code, details };
}

export function ev(tx: Tx, type: QueueEventType, entryId?: string, data?: QueueEvent['data']): void {
  const e: QueueEvent = { type, at: tx.now, actor: tx.actor.kind };
  if (entryId) e.entryId = entryId;
  if (data) e.data = data;
  tx.events.push(e);
}

export function notifyCustomer(
  tx: Tx,
  e: QueueEntry,
  type: NotificationType,
  vars: Record<string, string | number> = {},
  extra: Partial<NotificationIntent> = {},
): void {
  if (e.source !== 'APP' || !e.customerUserId) return;
  const high: NotificationType[] = ['NEAR', 'YOUR_TURN', 'CALL_WITHDRAWN', 'UNDO_CORRECTION', 'NUDGE', 'MISSED'];
  tx.notes.push({
    type,
    to: { kind: 'CUSTOMER', userId: e.customerUserId, entryId: e.id },
    priority: high.includes(type) ? 'HIGH' : 'NORMAL',
    vars: { token: e.tokenNo, ...vars },
    ...extra,
  });
}

function notifyOwner(tx: Tx, type: NotificationType, vars: Record<string, string | number> = {}, priority: NotificationIntent['priority'] = 'HIGH'): void {
  tx.notes.push({ type, to: { kind: 'OWNER', salonId: tx.s.salonId }, priority, vars });
}

// ---------------------------------------------------------------------------
// Grace, calls and chairs
// ---------------------------------------------------------------------------

function remainingGraceMs(e: QueueEntry, now: Millis): number {
  if (e.graceDeadline !== null) return Math.max(0, e.graceDeadline - now);
  return Math.max(0, e.graceRemainingMs ?? 0);
}

/** Start/restore grace with `remainingMs`, paused if the day is paused (BR-09). */
function setGrace(tx: Tx, e: QueueEntry, remainingMs: number): void {
  if (isPaused(tx.s)) {
    e.graceDeadline = null;
    e.graceRemainingMs = Math.max(0, remainingMs);
  } else {
    e.graceDeadline = tx.now + Math.max(0, remainingMs);
    e.graceRemainingMs = null;
  }
}

function pauseGraceAll(s: QueueDaySnapshot, ref: (e: QueueEntry) => Millis): void {
  for (const e of s.entries) {
    if (isCalled(e) && e.graceDeadline !== null) {
      e.graceRemainingMs = Math.max(0, e.graceDeadline - ref(e));
      e.graceDeadline = null;
    }
  }
}

function resumeGraceAll(tx: Tx): void {
  if (isPaused(tx.s)) return;
  for (const e of tx.s.entries) {
    if (isCalled(e) && e.graceDeadline === null) {
      e.graceDeadline = tx.now + Math.max(0, e.graceRemainingMs ?? 0);
      e.graceRemainingMs = null;
    }
  }
}

function clearCall(e: QueueEntry): void {
  e.calledAt = null;
  e.chairNo = null;
  e.graceDeadline = null;
  e.graceRemainingMs = null;
  e.graceExpiredAt = null;
}

function freeChair(c: Chair | undefined): void {
  if (!c) return;
  c.state = 'FREE';
  c.entryId = null;
}

function occupyChair(c: Chair, e: QueueEntry): void {
  c.state = 'BUSY';
  c.entryId = e.id;
  e.chairNo = c.number;
}

/** T3: WAITING → NEAR (sticky; alerted once). */
export function toNear(tx: Tx, e: QueueEntry, silent: boolean): void {
  if (e.state !== 'WAITING') return;
  e.state = 'NEAR';
  e.nearAt = tx.now;
  ev(tx, 'ENTRY_NEAR', e.id, { tokenNo: e.tokenNo });
  if (!e.nearAlerted) {
    e.nearAlerted = true;
    if (!silent) notifyCustomer(tx, e, 'NEAR');
  }
}

/** T4: call `e` (grace starts, turn alert). No chair is bound: they take whichever chair is free at Start. */
function callEntry(tx: Tx, e: QueueEntry): void {
  if (e.state === 'WAITING') toNear(tx, e, true);
  e.nearAlerted = true;
  e.calledAt = tx.now;
  e.chairNo = null;
  e.graceExpiredAt = null;
  e.holdUntil = null;
  setGrace(tx, e, e.params.graceMin * MIN);
  tx.calls.push(e.id);
  ev(tx, 'ENTRY_CALLED', e.id, { tokenNo: e.tokenNo });
  notifyCustomer(tx, e, 'YOUR_TURN', { graceMin: e.params.graceMin }, { ackRequired: true, collapseKey: `entry:${e.id}:turn` });
}

export type WithdrawReason = 'SERVE_NOW' | 'CHAIR_REMOVED' | 'UNDO';

/** T5: withdraw a call. The entry keeps its place (no miss) and gets a correction ("You're next, we'll call you when a chair is free"). */
function withdrawCall(tx: Tx, e: QueueEntry, reason: WithdrawReason): void {
  clearCall(e);
  ev(tx, 'CALL_WITHDRAWN', e.id, { reason });
  notifyCustomer(tx, e, 'CALL_WITHDRAWN', {}, { collapseKey: `entry:${e.id}:turn` });
}

/**
 * I3 repair: while outstanding calls exceed FREE active chairs, un-call the most recently called
 * entry (T5, correction). Used by serve-now, chair reduction and Undo. `keep` is never un-called.
 */
function trimCalls(tx: Tx, reason: WithdrawReason, keep?: string): void {
  while (openSlots(tx.s) < 0) {
    const victim = [...calledEntries(tx.s)].reverse().find((x) => x.id !== keep);
    if (!victim) return;
    withdrawCall(tx, victim, reason);
  }
}

/**
 * BR-06 fillChairs: while FREE chairs outnumber the outstanding calls (not paused, auto-call on),
 * call the next callable entry in line order (I8).
 */
export function fillChairs(tx: Tx): void {
  const { s } = tx;
  if (!tx.cfg['queue.auto_call'] || isPaused(s) || s.status === 'CLOSED') return;
  while (openSlots(s) > 0) {
    const e = nextCallable(s, tx.now);
    if (!e) return;
    callEntry(tx, e);
  }
}

/**
 * BR-13 near rule: WAITING → NEAR when entries ahead < activeChairs, or when the ETA lower bound
 * ≤ max(near_minutes, travel + 5). Sticky; alerted once (a fresh join's Joined message covers it).
 */
export function applyNearRule(tx: Tx): void {
  const { s, now, cfg } = tx;
  if (s.status === 'CLOSED') return;
  const line = lineEntries(s);
  for (let i = 0; i < line.length; i++) {
    const e = line[i];
    if (e.state !== 'WAITING') continue;
    let near = i < s.activeChairs;
    if (!near) {
      const eta = etaFromAhead(s, line.slice(0, i), now, cfg);
      near = eta.lowMin <= Math.max(cfg['queue.near_minutes'], e.travelMin + cfg['queue.near_travel_margin_min']);
    }
    if (near) toNear(tx, e, tx.created.has(e.id));
  }
}

// ---------------------------------------------------------------------------
// Misses (BR-19) and close (BR-02)
// ---------------------------------------------------------------------------

function finaliseMiss(tx: Tx, e: QueueEntry, cause: MissFinaliseCause): void {
  if (e.finalisedAt !== null) return;
  e.finalisedAt = tx.now;
  e.activeLock = false;
  let record = false;
  if (!e.ownerInitiatedMiss && e.source === 'APP' && e.missedAt !== null) {
    if (cause === 'WINDOW_END') record = true;
    else if (cause === 'GIVE_UP') record = tx.now - e.missedAt > tx.cfg['queue.give_up_window_min'] * MIN;
  }
  ev(tx, 'MISS_FINALISED', e.id, { cause, recorded: record });
  if (record) {
    e.missRecorded = true;
    ev(tx, 'MISS_RECORDED', e.id, { salonId: tx.s.salonId, customerUserId: e.customerUserId });
  }
}

/** T11: NEAR (called) → MISSED. */
function missEntry(tx: Tx, e: QueueEntry, cause: 'NOT_HERE' | 'AUTO' | 'SERVE_NOW_EXPIRED'): void {
  const windowMin = Math.min(tx.cfg['queue.owner_miss_window_max_min'], e.params.graceMin / 2);
  const ownerInitiated = cause === 'NOT_HERE' && e.calledAt !== null && tx.now - e.calledAt <= windowMin * MIN;
  clearCall(e);
  e.state = 'MISSED';
  e.missedAt = tx.now;
  e.rejoinUntil = tx.now + e.params.rejoinWindowMin * MIN;
  e.finalisedAt = null;
  e.ownerInitiatedMiss = ownerInitiated;
  ev(tx, 'ENTRY_MISSED', e.id, { cause, ownerInitiated });
  notifyCustomer(tx, e, 'MISSED', { rejoinUntil: istHm(e.rejoinUntil) });
  if (e.params.rejoinWindowMin === 0) finaliseMiss(tx, e, 'WINDOW_END');
}

/** Close-now semantics shared by Close now, auto-close, cutover, admin force-close and CLOSING completion. */
function closeDay(tx: Tx, reason: CloseReason): void {
  const { s } = tx;
  for (const e of s.entries) {
    if (isLineState(e.state)) {
      clearCall(e);
      e.prevState = e.state;
      e.prevSortKey = e.sortKey;
      e.state = 'REMOVED';
      e.removalReason = 'DAY_CLOSED';
      e.endedAt = tx.now;
      e.activeLock = false;
      e.holdUntil = null;
      ev(tx, 'ENTRY_REMOVED', e.id, { reason: 'DAY_CLOSED' });
      notifyCustomer(tx, e, 'DAY_CLOSED');
    } else if (e.state === 'SERVING') {
      freeChair(chairOf(s, e.chairNo));
      e.state = 'COMPLETED';
      e.autoCompleted = true;
      e.completedAt = tx.now;
      e.endedAt = tx.now;
      e.chairNo = null;
      e.activeLock = false;
      ev(tx, 'ENTRY_AUTO_COMPLETED', e.id, { tokenNo: e.tokenNo });
    } else if (e.state === 'MISSED' && e.finalisedAt === null) {
      finaliseMiss(tx, e, 'CLOSE');
    }
  }
  for (const c of s.chairs) freeChair(c);
  s.status = 'CLOSED';
  s.closedAt = tx.now;
  s.closeReason = reason;
  s.breakUntil = null;
  s.frozenSince = null;
  s.closingDeadline = null;
  s.undos = [];
  // BR-22 (5): walk-in names and notes are purged at close (the API copies them to the sealed log first).
  const purged = s.entries.filter((e) => e.walkInName !== null || e.note !== null).map((e) => e.id);
  for (const e of s.entries) {
    e.walkInName = null;
    e.note = null;
  }
  if (purged.length) ev(tx, 'PII_PURGED', undefined, { entryIds: purged });
  ev(tx, 'DAY_CLOSED', undefined, { reason });
}

function checkClosing(tx: Tx): void {
  const { s } = tx;
  if (s.status !== 'CLOSING') return;
  if (s.entries.some((e) => isLineState(e.state) || e.state === 'SERVING')) return;
  const pendingMissed = s.entries.some((e) => e.state === 'MISSED' && e.finalisedAt === null);
  if (!pendingMissed || (s.closingDeadline !== null && tx.now >= s.closingDeadline)) closeDay(tx, 'SERVE_REMAINING');
}

// ---------------------------------------------------------------------------
// Presence and break (BR-16, QUE-06)
// ---------------------------------------------------------------------------

function freeze(tx: Tx): void {
  const { s } = tx;
  const wasPaused = isPaused(s);
  s.frozenSince = tx.now;
  // Grace is backdated to the last presence (never before the call).
  if (!wasPaused) pauseGraceAll(s, (e) => Math.max(s.ownerLastPresenceAt, e.calledAt ?? 0));
  ev(tx, 'OWNER_FROZEN', undefined, { lastPresenceAt: s.ownerLastPresenceAt });
}

function unfreeze(tx: Tx): void {
  tx.s.frozenSince = null;
  resumeGraceAll(tx);
  ev(tx, 'OWNER_UNFROZEN');
}

function endBreak(tx: Tx): void {
  const { s } = tx;
  s.breakUntil = null;
  resumeGraceAll(tx);
  ev(tx, 'BREAK_ENDED');
  for (const e of s.entries) if (isCalled(e)) notifyCustomer(tx, e, 'BREAK_ENDED');
}

function markPresence(tx: Tx): void {
  const { s } = tx;
  s.ownerLastPresenceAt = Math.max(s.ownerLastPresenceAt, tx.now);
  s.presencePingSentAt = null;
  if (isFrozen(s)) unfreeze(tx);
}

/** Apply clock-driven state before the command: cutover, break end, owner-offline freeze. */
function settle(tx: Tx): void {
  const { s, now, cfg } = tx;
  if (s.status === 'CLOSED') return;
  if (now >= s.cutoverAt) {
    closeDay(tx, 'CUTOVER');
    return;
  }
  if (s.breakUntil !== null && now >= s.breakUntil) endBreak(tx);
  if (tx.actor.kind !== 'OWNER' && !isFrozen(s) && now - s.ownerLastPresenceAt >= cfg['presence.freeze_after_min'] * MIN) freeze(tx);
}

// ---------------------------------------------------------------------------
// Command handlers
// ---------------------------------------------------------------------------

const ACTORS: Record<QueueCommandType, readonly ActorKind[]> = {
  JOIN: ['CUSTOMER'],
  WALK_IN: ['OWNER'],
  CALL_NEXT: ['OWNER'],
  START: ['OWNER'],
  DONE: ['OWNER'],
  RETURN_TO_LINE: ['OWNER'],
  WALKED_OUT: ['OWNER'],
  NOT_HERE: ['OWNER'],
  BACK_IN_LINE: ['OWNER'],
  RECALL_NOW: ['OWNER'],
  LEAVE: ['CUSTOMER', 'SYSTEM'],
  GIVE_UP: ['CUSTOMER'],
  REMOVE: ['OWNER', 'ADMIN'],
  RESTORE: ['OWNER'],
  UNDO: ['OWNER'],
  IM_HERE: ['CUSTOMER'],
  CONFIRM_ARRIVAL: ['OWNER'],
  NUDGE: ['OWNER'],
  SET_CHAIRS: ['OWNER'],
  START_BREAK: ['OWNER'],
  END_BREAK: ['OWNER'],
  SET_ONLINE_JOINS: ['OWNER'],
  CLOSE: ['OWNER', 'ADMIN'],
  REOPEN: ['OWNER'],
  OWNER_PRESENCE: ['OWNER'],
  TIMER: ['SYSTEM'],
  SYNC: ['CUSTOMER', 'OWNER', 'ADMIN', 'SYSTEM'],
};

/** Owner commands that do not count as an "owner action" (stale / auto-close timers). */
const NON_ACTION: ReadonlySet<QueueCommandType> = new Set(['OWNER_PRESENCE', 'SYNC', 'TIMER']);

type Handler<T extends QueueCommandType> = (tx: Tx, c: Extract<QueueCommand, { type: T }>) => QueueError | void;

function getEntry(tx: Tx, c: { entryId: string; entryVersion?: number }): QueueEntry | QueueError {
  const e = findEntry(tx.s, c.entryId);
  if (!e) return fail('ENTRY_NOT_FOUND');
  if (c.entryVersion !== undefined && c.entryVersion !== e.version) return fail('STALE_VERSION', { version: e.version, state: e.state });
  if (tx.actor.kind === 'CUSTOMER' && e.customerUserId !== tx.actor.userId) return fail('NOT_OWN_ENTRY');
  return e;
}
const isErr = (x: unknown): x is QueueError => typeof x === 'object' && x !== null && (x as QueueError).ok === false;

function otherActiveForCustomer(s: QueueDaySnapshot, e: QueueEntry): boolean {
  return !!e.customerUserId && s.entries.some((o) => o.id !== e.id && o.customerUserId === e.customerUserId && isActiveEntry(o));
}

function pick<K extends keyof QueueEntry>(e: QueueEntry, keys: K[]): Pick<QueueEntry, K> {
  const out = {} as Pick<QueueEntry, K>;
  for (const k of keys) out[k] = e[k];
  return out;
}

function setUndo(tx: Tx, rec: Omit<UndoRecord, 'id' | 'at' | 'expiresAt' | 'entryVersion'>): void {
  if (tx.actor.kind !== 'OWNER') return;
  tx.newUndo = {
    ...rec,
    id: `${tx.s.id}:${tx.s.version + 1}`,
    at: tx.now,
    expiresAt: tx.now + tx.cfg['queue.undo_window_sec'] * SEC,
    entryVersion: -1,
  };
}

function newEntry(tx: Tx, base: Partial<QueueEntry> & Pick<QueueEntry, 'id' | 'source' | 'partySize' | 'durationMin'>): QueueEntry {
  const { s, now, cfg } = tx;
  const e: QueueEntry = {
    customerUserId: null,
    walkInName: null,
    tokenNo: s.nextTokenNo,
    sortKey: backSortKey(s),
    state: 'WAITING',
    joinedAt: now,
    trust: 'VERIFIED',
    trustReason: 'OK',
    noFix: false,
    joinDistanceM: null,
    travelMin: 0,
    earliestCallAt: now,
    arrivedAt: null,
    arrivalTrust: null,
    calledAt: null,
    chairNo: null,
    graceDeadline: null,
    graceRemainingMs: null,
    graceExpiredAt: null,
    holdUntil: null,
    servingStartedAt: null,
    completedAt: null,
    serveNow: false,
    missedAt: null,
    rejoinUntil: null,
    finalisedAt: null,
    ownerInitiatedMiss: false,
    missRecorded: false,
    rejoinCount: 0,
    endedAt: null,
    removalReason: null,
    leftReason: null,
    lateCancel: false,
    autoCompleted: false,
    prevState: null,
    prevSortKey: null,
    nearAt: null,
    nearAlerted: false,
    lastNudgeAt: null,
    serviceIds: [],
    note: null,
    params: { graceMin: cfg['queue.missed_grace_min'], rejoinAfter: cfg['queue.rejoin_after'], rejoinWindowMin: cfg['queue.rejoin_window_min'] },
    activeLock: true,
    version: 0,
    ...base,
  };
  s.nextTokenNo += 1;
  s.entries.push(e);
  tx.created.add(e.id);
  return e;
}

const H: { [T in QueueCommandType]: Handler<T> } = {
  // T1 ---------------------------------------------------------------------
  JOIN(tx, c) {
    if (findEntry(tx.s, c.entryId)) return fail('DUPLICATE_ENTRY_ID');
    const g = checkJoinGuards(tx.s, c, tx.now, tx.cfg);
    if (!g.ok) return g;
    const travel = g.loc.trust === 'VERIFIED' || g.loc.distanceM !== null ? travelMinutes(g.loc.distanceM, tx.cfg) : 0;
    const e = newEntry(tx, {
      id: c.entryId,
      source: 'APP',
      customerUserId: c.customerUserId,
      partySize: c.partySize,
      durationMin: c.durationMin,
      serviceIds: [...c.serviceIds],
      note: c.note ? c.note : null,
      trust: g.loc.trust,
      trustReason: g.loc.trustReason,
      noFix: g.loc.noFix,
      joinDistanceM: g.loc.distanceM === null ? null : Math.round(g.loc.distanceM),
      travelMin: travel,
      earliestCallAt: tx.now + travel * MIN,
    });
    ev(tx, 'ENTRY_JOINED', e.id, {
      tokenNo: e.tokenNo,
      trust: e.trust,
      trustReason: e.trustReason,
      noFix: e.noFix,
      distanceM: e.joinDistanceM,
      partySize: e.partySize,
    });
    notifyCustomer(tx, e, 'JOINED', { arriveBy: istHm(e.earliestCallAt) }, { priority: 'NORMAL' });
  },

  // T2 ---------------------------------------------------------------------
  WALK_IN(tx, c) {
    if (tx.s.status !== 'OPEN') return fail(tx.s.status === 'CLOSING' ? 'QUEUE_CLOSING' : 'QUEUE_CLOSED');
    if (findEntry(tx.s, c.entryId)) return fail('DUPLICATE_ENTRY_ID');
    const name = (c.name ?? '').trim();
    if (name.length > tx.cfg['queue.walk_in_name_max_chars']) return fail('NAME_TOO_LONG', { max: tx.cfg['queue.walk_in_name_max_chars'] });
    const party = c.partySize ?? 1;
    if (!Number.isInteger(party) || party < 1 || party > tx.cfg['queue.party_size_max']) return fail('PARTY_TOO_LARGE', { max: tx.cfg['queue.party_size_max'] });
    const e = newEntry(tx, {
      id: c.entryId,
      source: 'WALK_IN',
      walkInName: name || null,
      partySize: party,
      durationMin: c.durationMin,
      serviceIds: [...(c.serviceIds ?? [])],
      trust: 'VERIFIED',
      trustReason: 'WALK_IN',
      arrivedAt: tx.now,
      arrivalTrust: 'OWNER_CONFIRMED',
    });
    ev(tx, 'WALK_IN_ADDED', e.id, { tokenNo: e.tokenNo, partySize: party });
  },

  // T4 (owner) ---------------------------------------------------------------
  CALL_NEXT(tx) {
    const { s } = tx;
    if (tx.cfg['queue.auto_call']) return fail('AUTO_CALL_ON');
    if (s.status === 'CLOSED') return fail('QUEUE_CLOSED');
    if (isOnBreak(s)) return fail('ON_BREAK');
    if (isFrozen(s)) return fail('OWNER_OFFLINE_FROZEN');
    if (openSlots(s) <= 0) return fail('NO_FREE_CHAIR');
    const e = nextCallable(s, tx.now);
    if (!e) return fail('NO_CALLABLE_ENTRY');
    callEntry(tx, e);
  },

  // T6 / T7 ------------------------------------------------------------------
  START(tx, c) {
    const e = getEntry(tx, c);
    if (isErr(e)) return e;
    const { s, now } = tx;
    if (s.status === 'CLOSED') return fail('QUEUE_CLOSED');
    if (e.state === 'SERVING') return fail('ALREADY_DONE', { state: e.state });
    if (!isLineState(e.state)) return fail('INVALID_TRANSITION', { from: e.state, command: 'START' });

    // BR-07: the entry takes a FREE chair: the owner's pick, else the lowest-numbered free chair.
    let chair: Chair | undefined;
    if (c.chairNo !== undefined) {
      chair = chairOf(s, c.chairNo);
      if (!chair) return fail('CHAIR_NOT_FOUND');
      if (!chair.active) return fail('CHAIR_INACTIVE');
      if (chair.state === 'BUSY') return fail('CHAIR_BUSY', { chairNo: chair.number });
    } else {
      chair = freeChairs(s)[0];
    }
    if (!chair) return fail('ALL_CHAIRS_BUSY');

    const confirmArrival = () => {
      if (!arrivalConfirmed(e)) e.arrivalTrust = 'OWNER_CONFIRMED';
      if (e.arrivedAt === null) e.arrivedAt = now;
    };

    if (isCalled(e)) {
      // T6: the called entry sits in the chosen free chair (I3 guarantees one exists).
      const before = { ...pick(e, ['state', 'calledAt', 'graceExpiredAt', 'arrivalTrust', 'arrivedAt']), graceRemainingMs: remainingGraceMs(e, now) };
      occupyChair(chair, e);
      e.state = 'SERVING';
      e.servingStartedAt = now;
      e.graceDeadline = null;
      e.graceRemainingMs = null;
      e.holdUntil = null;
      confirmArrival();
      ev(tx, 'ENTRY_STARTED', e.id, { chairNo: chair.number, serveNow: false });
      setUndo(tx, { kind: 'START', entryId: e.id, chairNo: chair.number, before, releasedLock: false });
      return;
    }

    // T7 serve-now: take the free chair; if that leaves fewer FREE chairs than outstanding calls,
    // make room per BR-07: a called entry whose grace has expired goes MISSED (T11, oldest call
    // first); otherwise the most recently called entry is un-called (T5, correction, keeps its place).
    const before = pick(e, ['state', 'sortKey', 'arrivalTrust', 'arrivedAt', 'holdUntil']);
    occupyChair(chair, e);
    e.state = 'SERVING';
    e.servingStartedAt = now;
    e.serveNow = true;
    e.holdUntil = null;
    confirmArrival();
    let victimClass: 'FREE' | 'EXPIRED' | 'DISPLACED' = 'FREE';
    let victimEntryId: string | null = null;
    let victimBefore: Partial<QueueEntry> | null = null;
    if (openSlots(s) < 0) {
      const called = calledEntries(s);
      const expired = called.find((x) => graceExpired(x, now));
      if (expired) {
        victimClass = 'EXPIRED';
        victimEntryId = expired.id;
        victimBefore = { ...pick(expired, ['calledAt', 'graceExpiredAt', 'missRecorded']), graceRemainingMs: remainingGraceMs(expired, now) };
        missEntry(tx, expired, 'SERVE_NOW_EXPIRED');
      } else {
        const last = called[called.length - 1];
        victimClass = 'DISPLACED';
        victimEntryId = last.id;
        withdrawCall(tx, last, 'SERVE_NOW');
      }
    }
    ev(tx, 'SERVE_NOW', e.id, { chairNo: chair.number, victim: victimClass, victimEntryId });
    ev(tx, 'ENTRY_STARTED', e.id, { chairNo: chair.number, serveNow: true });
    setUndo(tx, {
      kind: 'START',
      entryId: e.id,
      chairNo: chair.number,
      before,
      serveNow: { victim: victimClass, victimEntryId, victimBefore, victimVersion: null },
      releasedLock: false,
    });
  },

  // T8 -------------------------------------------------------------------------
  DONE(tx, c) {
    const e = getEntry(tx, c);
    if (isErr(e)) return e;
    if (e.state === 'COMPLETED') return fail('ALREADY_DONE', { state: e.state });
    if (e.state !== 'SERVING') return fail('INVALID_TRANSITION', { from: e.state, command: 'DONE' });
    const chairNo = e.chairNo;
    const before = pick(e, ['servingStartedAt', 'chairNo']);
    freeChair(chairOf(tx.s, chairNo));
    e.state = 'COMPLETED';
    e.completedAt = tx.now;
    e.endedAt = tx.now;
    e.chairNo = null;
    e.activeLock = false;
    const serviceMin = e.servingStartedAt !== null ? Math.round((tx.now - e.servingStartedAt) / MIN) : null;
    ev(tx, 'ENTRY_COMPLETED', e.id, { chairNo, serviceMin, partySize: e.partySize, serveNow: e.serveNow });
    if (tx.cfg['feedback.enabled']) {
      notifyCustomer(tx, e, 'RATE_VISIT', {}, { notBefore: tx.now + tx.cfg['feedback.prompt_after_min'] * MIN, collapseKey: `entry:${e.id}:rate`, priority: 'NORMAL' });
    }
    setUndo(tx, { kind: 'DONE', entryId: e.id, chairNo, before, releasedLock: true });
  },

  // T9 -------------------------------------------------------------------------
  RETURN_TO_LINE(tx, c) {
    const e = getEntry(tx, c);
    if (isErr(e)) return e;
    if (e.state !== 'SERVING') return fail('INVALID_TRANSITION', { from: e.state, command: 'RETURN_TO_LINE' });
    freeChair(chairOf(tx.s, e.chairNo));
    e.chairNo = null;
    e.calledAt = null;
    e.servingStartedAt = null;
    e.state = 'NEAR';
    e.nearAlerted = true;
    e.sortKey = headSortKey(tx.s, e.id);
    e.holdUntil = tx.now + tx.cfg['queue.return_hold_sec'] * SEC;
    if (!arrivalConfirmed(e)) e.arrivalTrust = 'OWNER_CONFIRMED';
    ev(tx, 'RETURNED_TO_LINE', e.id, { holdUntil: e.holdUntil });
  },

  // T10 ------------------------------------------------------------------------
  WALKED_OUT(tx, c) {
    const e = getEntry(tx, c);
    if (isErr(e)) return e;
    if (e.state !== 'SERVING') return fail('INVALID_TRANSITION', { from: e.state, command: 'WALKED_OUT' });
    freeChair(chairOf(tx.s, e.chairNo));
    e.chairNo = null;
    e.prevState = 'SERVING';
    e.prevSortKey = e.sortKey;
    e.state = 'REMOVED';
    e.removalReason = 'WALKED_OUT';
    e.endedAt = tx.now;
    e.activeLock = false;
    ev(tx, 'WALKED_OUT', e.id);
  },

  // T11 (owner) ----------------------------------------------------------------
  NOT_HERE(tx, c) {
    const e = getEntry(tx, c);
    if (isErr(e)) return e;
    if (e.state === 'MISSED') return fail('ALREADY_DONE', { state: e.state });
    if (!isCalled(e)) return fail('INVALID_TRANSITION', { from: e.state, command: 'NOT_HERE' });
    const before = { ...pick(e, ['calledAt', 'chairNo', 'graceExpiredAt', 'missRecorded']), graceRemainingMs: remainingGraceMs(e, tx.now) };
    const chairNo = e.chairNo;
    missEntry(tx, e, 'NOT_HERE');
    setUndo(tx, { kind: 'NOT_HERE', entryId: e.id, chairNo, before, releasedLock: e.finalisedAt !== null });
  },

  // T12 ------------------------------------------------------------------------
  BACK_IN_LINE(tx, c) {
    const e = getEntry(tx, c);
    if (isErr(e)) return e;
    const { s } = tx;
    if (s.status === 'CLOSED') return fail('QUEUE_CLOSED');
    if (e.state !== 'MISSED') return fail('INVALID_TRANSITION', { from: e.state, command: 'BACK_IN_LINE' });
    if (e.finalisedAt !== null) return fail('MISS_FINALISED');
    if (e.rejoinCount >= 1) return fail('REJOIN_USED');
    // BR-10: behind K = rejoin_after uncalled entries, or at the back.
    const K = e.params.rejoinAfter;
    const line = lineEntries(s);
    const uncalled = line.filter((x) => !isCalled(x));
    if (uncalled.length <= K) e.sortKey = backSortKey(s);
    else {
      const target = uncalled[K];
      const idx = line.indexOf(target);
      const prev = idx > 0 ? line[idx - 1].sortKey : target.sortKey - 2;
      e.sortKey = between(prev, target.sortKey);
    }
    e.state = 'NEAR';
    e.nearAlerted = true;
    e.nearAt = e.nearAt ?? tx.now;
    e.rejoinCount += 1;
    e.missedAt = null;
    e.rejoinUntil = null;
    e.ownerInitiatedMiss = false;
    e.holdUntil = null;
    e.arrivalTrust = 'OWNER_CONFIRMED';
    if (e.arrivedAt === null) e.arrivedAt = tx.now;
    const position = lineEntries(s).findIndex((x) => x.id === e.id) + 1;
    ev(tx, 'BACK_IN_LINE', e.id, { position });
    notifyCustomer(tx, e, 'WELCOME_BACK', { position });
  },

  // T13 ------------------------------------------------------------------------
  RECALL_NOW(tx, c) {
    const e = getEntry(tx, c);
    if (isErr(e)) return e;
    const { s } = tx;
    if (s.status === 'CLOSED') return fail('QUEUE_CLOSED');
    if (e.state !== 'MISSED') return fail('INVALID_TRANSITION', { from: e.state, command: 'RECALL_NOW' });
    const wasFinalised = e.finalisedAt !== null;
    if (wasFinalised && (c.customerActiveElsewhere || otherActiveForCustomer(s, e))) return fail('CUSTOMER_HAS_ACTIVE_ENTRY');
    e.sortKey = headSortKey(s, e.id);
    e.state = 'NEAR';
    e.nearAlerted = true;
    e.nearAt = e.nearAt ?? tx.now;
    e.missedAt = null;
    e.rejoinUntil = null;
    e.finalisedAt = null;
    e.ownerInitiatedMiss = false;
    e.holdUntil = null;
    e.activeLock = true;
    e.arrivalTrust = 'OWNER_CONFIRMED';
    if (e.arrivedAt === null) e.arrivedAt = tx.now;
    ev(tx, 'RECALLED', e.id, { afterFinalisation: wasFinalised });
    notifyCustomer(tx, e, 'WELCOME_BACK', { position: 1 });
  },

  // T14 (and T15 for account deletion of a MISSED entry) ------------------------
  LEAVE(tx, c) {
    const e = getEntry(tx, c);
    if (isErr(e)) return e;
    const reason = c.reason ?? (tx.actor.kind === 'SYSTEM' ? 'ACCOUNT_DELETED' : 'LEAVE');
    if (e.state === 'LEFT') return fail('ALREADY_DONE', { state: e.state });
    if (e.state === 'MISSED' && reason === 'ACCOUNT_DELETED' && e.finalisedAt === null) {
      finaliseMiss(tx, e, 'GIVE_UP');
      e.state = 'LEFT';
      e.leftReason = 'ACCOUNT_DELETED';
      e.endedAt = tx.now;
      e.activeLock = false;
      ev(tx, 'ENTRY_LEFT', e.id, { reason });
      return;
    }
    if (!isLineState(e.state)) return fail('INVALID_TRANSITION', { from: e.state, command: 'LEAVE' });
    if (isCalled(e)) {
      clearCall(e);
      e.lateCancel = true;
      ev(tx, 'LATE_CANCEL', e.id);
    }
    e.prevState = e.state;
    e.prevSortKey = e.sortKey;
    e.state = 'LEFT';
    e.leftReason = reason;
    e.endedAt = tx.now;
    e.holdUntil = null;
    e.activeLock = false;
    ev(tx, 'ENTRY_LEFT', e.id, { reason, lateCancel: e.lateCancel });
  },

  // T15 ------------------------------------------------------------------------
  GIVE_UP(tx, c) {
    const e = getEntry(tx, c);
    if (isErr(e)) return e;
    if (e.state === 'LEFT') return fail('ALREADY_DONE', { state: e.state });
    if (e.state !== 'MISSED') return fail('INVALID_TRANSITION', { from: e.state, command: 'GIVE_UP' });
    if (e.finalisedAt !== null) return fail('MISS_FINALISED');
    finaliseMiss(tx, e, 'GIVE_UP');
    e.prevState = 'MISSED';
    e.state = 'LEFT';
    e.leftReason = 'GIVE_UP';
    e.endedAt = tx.now;
    e.activeLock = false;
    ev(tx, 'ENTRY_LEFT', e.id, { reason: 'GIVE_UP' });
  },

  // T16 ------------------------------------------------------------------------
  REMOVE(tx, c) {
    const e = getEntry(tx, c);
    if (isErr(e)) return e;
    if (e.state === 'REMOVED') return fail('ALREADY_DONE', { state: e.state });
    if (!(isLineState(e.state) || e.state === 'MISSED')) return fail('INVALID_TRANSITION', { from: e.state, command: 'REMOVE' });
    let reason: RemovalReason;
    if (tx.actor.kind === 'ADMIN') reason = 'ADMIN';
    else {
      reason = c.reason ?? 'OTHER';
      if (!(OWNER_REMOVAL_REASONS as readonly string[]).includes(reason)) return fail('INVALID_TRANSITION', { reason });
    }
    const before = {
      ...pick(e, ['state', 'sortKey', 'calledAt', 'chairNo', 'graceExpiredAt', 'missedAt', 'rejoinUntil', 'finalisedAt', 'ownerInitiatedMiss', 'activeLock', 'holdUntil']),
      graceRemainingMs: isCalled(e) ? remainingGraceMs(e, tx.now) : null,
    };
    if (isCalled(e)) clearCall(e);
    if (e.state === 'MISSED' && e.finalisedAt === null) finaliseMiss(tx, e, 'REMOVED');
    e.prevState = e.state;
    e.prevSortKey = e.sortKey;
    e.state = 'REMOVED';
    e.removalReason = reason;
    e.endedAt = tx.now;
    e.holdUntil = null;
    e.activeLock = false;
    ev(tx, 'ENTRY_REMOVED', e.id, { reason });
    notifyCustomer(tx, e, 'REMOVED', { reason });
    setUndo(tx, { kind: 'REMOVE', entryId: e.id, chairNo: before.chairNo, before, releasedLock: before.activeLock });
  },

  // T22 ------------------------------------------------------------------------
  RESTORE(tx, c) {
    const e = getEntry(tx, c);
    if (isErr(e)) return e;
    const { s } = tx;
    if (s.status === 'CLOSED') return fail('QUEUE_CLOSED');
    if (e.state !== 'REMOVED') return fail('INVALID_TRANSITION', { from: e.state, command: 'RESTORE' });
    if (e.removalReason === 'DAY_CLOSED' || e.removalReason === 'WALKED_OUT') return fail('RESTORE_NOT_ALLOWED', { reason: e.removalReason });
    if (e.prevState !== 'WAITING' && e.prevState !== 'NEAR') return fail('RESTORE_NOT_ALLOWED', { prevState: e.prevState });
    if (c.customerActiveElsewhere || otherActiveForCustomer(s, e)) return fail('CUSTOMER_HAS_ACTIVE_ENTRY');
    e.state = 'NEAR';
    e.sortKey = e.prevSortKey ?? backSortKey(s);
    e.nearAlerted = true;
    e.nearAt = e.nearAt ?? tx.now;
    e.removalReason = null;
    e.endedAt = null;
    e.prevState = null;
    e.prevSortKey = null;
    e.activeLock = true;
    clearCall(e);
    ev(tx, 'ENTRY_RESTORED', e.id);
    notifyCustomer(tx, e, 'BACK_IN_LINE_RESTORED');
  },

  // T18–T21 ----------------------------------------------------------------------
  UNDO(tx, c) {
    const { s, now } = tx;
    const u = s.undos.find((x) => x.id === c.undoId);
    if (!u) return fail('UNDO_NOT_AVAILABLE');
    if (now > u.expiresAt) return fail('UNDO_EXPIRED');
    const e = findEntry(s, u.entryId);
    if (!e || e.version !== u.entryVersion) return fail('UNDO_NOT_AVAILABLE');
    const b = u.before;

    /** BR-12: only the latest transition is undoable (the newest undo record of the day). */
    const notLatest = (): QueueError | void => {
      if (s.undos[s.undos.length - 1]?.id !== u.id) return fail('UNDO_NOT_AVAILABLE', { reason: 'NOT_LATEST' });
    };
    /**
     * BR-12 chair guard (Undo Done / Not here): allowed only while everyone the action auto-called is
     * still only called. If one of them has Started, refuse "Can't undo: #N is in the chair". Also
     * refused when no chair is free at all (the undone entry would need one).
     */
    const chairGuard = (): QueueError | void => {
      for (const id of u.autoCalled ?? []) {
        const x = findEntry(s, id);
        if (x && x.state === 'SERVING') return fail('UNDO_CHAIR_TAKEN', { token: x.tokenNo, chairNo: x.chairNo });
      }
      if (freeChairs(s).length === 0) {
        const holder = chairOf(s, u.chairNo)?.entryId ?? null;
        const x =
          (holder ? findEntry(s, holder) : undefined) ??
          s.entries.filter((y) => y.state === 'SERVING').sort((p, q) => (q.servingStartedAt ?? 0) - (p.servingStartedAt ?? 0))[0];
        return fail('UNDO_CHAIR_TAKEN', { token: x?.tokenNo ?? null, chairNo: x?.chairNo ?? null });
      }
    };
    const lockCheck = (): QueueError | void => {
      if (u.releasedLock && (c.customerActiveElsewhere || otherActiveForCustomer(s, e))) return fail('CUSTOMER_HAS_ACTIVE_ENTRY');
    };
    /** Restore a call with the grace that remained (no chair: calls never bind one). */
    const restoreCall = (x: QueueEntry, v: Partial<QueueEntry>) => {
      x.state = 'NEAR';
      x.calledAt = v.calledAt ?? now;
      x.chairNo = null;
      x.graceExpiredAt = v.graceExpiredAt ?? null;
      setGrace(tx, x, v.graceRemainingMs ?? 0);
    };

    switch (u.kind) {
      case 'DONE': {
        // T18
        if (e.state !== 'COMPLETED') return fail('UNDO_NOT_AVAILABLE');
        const lk = lockCheck() ?? chairGuard() ?? notLatest();
        if (lk) return lk;
        // Back on its own chair if that is still free, else the lowest-numbered free chair.
        const own = chairOf(s, u.chairNo);
        const ch = own && own.active && own.state === 'FREE' ? own : freeChairs(s)[0];
        occupyChair(ch, e);
        e.state = 'SERVING';
        e.servingStartedAt = b.servingStartedAt ?? now;
        e.completedAt = null;
        e.endedAt = null;
        e.activeLock = true;
        // The call that Done triggered (if still only called) is withdrawn with a correction (T5).
        trimCalls(tx, 'UNDO');
        ev(tx, 'UNDONE', e.id, { kind: 'DONE', chairNo: ch.number });
        notifyCustomer(tx, e, 'RATE_VISIT_CANCEL', {}, { collapseKey: `entry:${e.id}:rate`, priority: 'NORMAL' });
        break;
      }
      case 'START': {
        // T19
        if (e.state !== 'SERVING') return fail('UNDO_NOT_AVAILABLE');
        const nl = notLatest();
        if (nl) return nl;
        freeChair(chairOf(s, e.chairNo));
        e.chairNo = null;
        e.servingStartedAt = null;
        e.arrivalTrust = b.arrivalTrust ?? null;
        e.arrivedAt = b.arrivedAt ?? null;
        if (!u.serveNow) {
          // Back to called with the remaining grace.
          restoreCall(e, b);
        } else {
          e.state = (b.state as EntryState) ?? 'NEAR';
          e.sortKey = b.sortKey ?? e.sortKey;
          e.holdUntil = b.holdUntil ?? null;
          e.calledAt = null;
          e.serveNow = false;
          const sn = u.serveNow;
          if (sn.victim === 'EXPIRED' && sn.victimEntryId) {
            const h = findEntry(s, sn.victimEntryId);
            const vb = sn.victimBefore ?? {};
            if (h && h.version === sn.victimVersion && h.state === 'MISSED' && !otherActiveForCustomer(s, h)) {
              restoreCall(h, vb);
              h.missedAt = null;
              h.rejoinUntil = null;
              h.finalisedAt = null;
              h.ownerInitiatedMiss = false;
              h.activeLock = true;
              if (h.missRecorded && !vb.missRecorded) {
                h.missRecorded = false;
                ev(tx, 'MISS_UNRECORDED', h.id, { salonId: s.salonId, customerUserId: h.customerUserId });
              }
              notifyCustomer(tx, h, 'UNDO_CORRECTION', {}, { collapseKey: `entry:${h.id}:turn` });
            }
          }
          // DISPLACED: fillChairs re-calls the first callable entry (normally the one un-called).
        }
        trimCalls(tx, 'UNDO', e.id);
        ev(tx, 'UNDONE', e.id, { kind: 'START', serveNow: !!u.serveNow });
        break;
      }
      case 'NOT_HERE': {
        // T20
        if (e.state !== 'MISSED') return fail('UNDO_NOT_AVAILABLE');
        const lk = lockCheck() ?? chairGuard() ?? notLatest();
        if (lk) return lk;
        restoreCall(e, b);
        e.missedAt = null;
        e.rejoinUntil = null;
        e.finalisedAt = null;
        e.ownerInitiatedMiss = false;
        e.activeLock = true;
        if (e.missRecorded && !b.missRecorded) {
          e.missRecorded = false;
          ev(tx, 'MISS_UNRECORDED', e.id, { salonId: s.salonId, customerUserId: e.customerUserId });
        }
        // The person auto-called in their place (still only called) is un-called with a correction.
        trimCalls(tx, 'UNDO', e.id);
        ev(tx, 'UNDONE', e.id, { kind: 'NOT_HERE' });
        notifyCustomer(tx, e, 'UNDO_CORRECTION', {}, { collapseKey: `entry:${e.id}:turn` });
        break;
      }
      case 'REMOVE': {
        // T21
        if (e.state !== 'REMOVED' || e.removalReason === 'DAY_CLOSED') return fail('UNDO_NOT_AVAILABLE');
        const lk = lockCheck() ?? notLatest();
        if (lk) return lk;
        e.state = (b.state as EntryState) ?? 'NEAR';
        e.sortKey = b.sortKey ?? e.sortKey;
        e.removalReason = null;
        e.endedAt = null;
        e.prevState = null;
        e.prevSortKey = null;
        e.activeLock = b.activeLock ?? true;
        e.holdUntil = b.holdUntil ?? null;
        if (e.state === 'MISSED') {
          e.missedAt = b.missedAt ?? now;
          e.rejoinUntil = b.rejoinUntil ?? now;
          e.finalisedAt = b.finalisedAt ?? null;
          e.ownerInitiatedMiss = b.ownerInitiatedMiss ?? false;
        }
        // The call is restored if a free chair is still unclaimed; otherwise uncalled at that place.
        let restoredCall = false;
        if (b.calledAt != null && e.state === 'NEAR' && openSlots(s) > 0) {
          restoreCall(e, b);
          restoredCall = true;
        }
        ev(tx, 'UNDONE', e.id, { kind: 'REMOVE', restoredCall });
        notifyCustomer(tx, e, 'UNDO_CORRECTION');
        break;
      }
    }
  },

  // Attribute commands --------------------------------------------------------------
  IM_HERE(tx, c) {
    const e = getEntry(tx, c);
    if (isErr(e)) return e;
    if (e.state === 'MISSED' && e.finalisedAt !== null) return fail('MISS_FINALISED');
    if (!(isLineState(e.state) || e.state === 'MISSED')) return fail('INVALID_TRANSITION', { from: e.state, command: 'IM_HERE' });
    const r = classifyArrival(c.fix, tx.s.salonLocation, tx.now, tx.cfg);
    const kept = arrivalConfirmed(e);
    if (!kept) e.arrivalTrust = r.arrival;
    // A missed customer who taps I'm here has come back now: the board keeps an "is back" badge (QUE-02).
    if (e.arrivedAt === null || e.state === 'MISSED') e.arrivedAt = tx.now;
    ev(tx, 'IM_HERE', e.id, { result: r.arrival, reason: r.reason, distanceM: r.distanceM === null ? null : Math.round(r.distanceM), kept });
    if (e.state === 'MISSED') notifyOwner(tx, 'OWNER_MISSED_CUSTOMER_BACK', { token: e.tokenNo });
    else if (!kept && r.arrival === 'UNCONFIRMED') notifyOwner(tx, 'OWNER_IM_HERE_UNCONFIRMED', { token: e.tokenNo });
  },

  CONFIRM_ARRIVAL(tx, c) {
    const e = getEntry(tx, c);
    if (isErr(e)) return e;
    if (!isLineState(e.state)) return fail('INVALID_TRANSITION', { from: e.state, command: 'CONFIRM_ARRIVAL' });
    if (arrivalConfirmed(e)) return fail('ALREADY_CONFIRMED');
    e.arrivalTrust = 'OWNER_CONFIRMED';
    if (e.arrivedAt === null) e.arrivedAt = tx.now;
    ev(tx, 'ARRIVAL_CONFIRMED', e.id);
  },

  NUDGE(tx, c) {
    const e = getEntry(tx, c);
    if (isErr(e)) return e;
    if (e.source !== 'APP') return fail('NUDGE_WALK_IN');
    if (!(isLineState(e.state) || (e.state === 'MISSED' && e.finalisedAt === null))) return fail('INVALID_TRANSITION', { from: e.state, command: 'NUDGE' });
    const gap = tx.cfg['queue.nudge_interval_min'] * MIN;
    if (e.lastNudgeAt !== null && tx.now - e.lastNudgeAt < gap) return fail('NUDGE_TOO_SOON', { retryAt: e.lastNudgeAt + gap });
    e.lastNudgeAt = tx.now;
    ev(tx, 'NUDGED', e.id);
    notifyCustomer(tx, e, 'NUDGE');
  },

  // Day-level commands ---------------------------------------------------------------
  SET_CHAIRS(tx, c) {
    const { s } = tx;
    if (s.status === 'CLOSED') return fail('QUEUE_CLOSED');
    if (!Number.isInteger(c.count) || c.count < 1 || c.count > s.chairsTotal) return fail('CHAIRS_OUT_OF_RANGE', { min: 1, max: s.chairsTotal });
    const active = activeChairsList(s);
    const busy = active.filter((ch) => ch.state === 'BUSY').length;
    if (c.count < busy) return fail('CHAIRS_IN_USE', { busy });
    const from = s.activeChairs;
    if (c.count < active.length) {
      // BR-04: only FREE chairs are switched off (highest number first), never BUSY ones.
      let need = active.length - c.count;
      for (const ch of [...active].sort((a, b) => b.number - a.number)) {
        if (need === 0) break;
        if (ch.state !== 'FREE') continue;
        ch.active = false;
        need--;
      }
      // More outstanding calls than free chairs now: un-call the most recently called (T5, correction).
      trimCalls(tx, 'CHAIR_REMOVED');
    } else if (c.count > active.length) {
      let need = c.count - active.length;
      for (const ch of [...s.chairs].sort((a, b) => a.number - b.number)) {
        if (need === 0) break;
        if (!ch.active) {
          ch.active = true;
          freeChair(ch);
          need--;
        }
      }
    }
    s.activeChairs = s.chairs.filter((ch) => ch.active).length;
    if (from !== s.activeChairs) ev(tx, 'CHAIRS_CHANGED', undefined, { from, to: s.activeChairs });
  },

  START_BREAK(tx, c) {
    const { s } = tx;
    // Allowed while OPEN or CLOSING ("serve remaining" may pause too); see DECISIONS D-15.
    if (s.status === 'CLOSED') return fail('QUEUE_CLOSED');
    if (!(c.until > tx.now) || c.until > s.cutoverAt) return fail('BREAK_INVALID');
    const wasPaused = isPaused(s);
    s.breakUntil = c.until;
    if (!wasPaused) pauseGraceAll(s, () => tx.now);
    ev(tx, 'BREAK_STARTED', undefined, { until: c.until });
    for (const e of s.entries) if (e.state === 'NEAR') notifyCustomer(tx, e, 'BREAK_STARTED', { until: istHm(c.until) });
  },

  END_BREAK(tx) {
    if (!isOnBreak(tx.s)) return fail('NOT_ON_BREAK');
    endBreak(tx);
  },

  SET_ONLINE_JOINS(tx, c) {
    if (tx.s.status === 'CLOSED') return fail('QUEUE_CLOSED');
    if (tx.s.onlineJoins !== c.enabled) {
      tx.s.onlineJoins = c.enabled;
      ev(tx, 'ONLINE_JOINS_CHANGED', undefined, { enabled: c.enabled });
    }
  },

  CLOSE(tx, c) {
    const { s } = tx;
    if (s.status === 'CLOSED') return fail('QUEUE_CLOSED');
    if (tx.actor.kind === 'ADMIN') {
      if (c.mode !== 'NOW') return fail('INVALID_TRANSITION', { mode: c.mode });
      closeDay(tx, 'ADMIN');
      return;
    }
    if (c.mode === 'NOW') {
      closeDay(tx, 'OWNER_NOW');
      return;
    }
    if (s.status === 'CLOSING') return fail('ALREADY_DONE', { status: s.status });
    s.status = 'CLOSING';
    s.closingDeadline = tx.now + tx.cfg['queue.closing_wait_min'] * MIN;
    ev(tx, 'DAY_CLOSING', undefined, { deadline: s.closingDeadline });
  },

  REOPEN(tx, c) {
    const { s } = tx;
    if (s.status !== 'CLOSED') return fail('INVALID_TRANSITION', { status: s.status, command: 'REOPEN' });
    if (tx.now >= s.cutoverAt || s.closeReason === 'CUTOVER') return fail('REOPEN_NOT_ALLOWED');
    if (!SALON_STATUSES_CAN_OPEN.includes(c.salonStatus)) return fail('SALON_SUSPENDED');
    const count = c.activeChairs ?? Math.max(1, s.activeChairs);
    if (!Number.isInteger(count) || count < 1 || count > s.chairsTotal) return fail('CHAIRS_OUT_OF_RANGE', { min: 1, max: s.chairsTotal });
    s.chairs.forEach((ch) => {
      freeChair(ch);
      ch.active = ch.number <= count;
    });
    s.activeChairs = count;
    s.status = 'OPEN';
    s.closedAt = null;
    s.closeReason = null;
    s.closingDeadline = null;
    s.afterHoursNotifiedAt = null;
    s.staleNotifiedAt = null;
    if (c.closesAt !== undefined) s.closesAt = c.closesAt;
    ev(tx, 'DAY_REOPENED', undefined, { activeChairs: count, nextTokenNo: s.nextTokenNo });
  },

  OWNER_PRESENCE() {
    // Presence is recorded for every owner command before dispatch (markPresence).
  },

  TIMER(tx, c) {
    const { s, now, cfg } = tx;
    const e = c.entryId ? findEntry(s, c.entryId) : undefined;
    switch (c.timer) {
      case 'GRACE_EXPIRY': {
        if (!e || !isCalled(e) || e.graceDeadline === null || now < e.graceDeadline || e.graceExpiredAt !== null) return;
        e.graceExpiredAt = now;
        ev(tx, 'GRACE_EXPIRED', e.id, { tokenNo: e.tokenNo });
        if (cfg['queue.auto_miss_on_grace_expiry'] && ownerPresentWithin(s, now, cfg['presence.auto_miss_within_min'])) missEntry(tx, e, 'AUTO');
        return;
      }
      case 'REJOIN_WINDOW_END':
        if (e && e.state === 'MISSED' && e.finalisedAt === null && e.rejoinUntil !== null && now >= e.rejoinUntil) finaliseMiss(tx, e, 'WINDOW_END');
        return;
      case 'PRESENCE_CHECK':
        if (s.status !== 'CLOSED' && !isFrozen(s) && s.presencePingSentAt === null && now - s.ownerLastPresenceAt >= cfg['presence.ping_after_min'] * MIN) {
          s.presencePingSentAt = now;
          ev(tx, 'PRESENCE_PING');
          notifyOwner(tx, 'OWNER_PRESENCE_PING', {}, 'SILENT');
        }
        return;
      case 'STALE_CHECK':
        if (s.staleNotifiedAt === null && isStale(s, now, cfg)) {
          s.staleNotifiedAt = now;
          ev(tx, 'STALE');
          notifyOwner(tx, 'OWNER_STALE_QUEUE', { waiting: lineEntries(s).length }, 'NORMAL');
        }
        return;
      case 'AFTER_HOURS':
        if (s.status === 'OPEN' && s.closesAt !== null && now >= s.closesAt && s.afterHoursNotifiedAt === null) {
          s.afterHoursNotifiedAt = now;
          ev(tx, 'AFTER_HOURS');
          notifyOwner(tx, 'OWNER_OPEN_AFTER_HOURS', {}, 'NORMAL');
        }
        return;
      case 'AUTO_CLOSE':
        if (s.status !== 'CLOSED' && s.closesAt !== null && now >= s.closesAt && now - s.lastOwnerActionAt >= cfg['queue.auto_close_idle_min'] * MIN) closeDay(tx, 'AUTO_CLOSE');
        return;
      // BREAK_END and CUTOVER are applied by settle(); CLOSING_DEADLINE by the closing check;
      // EARLIEST_CALL / HOLD_END only need fillChairs. All run in every commit cycle.
      default:
        return;
    }
  },

  SYNC() {
    // Re-run the commit cycle (config change, sweeper tick).
  },
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Apply one command under the QueueDay lock. Pure: the input snapshot is never mutated.
 * Returns the next snapshot plus events / timers / notifications to publish after commit,
 * or a typed QueueError (nothing changes).
 */
export function applyCommand(snapshot: QueueDaySnapshot, command: QueueCommand, ctx: EngineContext): CommandResult {
  if (!ACTORS[command.type]?.includes(ctx.actor.kind)) return fail('FORBIDDEN_ACTOR', { command: command.type, actor: ctx.actor.kind });
  const originalJson = JSON.stringify(snapshot);
  const s = clone(snapshot);
  const tx: Tx = { s, now: ctx.now, cfg: ctx.config, actor: ctx.actor, events: [], notes: [], calls: [], created: new Set(), newUndo: null };

  if (ctx.actor.kind === 'OWNER') markPresence(tx);
  settle(tx);
  // Prune undo records (kept 60 s past expiry so a late tap gets UNDO_EXPIRED, not UNDO_NOT_AVAILABLE).
  s.undos = s.undos.filter((u) => tx.now <= u.expiresAt + 60_000);

  const handler = H[command.type] as Handler<QueueCommandType>;
  const err = handler(tx, command as never);
  if (err) return err;

  if (ctx.actor.kind === 'OWNER' && !NON_ACTION.has(command.type)) {
    s.lastOwnerActionAt = Math.max(s.lastOwnerActionAt, tx.now);
    s.staleNotifiedAt = null;
  }
  // A successful Undo is now the latest transition: nothing older can be undone after it (BR-12).
  if (command.type === 'UNDO') s.undos = [];
  if (tx.newUndo) s.undos.push(tx.newUndo);

  fillChairs(tx);
  // BR-12 chair guard: remember whom this action's freed chair went to.
  if (tx.newUndo) tx.newUndo.autoCalled = [...tx.calls];
  applyNearRule(tx);
  checkClosing(tx);
  s.autoCall = tx.cfg['queue.auto_call'];

  if (JSON.stringify(s) === originalJson && tx.events.length === 0 && tx.notes.length === 0) {
    return { ok: true, snapshot, events: [], timers: computeTimers(snapshot, ctx.config), notifications: [], noop: true };
  }

  // Bump the version of every entry that changed.
  const before = new Map(snapshot.entries.map((e) => [e.id, JSON.stringify(e)]));
  for (const e of s.entries) {
    const prev = before.get(e.id);
    if (prev === undefined || prev !== JSON.stringify(e)) e.version += 1;
  }
  s.lastCommitCalls = tx.calls;
  s.updatedAt = tx.now;
  s.version += 1;
  if (tx.newUndo) {
    const u = tx.newUndo;
    u.entryVersion = findEntry(s, u.entryId)?.version ?? -1;
    if (u.serveNow?.victimEntryId) u.serveNow.victimVersion = findEntry(s, u.serveNow.victimEntryId)?.version ?? null;
  }

  const violations = checkInvariants(s);
  if (violations.length) return fail('INVARIANT_VIOLATION', { violations: violations.map((v) => `${v.code}: ${v.message}`).join('; ') });

  const ok: CommandOk = {
    ok: true,
    snapshot: s,
    events: tx.events,
    timers: computeTimers(s, ctx.config),
    notifications: tx.notes,
    noop: false,
  };
  if (tx.newUndo) ok.undo = { id: tx.newUndo.id, expiresAt: tx.newUndo.expiresAt };
  return ok;
}

/** Open today's queue (QUE-01, BR-01): only the owner opens; it never auto-opens from hours. */
export function openQueueDay(input: OpenQueueDayInput, ctx: EngineContext): CommandResult {
  if (ctx.actor.kind !== 'OWNER') return fail('FORBIDDEN_ACTOR', { command: 'OPEN', actor: ctx.actor.kind });
  if (!SALON_STATUSES_CAN_OPEN.includes(input.salonStatus)) return fail('SALON_SUSPENDED');
  if (!Number.isInteger(input.chairsTotal) || input.chairsTotal < 1 || input.chairsTotal > 20) return fail('CHAIRS_OUT_OF_RANGE', { min: 1, max: 20 });
  if (!Number.isInteger(input.activeChairs) || input.activeChairs < 1 || input.activeChairs > input.chairsTotal) {
    return fail('CHAIRS_OUT_OF_RANGE', { min: 1, max: input.chairsTotal });
  }
  if (ctx.now >= input.cutoverAt) return fail('QUEUE_CLOSED');
  const now = ctx.now;
  const s: QueueDaySnapshot = {
    id: input.id,
    salonId: input.salonId,
    salonType: input.salonType,
    salonLocation: { ...input.salonLocation },
    businessDate: input.businessDate,
    status: 'OPEN',
    onlineJoins: true,
    breakUntil: null,
    chairsTotal: input.chairsTotal,
    activeChairs: input.activeChairs,
    chairs: Array.from({ length: input.chairsTotal }, (_, i) => ({ number: i + 1, active: i < input.activeChairs, state: 'FREE' as const, entryId: null })),
    entries: [],
    nextTokenNo: 1,
    ownerLastPresenceAt: now,
    frozenSince: null,
    presencePingSentAt: null,
    lastOwnerActionAt: now,
    staleNotifiedAt: null,
    openedAt: now,
    closesAt: input.closesAt,
    afterHoursNotifiedAt: null,
    cutoverAt: input.cutoverAt,
    closingDeadline: null,
    closedAt: null,
    closeReason: null,
    undos: [],
    lastCommitCalls: [],
    autoCall: ctx.config['queue.auto_call'],
    updatedAt: now,
    version: 1,
  };
  const events: QueueEvent[] = [{ type: 'DAY_OPENED', at: now, actor: 'OWNER', data: { activeChairs: input.activeChairs, closedDay: input.closesAt === null } }];
  return { ok: true, snapshot: s, events, timers: computeTimers(s, ctx.config), notifications: [], noop: false };
}

/** Which commands the engine accepts, by actor (for API guards and docs). */
export const COMMAND_ACTORS = ACTORS;
