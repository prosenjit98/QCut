/** One describe per transition-table row T1–T22 (PRD §7.2): the valid move plus key invalid cases. */
import { describe, expect, it } from 'vitest';
import { ADMIN, cust, facts, fixAt, Harness, MIN, OWNER, SEC, SYSTEM } from '../test/kit';
import { applyCommand } from './engine';
import { ownerBoardView } from './views';
import type { QueueCommand } from './types';

describe('T1 ∅ → WAITING/NEAR: Join (customer)', () => {
  it('joins at the back with a token, trust and earliestCallAt = joinedAt + travel', () => {
    const h = new Harness({ chairs: 1, cfg: { 'queue.auto_call': false } });
    h.walkIn();
    const id = h.join('u1', 3000);
    const e = h.e(id);
    expect(e.tokenNo).toBe(2);
    expect(e.trust).toBe('VERIFIED');
    expect(e.travelMin).toBe(12); // 3 km × 4 min/km
    expect(e.earliestCallAt).toBe(e.joinedAt + 12 * MIN);
    expect(h.line()).toEqual(['w1', id]);
    expect(h.notes('JOINED')).toHaveLength(1);
  });
  it('enters NEAR at once when the near rule is met (no separate Near push)', () => {
    const h = new Harness({ chairs: 2, cfg: { 'queue.auto_call': false } });
    const id = h.join('u1', 3000);
    expect(h.e(id).state).toBe('NEAR');
    expect(h.notes('NEAR')).toHaveLength(0);
  });
  it('refuses when the queue is CLOSING, when outside the radius, or with an active entry', () => {
    const h = new Harness();
    expect(h.err({ type: 'JOIN', entryId: 'x', customerUserId: 'u9', partySize: 1, serviceIds: [], durationMin: 20, fix: fixAt(9000, h.now, 100), notificationsOk: true, facts: facts() }, cust('u9')).code).toBe('OUT_OF_RADIUS');
    expect(
      h.err({ type: 'JOIN', entryId: 'x', customerUserId: 'u9', partySize: 1, serviceIds: [], durationMin: 20, fix: null, notificationsOk: true, facts: facts({ customerHasActiveEntry: true }) }, cust('u9')).code,
    ).toBe('ALREADY_IN_QUEUE');
    h.walkIn();
    h.ok({ type: 'CLOSE', mode: 'SERVE_REMAINING' });
    expect(h.err({ type: 'JOIN', entryId: 'x', customerUserId: 'u9', partySize: 1, serviceIds: [], durationMin: 20, fix: null, notificationsOk: true, facts: facts() }, cust('u9')).code).toBe('QUEUE_CLOSING');
  });
  it('only a customer can join', () => {
    const h = new Harness();
    expect(h.err({ type: 'JOIN', entryId: 'x', customerUserId: 'u9', partySize: 1, serviceIds: [], durationMin: 20, fix: null, notificationsOk: true, facts: facts() }, OWNER).code).toBe('FORBIDDEN_ACTOR');
  });
});

describe('T2 ∅ → WAITING/NEAR: Walk-in (owner)', () => {
  it('is one command, arrived and callable at once', () => {
    const h = new Harness({ chairs: 1 });
    const id = h.walkIn();
    expect(h.e(id).arrivalTrust).toBe('OWNER_CONFIRMED');
    expect(h.called(id)).toBe(true); // auto-called: a chair is free
    expect(h.e(id).chairNo).toBeNull(); // …but no chair is reserved for them
    expect(h.chair(1).state).toBe('FREE');
    expect(h.e(id).walkInName).toBeNull();
  });
  it('is allowed with online joins off and during a break; refused when CLOSING', () => {
    const h = new Harness();
    h.ok({ type: 'SET_ONLINE_JOINS', enabled: false });
    h.ok({ type: 'START_BREAK', until: h.now + 30 * MIN });
    h.walkIn({ name: 'Raju' });
    h.ok({ type: 'END_BREAK' });
    h.ok({ type: 'CLOSE', mode: 'SERVE_REMAINING' });
    expect(h.err({ type: 'WALK_IN', entryId: 'zz', durationMin: 20 }).code).toBe('QUEUE_CLOSING');
  });
  it('rejects a party above party_size_max and a long name', () => {
    const h = new Harness();
    expect(h.err({ type: 'WALK_IN', entryId: 'p', durationMin: 20, partySize: 4 }).code).toBe('PARTY_TOO_LARGE');
    expect(h.err({ type: 'WALK_IN', entryId: 'p', durationMin: 20, name: 'x'.repeat(21) }).code).toBe('NAME_TOO_LONG');
  });
});

