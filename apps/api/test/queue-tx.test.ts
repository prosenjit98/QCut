/** §8.1 command transaction: locks, idempotency, rollback, persistence, publish-after-commit, D-26. */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { ApiError } from '../src/common/http';
import { fixture, Fixture, openDay, ownerCmd, reset, SALON_PT, services } from './helpers';
import { randomUUID } from 'node:crypto';
import type { QueueCommand } from '@qcut/shared';

const s = services();
let f: Fixture;
let dayId: string;

const walkIn = (name: string | null = null): Extract<QueueCommand, { type: 'WALK_IN' }> => ({ type: 'WALK_IN', entryId: randomUUID(), name, durationMin: 20 });
const codeOf = async (p: Promise<unknown>) => p.then(() => 'OK', (e) => (e instanceof ApiError ? e.code : String(e)));

/** A customer join exactly like the controller: User row lock first, facts read under the lock. */
function join(customerId: string, dayIdArg: string) {
  const entryId = randomUUID();
  return s.queue.run({
    dayId: dayIdArg,
    actor: { kind: 'CUSTOMER', userId: customerId },
    lockUserId: customerId,
    activeConflictCode: 'ALREADY_IN_QUEUE',
    build: async (c) => ({
      type: 'JOIN',
      entryId,
      customerUserId: customerId,
      partySize: 1,
      serviceIds: [],
      durationMin: 20,
      note: null,
      fix: { lat: SALON_PT.lat + 0.002, lng: SALON_PT.lng, accuracyM: 20, takenAt: c.now, mock: false },
      notificationsOk: true,
      facts: {
        salonStatus: c.salon.status,
        salonTypeEnabled: true,
        zoneEnabled: true,
        customerHasActiveEntry: (await c.tx.queueEntry.count({ where: { customerUserId: customerId, activeLock: true } })) > 0,
        restrictedUntil: null,
        joinsLast24h: 0,
        lastJoinAtThisSalon: null,
        servicesQueueable: true,
      },
    }),
    respond: () => entryId,
  });
}

beforeEach(async () => {
  await reset(s.prisma);
  s.emitted.length = 0;
  f = await fixture(s);
  dayId = (await openDay(s, f)).id;
});
afterAll(() => s.prisma.$disconnect());

