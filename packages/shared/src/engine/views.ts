/**
 * Read projections of a QueueDay snapshot for sockets and REST (QUE-02, CUS-02, DSC-01).
 * Personal data (names) is passed in by the API; the snapshot itself carries none except the
 * walk-in name / note, which are purged at close.
 */
import type { ConfigValues } from '../config/catalogue';
import { customerWaitWindow, etaForNewJoin } from '../eta';
import type { BoardEntryRow, CustomerBanner, CustomerEntryView, OwnerBoardView, PublicQueueSummary, SalonCardStatus } from '../schemas';
import type { Millis, SalonStatus } from '../types';
import { arrivalConfirmed, calledEntries, compareLine, graceExpired, isActiveEntry, isCallable, isCalled, isFrozen, isHeld, isLineState, isStale, lineEntries, openSlots, ownerNotResponding } from './line';
import type { QueueDaySnapshot, QueueEntry } from './types';

export interface BoardOptions {
  /** Customer display names by userId (owner board only; never phone numbers, BR-22). */
  displayNames?: Record<string, string>;
  /** Count-only 30-day miss badge per customer (L3). */
  missCounts?: Record<string, number>;
  privacyBoard?: boolean;
  /** Has the customer another active entry elsewhere (disables Restore). */
  activeElsewhere?: Record<string, boolean>;
}

/** First grapheme + "." for the privacy board. */
export function initialOf(name: string): string {
  const first = Array.from(name.trim())[0];
  return first ? `${first.toUpperCase()}.` : '';
}

function label(e: QueueEntry, o: BoardOptions): string | null {
  const name = e.source === 'WALK_IN' ? e.walkInName : e.customerUserId ? o.displayNames?.[e.customerUserId] ?? null : null;
  if (!name) return null;
  return o.privacyBoard ? initialOf(name) : name;
}

function row(s: QueueDaySnapshot, e: QueueEntry, now: Millis, cfg: ConfigValues, o: BoardOptions, position: number | null): BoardEntryRow {
  const finalised = e.state === 'MISSED' ? e.finalisedAt !== null : false;
  const elsewhere = e.customerUserId ? !!o.activeElsewhere?.[e.customerUserId] : false;
  const otherHere = !!e.customerUserId && s.entries.some((x) => x.id !== e.id && x.customerUserId === e.customerUserId && isActiveEntry(x));
  return {
    id: e.id,
    token: e.tokenNo,
    version: e.version,
    source: e.source,
    label: label(e, o),
    partySize: e.partySize,
    serviceIds: e.serviceIds,
    note: e.note,
    state: e.state,
    called: isCalled(e),
    chairNo: e.chairNo,
    position,
    callable: isLineState(e.state) && isCallable(e, now) && !isHeld(e, now),
    heldUntil: isHeld(e, now) ? e.holdUntil : null,
    arrival: e.arrivalTrust,
    trust: e.trust,
    badges: {
      imHereUnconfirmed: e.arrivalTrust === 'UNCONFIRMED',
      locationNotConfirmed: e.source === 'APP' && e.trust === 'APPROXIMATE' && !arrivalConfirmed(e),
      missCount30d: e.customerUserId ? o.missCounts?.[e.customerUserId] ?? 0 : 0,
      backAfterMiss: e.state === 'MISSED' && e.missedAt !== null && e.arrivedAt !== null && e.arrivedAt >= e.missedAt,
    },
    joinedAt: e.joinedAt,
    calledAt: isCalled(e) ? e.calledAt : null,
    graceDeadline: e.graceDeadline,
    graceRemainingMs: e.graceRemainingMs,
    graceExpired: graceExpired(e, now),
    missedAt: e.missedAt,
    rejoinUntil: e.rejoinUntil,
    finalised,
    rejoinUsed: e.rejoinCount >= 1,
    canRestore:
      e.state === 'REMOVED' &&
      s.status !== 'CLOSED' &&
      e.removalReason !== 'DAY_CLOSED' &&
      e.removalReason !== 'WALKED_OUT' &&
      (e.prevState === 'WAITING' || e.prevState === 'NEAR') &&
      !elsewhere &&
      !otherHere,
    canNudge:
      e.source === 'APP' &&
      (isLineState(e.state) || (e.state === 'MISSED' && !finalised)) &&
      (e.lastNudgeAt === null || now - e.lastNudgeAt >= cfg['queue.nudge_interval_min'] * 60_000),
    removalReason: e.removalReason,
    leftReason: e.leftReason,
    autoCompleted: e.autoCompleted,
    endedAt: e.endedAt,
    startedAt: e.state === 'SERVING' ? e.servingStartedAt : null,
  };
}