describe('T3 WAITING → NEAR: near rule (system)', () => {
  it('moves to NEAR when entries ahead < active chairs or ETA low ≤ near minutes; alerts once', () => {
    const h = new Harness({ chairs: 1, cfg: { 'queue.auto_call': false } });
    h.walkIn({ durationMin: 30 });
    h.walkIn({ durationMin: 30 });
    const id = h.join('u1', 0, { durationMin: 30 });
    expect(h.e(id).state).toBe('WAITING'); // 2 ahead × 30 min → low 50 > 25
    h.ok({ type: 'REMOVE', entryId: 'w1' });
    expect(h.e(id).state).toBe('NEAR');
    expect(h.notes('NEAR')).toHaveLength(1);
    h.ok({ type: 'RESTORE', entryId: 'w1' });
    expect(h.e(id).state).toBe('NEAR'); // sticky
  });
});

describe('T4 NEAR → NEAR (called): fillChairs / Call next', () => {
  it('fillChairs calls while free chairs outnumber calls; no chair is reserved; turn alert has no chair number', () => {
    const h = new Harness({ chairs: 1 });
    const id = h.join('u1', 0);
    const e = h.e(id);
    expect(e.state).toBe('NEAR');
    expect(h.called(id)).toBe(true);
    expect(h.chair(1)).toMatchObject({ state: 'FREE', entryId: null });
    expect(e.graceDeadline).toBe(h.now + 5 * MIN);
    const turn = h.notes('YOUR_TURN')[0];
    expect(turn).toMatchObject({ ackRequired: true, vars: { graceMin: 5 } });
    expect(turn.vars).not.toHaveProperty('chair');
    const w = h.walkIn(); // one free chair, one outstanding call → no second call
    expect(h.called(w)).toBe(false);
  });
  it('calls one entry per free chair, in line order', () => {
    const h = new Harness({ chairs: 3, cfg: { 'queue.auto_call': false } });
    const ids = [h.walkIn(), h.walkIn(), h.walkIn(), h.walkIn()];
    h.cfg = { ...h.cfg, 'queue.auto_call': true };
    h.ok({ type: 'SYNC' }, SYSTEM);
    expect(ids.map((x) => h.called(x))).toEqual([true, true, true, false]);
    expect(h.chairStates()).toEqual(['FREE', 'FREE', 'FREE']);
    expect(h.s.lastCommitCalls).toEqual(ids.slice(0, 3));
  });
  it('Call next works only with auto-call off, not on break, and needs a callable entry and an unclaimed free chair', () => {
    const h = new Harness({ chairs: 1 });
    expect(h.err({ type: 'CALL_NEXT' }).code).toBe('AUTO_CALL_ON');
    h.cfg = { ...h.cfg, 'queue.auto_call': false };
    expect(h.err({ type: 'CALL_NEXT' }).code).toBe('NO_CALLABLE_ENTRY');
    const id = h.walkIn();
    expect(h.called(id)).toBe(false);
    h.ok({ type: 'START_BREAK', until: h.now + 10 * MIN });
    expect(h.err({ type: 'CALL_NEXT' }).code).toBe('ON_BREAK');
    h.ok({ type: 'END_BREAK' });
    h.ok({ type: 'CALL_NEXT' });
    expect(h.called(id)).toBe(true);
    h.walkIn();
    expect(h.err({ type: 'CALL_NEXT' }).code).toBe('NO_FREE_CHAIR'); // the only free chair is spoken for
  });
});

describe('T5 NEAR (called) → NEAR (uncalled): call withdrawn', () => {
  it('reducing chairs below the outstanding calls un-calls the most recently called, with a correction, keeping the place', () => {
    const h = new Harness({ chairs: 2 });
    const a = h.walkIn();
    h.sec(5);
    const b = h.join('u1', 0);
    expect(h.called(a) && h.called(b)).toBe(true);
    h.ok({ type: 'SET_CHAIRS', count: 1 });
    expect(h.called(a)).toBe(true);
    expect(h.called(b)).toBe(false);
    expect(h.e(b).state).toBe('NEAR');
    expect(h.notes('CALL_WITHDRAWN')).toHaveLength(1);
    expect(h.notes('CALL_WITHDRAWN')[0].to).toMatchObject({ userId: 'u1' });
    expect(h.line()).toEqual([a, b]);
  });
});

