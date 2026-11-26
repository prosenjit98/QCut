/**
 * Property-based tests (BR-03): random command sequences — including duplicates, concurrent Dones
 * from two devices, timer races, owner silence and restarts (JSON round-trip) — must never break
 * I1–I8 or the transition table, and the engine must stay pure and live.
 *
 * PRD v0.5 chair rule (a chair is never reserved; whichever chair is free takes the next person):
 * every committed command is also checked against the command-level semantics in `semantics()`.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { defaultConfig } from '../config/resolve';
import type { ConfigValues } from '../config/catalogue';
import { businessDayEnd, istInstant } from '../time';
import { BUSINESS_DATE, facts, fixAt, SALON, T0 } from '../test/kit';
import { applyCommand, openQueueDay } from './engine';
import { checkInvariants, checkTransitionInvariants } from './invariants';
import { calledEntries, freeChairs, graceExpired, isCalled, isLineState, nextCallable, openSlots } from './line';
import { computeTimers, dueTimers } from './timers';
import type { Actor, QueueCommand, QueueDaySnapshot, TimerKind } from './types';

const MIN = 60_000;
const OWNER_A: Actor = { kind: 'OWNER', userId: 'o', deviceId: 'A' };
const OWNER_B: Actor = { kind: 'OWNER', userId: 'o', deviceId: 'B' };
const SYSTEM: Actor = { kind: 'SYSTEM' };
const USERS = ['u0', 'u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7'];
const TIMER_KINDS: TimerKind[] = ['EARLIEST_CALL', 'HOLD_END', 'GRACE_EXPIRY', 'REJOIN_WINDOW_END', 'BREAK_END', 'PRESENCE_CHECK', 'STALE_CHECK', 'CLOSING_DEADLINE', 'AFTER_HOURS', 'AUTO_CLOSE', 'CUTOVER'];

type Op =
  | { op: 'join'; user: number; dist: number | null; acc: number; party: number }
  | { op: 'walkIn'; party: number }
  | { op: 'entry'; kind: 'START' | 'DONE' | 'RETURN_TO_LINE' | 'WALKED_OUT' | 'NOT_HERE' | 'BACK_IN_LINE' | 'RECALL_NOW' | 'REMOVE' | 'RESTORE' | 'CONFIRM_ARRIVAL' | 'NUDGE'; pick: number; chair: number | null; deviceB: boolean }
  | { op: 'customer'; kind: 'LEAVE' | 'GIVE_UP' | 'IM_HERE'; pick: number; near: boolean }
  | { op: 'callNext' }
  | { op: 'undo'; pick: number }
  | { op: 'chairs'; n: number }
  | { op: 'break'; min: number }
  | { op: 'endBreak' }
  | { op: 'joins'; on: boolean }
  | { op: 'close'; now: boolean }
  | { op: 'reopen'; n: number }
  | { op: 'presence' }
  | { op: 'timer'; kind: number; pick: number }
  | { op: 'dueTimers' }
  | { op: 'sync' }
  | { op: 'doneAll' }
  | { op: 'duplicate' }
  | { op: 'restart' }
  | { op: 'adminRemove'; pick: number }
  | { op: 'deleteAccount'; pick: number };

const entryKinds = ['START', 'DONE', 'RETURN_TO_LINE', 'WALKED_OUT', 'NOT_HERE', 'BACK_IN_LINE', 'RECALL_NOW', 'REMOVE', 'RESTORE', 'CONFIRM_ARRIVAL', 'NUDGE'] as const;

const opArb: fc.Arbitrary<Op> = fc.oneof(
  { weight: 6, arbitrary: fc.record({ op: fc.constant('join' as const), user: fc.nat(USERS.length - 1), dist: fc.oneof(fc.constant(null), fc.constantFrom(0, 150, 1200, 3000, 5500, 9000)), acc: fc.constantFrom(15, 120, 900), party: fc.integer({ min: 1, max: 4 }) }) },
  { weight: 5, arbitrary: fc.record({ op: fc.constant('walkIn' as const), party: fc.integer({ min: 1, max: 3 }) }) },
  { weight: 14, arbitrary: fc.record({ op: fc.constant('entry' as const), kind: fc.constantFrom(...entryKinds), pick: fc.nat(40), chair: fc.option(fc.integer({ min: 1, max: 4 }), { nil: null }), deviceB: fc.boolean() }) },
  { weight: 4, arbitrary: fc.record({ op: fc.constant('customer' as const), kind: fc.constantFrom('LEAVE' as const, 'GIVE_UP' as const, 'IM_HERE' as const), pick: fc.nat(40), near: fc.boolean() }) },
  { weight: 1, arbitrary: fc.constant({ op: 'callNext' as const }) },
  { weight: 3, arbitrary: fc.record({ op: fc.constant('undo' as const), pick: fc.nat(5) }) },
  { weight: 1, arbitrary: fc.record({ op: fc.constant('chairs' as const), n: fc.integer({ min: 0, max: 5 }) }) },
  { weight: 1, arbitrary: fc.record({ op: fc.constant('break' as const), min: fc.integer({ min: -5, max: 40 }) }) },
  { weight: 1, arbitrary: fc.constant({ op: 'endBreak' as const }) },
  { weight: 1, arbitrary: fc.record({ op: fc.constant('joins' as const), on: fc.boolean() }) },
  { weight: 1, arbitrary: fc.record({ op: fc.constant('close' as const), now: fc.boolean() }) },
  { weight: 1, arbitrary: fc.record({ op: fc.constant('reopen' as const), n: fc.integer({ min: 1, max: 4 }) }) },
  { weight: 3, arbitrary: fc.constant({ op: 'presence' as const }) },
  { weight: 3, arbitrary: fc.record({ op: fc.constant('timer' as const), kind: fc.nat(TIMER_KINDS.length - 1), pick: fc.nat(40) }) },
  { weight: 3, arbitrary: fc.constant({ op: 'dueTimers' as const }) },
  { weight: 1, arbitrary: fc.constant({ op: 'sync' as const }) },
  { weight: 2, arbitrary: fc.constant({ op: 'doneAll' as const }) },
  { weight: 2, arbitrary: fc.constant({ op: 'duplicate' as const }) },
  { weight: 1, arbitrary: fc.constant({ op: 'restart' as const }) },
  { weight: 1, arbitrary: fc.record({ op: fc.constant('adminRemove' as const), pick: fc.nat(40) }) },
  { weight: 1, arbitrary: fc.record({ op: fc.constant('deleteAccount' as const), pick: fc.nat(40) }) },
);

const dtArb = fc.oneof({ weight: 4, arbitrary: fc.constant(0) }, { weight: 4, arbitrary: fc.integer({ min: 1_000, max: 90_000 }) }, { weight: 2, arbitrary: fc.integer({ min: 1, max: 15 }).map((m) => m * MIN) });

const cfgArb = fc.record({
  'queue.auto_call': fc.boolean(),
  'queue.auto_miss_on_grace_expiry': fc.boolean(),
  'queue.missed_grace_min': fc.constantFrom(2, 5, 10),
  'queue.rejoin_window_min': fc.constantFrom(0, 10, 60),
  'queue.rejoin_after': fc.constantFrom(0, 2, 5),
  'queue.party_size_max': fc.constantFrom(1, 3),
  'feedback.enabled': fc.boolean(),
});
const setupArb = fc.record({ chairsTotal: fc.integer({ min: 1, max: 4 }), active: fc.integer({ min: 1, max: 4 }), closesAt: fc.constantFrom<string | null>('12:00', '21:00', null) });

interface World {
  s: QueueDaySnapshot;
  now: number;
  cfg: ConfigValues;
  last: { cmd: QueueCommand; actor: Actor } | null;
  seq: number;
  okCount: number;
  calls: string[];
}

function open(setup: { chairsTotal: number; active: number; closesAt: string | null }, cfg: ConfigValues): QueueDaySnapshot {
  const r = openQueueDay(
    {
      id: 'qd',
      salonId: 'salon',
      salonType: 'UNISEX',
      salonLocation: SALON,
      salonStatus: 'VERIFIED',
      businessDate: BUSINESS_DATE,
      chairsTotal: setup.chairsTotal,
      activeChairs: Math.min(setup.active, setup.chairsTotal),
      closesAt: setup.closesAt ? istInstant(BUSINESS_DATE, setup.closesAt) : null,
      cutoverAt: businessDayEnd(BUSINESS_DATE, '04:00'),
    },
    { now: T0, config: cfg, actor: OWNER_A },
  );
  if (!r.ok) throw new Error(r.code);
  return r.snapshot;
}

function pickEntry(w: World, n: number) {
  const es = w.s.entries;
  return es.length ? es[n % es.length] : undefined;
}

/** Turn an abstract op into zero or more concrete commands against the current snapshot. */
function concretise(w: World, o: Op): { cmd: QueueCommand; actor: Actor }[] {
  switch (o.op) {
    case 'join':
      return [
        {
          cmd: {
            type: 'JOIN',
            entryId: `j${++w.seq}`,
            customerUserId: USERS[o.user],
            partySize: o.party,
            serviceIds: [],
            durationMin: 20,
            fix: o.dist === null ? null : fixAt(o.dist, w.now, o.acc),
            notificationsOk: true,
            facts: facts(),
          },
          actor: { kind: 'CUSTOMER', userId: USERS[o.user] },
        },
      ];
    case 'walkIn':
      return [{ cmd: { type: 'WALK_IN', entryId: `w${++w.seq}`, durationMin: 15, partySize: o.party }, actor: OWNER_A }];
    case 'entry': {
      const e = pickEntry(w, o.pick);
      if (!e) return [];
      const actor = o.deviceB ? OWNER_B : OWNER_A;
      if (o.kind === 'START') return [{ cmd: { type: 'START', entryId: e.id, ...(o.chair ? { chairNo: o.chair } : {}) }, actor }];
      return [{ cmd: { type: o.kind, entryId: e.id } as QueueCommand, actor }];
    }
    case 'customer': {
      const e = pickEntry(w, o.pick);
      if (!e || !e.customerUserId) return [];
      const actor: Actor = { kind: 'CUSTOMER', userId: e.customerUserId };
      if (o.kind === 'IM_HERE') return [{ cmd: { type: 'IM_HERE', entryId: e.id, fix: fixAt(o.near ? 100 : 2500, w.now, 30) }, actor }];
      return [{ cmd: { type: o.kind, entryId: e.id }, actor }];
    }
    case 'callNext':
      return [{ cmd: { type: 'CALL_NEXT' }, actor: OWNER_A }];
    case 'undo': {
      const u = w.s.undos[w.s.undos.length - 1 - (o.pick % Math.max(1, w.s.undos.length))];
      return [{ cmd: { type: 'UNDO', undoId: u?.id ?? 'bogus' }, actor: OWNER_B }];
    }
    case 'chairs':
      return [{ cmd: { type: 'SET_CHAIRS', count: o.n }, actor: OWNER_A }];
    case 'break':
      return [{ cmd: { type: 'START_BREAK', until: w.now + o.min * MIN }, actor: OWNER_A }];
    case 'endBreak':
      return [{ cmd: { type: 'END_BREAK' }, actor: OWNER_A }];
    case 'joins':
      return [{ cmd: { type: 'SET_ONLINE_JOINS', enabled: o.on }, actor: OWNER_A }];
    case 'close':
      return [{ cmd: { type: 'CLOSE', mode: o.now ? 'NOW' : 'SERVE_REMAINING' }, actor: OWNER_A }];
    case 'reopen':
      return [{ cmd: { type: 'REOPEN', activeChairs: o.n, salonStatus: 'VERIFIED' }, actor: OWNER_A }];
    case 'presence':
      return [{ cmd: { type: 'OWNER_PRESENCE', source: 'PING_ACK' }, actor: OWNER_A }];
    case 'timer': {
      const e = pickEntry(w, o.pick);
      return [{ cmd: { type: 'TIMER', timer: TIMER_KINDS[o.kind], entryId: e?.id }, actor: SYSTEM }];
    }
    case 'dueTimers':
      return dueTimers(computeTimers(w.s, w.cfg), w.now).map((t) => ({ cmd: { type: 'TIMER', timer: t.kind, entryId: t.entryId } as QueueCommand, actor: SYSTEM }));
    case 'sync':
      return [{ cmd: { type: 'SYNC' }, actor: SYSTEM }];
    case 'doneAll': // concurrent Dones from two devices at the same instant
      return w.s.entries.filter((e) => e.state === 'SERVING').map((e, i) => ({ cmd: { type: 'DONE', entryId: e.id } as QueueCommand, actor: i % 2 ? OWNER_B : OWNER_A }));
    case 'duplicate':
      return w.last ? [w.last] : [];
    case 'restart':
      w.s = JSON.parse(JSON.stringify(w.s)) as QueueDaySnapshot;
      return [];
    case 'adminRemove': {
      const e = pickEntry(w, o.pick);
      return e ? [{ cmd: { type: 'REMOVE', entryId: e.id }, actor: { kind: 'ADMIN', adminId: 'adm' } }] : [];
    }
    case 'deleteAccount': {
      const e = pickEntry(w, o.pick);
      return e?.customerUserId ? [{ cmd: { type: 'LEAVE', entryId: e.id, reason: 'ACCOUNT_DELETED' }, actor: SYSTEM }] : [];
    }
  }
}