/** The owner board (QUE-02). */
export function ownerBoardView(s: QueueDaySnapshot, now: Millis, cfg: ConfigValues, o: BoardOptions = {}): OwnerBoardView {
  const line = lineEntries(s);
  const waiting = line.map((e, i) => row(s, e, now, cfg, o, i + 1));
  const upNext = waiting.find((r) => !r.called && r.callable) ?? null;
  const missed = s.entries
    .filter((e) => e.state === 'MISSED')
    .sort((a, b) => (b.missedAt ?? 0) - (a.missedAt ?? 0))
    .map((e) => row(s, e, now, cfg, o, null));
  const doneRemoved = s.entries
    .filter((e) => e.state === 'COMPLETED' || e.state === 'REMOVED' || e.state === 'LEFT')
    .sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))
    .map((e) => row(s, e, now, cfg, o, null));
  const serving = s.entries
    .filter((e) => e.state === 'SERVING')
    .sort((a, b) => (a.chairNo ?? 0) - (b.chairNo ?? 0))
    .map((e) => row(s, e, now, cfg, o, null));
  // Chairs are FREE or BUSY only (no reservations); a BUSY chair shows who is in it.
  const chairs = [...s.chairs]
    .sort((a, b) => a.number - b.number)
    .map((c) => {
      const e = c.state === 'BUSY' && c.entryId ? s.entries.find((x) => x.id === c.entryId) : undefined;
      return {
        number: c.number,
        active: c.active,
        state: c.state,
        entryId: e ? e.id : null,
        token: e?.tokenNo ?? null,
        label: e ? label(e, o) : null,
        partySize: e?.partySize ?? null,
        since: e ? e.servingStartedAt : null,
      };
    });
  // Outstanding calls (oldest call first), shown in "Up next" with their grace countdown.
  const called = calledEntries(s).map((e) => waiting.find((r) => r.id === e.id)!);
  // BR-12: only the latest transition can be undone, so at most one snackbar is offered.
  const latest = s.undos[s.undos.length - 1];
  const latestEntry = latest ? s.entries.find((x) => x.id === latest.entryId) : undefined;
  const undos =
    latest && latestEntry && now <= latest.expiresAt && latestEntry.version === latest.entryVersion
      ? [{ id: latest.id, kind: latest.kind, token: latestEntry.tokenNo, expiresAt: latest.expiresAt }]
      : [];
  return {
    queueDayId: s.id,
    salonId: s.salonId,
    businessDate: s.businessDate,
    status: s.status,
    closeReason: s.closeReason,
    version: s.version,
    serverTime: now,
    onlineJoins: s.onlineJoins,
    breakUntil: s.breakUntil,
    frozen: isFrozen(s),
    stale: isStale(s, now, cfg),
    autoCall: cfg['queue.auto_call'],
    privacyBoard: !!o.privacyBoard,
    activeChairs: s.activeChairs,
    chairsTotal: s.chairsTotal,
    closesAt: s.closesAt,
    cutoverAt: s.cutoverAt,
    closingDeadline: s.closingDeadline,
    counters: {
      waiting: line.length,
      serving: s.entries.filter((e) => e.state === 'SERVING').length,
      done: s.entries.filter((e) => e.state === 'COMPLETED').length,
      missed: s.entries.filter((e) => e.state === 'MISSED').length,
      inLine: line.length,
      people: line.reduce((n, e) => n + e.partySize, 0),
    },
    chairs,
    openChairs: Math.max(0, openSlots(s)),
    called,
    upNext,
    waiting,
    missed,
    doneRemoved,
    serving,
    undos,
  };
}