describe('T6 NEAR (called) → SERVING: Start', () => {
  it('takes the lowest-numbered FREE chair (FREE → BUSY)', () => {
    const h = new Harness({ chairs: 1 });
    const id = h.walkIn();
    h.ok({ type: 'START', entryId: id });
    expect(h.e(id)).toMatchObject({ state: 'SERVING', chairNo: 1 });
    expect(h.chair(1)).toMatchObject({ state: 'BUSY', entryId: id });
    expect(h.last?.undo).toBeDefined();
  });
  it('whichever chair is free: a called entry takes chair 2 when chair 1 is busy, or the chair the owner picks', () => {
    const h = new Harness({ chairs: 3 });
    const a = h.walkIn();
    const b = h.walkIn();
    const c = h.walkIn();
    h.ok({ type: 'START', entryId: b }); // b arrived first → chair 1
    expect(h.e(b).chairNo).toBe(1);
    h.ok({ type: 'START', entryId: c, chairNo: 3 }); // owner picks chair 3
    expect(h.e(c).chairNo).toBe(3);
    h.ok({ type: 'START', entryId: a });
    expect(h.e(a).chairNo).toBe(2);
    expect(h.chairStates()).toEqual(['BUSY', 'BUSY', 'BUSY']);
  });
  it('refuses a busy, inactive or unknown chair', () => {
    const h = new Harness({ chairs: 3, activeChairs: 2 });
    const a = h.walkIn();
    const b = h.walkIn();
    h.ok({ type: 'START', entryId: a });
    expect(h.err({ type: 'START', entryId: b, chairNo: 1 }).code).toBe('CHAIR_BUSY');
    expect(h.err({ type: 'START', entryId: b, chairNo: 3 }).code).toBe('CHAIR_INACTIVE');
    expect(h.err({ type: 'START', entryId: b, chairNo: 9 }).code).toBe('CHAIR_NOT_FOUND');
  });
  it('a second Start is "Already done"', () => {
    const h = new Harness({ chairs: 1 });
    const id = h.walkIn();
    h.ok({ type: 'START', entryId: id });
    expect(h.err({ type: 'START', entryId: id }, { kind: 'OWNER', userId: 'owner-1', deviceId: 'dev-b' }).code).toBe('ALREADY_DONE');
  });
});

describe('T7 WAITING/NEAR (uncalled) → SERVING: serve-now', () => {
  it('uses a FREE chair (owner pick) and logs SERVE_NOW', () => {
    const h = new Harness({ chairs: 2, cfg: { 'queue.auto_call': false } });
    const a = h.walkIn();
    h.ok({ type: 'START', entryId: a, chairNo: 2 });
    expect(h.e(a).chairNo).toBe(2);
    expect(h.events('SERVE_NOW')[0].data).toMatchObject({ victim: 'FREE' });
  });
  it('leaving fewer free chairs than calls un-calls the most recently called (no miss, correction)', () => {
    const h = new Harness({ chairs: 2 });
    const x = h.join('u1', 0);
    h.sec(10);
    const y = h.join('u2', 0); // called last
    const z = h.walkIn();
    h.ok({ type: 'START', entryId: z });
    expect(h.e(z).chairNo).toBe(1);
    expect(h.called(x)).toBe(true);
    expect(h.called(y)).toBe(false);
    expect(h.e(y)).toMatchObject({ state: 'NEAR', missedAt: null });
    expect(h.notes('CALL_WITHDRAWN').map((n) => (n.to as { userId: string }).userId)).toEqual(['u2']);
    expect(h.events('SERVE_NOW')[0].data).toMatchObject({ victim: 'DISPLACED', victimEntryId: y });
  });
  it('"All chairs busy" when every chair is BUSY', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.walkIn();
    h.ok({ type: 'START', entryId: a });
    const b = h.walkIn();
    expect(h.err({ type: 'START', entryId: b }).code).toBe('ALL_CHAIRS_BUSY');
  });
  it('rejects Start from MISSED/COMPLETED (not in the table)', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.walkIn();
    h.ok({ type: 'NOT_HERE', entryId: a });
    expect(h.err({ type: 'START', entryId: a }).code).toBe('INVALID_TRANSITION');
  });
});

describe('T8 SERVING → COMPLETED: Done', () => {
  it('frees the chair, calls the next callable entry and schedules the rating prompt', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.join('u1', 0);
    h.ok({ type: 'START', entryId: a });
    const b = h.walkIn();
    expect(h.called(b)).toBe(false);
    h.ok({ type: 'DONE', entryId: a });
    expect(h.e(a)).toMatchObject({ state: 'COMPLETED', chairNo: null });
    expect(h.chair(1).state).toBe('FREE');
    expect(h.called(b)).toBe(true);
    const rate = h.notes('RATE_VISIT')[0];
    expect(rate.notBefore).toBe(h.now + 20 * MIN);
  });
  it('Done on a WAITING entry is INVALID_TRANSITION', () => {
    const h = new Harness({ chairs: 1, cfg: { 'queue.auto_call': false } });
    const a = h.walkIn();
    expect(h.err({ type: 'DONE', entryId: a }).code).toBe('INVALID_TRANSITION');
  });
});