/** Per-command checks of the v0.5 chair rule and BR-12 (prev = snapshot before, next = after). */
const semanticsSeen = { startDefault: 0, startPicked: 0, serveNowVictim: 0, undo: 0, undoRefusedNotLatest: 0 };
function semantics(prev: QueueDaySnapshot, next: QueueDaySnapshot, cmd: QueueCommand, now: number): void {
  // Chairs are FREE or BUSY only; outstanding calls never exceed free chairs (I3); calls hold no chair (I2).
  for (const c of next.chairs) expect(['FREE', 'BUSY']).toContain(c.state);
  expect(openSlots(next)).toBeGreaterThanOrEqual(0);
  for (const e of next.entries.filter(isCalled)) expect(e.chairNo).toBeNull();

  if (cmd.type === 'START') {
    const before = prev.entries.find((e) => e.id === cmd.entryId)!;
    const after = next.entries.find((e) => e.id === cmd.entryId)!;
    if (before.state === 'SERVING' || after.state !== 'SERVING') return;
    if (cmd.chairNo !== undefined) {
      expect(after.chairNo).toBe(cmd.chairNo);
      semanticsSeen.startPicked++;
    } else {
      // Default: the lowest-numbered free chair.
      expect(after.chairNo).toBe(freeChairs(prev)[0].number);
      semanticsSeen.startDefault++;
    }
    if (!isCalled(before) && openSlots(prev) <= 0) {
      // Serve-now took a chair a call was counting on: an expired call goes MISSED (oldest first),
      // otherwise the most recently called is un-called and stays in line with no miss.
      const called = calledEntries(prev);
      const expired = called.find((x) => graceExpired(x, now));
      const victim = expired ?? called[called.length - 1];
      const v = next.entries.find((e) => e.id === victim.id)!;
      if (expired) expect(v.state).toBe('MISSED');
      else expect(v).toMatchObject({ state: 'NEAR', calledAt: null, missedAt: null, sortKey: victim.sortKey });
      for (const o of called.filter((x) => x.id !== victim.id)) expect(isCalled(next.entries.find((e) => e.id === o.id)!)).toBe(true);
      semanticsSeen.serveNowVictim++;
    }
  }
  if (cmd.type === 'UNDO') {
    // BR-12: only the latest transition is undoable, and nothing older survives a successful Undo.
    expect(prev.undos[prev.undos.length - 1]?.id).toBe(cmd.undoId);
    expect(next.undos).toEqual([]);
    semanticsSeen.undo++;
  }
}

