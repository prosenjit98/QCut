/** One test per adversarial-scenario row A1–A29 (PRD §7.2), named after the row. */
import { describe, expect, it } from 'vitest';
import { defaultConfig, resolveConfig } from '../config/resolve';
import { etaForEntry } from '../eta';
import { businessDateFor, businessDayEnd, istInstant, nextBusinessDayStart } from '../time';
import { ADMIN, cust, facts, fixAt, Harness, MIN, OWNER, OWNER_B, SEC, SYSTEM } from '../test/kit';
import { customerEntryView, publicQueueSummary, salonCardStatus } from './views';

describe('Adversarial scenarios (§7.2)', () => {
  it('A1 Two chairs finish together, on two devices', () => {
    const h = new Harness({ chairs: 2 });
    const a = h.walkIn();
    const b = h.walkIn();
    h.ok({ type: 'START', entryId: a });
    h.ok({ type: 'START', entryId: b });
    const n9 = h.walkIn();
    const n10 = h.walkIn();
    h.ok({ type: 'DONE', entryId: a }, OWNER);
    h.ok({ type: 'DONE', entryId: b }, OWNER_B); // same instant, serialised
    expect(h.called(n9)).toBe(true);
    expect(h.called(n10)).toBe(true);
    expect(h.chairStates()).toEqual(['FREE', 'FREE']);
    h.ok({ type: 'START', entryId: n10 }, OWNER_B); // whoever reaches a chair first takes the lowest free one
    h.ok({ type: 'START', entryId: n9 }, OWNER);
    expect([h.e(n10).chairNo, h.e(n9).chairNo]).toEqual([1, 2]);
  });

  it('A2 Done on the same chair from two devices', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.walkIn();
    h.ok({ type: 'START', entryId: a });
    const v = h.e(a).version;
    h.ok({ type: 'DONE', entryId: a, entryVersion: v }, OWNER);
    expect(h.err({ type: 'DONE', entryId: a }, OWNER_B).code).toBe('ALREADY_DONE');
    expect(h.err({ type: 'DONE', entryId: a, entryVersion: v }, OWNER_B).code).toBe('STALE_VERSION');
  });

  it('A3 Remote joiner, empty salon, 3 km away', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.join('u1', 3000);
    expect(h.called(a)).toBe(false); // not callable before joinedAt + 12 min
    const view = customerEntryView(h.s, a, h.now, h.cfg)!;
    expect(view.arriveBy).toBe(h.now + 12 * MIN);
    h.min(5);
    const w = h.walkIn(); // walk-in served meanwhile
    expect(h.called(w)).toBe(true);
    h.ok({ type: 'START', entryId: w });
    h.min(8).ok({ type: 'DONE', entryId: w });
    expect(h.called(a)).toBe(true); // 13 min after join: callable
  });

  it('A4 (S15) Grace has expired; the owner Starts the person on the bench', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.join('u1', 0);
    const bench = h.walkIn();
    h.min(6).ok({ type: 'START', entryId: bench });
    expect(h.e(a).state).toBe('MISSED');
    expect(h.events('SERVE_NOW')[0].data?.victim).toBe('EXPIRED');

    // Within grace: the most recently called is un-called (T5, correction, keeps its place). Nobody is
    // told "go to Chair N": calls never name a chair, so the earlier-called entry is unaffected.
    const g = new Harness({ chairs: 2 });
    const x = g.join('u2', 0);
    g.sec(10);
    const y = g.join('u3', 0); // called last
    const z = g.walkIn();
    g.ok({ type: 'START', entryId: z, chairNo: 2 }); // owner seats z on chair 2
    expect(g.called(y)).toBe(false);
    expect(g.e(y)).toMatchObject({ state: 'NEAR', missedAt: null });
    expect(g.called(x)).toBe(true);
    expect(g.notes('CALL_WITHDRAWN')).toHaveLength(1);
    expect(g.notes('CALL_WITHDRAWN')[0].to).toMatchObject({ userId: 'u3' });
    expect(g.last!.notifications.map((n) => n.type)).not.toContain('CHAIR_CHANGED');
    expect(g.e(z).chairNo).toBe(2);
    // x arrives and takes whichever chair is free (chair 1).
    g.ok({ type: 'START', entryId: x });
    expect(g.e(x).chairNo).toBe(1);
  });

  it('A5 (S8) Recall now with every chair busy, or with auto-call off', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.join('u1', 0);
    h.ok({ type: 'NOT_HERE', entryId: a });
    const w = h.walkIn();
    h.ok({ type: 'START', entryId: w });
    h.walkIn();
    h.ok({ type: 'RECALL_NOW', entryId: a });
    expect(h.line()[0]).toBe(a);
    expect(h.called(a)).toBe(false);
    h.ok({ type: 'DONE', entryId: w });
    expect(h.called(a)).toBe(true);

    const g = new Harness({ chairs: 1, cfg: { 'queue.auto_call': false } });
    g.walkIn();
    const b = g.join('u2', 0);
    g.ok({ type: 'CALL_NEXT' });
    g.ok({ type: 'REMOVE', entryId: g.line()[0] === b ? b : g.line()[0] });
    g.ok({ type: 'CALL_NEXT' });
    g.ok({ type: 'NOT_HERE', entryId: b });
    g.ok({ type: 'RECALL_NOW', entryId: b });
    expect(g.called(b)).toBe(false); // waits for Call next
    g.ok({ type: 'CALL_NEXT' });
    expect(g.called(b)).toBe(true);
  });

  it('A6 Undo Done after the auto-called #B has Started', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.walkIn();
    h.ok({ type: 'START', entryId: a });
    const b = h.walkIn();
    h.ok({ type: 'DONE', entryId: a }, OWNER);
    const undoDone = h.undoId();
    expect(h.called(b)).toBe(true); // auto-called (no chair reserved)
    h.sec(3).ok({ type: 'START', entryId: b }, OWNER_B);
    expect(h.e(b).chairNo).toBe(1);
    const r = h.sec(2).err({ type: 'UNDO', undoId: undoDone }, OWNER);
    expect(r.code).toBe('UNDO_CHAIR_TAKEN');
    expect(r.details?.token).toBe(h.e(b).tokenNo); // "Can't undo: #B is in the chair"
    expect(h.e(a).state).toBe('COMPLETED');
    expect(h.e(b).state).toBe('SERVING'); // nobody double-seated
  });

  it('A7 Undo Done while #B is only called', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.walkIn();
    h.ok({ type: 'START', entryId: a });
    const b = h.join('u2', 0);
    h.ok({ type: 'DONE', entryId: a });
    expect(h.called(b)).toBe(true);
    h.ok({ type: 'UNDO', undoId: h.undoId() });
    expect(h.e(a).state).toBe('SERVING');
    expect(h.called(b)).toBe(false);
    expect(h.notes('CALL_WITHDRAWN')[0].to).toMatchObject({ kind: 'CUSTOMER', userId: 'u2' });
  });

  it('A8 (S18) Leave while being called, even during a Break', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.join('u1', 0);
    const w = h.walkIn();
    h.ok({ type: 'START_BREAK', until: h.now + 15 * MIN });
    const r = h.ok({ type: 'LEAVE', entryId: a }, cust('u1'));
    expect(h.chair(1).state).toBe('FREE');
    expect(h.called(w)).toBe(false); // next call waits for the break to end
    expect(r.events.map((e) => e.type)).toContain('LATE_CANCEL');
    h.min(15).timer('BREAK_END');
    expect(h.called(w)).toBe(true);
  });

  it('A9 Not here 30 s after the call', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.join('u1', 0);
    h.sec(30).ok({ type: 'NOT_HERE', entryId: a });
    expect(h.e(a).ownerInitiatedMiss).toBe(true);
    h.min(61).timer('REJOIN_WINDOW_END', a);
    expect(h.e(a).finalisedAt).not.toBeNull();
    expect(h.e(a).missRecorded).toBe(false);
  });

  it("A10 (S5, S6) Owner's phone in their pocket or screen off for 20 min", () => {
    const h = new Harness({ chairs: 1 });
    const a = h.join('u1', 0);
    for (let i = 0; i < 10; i++) {
      h.min(2).ok({ type: 'TIMER', timer: 'PRESENCE_CHECK' }, SYSTEM);
      h.ok({ type: 'OWNER_PRESENCE', source: 'PING_ACK' });
    }
    expect(h.s.frozenSince).toBeNull();
    expect(salonCardStatus(h.s, 'VERIFIED', h.now, h.cfg)).not.toBe('NOT_RESPONDING');
    expect(h.e(a).graceDeadline).not.toBeNull();
  });

  it('A11 Owner phone actually dead', () => {
    const h = new Harness({ chairs: 1, heartbeat: false, cfg: { 'queue.auto_miss_on_grace_expiry': true } });
    const a = h.join('u1', 0);
    const deadline = h.e(a).graceDeadline!;
    h.min(3).timer('PRESENCE_CHECK');
    expect(h.notes('OWNER_PRESENCE_PING')).toHaveLength(1);
    h.min(2).timer('PRESENCE_CHECK'); // 5 min silent → freeze, grace backdated to last presence
    expect(h.s.frozenSince).toBe(h.now);
    expect(h.e(a).graceDeadline).toBeNull();
    expect(h.e(a).graceRemainingMs).toBe(deadline - h.s.ownerLastPresenceAt);
    h.min(1).timer('GRACE_EXPIRY', a); // auto-miss can't fire while frozen
    expect(h.e(a).state).toBe('NEAR');
    h.min(5);
    expect(h.err({ type: 'JOIN', entryId: 'j', customerUserId: 'u5', partySize: 1, serviceIds: [], durationMin: 20, fix: fixAt(10, h.now), notificationsOk: true, facts: facts() }, cust('u5')).code).toBe(
      'OWNER_NOT_RESPONDING',
    );
    expect(salonCardStatus(h.s, 'VERIFIED', h.now, h.cfg)).toBe('NOT_RESPONDING');
    expect(customerEntryView(h.s, a, h.now, h.cfg)!.banners).toContain('NOT_RESPONDING');
    h.ok({ type: 'OWNER_PRESENCE', source: 'HEARTBEAT' });
    expect(h.s.frozenSince).toBeNull();
    expect(h.e(a).graceDeadline).toBe(h.now + (deadline - (h.s.openedAt)));
  });

  it('A12 (S11) Eid eve with service past midnight; the cutover arrives with #30 Serving', () => {
    const h = new Harness({ chairs: 1, closesAt: istInstant('2027-03-08', '01:00') });
    h.advance(istInstant('2027-03-08', '00:30') - h.now);
    const a = h.join('u1', 0);
    h.ok({ type: 'START', entryId: a });
    h.advance(istInstant('2027-03-08', '04:00') - h.now).timer('CUTOVER');
    expect(h.s.status).toBe('CLOSED');
    expect(h.s.closeReason).toBe('CUTOVER');
    expect(h.e(a)).toMatchObject({ state: 'COMPLETED', autoCompleted: true });
    expect(h.notes('RATE_VISIT')).toHaveLength(0);
    expect(h.err({ type: 'REOPEN', salonStatus: 'VERIFIED' }).code).toBe('REOPEN_NOT_ALLOWED');
  });

  it('A13 Close now with app customers on their way', () => {
    const h = new Harness({ chairs: 1 });
    const missed = h.join('u0', 0);
    h.min(4).ok({ type: 'NOT_HERE', entryId: missed });
    const a = h.join('u1', 3000);
    const b = h.join('u2', 4000);
    h.ok({ type: 'CLOSE', mode: 'NOW' });
    for (const id of [a, b]) expect(h.e(id)).toMatchObject({ state: 'REMOVED', removalReason: 'DAY_CLOSED' });
    expect(h.notes('DAY_CLOSED').map((n) => (n.to as { userId: string }).userId).sort()).toEqual(['u1', 'u2']);
    expect(h.e(missed)).toMatchObject({ missRecorded: false });
    expect(h.e(missed).finalisedAt).not.toBeNull();
  });

  it('A14 (S4) Location-denied join, then "I\'m here" tapped from home', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.join('u1', null);
    expect(h.e(a)).toMatchObject({ trust: 'APPROXIMATE', noFix: true });
    h.join('u2', null);
    expect(h.err({ type: 'JOIN', entryId: 'x3', customerUserId: 'u3', partySize: 1, serviceIds: [], durationMin: 20, fix: null, notificationsOk: true, facts: facts() }, cust('u3')).code).toBe('NO_FIX_CAP');
    h.ok({ type: 'IM_HERE', entryId: a, fix: fixAt(2000, h.now, 30) }, cust('u1'));
    expect(h.e(a).arrivalTrust).toBe('UNCONFIRMED');
    expect(h.notes('OWNER_IM_HERE_UNCONFIRMED')).toHaveLength(1);
    expect(h.called(a)).toBe(false);
    expect(customerEntryView(h.s, a, h.now, h.cfg)!.banners).toContain('ARRIVAL_UNCONFIRMED');
    h.ok({ type: 'CONFIRM_ARRIVAL', entryId: a });
    expect(h.called(a)).toBe(true);
  });

  it('A15 Indoor join in a Zone C lane, accuracy 900 m', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.join('u1', 1000, {}, 900);
    expect(h.e(a)).toMatchObject({ trust: 'APPROXIMATE', trustReason: 'POOR_ACCURACY' });
    h.min(30).ok({ type: 'SYNC' }, SYSTEM);
    expect(h.called(a)).toBe(false);
    h.ok({ type: 'IM_HERE', entryId: a, fix: fixAt(150, h.now, 400) }, cust('u1')); // 150 ≤ 300 + min(400, 300)
    expect(h.e(a).arrivalTrust).toBe('VERIFIED');
    expect(h.called(a)).toBe(true);
  });

  it('A16 (S1) 3 chairs: #3 BUSY, one person called, #1 and #2 FREE; owner sets 2 chairs, then 1', () => {
    const k = new Harness({ chairs: 3, cfg: { 'queue.auto_call': false } });
    const busy = k.walkIn();
    k.ok({ type: 'START', entryId: busy, chairNo: 3 });
    const held = k.walkIn();
    k.ok({ type: 'CALL_NEXT' });
    expect(k.called(held)).toBe(true);
    expect(k.chairStates()).toEqual(['FREE', 'FREE', 'BUSY']); // the call reserves nothing
    k.ok({ type: 'SET_CHAIRS', count: 2 });
    // FREE chairs only, highest number first: chair 2 goes; chair 3 (BUSY) keeps its number.
    expect(k.s.chairs.map((c) => [c.number, c.active, c.state])).toEqual([
      [1, true, 'FREE'],
      [2, false, 'FREE'],
      [3, true, 'BUSY'],
    ]);
    expect(k.called(held)).toBe(true); // 1 call ≤ 1 free chair: no correction
    expect(k.notes('CALL_WITHDRAWN')).toHaveLength(0);
    k.ok({ type: 'SET_CHAIRS', count: 1 }); // chair 1 off; 0 free < 1 call → un-call with a correction
    expect(k.s.chairs.map((c) => [c.number, c.active, c.state])).toEqual([
      [1, false, 'FREE'],
      [2, false, 'FREE'],
      [3, true, 'BUSY'],
    ]);
    expect(k.called(held)).toBe(false);
    expect(k.events('CALL_WITHDRAWN')[0].data).toMatchObject({ reason: 'CHAIR_REMOVED' });
    expect(k.err({ type: 'SET_CHAIRS', count: 0 }).code).toBe('CHAIRS_OUT_OF_RANGE');
    k.ok({ type: 'DONE', entryId: busy });
    expect(k.err({ type: 'SET_CHAIRS', count: 4 }).code).toBe('CHAIRS_OUT_OF_RANGE');
  });

  it('A16b Reducing chairs never switches off a BUSY chair', () => {
    const k = new Harness({ chairs: 2 });
    const a = k.walkIn();
    const b = k.walkIn();
    k.ok({ type: 'START', entryId: a });
    k.ok({ type: 'START', entryId: b });
    expect(k.err({ type: 'SET_CHAIRS', count: 1 })).toMatchObject({ code: 'CHAIRS_IN_USE', details: { busy: 2 } });
  });

  it('A17 (S2) Party of 3 at a 2-chair salon', () => {
    const h = new Harness({ chairs: 2, cfg: { 'queue.auto_call': false } });
    const party = h.join('u1', 0, { partySize: 3, durationMin: 20 });
    const next = h.walkIn();
    const later = h.walkIn();
    const eta = etaForEntry(h.s, h.e(later), h.now, h.cfg);
    expect(eta.etaMin).toBe(Math.round((3 * 20 + 20) / 2)); // party counts 3 × d
    h.cfg = { ...h.cfg, 'queue.auto_call': true };
    h.ok({ type: 'SYNC' }, SYSTEM);
    expect(h.called(party)).toBe(true); // one entry, one call (one chair at Start)
    expect(h.called(next)).toBe(true); // the other free chair calls the next entry
    expect(publicQueueSummary(h.s, 'salon-1', 'VERIFIED', h.now, h.cfg)).toMatchObject({ inLine: 3, people: 5 });
  });

  it('A18 Break starts while #14 is called', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.join('u1', 0);
    h.min(1).ok({ type: 'START_BREAK', until: h.now + 20 * MIN });
    expect(h.called(a)).toBe(true); // still called (no chair is held for them)
    expect(h.e(a).graceDeadline).toBeNull();
    expect(h.e(a).graceRemainingMs).toBe(4 * MIN); // paused
    expect(h.notes('BREAK_STARTED')[0].to).toMatchObject({ userId: 'u1' });
    h.min(20).timer('BREAK_END');
    expect(h.e(a).graceDeadline).toBe(h.now + 4 * MIN);
  });

  it("A19 (S3) A verified joiner's Arrive-by passes while they're still 3 km away", () => {
    const h = new Harness({ chairs: 1 });
    const a = h.join('u1', 3000);
    h.min(12).timer('EARLIEST_CALL', a);
    expect(h.called(a)).toBe(true); // called with grace
    h.min(6).ok({ type: 'NOT_HERE', entryId: a });
    h.min(20).ok({ type: 'BACK_IN_LINE', entryId: a });
    h.min(60).timer('REJOIN_WINDOW_END', a);
    expect(h.e(a).missRecorded).toBe(false);
  });

  it("A20 (S7) Customer's phone dies after joining", () => {
    const h = new Harness({ chairs: 1 });
    const a = h.join('u1', 0);
    h.min(6).ok({ type: 'NOT_HERE', entryId: a });
    h.min(10).ok({ type: 'BACK_IN_LINE', entryId: a }); // owner sees them arrive
    expect(h.e(a)).toMatchObject({ arrivalTrust: 'OWNER_CONFIRMED', missRecorded: false });
  });

  it('A21 (S9) Back in line while online joins are off, or on Break', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.join('u1', 0);
    h.min(6).ok({ type: 'NOT_HERE', entryId: a });
    h.ok({ type: 'SET_ONLINE_JOINS', enabled: false });
    h.ok({ type: 'START_BREAK', until: h.now + 10 * MIN });
    h.ok({ type: 'BACK_IN_LINE', entryId: a });
    expect(h.called(a)).toBe(false); // call waits for the break
    h.min(10).timer('BREAK_END');
    expect(h.called(a)).toBe(true);
  });

  it('A22 (S10) A mistaken Remove of a Waiting entry', () => {
    const h = new Harness({ chairs: 1, cfg: { 'queue.auto_call': false } });
    h.walkIn();
    const a = h.join('u1', 0);
    h.walkIn();
    const order = h.line();
    h.ok({ type: 'REMOVE', entryId: a });
    h.sec(5).ok({ type: 'UNDO', undoId: h.undoId() });
    expect(h.line()).toEqual(order);
    h.ok({ type: 'REMOVE', entryId: a });
    h.min(30).ok({ type: 'RESTORE', entryId: a });
    expect(h.line()).toEqual(order);
  });

  it("A23 (S12) Admin locks Global auto_call=false while a salon's owner value is true", () => {
    const r = resolveConfig({ 'queue.auto_call': false }, { 'queue.auto_call': true }, {}, { 'queue.auto_call': true });
    expect(r.values['queue.auto_call']).toBe(false);
    expect(r.meta['queue.auto_call']).toMatchObject({ source: 'GLOBAL_LOCKED', ownerMasked: true });
    const h = new Harness({ chairs: 2 });
    const a = h.walkIn();
    h.cfg = defaultConfig({ 'queue.auto_call': r.values['queue.auto_call'] });
    h.ok({ type: 'SYNC' }, SYSTEM);
    expect(h.called(a)).toBe(true); // existing call stays
    const b = h.walkIn();
    expect(h.called(b)).toBe(false); // new calls need Call next
  });

  it('A24 (S13) Admin suspends a salon with 6 in line', () => {
    const h = new Harness({ chairs: 1 });
    const ids = Array.from({ length: 6 }, (_, i) => h.join(`u${i}`, 0));
    expect(h.err({ type: 'JOIN', entryId: 'n', customerUserId: 'u9', partySize: 1, serviceIds: [], durationMin: 20, fix: fixAt(0, h.now), notificationsOk: true, facts: facts({ salonStatus: 'SUSPENDED' }) }, cust('u9')).code).toBe(
      'SALON_SUSPENDED',
    );
    expect(salonCardStatus(h.s, 'SUSPENDED', h.now, h.cfg)).toBe('CLOSED');
    h.ok({ type: 'START', entryId: ids[0] }); // owner keeps serving
    h.ok({ type: 'DONE', entryId: ids[0] });
    expect(h.notes('DAY_CLOSED')).toHaveLength(0); // not notified unless force-closed
    h.ok({ type: 'CLOSE', mode: 'NOW' }, ADMIN);
    expect(h.s.closeReason).toBe('ADMIN');
    expect(h.notes('DAY_CLOSED')).toHaveLength(5);
    expect(h.err({ type: 'REOPEN', salonStatus: 'SUSPENDED' }).code).toBe('SALON_SUSPENDED');
  });

  it('A25 (S14) One customer joins salons A and B within 50 ms', () => {
    const h = new Harness({ chairs: 1 });
    h.join('u1', 0);
    // Same day, same customer → refused by the engine; across salons the API passes the DB fact
    // (User row lock + partial unique index).
    expect(h.err({ type: 'JOIN', entryId: 'b', customerUserId: 'u1', partySize: 1, serviceIds: [], durationMin: 20, fix: fixAt(0, h.now), notificationsOk: true, facts: facts() }, cust('u1')).code).toBe('ALREADY_IN_QUEUE');
    const other = new Harness({ chairs: 1 });
    expect(other.err({ type: 'JOIN', entryId: 'b', customerUserId: 'u1', partySize: 1, serviceIds: [], durationMin: 20, fix: fixAt(0, other.now), notificationsOk: true, facts: facts({ customerHasActiveEntry: true }) }, cust('u1')).code).toBe(
      'ALREADY_IN_QUEUE',
    );
  });

  it('A26 (S16) Admin moves the cutover from 04:00 to 02:00 at 03:00', () => {
    const now = istInstant('2027-03-08', '03:00');
    expect(businessDateFor(now, '04:00')).toBe('2027-03-07');
    const effectiveFrom = nextBusinessDayStart(now, '04:00');
    expect(effectiveFrom).toBe(istInstant('2027-03-08', '04:00'));
    const row = { value: '02:00', prevValue: '04:00', effectiveFrom };
    expect(resolveConfig({ 'queue.day_cutover': row }, {}, {}, {}, { now }).values['queue.day_cutover']).toBe('04:00');
    expect(resolveConfig({ 'queue.day_cutover': row }, {}, {}, {}, { now: effectiveFrom }).values['queue.day_cutover']).toBe('02:00');
    // The running day keeps its own cutoverAt: no forced close at 03:00.
    const h = new Harness({ chairs: 1 });
    h.advance(now - h.now).ok({ type: 'SYNC' }, SYSTEM);
    expect(h.s.status).toBe('OPEN');
    expect(h.s.cutoverAt).toBe(businessDayEnd('2027-03-07', '04:00'));
    // The next business day (08 Mar) ends at the new 02:00 cutover.
    expect(businessDayEnd('2027-03-08', '02:00')).toBe(istInstant('2027-03-09', '02:00'));
  });

  it('A27 (S17) Customer deletes their account while Waiting', () => {
    const h = new Harness({ chairs: 1, cfg: { 'queue.auto_call': false } });
    const a = h.join('u1', 0);
    h.ok({ type: 'LEAVE', entryId: a }, SYSTEM);
    expect(h.e(a)).toMatchObject({ state: 'LEFT', leftReason: 'ACCOUNT_DELETED', activeLock: false });
  });

  it('A28 MISSED, nobody acts, and the rejoin window ends', () => {
    const h = new Harness({ chairs: 1 });
    const a = h.join('u1', 0);
    h.min(6).ok({ type: 'NOT_HERE', entryId: a });
    h.min(59).timer('REJOIN_WINDOW_END', a);
    expect(h.last?.noop).toBe(true);
    h.min(1).timer('REJOIN_WINDOW_END', a);
    expect(h.e(a)).toMatchObject({ missRecorded: true, activeLock: false });
    expect(h.events('MISS_RECORDED')[0].data).toMatchObject({ customerUserId: 'u1' });
    h.timer('REJOIN_WINDOW_END', a); // idempotent
    expect(h.last?.noop).toBe(true);
  });

  it('A29 Return to line', () => {
    const h = new Harness({ chairs: 1 });
    const wrong = h.walkIn();
    h.ok({ type: 'START', entryId: wrong });
    const right = h.walkIn();
    h.ok({ type: 'RETURN_TO_LINE', entryId: wrong });
    expect(h.called(wrong)).toBe(false); // held 60 s, not re-called at once
    expect(h.called(right)).toBe(true);
    h.ok({ type: 'START', entryId: right });
    expect(h.e(right).state).toBe('SERVING');
    void SEC;
  });
});