describe('T9 SERVING → NEAR: Return to line', () => {
  it('head of the line, arrived, held 60 s, chair freed', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.walkIn();
    h.ok({ type: 'START', entryId: a });
    const b = h.walkIn();
    h.ok({ type: 'RETURN_TO_LINE', entryId: a });
    expect(h.line()[0]).toBe(a);
    expect(h.e(a).holdUntil).toBe(h.now + 60 * SEC);
    expect(h.called(b)).toBe(true); // held entry skipped; b called
    h.ok({ type: 'START', entryId: b });
    h.ok({ type: 'DONE', entryId: b });
    expect(h.called(a)).toBe(false); // still held
    h.sec(61).timer('HOLD_END', a);
    expect(h.called(a)).toBe(true);
  });
  it('only from SERVING', () => {
    const h = new Harness();
    const a = h.walkIn();
    expect(h.err({ type: 'RETURN_TO_LINE', entryId: a }).code).toBe('INVALID_TRANSITION');
  });
});

describe('T10 SERVING → REMOVED: Walked out', () => {
  it('no rating, reason WALKED_OUT, cannot be restored', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.join('u1', 0);
    h.ok({ type: 'START', entryId: a });
    h.ok({ type: 'WALKED_OUT', entryId: a });
    expect(h.e(a)).toMatchObject({ state: 'REMOVED', removalReason: 'WALKED_OUT' });
    expect(h.notes('RATE_VISIT')).toHaveLength(0);
    expect(h.err({ type: 'RESTORE', entryId: a }).code).toBe('RESTORE_NOT_ALLOWED');
  });
});

describe('T11 NEAR (called) → MISSED', () => {
  it('Not here sets missedAt and rejoinUntil, and the next callable entry is called', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.join('u1', 0);
    const w = h.walkIn();
    h.min(3);
    h.ok({ type: 'NOT_HERE', entryId: a });
    expect(h.e(a)).toMatchObject({ state: 'MISSED', missedAt: h.now, rejoinUntil: h.now + 60 * MIN, ownerInitiatedMiss: false });
    expect(h.chair(1).state).toBe('FREE');
    expect(h.called(w)).toBe(true);
  });
  it('grace expiry auto-misses only when the flag is on AND the owner was present within 2 min', () => {
    const h = new Harness({ chairs: 1, cfg: { 'queue.auto_miss_on_grace_expiry': true } });
    const a = h.join('u1', 0);
    h.min(4).ok({ type: 'OWNER_PRESENCE', source: 'HEARTBEAT' });
    h.min(1).timer('GRACE_EXPIRY', a);
    expect(h.e(a).state).toBe('MISSED');

    const g = new Harness({ chairs: 1, heartbeat: false, cfg: { 'queue.auto_miss_on_grace_expiry': true } });
    const b = g.join('u1', 0);
    g.min(2).ok({ type: 'OWNER_PRESENCE', source: 'HEARTBEAT' });
    g.min(3).timer('GRACE_EXPIRY', b); // owner silent 3 min > 2 min
    expect(g.e(b).state).toBe('NEAR');
    expect(g.e(b).graceExpiredAt).toBe(g.now); // row turns red
  });
  it('Not here on an uncalled entry is INVALID_TRANSITION; twice is "Already done"', () => {
    const h = new Harness({ chairs: 1, cfg: { 'queue.auto_call': false } });
    const a = h.walkIn();
    expect(h.err({ type: 'NOT_HERE', entryId: a }).code).toBe('INVALID_TRANSITION');
    h.ok({ type: 'CALL_NEXT' });
    h.ok({ type: 'NOT_HERE', entryId: a });
    expect(h.err({ type: 'NOT_HERE', entryId: a }).code).toBe('ALREADY_DONE');
  });
});

describe('T12 MISSED → NEAR: Back in line', () => {
  it('inserts behind K = 2 uncalled entries, owner-confirmed, no miss recorded', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.join('u1', 0);
    const ws = [h.walkIn(), h.walkIn(), h.walkIn(), h.walkIn()];
    h.min(6).ok({ type: 'NOT_HERE', entryId: a });
    // ws[0] is now called; uncalled: ws[1], ws[2], ws[3]
    h.ok({ type: 'BACK_IN_LINE', entryId: a });
    expect(h.line()).toEqual([ws[0], ws[1], ws[2], a, ws[3]]);
    expect(h.e(a)).toMatchObject({ state: 'NEAR', arrivalTrust: 'OWNER_CONFIRMED', rejoinCount: 1, missRecorded: false });
    expect(h.notes('WELCOME_BACK')[0].vars.position).toBe(4);
  });
  it('only once, only before finalisation, never when CLOSED', () => {
    const h = new Harness({ chairs: 1, cfg: { 'queue.rejoin_window_min': 10 } });
    const a = h.join('u1', 0);
    h.ok({ type: 'NOT_HERE', entryId: a });
    h.ok({ type: 'BACK_IN_LINE', entryId: a });
    h.ok({ type: 'NOT_HERE', entryId: a });
    expect(h.err({ type: 'BACK_IN_LINE', entryId: a }).code).toBe('REJOIN_USED');
    const b = h.join('u2', 0);
    h.ok({ type: 'NOT_HERE', entryId: b });
    h.min(11).timer('REJOIN_WINDOW_END', b);
    expect(h.err({ type: 'BACK_IN_LINE', entryId: b }).code).toBe('MISS_FINALISED');
  });
});