function step(w: World, cmd: QueueCommand, actor: Actor): void {
  const before = JSON.stringify(w.s);
  const r = applyCommand(w.s, cmd, { now: w.now, config: w.cfg, actor });
  // Purity: the input snapshot is never mutated.
  expect(JSON.stringify(w.s)).toBe(before);
  if (!r.ok) {
    // A rejected command is a typed error and never an invariant failure.
    expect(r.code, JSON.stringify({ cmd, details: r.details })).not.toBe('INVARIANT_VIOLATION');
    if (cmd.type === 'UNDO' && r.details?.reason === 'NOT_LATEST') {
      expect(w.s.undos[w.s.undos.length - 1]?.id).not.toBe(cmd.undoId);
      semanticsSeen.undoRefusedNotLatest++;
    }
    return;
  }
  const inv = checkInvariants(r.snapshot);
  expect(inv, JSON.stringify(cmd)).toEqual([]);
  expect(checkTransitionInvariants(w.s, r.snapshot), JSON.stringify(cmd)).toEqual([]);
  if (r.noop) expect(r.snapshot).toBe(w.s);
  if (!r.noop) semantics(w.s, r.snapshot, cmd, w.now);
  if (!r.noop) w.calls.push(...r.snapshot.lastCommitCalls);
  w.s = r.snapshot;
  w.last = { cmd, actor };
  w.okCount++;
}

