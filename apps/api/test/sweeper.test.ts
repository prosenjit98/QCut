/** BR-03 / D-13 sweeper: one leader via pg advisory lock; due TIMER commands fire exactly once. */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { SWEEPER_LOCK_KEY } from '../src/modules/jobs/jobs.service';
import { fixture, Fixture, openDay, ownerCmd, reset, services } from './helpers';

const MIN = 60_000;
const s = services();
let f: Fixture;
let dayId: string;
let t0: number;

beforeEach(async () => {
  await reset(s.prisma);
  f = await fixture(s);
  t0 = Date.now();
  dayId = (await openDay(s, f, t0)).id;
  // A walk-in is called at once: grace (5 min) starts now.
  await ownerCmd(s, f, dayId, { type: 'WALK_IN', entryId: randomUUID(), name: null, durationMin: 20 }, null, t0);
  // Owner present at +4 min, so +5.5 min is a grace expiry without an owner-offline freeze.
  await s.queue.run({ dayId, actor: f.ownerActor, now: t0 + 4 * MIN, build: () => ({ type: 'OWNER_PRESENCE', source: 'HEARTBEAT' }), respond: () => null });
});
afterAll(() => s.prisma.$disconnect());

const graceEvents = () => s.prisma.queueEvent.count({ where: { queueDayId: dayId, type: 'GRACE_EXPIRED' } });

describe('sweeper', () => {
  it('does nothing before the deadline and fires the grace timer once after it', async () => {
    expect(await s.jobs.sweepTick(t0 + 4.5 * MIN)).toBe(0);
    expect(await graceEvents()).toBe(0);
    expect(await s.jobs.sweepTick(t0 + 5.5 * MIN)).toBe(1);
    expect(await graceEvents()).toBe(1);
    expect(await s.jobs.sweepTick(t0 + 5.6 * MIN)).toBe(0);
    expect(await graceEvents()).toBe(1);
    const day = await s.prisma.queueDay.findUniqueOrThrow({ where: { id: dayId } });
    expect(day.nextTimerAt!.getTime()).toBeGreaterThan(t0 + 5.6 * MIN);
  });

  it('two sweepers ticking at once (two instances) fire it exactly once', async () => {
    const other = services(); // a second "API instance"
    const r = await Promise.all([s.jobs.sweepTick(t0 + 5.5 * MIN), other.jobs.sweepTick(t0 + 5.5 * MIN), s.queue.sweepDay(dayId, t0 + 5.5 * MIN)]);
    expect(await graceEvents()).toBe(1);
    expect(r.filter((x) => x === 1).length).toBe(1);
    await other.prisma.$disconnect();
  });

  it('a node that does not hold the advisory lock skips the tick', async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let locked!: () => void;
    const isLocked = new Promise<void>((r) => (locked = r));
    const holder = s.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SWEEPER_LOCK_KEY}::bigint)`;
        locked();
        await held;
      },
      { timeout: 30_000 },
    );
    await isLocked;
    expect(await s.jobs.sweepTick(t0 + 5.5 * MIN)).toBeNull();
    expect(await graceEvents()).toBe(0);
    release();
    await holder;
    expect(await s.jobs.sweepTick(t0 + 5.5 * MIN)).toBe(1);
  });

  it('survives a restart: a fresh instance re-reads the DB and does not double-fire', async () => {
    await s.jobs.sweepTick(t0 + 5.5 * MIN);
    const restarted = services();
    expect(await restarted.jobs.sweepTick(t0 + 5.7 * MIN)).toBe(0);
    expect(await graceEvents()).toBe(1);
    await restarted.prisma.$disconnect();
  });

  it('owner silence freezes the day at 5 min and the cutover closes it', async () => {
    await s.jobs.sweepTick(t0 + 10 * MIN);
    const frozen = await s.prisma.queueDay.findUniqueOrThrow({ where: { id: dayId } });
    expect(frozen.frozenSince).not.toBeNull();
    await s.jobs.sweepTick(frozen.cutoverAt.getTime() + 1000);
    const closed = await s.prisma.queueDay.findUniqueOrThrow({ where: { id: dayId } });
    expect(closed.status).toBe('CLOSED');
    expect(closed.closeReason).toBe('CUTOVER');
    expect(closed.nextTimerAt).toBeNull();
  });
});