describe('QUE-02 a missed customer who taps "I am here" is flagged "is back"', () => {
  it('the Missed row keeps a backAfterMiss badge until Back in line', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.join('u1', 0);
    h.min(6).ok({ type: 'NOT_HERE', entryId: a });
    expect(ownerBoardView(h.s, h.now, h.cfg).missed[0].badges.backAfterMiss).toBe(false);
    h.min(2).ok({ type: 'IM_HERE', entryId: a, fix: fixAt(30, h.now) }, cust('u1'));
    expect(h.notes('OWNER_MISSED_CUSTOMER_BACK')).toHaveLength(1);
    const row = ownerBoardView(h.s, h.now, h.cfg).missed[0];
    expect(row.badges.backAfterMiss).toBe(true);
    expect(row.rejoinUsed).toBe(false);
    h.ok({ type: 'BACK_IN_LINE', entryId: a });
    expect(ownerBoardView(h.s, h.now, h.cfg).waiting.find((r) => r.id === a)!.badges.backAfterMiss).toBe(false);
  });
});

describe('T13 MISSED → NEAR: Recall now', () => {
  it('places at the head; before finalisation no miss; after finalisation the miss stands', () => {
    const h = new Harness({ chairs: 1, cfg: { 'queue.rejoin_window_min': 10 } });
    const a = h.join('u1', 0);
    h.walkIn();
    h.min(6).ok({ type: 'NOT_HERE', entryId: a });
    h.min(11).timer('REJOIN_WINDOW_END', a);
    expect(h.e(a).missRecorded).toBe(true);
    h.ok({ type: 'RECALL_NOW', entryId: a });
    expect(h.e(a)).toMatchObject({ state: 'NEAR', missRecorded: true, activeLock: true });
    expect(h.line()[0]).toBe(a);
  });
  it('not on a CLOSED day', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.join('u1', 0);
    h.ok({ type: 'NOT_HERE', entryId: a });
    h.ok({ type: 'CLOSE', mode: 'NOW' });
    expect(h.err({ type: 'RECALL_NOW', entryId: a }).code).toBe('QUEUE_CLOSED');
  });
});

describe('T14 WAITING/NEAR → LEFT: Leave', () => {
  it('while called: the call is released, late cancel logged, the next entry is called', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.join('u1', 0);
    const w = h.walkIn();
    h.ok({ type: 'LEAVE', entryId: a }, cust('u1'));
    expect(h.e(a)).toMatchObject({ state: 'LEFT', lateCancel: true, activeLock: false });
    expect(h.events('LATE_CANCEL')).toHaveLength(1);
    expect(h.called(w)).toBe(true);
  });
  it("can't leave someone else's entry; can't Leave while SERVING", () => {
    const h = new Harness({ chairs: 1 });
    const a = h.join('u1', 0);
    expect(h.err({ type: 'LEAVE', entryId: a }, cust('u2')).code).toBe('NOT_OWN_ENTRY');
    h.ok({ type: 'START', entryId: a });
    expect(h.err({ type: 'LEAVE', entryId: a }, cust('u1')).code).toBe('INVALID_TRANSITION');
  });
});

describe('T15 MISSED → LEFT: Give up', () => {
  it('records a miss only if more than 5 min after the miss', () => {
    const h = new Harness({ chairs: 2 });
    const a = h.join('u1', 0);
    const b = h.join('u2', 0);
    h.ok({ type: 'NOT_HERE', entryId: a });
    h.ok({ type: 'NOT_HERE', entryId: b });
    h.min(3).ok({ type: 'GIVE_UP', entryId: a }, cust('u1'));
    expect(h.e(a)).toMatchObject({ state: 'LEFT', missRecorded: false, activeLock: false });
    h.min(3).ok({ type: 'GIVE_UP', entryId: b }, cust('u2'));
    expect(h.e(b).missRecorded).toBe(false); // owner-initiated (Not here at once)
  });
  it('records the miss when late and not owner-initiated', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.join('u1', 0);
    h.min(3).ok({ type: 'NOT_HERE', entryId: a });
    h.min(6).ok({ type: 'GIVE_UP', entryId: a }, cust('u1'));
    expect(h.e(a).missRecorded).toBe(true);
    expect(h.events('MISS_RECORDED')).toHaveLength(1);
  });
  it('Give up from WAITING is INVALID_TRANSITION', () => {
    const h = new Harness({ chairs: 1, cfg: { 'queue.auto_call': false } });
    const a = h.join('u1', 0);
    expect(h.err({ type: 'GIVE_UP', entryId: a }, cust('u1')).code).toBe('INVALID_TRANSITION');
  });
});