/** Discovery card / salon status (DSC-01). Pass `queueDay` = today's snapshot or null. */
export function salonCardStatus(queueDay: QueueDaySnapshot | null, salonStatus: SalonStatus, now: Millis, cfg: ConfigValues): SalonCardStatus {
  if (salonStatus === 'SUSPENDED' || salonStatus === 'ARCHIVED') return 'CLOSED';
  if (!queueDay) return 'NOT_OPENED_TODAY';
  if (queueDay.status === 'CLOSED') return 'CLOSED';
  if (queueDay.status === 'CLOSING') return 'CLOSING';
  if (ownerNotResponding(queueDay, now, cfg) || isFrozen(queueDay)) return 'NOT_RESPONDING';
  if (queueDay.breakUntil !== null) return 'ON_BREAK';
  if (!queueDay.onlineJoins || !cfg['queue.remote_join.enabled']) return 'ONLINE_JOINS_OFF';
  return 'OPEN';
}

/** Public summary (room `salon:<id>:public`, Explore card, salon detail "today"). */
export function publicQueueSummary(queueDay: QueueDaySnapshot | null, salonId: string, salonStatus: SalonStatus, now: Millis, cfg: ConfigValues): PublicQueueSummary {
  const status = salonCardStatus(queueDay, salonStatus, now, cfg);
  if (!queueDay || queueDay.status === 'CLOSED') {
    return { salonId, queueDayId: queueDay?.id ?? null, status, inLine: 0, people: 0, waitLowMin: null, waitHighMin: null, breakUntil: null, stale: false, onlineJoinsOpen: false, version: queueDay?.version ?? 0 };
  }
  const line = lineEntries(queueDay);
  const eta = etaForNewJoin(queueDay, now, cfg);
  return {
    salonId,
    queueDayId: queueDay.id,
    status,
    inLine: line.length,
    people: line.reduce((n, e) => n + e.partySize, 0),
    waitLowMin: cfg['eta.show'] ? eta.lowMin : null,
    waitHighMin: cfg['eta.show'] ? eta.highMin : null,
    breakUntil: queueDay.breakUntil,
    stale: isStale(queueDay, now, cfg),
    onlineJoinsOpen: status === 'OPEN',
    version: queueDay.version,
  };
}

/** My queue (CUS-02) for one entry. */
export function customerEntryView(s: QueueDaySnapshot, entryId: string, now: Millis, cfg: ConfigValues): CustomerEntryView | null {
  const e = s.entries.find((x) => x.id === entryId);
  if (!e) return null;
  const inLine = isLineState(e.state);
  const line = lineEntries(s);
  const ahead = inLine ? line.filter((x) => compareLine(x, e) < 0) : [];
  const win = inLine ? customerWaitWindow(s, e, now, cfg) : null;
  const banners: CustomerBanner[] = [];
  if (s.status !== 'CLOSED' && (isFrozen(s) || ownerNotResponding(s, now, cfg))) banners.push('NOT_RESPONDING');
  if (s.breakUntil !== null) banners.push('BREAK');
  if (isStale(s, now, cfg)) banners.push('STALE');
  if (e.arrivalTrust === 'UNCONFIRMED' && !isCallable(e, now)) banners.push('ARRIVAL_UNCONFIRMED');
  const finalised = e.state === 'MISSED' && e.finalisedAt !== null;
  return {
    entryId: e.id,
    queueDayId: s.id,
    salonId: s.salonId,
    businessDate: s.businessDate,
    token: e.tokenNo,
    state: e.state,
    called: isCalled(e),
    chairNo: e.chairNo,
    position: inLine ? ahead.length + 1 : null,
    aheadEntries: ahead.length,
    aheadPeople: ahead.reduce((n, x) => n + x.partySize, 0),
    waitFrom: win && cfg['eta.show'] && !isCalled(e) ? win.from : null,
    waitTo: win && cfg['eta.show'] && !isCalled(e) ? win.to : null,
    arriveBy: win?.arriveBy ?? null,
    graceDeadline: e.graceDeadline,
    graceRemainingMs: e.graceRemainingMs,
    arrival: e.arrivalTrust,
    trust: e.trust,
    missedAt: e.missedAt,
    rejoinUntil: e.rejoinUntil,
    finalised,
    canLeave: inLine,
    canGiveUp: e.state === 'MISSED' && !finalised,
    canImHere: inLine || (e.state === 'MISSED' && !finalised),
    banners,
    breakUntil: s.breakUntil,
    removalReason: e.removalReason,
    leftReason: e.leftReason,
    autoCompleted: e.autoCompleted,
    version: e.version,
    updatedAt: s.updatedAt,
  };
}
