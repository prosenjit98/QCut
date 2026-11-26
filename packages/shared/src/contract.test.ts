import { describe, expect, it } from 'vitest';
import { clientConfig, defaultConfig } from './config';
import { applyCommand, openQueueDay } from './engine/engine';
import { ownerBoardView } from './engine/views';
import { commandResponseSchema, discoveryQuerySchema, meUserSchema, ownerBoardViewSchema, salonDetailSchema } from './schemas';
import { businessDayEnd, istInstant } from './time';

const cfg = defaultConfig();
const owner = { kind: 'OWNER' as const, userId: 'o1' };
const now = istInstant('2027-03-07', '10:00');

function boardWithServing() {
  const open = openQueueDay(
    { id: 'd1', salonId: 's1', salonType: 'MALE', salonLocation: { lat: 22.5, lng: 88.3 }, salonStatus: 'VERIFIED', businessDate: '2027-03-07', chairsTotal: 2, activeChairs: 2, closesAt: null, cutoverAt: businessDayEnd('2027-03-07') },
    { now, config: cfg, actor: owner },
  );
  if (!open.ok) throw new Error(open.code);
  const w = applyCommand(open.snapshot, { type: 'WALK_IN', entryId: 'e1', name: 'Guest', durationMin: 20 }, { now, config: cfg, actor: owner });
  if (!w.ok) throw new Error(w.code);
  const st = applyCommand(w.snapshot, { type: 'START', entryId: 'e1' }, { now: now + 60_000, config: cfg, actor: owner });
  if (!st.ok) throw new Error(st.code);
  return ownerBoardView(st.snapshot, now + 120_000, cfg);
}

describe('owner board lists entries in the chair (mobile contract)', () => {
  it('serving rows carry id, version, token, label, party, services and startedAt', () => {
    const b = boardWithServing();
    expect(b.serving).toHaveLength(1);
    expect(b.serving[0]).toMatchObject({ id: 'e1', token: 1, label: 'Guest', partySize: 1, state: 'SERVING', startedAt: now + 60_000, chairNo: 1 });
    expect(typeof b.serving[0].version).toBe('number');
    expect(b.waiting.every((r) => r.startedAt === null)).toBe(true);
    expect(ownerBoardViewSchema.safeParse(b).success).toBe(true);
  });

  it('commandResponse carries the affected entries and the created entry', () => {
    const board = boardWithServing();
    expect(commandResponseSchema.safeParse({ board, undo: null, entryIds: ['e1'], created: { entryId: 'e1', token: 1 } }).success).toBe(true);
    expect(commandResponseSchema.safeParse({ board, undo: null }).success).toBe(false);
  });
});

describe('client-facing schema additions', () => {
  it('queue.day_cutover is client-visible', () => {
    expect(clientConfig(cfg)['queue.day_cutover']).toBe('04:00');
  });
  it('meUser includes the own phone', () => {
    const me = { id: 'u1', role: 'OWNER', displayName: null, language: 'bn', status: 'ACTIVE', fallbackChannel: 'NONE', consentVersion: 'v1', ageConfirmedAt: null, salonId: null, ownerPinSet: false };
    expect(meUserSchema.safeParse(me).success).toBe(false);
    expect(meUserSchema.safeParse({ ...me, phone: '+919000000101' }).success).toBe(true);
  });
  it('discovery accepts maxWaitMin', () => {
    expect(discoveryQuerySchema.parse({ areaId: 'a1', maxWaitMin: '15' }).maxWaitMin).toBe(15);
    expect(discoveryQuerySchema.safeParse({ areaId: 'a1', maxWaitMin: '-1' }).success).toBe(false);
  });
  it('salonDetail.join.reason is an error code', () => {
    const join = salonDetailSchema.shape.join;
    expect(join.safeParse({ available: false, reason: 'QUEUE_CLOSED' }).success).toBe(true);
    expect(join.safeParse({ available: false, reason: 'Closed for Puja' }).success).toBe(false);
    expect(join.safeParse({ available: true, reason: null }).success).toBe(true);
  });
});