describe('T16 WAITING/NEAR/MISSED → REMOVED: Remove', () => {
  it('owner Remove of a called entry passes the call on; admin Remove uses reason ADMIN', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.walkIn();
    const b = h.walkIn();
    h.ok({ type: 'REMOVE', entryId: a, reason: 'DUPLICATE' });
    expect(h.e(a)).toMatchObject({ state: 'REMOVED', removalReason: 'DUPLICATE', prevState: 'NEAR' });
    expect(h.called(b)).toBe(true);
    h.ok({ type: 'REMOVE', entryId: b }, ADMIN);
    expect(h.e(b).removalReason).toBe('ADMIN');
  });
  it('removing a MISSED entry finalises it with no miss', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.join('u1', 0);
    h.min(4).ok({ type: 'NOT_HERE', entryId: a });
    h.ok({ type: 'REMOVE', entryId: a });
    expect(h.e(a)).toMatchObject({ state: 'REMOVED', missRecorded: false, activeLock: false });
  });
  it('Remove of a SERVING entry is INVALID_TRANSITION; owners cannot pick system reasons', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.walkIn();
    h.ok({ type: 'START', entryId: a });
    expect(h.err({ type: 'REMOVE', entryId: a }).code).toBe('INVALID_TRANSITION');
    const b = h.walkIn();
    expect(h.err({ type: 'REMOVE', entryId: b, reason: 'DAY_CLOSED' }).code).toBe('INVALID_TRANSITION');
    expect(h.err({ type: 'REMOVE', entryId: b }, cust('u1')).code).toBe('FORBIDDEN_ACTOR');
  });
});

describe('T17 SERVING → COMPLETED (auto): close', () => {
  it('auto-completes with no rating prompt', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.join('u1', 0);
    h.ok({ type: 'START', entryId: a });
    h.ok({ type: 'CLOSE', mode: 'NOW' });
    expect(h.e(a)).toMatchObject({ state: 'COMPLETED', autoCompleted: true });
    expect(h.notes('RATE_VISIT')).toHaveLength(0);
  });
});

describe('T18 COMPLETED → SERVING: Undo Done', () => {
  it('within 10 s, on any owner device; the auto-call it triggered is withdrawn', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.walkIn();
    h.ok({ type: 'START', entryId: a });
    const b = h.join('u2', 0);
    h.ok({ type: 'DONE', entryId: a });
    expect(h.called(b)).toBe(true);
    const undoId = h.undoId();
    h.sec(5).ok({ type: 'UNDO', undoId }, { kind: 'OWNER', userId: 'owner-1', deviceId: 'dev-b' });
    expect(h.e(a)).toMatchObject({ state: 'SERVING', chairNo: 1 });
    expect(h.called(b)).toBe(false);
    expect(h.notes('CALL_WITHDRAWN')).toHaveLength(1);
  });
  it('goes back to its own chair when free, else the first free one', () => {
    const h = new Harness({ chairs: 2, cfg: { 'queue.auto_call': false } });
    const a = h.walkIn();
    const b = h.walkIn();
    h.ok({ type: 'START', entryId: a, chairNo: 2 });
    h.ok({ type: 'DONE', entryId: a });
    h.ok({ type: 'UNDO', undoId: h.undoId() });
    expect(h.e(a).chairNo).toBe(2);
    expect(h.called(b)).toBe(false);
  });
  it('refused after 10 s', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.walkIn();
    h.ok({ type: 'START', entryId: a });
    h.ok({ type: 'DONE', entryId: a });
    expect(h.sec(11).err({ type: 'UNDO', undoId: h.undoId() }).code).toBe('UNDO_EXPIRED');
  });
});