function run(cfgOver: Partial<ConfigValues>, setup: { chairsTotal: number; active: number; closesAt: string | null }, ops: { dt: number; o: Op }[]): World {
  const cfg = defaultConfig(cfgOver);
  const w: World = { s: open(setup, cfg), now: T0, cfg, last: null, seq: 0, okCount: 0, calls: [] };
  for (const { dt, o } of ops) {
    w.now += dt;
    for (const { cmd, actor } of concretise(w, o)) step(w, cmd, actor);
  }
  return w;
}

describe('property: random command sequences keep I1–I8 and the transition table', () => {
  it('1,000 random sequences (duplicates, concurrent Dones, timer races, restarts)', () => {
    let commands = 0;
    let maxEntries = 0;
    const states = new Set<string>();
    fc.assert(
      fc.property(cfgArb, setupArb, fc.array(fc.record({ dt: dtArb, o: opArb }), { minLength: 20, maxLength: 80, size: 'max' }), (cfgOver, setup, ops) => {
        const w = run(cfgOver, setup, ops);
        commands += w.okCount;
        maxEntries = Math.max(maxEntries, w.s.entries.length);
        for (const e of w.s.entries) states.add(e.state);
      }),
      { numRuns: 1000 },
    );
    // Coverage sanity: the runs exercise real queues, not just rejected commands.
    expect(commands).toBeGreaterThan(10_000);
    expect(maxEntries).toBeGreaterThan(10);
    expect([...states].sort()).toEqual(['COMPLETED', 'LEFT', 'MISSED', 'NEAR', 'REMOVED', 'SERVING', 'WAITING']);
    // The chair-rule and undo checks actually fired.
    expect(semanticsSeen.startDefault).toBeGreaterThan(20);
    expect(semanticsSeen.startPicked).toBeGreaterThan(5);
    expect(semanticsSeen.serveNowVictim).toBeGreaterThan(5);
    expect(semanticsSeen.undo).toBeGreaterThan(5);
    console.log(`[property] 1000 runs, ${commands} committed commands, max ${maxEntries} entries in a day; semantics ${JSON.stringify(semanticsSeen)}`);
  });

  it('config can flip between commands (auto-call / grace changes apply live)', () => {
    fc.assert(
      fc.property(setupArb, fc.array(fc.record({ dt: dtArb, o: opArb, flip: fc.boolean(), grace: fc.constantFrom(2, 5, 30) }), { minLength: 10, maxLength: 50, size: 'max' }), (setup, ops) => {
        const w: World = { s: open(setup, defaultConfig()), now: T0, cfg: defaultConfig(), last: null, seq: 0, okCount: 0, calls: [] };
        for (const { dt, o, flip, grace } of ops) {
          w.now += dt;
          if (flip) w.cfg = defaultConfig({ 'queue.auto_call': !w.cfg['queue.auto_call'], 'queue.missed_grace_min': grace });
          for (const { cmd, actor } of concretise(w, o)) step(w, cmd, actor);
        }
      }),
      { numRuns: 300 },
    );
  });
});

