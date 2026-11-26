/** Test harness for the queue engine (not part of the build). */
import { expect } from 'vitest';
import { defaultConfig } from '../config/resolve';
import type { ConfigValues } from '../config/catalogue';
import { applyCommand, openQueueDay } from '../engine/engine';
import { checkInvariants, checkTransitionInvariants } from '../engine/invariants';
import type { Actor, CommandOk, CommandResult, JoinFacts, QueueCommand, QueueDaySnapshot, QueueEntry, QueueError, TimerKind } from '../engine/types';
import { businessDayEnd, istInstant } from '../time';
import type { LatLng, LocationFix } from '../types';

export const MIN = 60_000;
export const SEC = 1000;
/** Sunday 7 Mar 2027, 10:00 IST (Eid eve week; a Sunday-morning peak). */
export const BUSINESS_DATE = '2027-03-07';
export const T0 = istInstant(BUSINESS_DATE, '10:00');
export const SALON: LatLng = { lat: 22.5176, lng: 88.3653 };

export const OWNER: Actor = { kind: 'OWNER', userId: 'owner-1', deviceId: 'dev-a' };
export const OWNER_B: Actor = { kind: 'OWNER', userId: 'owner-1', deviceId: 'dev-b' };
export const SYSTEM: Actor = { kind: 'SYSTEM' };
export const ADMIN: Actor = { kind: 'ADMIN', adminId: 'admin-1' };
export const cust = (userId: string): Actor => ({ kind: 'CUSTOMER', userId });

export function facts(over: Partial<JoinFacts> = {}): JoinFacts {
  return {
    salonStatus: 'VERIFIED',
    salonTypeEnabled: true,
    zoneEnabled: true,
    customerHasActiveEntry: false,
    restrictedUntil: null,
    joinsLast24h: 0,
    lastJoinAtThisSalon: null,
    servicesQueueable: true,
    ...over,
  };
}

/** A fix `distanceM` due north of the salon. */
export function fixAt(distanceM: number, now: number, accuracyM = 20, mock = false, from: LatLng = SALON): LocationFix {
  return { lat: from.lat + distanceM / 111_320, lng: from.lng, accuracyM, takenAt: now, mock };
}

export interface HarnessOptions {
  chairs?: number;
  activeChairs?: number;
  cfg?: Partial<ConfigValues>;
  closesAt?: number | null;
  now?: number;
  /** Send an owner heartbeat after every time advance (default true; real apps beat every 60 s). */
  heartbeat?: boolean;
}

export class Harness {
  s: QueueDaySnapshot;
  now: number;
  cfg: ConfigValues;
  last: CommandOk | null = null;
  heartbeat: boolean;
  private seq = 0;

  constructor(o: HarnessOptions = {}) {
    this.now = o.now ?? T0;
    this.heartbeat = o.heartbeat ?? true;
    this.cfg = defaultConfig(o.cfg);
    const r = openQueueDay(
      {
        id: 'qd-1',
        salonId: 'salon-1',
        salonType: 'MALE',
        salonLocation: SALON,
        salonStatus: 'VERIFIED',
        businessDate: BUSINESS_DATE,
        chairsTotal: o.chairs ?? 1,
        activeChairs: o.activeChairs ?? o.chairs ?? 1,
        closesAt: o.closesAt === undefined ? istInstant(BUSINESS_DATE, '21:00') : o.closesAt,
        cutoverAt: businessDayEnd(BUSINESS_DATE, '04:00'),
      },
      { now: this.now, config: this.cfg, actor: OWNER },
    );
    if (!r.ok) throw new Error(r.code);
    this.s = r.snapshot;
  }

  advance(ms: number): this {
    this.now += ms;
    if (this.heartbeat && ms > 0) this.ok({ type: 'OWNER_PRESENCE', source: 'HEARTBEAT' }, { kind: 'OWNER', userId: 'owner-1', deviceId: 'dev-a' });
    return this;
  }
  min(n: number): this {
    return this.advance(n * MIN);
  }
  sec(n: number): this {
    return this.advance(n * SEC);
  }

  /** Apply a command; on success adopt the snapshot after independent invariant checks. */
  run(cmd: QueueCommand, actor: Actor = OWNER): CommandResult {
    const before = JSON.stringify(this.s);
    const r = applyCommand(this.s, cmd, { now: this.now, config: this.cfg, actor });
    expect(JSON.stringify(this.s)).toBe(before); // purity: input never mutated
    if (r.ok) {
      expect(checkInvariants(r.snapshot)).toEqual([]);
      expect(checkTransitionInvariants(this.s, r.snapshot)).toEqual([]);
      this.s = r.snapshot;
      this.last = r;
    }
    return r;
  }

  ok(cmd: QueueCommand, actor: Actor = OWNER): CommandOk {
    const r = this.run(cmd, actor);
    if (!r.ok) throw new Error(`expected ok for ${cmd.type}, got ${r.code} ${JSON.stringify(r.details ?? {})}`);
    return r;
  }

  err(cmd: QueueCommand, actor: Actor = OWNER): QueueError {
    const r = this.run(cmd, actor);
    if (r.ok) throw new Error(`expected an error for ${cmd.type}`);
    return r;
  }

  walkIn(over: Partial<Extract<QueueCommand, { type: 'WALK_IN' }>> = {}): string {
    const id = over.entryId ?? `w${++this.seq}`;
    this.ok({ type: 'WALK_IN', entryId: id, durationMin: 20, ...over });
    return id;
  }

  join(userId: string, distanceM: number | null = 0, over: Partial<Extract<QueueCommand, { type: 'JOIN' }>> = {}, accuracyM = 20): string {
    const id = over.entryId ?? `a${++this.seq}`;
    this.ok(
      {
        type: 'JOIN',
        entryId: id,
        customerUserId: userId,
        partySize: 1,
        serviceIds: [],
        durationMin: 20,
        fix: distanceM === null ? null : fixAt(distanceM, this.now, accuracyM),
        notificationsOk: true,
        facts: facts(),
        ...over,
      },
      cust(userId),
    );
    return id;
  }

  timer(timer: TimerKind, entryId?: string): CommandOk {
    return this.ok({ type: 'TIMER', timer, entryId }, SYSTEM);
  }

  e(id: string): QueueEntry {
    const e = this.s.entries.find((x) => x.id === id);
    if (!e) throw new Error(`no entry ${id}`);
    return e;
  }
  chair(n: number) {
    return this.s.chairs.find((c) => c.number === n)!;
  }
  /** Called (NEAR with an outstanding call). Calls never bind a chair. */
  called(id: string): boolean {
    const e = this.e(id);
    return e.state === 'NEAR' && e.calledAt !== null;
  }
  /** Chair states in number order, e.g. ['BUSY', 'FREE']. */
  chairStates(): string[] {
    return [...this.s.chairs].sort((a, b) => a.number - b.number).map((c) => c.state);
  }
  /** Entry ids in line order. */
  line(): string[] {
    return this.s.entries
      .filter((e) => e.state === 'WAITING' || e.state === 'NEAR')
      .sort((a, b) => a.sortKey - b.sortKey || a.tokenNo - b.tokenNo)
      .map((e) => e.id);
  }
  notes(type: string) {
    return (this.last?.notifications ?? []).filter((n) => n.type === type);
  }
  events(type: string) {
    return (this.last?.events ?? []).filter((n) => n.type === type);
  }
  undoId(): string {
    const u = this.s.undos[this.s.undos.length - 1];
    if (!u) throw new Error('no undo');
    return u.id;
  }
}