describe('T19 SERVING → NEAR/WAITING: Undo Start', () => {
  it('called: back to called with the remaining grace; the chair is FREE again', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.walkIn();
    h.min(2).ok({ type: 'START', entryId: a });
    h.sec(4).ok({ type: 'UNDO', undoId: h.undoId() });
    const e = h.e(a);
    expect(e.state).toBe('NEAR');
    expect(h.called(a)).toBe(true);
    expect(e.chairNo).toBeNull();
    expect(h.chair(1).state).toBe('FREE');
    expect(e.graceDeadline).toBe(h.now + 3 * MIN); // 5 − 2 min remained at Start
  });
  it('serve-now: back to its sortKey, and the un-called entry is called again', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.join('u1', 0); // called
    const b = h.walkIn();
    h.ok({ type: 'START', entryId: b }); // serve-now within grace → a un-called
    expect(h.called(a)).toBe(false);
    h.ok({ type: 'UNDO', undoId: h.undoId() });
    expect(h.e(b).state).toBe('NEAR');
    expect(h.line()).toEqual([a, b]);
    expect(h.called(a)).toBe(true);
  });
});

describe('T20 MISSED → NEAR (called): Undo Not here', () => {
  it('back to called, grace resumes with the remaining time, owner-initiated cleared', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.join('u1', 0);
    h.sec(30).ok({ type: 'NOT_HERE', entryId: a });
    expect(h.e(a).ownerInitiatedMiss).toBe(true);
    h.sec(5).ok({ type: 'UNDO', undoId: h.undoId() });
    expect(h.e(a)).toMatchObject({ state: 'NEAR', chairNo: null, ownerInitiatedMiss: false, missedAt: null });
    expect(h.called(a)).toBe(true);
    expect(h.e(a).graceDeadline).toBe(h.now + 5 * MIN - 30 * SEC);
  });
  it('the person auto-called in their place is un-called with a correction while only called', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.join('u1', 0);
    const b = h.join('u2', 0);
    h.sec(20).ok({ type: 'NOT_HERE', entryId: a });
    expect(h.called(b)).toBe(true);
    h.ok({ type: 'UNDO', undoId: h.undoId() });
    expect(h.called(a)).toBe(true);
    expect(h.called(b)).toBe(false);
    expect(h.notes('CALL_WITHDRAWN').map((n) => (n.to as { userId: string }).userId)).toEqual(['u2']);
  });
  it('chair guard refuses when the auto-called person is in the chair', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.join('u1', 0);
    const w = h.walkIn();
    h.ok({ type: 'NOT_HERE', entryId: a });
    const undoId = h.undoId();
    expect(h.called(w)).toBe(true);
    h.ok({ type: 'START', entryId: w });
    const r = h.err({ type: 'UNDO', undoId });
    expect(r.code).toBe('UNDO_CHAIR_TAKEN');
    expect(r.details?.token).toBe(h.e(w).tokenNo);
  });
  it('only the latest transition of the entry is undoable', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.walkIn();
    h.ok({ type: 'START', entryId: a });
    const undoStart = h.undoId();
    h.ok({ type: 'DONE', entryId: a });
    expect(h.err({ type: 'UNDO', undoId: undoStart }).code).toBe('UNDO_NOT_AVAILABLE');
    h.ok({ type: 'UNDO', undoId: h.undoId() });
    expect(h.e(a).state).toBe('SERVING');
  });
});

describe('BR-12 Undo is latest-only across the day', () => {
  it('an older undo is refused once a newer undoable transition exists, even on another entry', () => {
    const h = new Harness({ chairs: 2, cfg: { 'queue.auto_call': false } });
    const a = h.walkIn();
    const b = h.walkIn();
    const c = h.walkIn();
    h.ok({ type: 'START', entryId: a });
    h.ok({ type: 'DONE', entryId: a });
    const undoDone = h.undoId();
    h.sec(2).ok({ type: 'REMOVE', entryId: c });
    const undoRemove = h.undoId();
    const r = h.err({ type: 'UNDO', undoId: undoDone });
    expect(r).toMatchObject({ code: 'UNDO_NOT_AVAILABLE', details: { reason: 'NOT_LATEST' } });
    expect(h.e(a).state).toBe('COMPLETED');
    h.ok({ type: 'UNDO', undoId: undoRemove });
    expect(h.line()).toContain(c);
    // After an Undo nothing older becomes undoable again.
    expect(h.err({ type: 'UNDO', undoId: undoDone }).code).toBe('UNDO_NOT_AVAILABLE');
    expect(h.s.undos).toEqual([]);
    void b;
  });
  it('the board offers only the latest undo', () => {
    const h = new Harness({ chairs: 2, cfg: { 'queue.auto_call': false } });
    const a = h.walkIn();
    const b = h.walkIn();
    h.ok({ type: 'START', entryId: a });
    h.ok({ type: 'START', entryId: b });
    const v = ownerBoardView(h.s, h.now, h.cfg);
    expect(v.undos).toHaveLength(1);
    expect(v.undos[0]).toMatchObject({ kind: 'START', token: h.e(b).tokenNo });
  });
});