describe('property: whichever chair is free takes the next person (PRD v0.5)', () => {
  it('called people take free chairs in arrival order, lowest number first; no chair idles while someone is called', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 4 }), fc.integer({ min: 1, max: 8 }), fc.array(fc.nat(7), { minLength: 1, maxLength: 12 }), (chairs, n, arrivals) => {
        const cfg = defaultConfig();
        const w: World = { s: open({ chairsTotal: chairs, active: chairs, closesAt: null }, cfg), now: T0, cfg, last: null, seq: 0, okCount: 0, calls: [] };
        for (let i = 0; i < n; i++) step(w, { type: 'WALK_IN', entryId: `w${i}`, durationMin: 10 }, OWNER_A);
        // Exactly min(chairs, n) are called and every chair is still FREE (nothing reserved).
        expect(w.s.entries.filter(isCalled)).toHaveLength(Math.min(chairs, n));
        expect(w.s.chairs.every((c) => c.state === 'FREE')).toBe(true);
        // Called people arrive in any order; each takes the lowest-numbered free chair.
        for (const k of arrivals) {
          const called = w.s.entries.filter(isCalled);
          if (!called.length) break;
          const who = called[k % called.length];
          const expected = freeChairs(w.s)[0].number;
          step(w, { type: 'START', entryId: who.id }, OWNER_A);
          expect(w.s.entries.find((e) => e.id === who.id)!.chairNo).toBe(expected);
        }
        expect(openSlots(w.s)).toBeGreaterThanOrEqual(0);
      }),
      { numRuns: 300 },
    );
  });

  it('reducing chairs switches off FREE chairs only (highest first) and un-calls the most recently called', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 5 }), fc.integer({ min: 0, max: 5 }), fc.integer({ min: 1, max: 6 }), fc.integer({ min: 1, max: 5 }), (chairs, busyN, waitingN, target) => {
        const cfg = defaultConfig();
        const w: World = { s: open({ chairsTotal: chairs, active: chairs, closesAt: null }, cfg), now: T0, cfg, last: null, seq: 0, okCount: 0, calls: [] };
        for (let i = 0; i < Math.min(busyN, chairs); i++) {
          step(w, { type: 'WALK_IN', entryId: `b${i}`, durationMin: 10 }, OWNER_A);
          step(w, { type: 'START', entryId: `b${i}` }, OWNER_A);
        }
        for (let i = 0; i < waitingN; i++) {
          w.now += 1000;
          step(w, { type: 'WALK_IN', entryId: `q${i}`, durationMin: 10 }, OWNER_A);
        }
        const prev = w.s;
        const busyBefore = prev.chairs.filter((c) => c.state === 'BUSY').map((c) => c.number);
        const calledBefore = calledEntries(prev).map((e) => e.id);
        const r = applyCommand(prev, { type: 'SET_CHAIRS', count: target }, { now: w.now, config: cfg, actor: OWNER_A });
        if (target > chairs) {
          expect(r.ok).toBe(false);
          return;
        }
        if (target < busyBefore.length) {
          expect(r).toMatchObject({ ok: false, code: 'CHAIRS_IN_USE' });
          return;
        }
        if (!r.ok) throw new Error(r.code);
        expect(checkInvariants(r.snapshot)).toEqual([]);
        const next = r.snapshot;
        // Every BUSY chair stays active with its number and occupant.
        for (const no of busyBefore) expect(next.chairs.find((c) => c.number === no)).toMatchObject({ active: true, state: 'BUSY' });
        // Switched-off chairs are the highest-numbered FREE ones.
        const off = prev.chairs.filter((c) => c.active && !next.chairs.find((x) => x.number === c.number)!.active).map((c) => c.number);
        const freeDesc = prev.chairs.filter((c) => c.active && c.state === 'FREE').map((c) => c.number).sort((a, b) => b - a);
        expect(off.sort((a, b) => b - a)).toEqual(freeDesc.slice(0, off.length));
        // Calls that no longer fit are the most recently called ones; the rest keep their call.
        const keep = Math.min(calledBefore.length, freeChairs(next).length);
        const stillCalled = calledEntries(next).map((e) => e.id);
        expect(stillCalled).toEqual(calledBefore.slice(0, keep));
      }),
      { numRuns: 300 },
    );
  });
});