describe('idempotency (CommandLog)', () => {
  it('replays the stored response for a repeated key and applies the command once', async () => {
    const idem = { key: randomUUID(), hash: 'h1' };
    const cmd = walkIn('Guest');
    const a = await ownerCmd(s, f, dayId, cmd, idem);
    const b = await ownerCmd(s, f, dayId, { ...cmd, entryId: randomUUID() }, idem);
    expect(b).toEqual(a);
    expect(await s.prisma.queueEntry.count({ where: { queueDayId: dayId } })).toBe(1);
    expect(await s.prisma.commandLog.count({ where: { queueDayId: dayId } })).toBe(1);
  });

  it('refuses the same key with a different body (IDEMPOTENCY_CONFLICT)', async () => {
    const key = randomUUID();
    await ownerCmd(s, f, dayId, walkIn(), { key, hash: 'h1' });
    expect(await codeOf(ownerCmd(s, f, dayId, walkIn(), { key, hash: 'h2' }))).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('concurrent requests with one key create exactly one entry', async () => {
    const idem = { key: randomUUID(), hash: 'same' };
    const cmd = walkIn();
    const results = await Promise.all(Array.from({ length: 5 }, () => ownerCmd(s, f, dayId, cmd, idem)));
    // Replays come from jsonb (key order may differ), so compare structurally.
    for (const r of results) expect(r).toEqual(results[0]);
    expect(await s.prisma.queueEntry.count({ where: { queueDayId: dayId } })).toBe(1);
  });
});

describe('row lock serialises commands (BR-03)', () => {
  it('parallel walk-ins get unique consecutive tokens and one version bump each', async () => {
    const before = (await s.prisma.queueDay.findUniqueOrThrow({ where: { id: dayId } })).version;
    await Promise.all(Array.from({ length: 8 }, () => ownerCmd(s, f, dayId, walkIn())));
    const entries = await s.prisma.queueEntry.findMany({ where: { queueDayId: dayId }, orderBy: { tokenNo: 'asc' } });
    expect(entries.map((e) => e.tokenNo)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect((await s.prisma.queueDay.findUniqueOrThrow({ where: { id: dayId } })).version).toBe(before + 8);
    // Two free chairs → exactly the first two walk-ins are called (auto-call), and no chair is reserved
    // for them (PRD v0.5): both chairs stay FREE until someone Starts.
    const chairs = await s.prisma.chair.findMany({ where: { queueDayId: dayId } });
    expect(chairs.map((c) => c.state)).toEqual(['FREE', 'FREE']);
    expect(chairs.every((c) => c.entryId === null)).toBe(true);
    const called = entries.filter((e) => e.state === 'NEAR' && e.calledAt !== null);
    expect(called.map((e) => e.tokenNo)).toEqual([1, 2]);
    expect(called.every((e) => e.chairNo === null)).toBe(true);
  });

  it('two concurrent Done taps: one wins, the other gets ALREADY_DONE', async () => {
    await ownerCmd(s, f, dayId, walkIn());
    const e = await s.prisma.queueEntry.findFirstOrThrow({ where: { queueDayId: dayId } });
    await ownerCmd(s, f, dayId, { type: 'START', entryId: e.id });
    const codes = await Promise.all([codeOf(ownerCmd(s, f, dayId, { type: 'DONE', entryId: e.id })), codeOf(ownerCmd(s, f, dayId, { type: 'DONE', entryId: e.id }))]);
    expect(codes.sort()).toEqual(['ALREADY_DONE', 'OK']);
  });

  it('a customer joining two salons at once gets exactly one active entry (User lock + partial unique index)', async () => {
    const other = await s.prisma.salon.create({
      data: { code: 'QC-OTHER', name: 'Other', type: 'MALE', address: 'x', areaId: f.area.id, pinCode: '700019', lat: SALON_PT.lat, lng: SALON_PT.lng, chairsTotal: 1, status: 'VERIFIED', ownerUserId: (await s.prisma.user.create({ data: { phone: '+919111111111', role: 'OWNER' } })).id },
    });
    const day2 = (await s.queue.openDay({ salonId: other.id, actor: { kind: 'OWNER', userId: other.ownerUserId! }, activeChairs: 1, idempotency: null, respond: async (_t, snap) => snap })).id;
    const c = f.customers[0];
    const codes = await Promise.all([codeOf(join(c.id, dayId)), codeOf(join(c.id, day2))]);
    expect(codes.sort()).toEqual(['ALREADY_IN_QUEUE', 'OK']);
    expect(await s.prisma.queueEntry.count({ where: { customerUserId: c.id, activeLock: true } })).toBe(1);
  });
});

describe('rollback and persistence', () => {
  it('an engine refusal changes nothing (no version bump, no events)', async () => {
    await ownerCmd(s, f, dayId, walkIn());
    const day = await s.prisma.queueDay.findUniqueOrThrow({ where: { id: dayId } });
    const events = await s.prisma.queueEvent.count({ where: { queueDayId: dayId } });
    const e = await s.prisma.queueEntry.findFirstOrThrow({ where: { queueDayId: dayId } });
    expect(await codeOf(ownerCmd(s, f, dayId, { type: 'DONE', entryId: e.id }))).toBe('INVALID_TRANSITION');
    expect((await s.prisma.queueDay.findUniqueOrThrow({ where: { id: dayId } })).version).toBe(day.version);
    expect(await s.prisma.queueEvent.count({ where: { queueDayId: dayId } })).toBe(events);
  });

  it('persists events with the day version, outbox rows and nextTimerAt; publishes only after commit', async () => {
    const c = f.customers[1];
    s.emitted.length = 0;
    const entryId = await join(c.id, dayId);
    const day = await s.prisma.queueDay.findUniqueOrThrow({ where: { id: dayId } });
    const ev = await s.prisma.queueEvent.findMany({ where: { queueDayId: dayId, dayVersion: day.version } });
    expect(ev.map((x) => x.type)).toContain('ENTRY_JOINED');
    expect(JSON.stringify(ev.map((x) => x.payload))).not.toContain('C1'); // IDs only, never names (BR-22)
    expect(day.nextTimerAt).not.toBeNull();
    const joined = await s.prisma.notification.findFirst({ where: { entryId, type: 'JOINED' } });
    expect(joined?.status).toBe('PENDING');
    const entry = await s.prisma.queueEntry.findUniqueOrThrow({ where: { id: entryId } });
    expect(entry.joinDistanceM).toBeGreaterThan(150);
    expect(s.emitted.map((x) => x.event)).toEqual(expect.arrayContaining(['board', 'public', 'entry']));
    const board = s.emitted.find((x) => x.event === 'board')!.payload as { version: number };
    expect(board.version).toBe(day.version);
  });

  it('D-26: owner presence bumps the version but emits no events and broadcasts nothing', async () => {
    const before = await s.prisma.queueDay.findUniqueOrThrow({ where: { id: dayId } });
    const events = await s.prisma.queueEvent.count({ where: { queueDayId: dayId } });
    s.emitted.length = 0;
    await new Promise((r) => setTimeout(r, 5));
    await s.queue.touchPresence(f.salon.id, f.owner.id, 'dev-1', 'HEARTBEAT', true);
    const after = await s.prisma.queueDay.findUniqueOrThrow({ where: { id: dayId } });
    expect(after.version).toBe(before.version + 1);
    expect(after.ownerLastPresenceAt.getTime()).toBeGreaterThan(before.ownerLastPresenceAt.getTime());
    expect(await s.prisma.queueEvent.count({ where: { queueDayId: dayId } })).toBe(events);
    expect(s.emitted).toEqual([]);
  });

  it('close purges walk-in names to the sealed log first (D-16, ADM-09)', async () => {
    await ownerCmd(s, f, dayId, walkIn('Guest Name'));
    await ownerCmd(s, f, dayId, { type: 'CLOSE', mode: 'NOW' });
    expect(await s.prisma.queueEntry.count({ where: { queueDayId: dayId, walkInName: { not: null } } })).toBe(0);
    const sealed = await s.prisma.sealedRecord.findMany({ where: { kind: 'QUEUE_PII' } });
    expect(sealed.length).toBe(1);
    expect(JSON.stringify(s.sealed.decrypt(sealed[0].payloadEnc))).toContain('Guest Name');
  });
});