describe('T21 REMOVED → prevState: Undo Remove', () => {
  it('restores sortKey and the call if a free chair is still unclaimed', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.walkIn();
    h.ok({ type: 'REMOVE', entryId: a });
    h.ok({ type: 'UNDO', undoId: h.undoId() });
    expect(h.e(a)).toMatchObject({ state: 'NEAR', chairNo: null });
    expect(h.called(a)).toBe(true);
    expect(h.notes('UNDO_CORRECTION')).toHaveLength(0); // walk-in: no push
  });
  it('restores uncalled at its place when the free chair was called for someone else', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.walkIn();
    const b = h.walkIn();
    h.ok({ type: 'REMOVE', entryId: a });
    expect(h.called(b)).toBe(true);
    h.ok({ type: 'UNDO', undoId: h.undoId() });
    expect(h.called(a)).toBe(false);
    expect(h.line()).toEqual([a, b]);
  });
});

describe('T22 REMOVED → NEAR: Restore', () => {
  it('original sortKey, uncalled, correction sent', () => {
    const h = new Harness({ chairs: 1, cfg: { 'queue.auto_call': false } });
    const a = h.join('u1', 0);
    const w = h.walkIn();
    h.ok({ type: 'REMOVE', entryId: a });
    h.min(5).ok({ type: 'WALK_IN', entryId: 'w9', durationMin: 20 });
    h.ok({ type: 'RESTORE', entryId: a });
    expect(h.line()).toEqual([a, w, 'w9']);
    expect(h.notes('BACK_IN_LINE_RESTORED')).toHaveLength(1);
  });
  it('not DAY_CLOSED, not when CLOSED, not when the customer is in another queue', () => {
    const h = new Harness({ chairs: 1, cfg: { 'queue.auto_call': false } });
    const a = h.join('u1', 0);
    h.ok({ type: 'REMOVE', entryId: a });
    expect(h.err({ type: 'RESTORE', entryId: a, customerActiveElsewhere: true }).code).toBe('CUSTOMER_HAS_ACTIVE_ENTRY');
    const b = h.join('u2', 0);
    h.ok({ type: 'CLOSE', mode: 'NOW' });
    expect(h.e(b).removalReason).toBe('DAY_CLOSED');
    expect(h.err({ type: 'RESTORE', entryId: a }).code).toBe('QUEUE_CLOSED');
    h.ok({ type: 'REOPEN', salonStatus: 'VERIFIED' });
    expect(h.err({ type: 'RESTORE', entryId: b }).code).toBe('RESTORE_NOT_ALLOWED');
  });
});

describe('Anything not in the table is rejected with a typed error', () => {
  const cmds = (id: string): QueueCommand[] => [
    { type: 'START', entryId: id },
    { type: 'DONE', entryId: id },
    { type: 'RETURN_TO_LINE', entryId: id },
    { type: 'WALKED_OUT', entryId: id },
    { type: 'NOT_HERE', entryId: id },
    { type: 'BACK_IN_LINE', entryId: id },
    { type: 'RECALL_NOW', entryId: id },
    { type: 'REMOVE', entryId: id },
    { type: 'RESTORE', entryId: id },
    { type: 'CONFIRM_ARRIVAL', entryId: id },
  ];
  it('LEFT is terminal for every owner command', () => {
    const h = new Harness({ chairs: 1, cfg: { 'queue.auto_call': false } });
    const a = h.join('u1', 0);
    h.ok({ type: 'LEAVE', entryId: a }, cust('u1'));
    for (const c of cmds(a)) {
      const r = applyCommand(h.s, c, { now: h.now, config: h.cfg, actor: OWNER });
      expect(r.ok, c.type).toBe(false);
      if (!r.ok) expect(['INVALID_TRANSITION', 'ALREADY_DONE', 'RESTORE_NOT_ALLOWED']).toContain(r.code);
    }
  });
  it('unknown entries and wrong actors are typed errors', () => {
    const h = new Harness();
    expect(h.err({ type: 'DONE', entryId: 'nope' }).code).toBe('ENTRY_NOT_FOUND');
    expect(h.err({ type: 'TIMER', timer: 'CUTOVER' }, OWNER).code).toBe('FORBIDDEN_ACTOR');
    expect(h.err({ type: 'WALK_IN', entryId: 'x', durationMin: 20 }, cust('u1')).code).toBe('FORBIDDEN_ACTOR');
  });
  it('stale entry versions are refused', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.walkIn();
    const v = h.e(a).version;
    h.ok({ type: 'START', entryId: a, entryVersion: v });
    expect(h.err({ type: 'DONE', entryId: a, entryVersion: v }).code).toBe('STALE_VERSION');
  });
});