describe('property: BR-12 Undo is latest-only', () => {
  it('after several undoable actions only the newest can be undone; the rest are refused NOT_LATEST', () => {
    type A = { kind: 'start' | 'done' | 'remove' | 'notHere'; pick: number };
    const actArb: fc.Arbitrary<A> = fc.record({ kind: fc.constantFrom('start' as const, 'done' as const, 'remove' as const, 'notHere' as const), pick: fc.nat(20) });
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 3 }), fc.integer({ min: 2, max: 7 }), fc.array(actArb, { minLength: 2, maxLength: 8 }), fc.nat(10), (chairs, n, acts, which) => {
        const cfg = defaultConfig();
        const w: World = { s: open({ chairsTotal: chairs, active: chairs, closesAt: null }, cfg), now: T0, cfg, last: null, seq: 0, okCount: 0, calls: [] };
        for (let i = 0; i < n; i++) step(w, { type: 'WALK_IN', entryId: `w${i}`, durationMin: 10 }, OWNER_A);
        for (const a of acts) {
          w.now += 500;
          const pool = w.s.entries.filter((e) =>
            a.kind === 'done' ? e.state === 'SERVING' : a.kind === 'notHere' ? isCalled(e) : isLineState(e.state),
          );
          if (!pool.length) continue;
          const e = pool[a.pick % pool.length];
          const type = a.kind === 'start' ? 'START' : a.kind === 'done' ? 'DONE' : a.kind === 'remove' ? 'REMOVE' : 'NOT_HERE';
          step(w, { type, entryId: e.id } as QueueCommand, OWNER_A);
        }
        const records = [...w.s.undos];
        if (records.length < 1) return;
        const target = records[which % records.length];
        const isNewest = target.id === records[records.length - 1].id;
        const r = applyCommand(w.s, { type: 'UNDO', undoId: target.id }, { now: w.now, config: cfg, actor: OWNER_B });
        if (!isNewest) {
          expect(r.ok).toBe(false);
          if (!r.ok) expect(['UNDO_NOT_AVAILABLE', 'UNDO_CHAIR_TAKEN']).toContain(r.code);
          if (!r.ok && r.code === 'UNDO_NOT_AVAILABLE' && w.s.entries.find((e) => e.id === target.entryId)?.version === target.entryVersion) {
            // Its entry is unchanged, so the refusal is about not being the latest (or the chair guard).
            expect(r.details?.reason).toBe('NOT_LATEST');
          }
          semanticsSeen.undoRefusedNotLatest++;
        } else if (r.ok) {
          expect(checkInvariants(r.snapshot)).toEqual([]);
          expect(r.snapshot.undos).toEqual([]);
          // Nothing older becomes undoable after an Undo.
          for (const old of records.slice(0, -1)) {
            const again = applyCommand(r.snapshot, { type: 'UNDO', undoId: old.id }, { now: w.now, config: cfg, actor: OWNER_B });
            expect(again.ok).toBe(false);
          }
        }
      }),
      { numRuns: 500 },
    );
    expect(semanticsSeen.undoRefusedNotLatest).toBeGreaterThan(50);
  });
});

describe('property: liveness and fairness', () => {
  it('a present owner with auto-call on drains the line: every line entry is eventually called and served', () => {
    fc.assert(
      fc.property(cfgArb, setupArb, fc.array(fc.record({ dt: dtArb, o: opArb }), { minLength: 10, maxLength: 50, size: 'max' }), (cfgOver, setup, ops) => {
        const w = run({ ...cfgOver, 'queue.auto_call': true }, setup, ops);
        if (w.s.status === 'CLOSED') return;
        const owner = (cmd: QueueCommand) => step(w, cmd, OWNER_A);
        owner({ type: 'OWNER_PRESENCE', source: 'HEARTBEAT' });
        if (w.s.breakUntil !== null) owner({ type: 'END_BREAK' });
        const seenInLine = new Set(w.s.entries.filter((e) => isLineState(e.state)).map((e) => e.id));
        for (let i = 0; i < 400 && w.s.entries.some((e) => isLineState(e.state) || e.state === 'SERVING'); i++) {
          w.now += 30_000;
          owner({ type: 'OWNER_PRESENCE', source: 'HEARTBEAT' });
          // I7 at every commit: no FREE chair beyond the outstanding calls while someone callable waits uncalled.
          if (openSlots(w.s) > 0) expect(nextCallable(w.s, w.now)).toBeUndefined();
          for (const e of w.s.entries.filter((x) => isLineState(x.state) && !isCalled(x) && x.arrivalTrust !== 'OWNER_CONFIRMED' && x.arrivalTrust !== 'VERIFIED' && x.source === 'APP')) {
            owner({ type: 'CONFIRM_ARRIVAL', entryId: e.id });
          }
          for (const e of w.s.entries.filter(isCalled)) owner({ type: 'START', entryId: e.id });
          for (const e of w.s.entries.filter((x) => x.state === 'SERVING')) owner({ type: 'DONE', entryId: e.id });
          for (const t of dueTimers(computeTimers(w.s, w.cfg), w.now)) step(w, { type: 'TIMER', timer: t.kind, entryId: t.entryId }, SYSTEM);
        }
        expect(w.s.entries.filter((e) => isLineState(e.state) || e.state === 'SERVING')).toEqual([]);
        for (const id of seenInLine) expect(['COMPLETED', 'LEFT', 'REMOVED', 'MISSED']).toContain(w.s.entries.find((e) => e.id === id)!.state);
      }),
      { numRuns: 500 },
    );
  });

  it('fairness: calls go in line order (a later entry is never called while an earlier callable one waits)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 3 }), fc.array(fc.boolean(), { minLength: 3, maxLength: 12 }), (chairs, kinds) => {
        const cfg = defaultConfig();
        const w: World = { s: open({ chairsTotal: chairs, active: chairs, closesAt: null }, cfg), now: T0, cfg, last: null, seq: 0, okCount: 0, calls: [] };
        kinds.forEach((walk, i) => {
          if (walk) step(w, { type: 'WALK_IN', entryId: `w${i}`, durationMin: 10 }, OWNER_A);
          else step(w, { type: 'JOIN', entryId: `j${i}`, customerUserId: `u${i}`, partySize: 1, serviceIds: [], durationMin: 10, fix: fixAt(0, w.now), notificationsOk: true, facts: facts() }, { kind: 'CUSTOMER', userId: `u${i}` });
        });
        for (let i = 0; i < 40; i++) {
          const called = w.s.entries.filter(isCalled);
          if (!called.length && !w.s.entries.some((e) => e.state === 'SERVING')) break;
          for (const e of called) step(w, { type: 'START', entryId: e.id }, OWNER_A);
          w.now += 60_000;
          for (const e of w.s.entries.filter((x) => x.state === 'SERVING')) step(w, { type: 'DONE', entryId: e.id }, OWNER_A);
        }
        const tokens = w.calls.map((id) => w.s.entries.find((e) => e.id === id)!.tokenNo);
        expect(tokens).toEqual([...tokens].sort((a, b) => a - b));
      }),
      { numRuns: 300 },
    );
  });
});
