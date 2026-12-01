import { Injectable, Logger } from '@nestjs/common';
import type { Notification, Prisma, QueueDay } from '@prisma/client';
import {
  Actor,
  CommandOk,
  ConfigValues,
  ErrorCode,
  QueueCommand,
  QueueDaySnapshot,
  QueueEvent,
  applyCommand,
  businessDateFor,
  businessDayEnd,
  computeTimers,
  customerEntryView,
  dueTimers,
  evaluateAutoBlock,
  isActiveEntry,
  learnedMinutes,
  missCount,
  missWarning,
  nextTimerAt,
  openQueueDay,
  publicQueueSummary,
  scheduledCloseAt,
  HoursRange,
} from '@qcut/shared';
import { randomUUID } from 'node:crypto';
import { SealedService } from '../../common/audit.service';
import { AppConfigService } from '../../common/config.service';
import { ApiError, fail, isUniqueViolation } from '../../common/http';
import { PrismaService } from '../../common/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeService } from '../realtime/realtime.gateway';
import { dayToRow, entryToRow } from './snapshot';
import { ViewsService } from './views.service';

const DAY = 86_400_000;
type Tx = Prisma.TransactionClient;
/** Geographic centre of India: stand-in salon location before the on-site pin (no area). */
const INDIA_CENTRE = { lat: 20.5937, lng: 78.9629 };

type SalonRow = Prisma.SalonGetPayload<{ include: { area: { include: { zone: true } } } }>;

export interface CmdCtx {
  tx: Tx;
  day: QueueDay;
  salon: SalonRow;
  snapshot: QueueDaySnapshot;
  cfg: ConfigValues;
  now: number;
  /** The snapshot before the command (`snapshot` is the result inside `respond`). */
  prevSnapshot: QueueDaySnapshot;
  /** Row-only columns for entries created by this command (join location etc.). */
  newEntryRows: Map<string, Partial<Prisma.QueueEntryUncheckedCreateInput>>;
}

export interface RunOptions<R> {
  dayId: string;
  actor: Actor;
  /** Client device id (owner commands) for the event log. */
  deviceId?: string | null;
  idempotency?: { key: string; hash: string } | null;
  /** Joins (and owner commands that may re-activate a customer) lock the User row first (BR-03). */
  lockUserId?: string | null;
  now?: number;
  build: (c: CmdCtx) => Promise<QueueCommand> | QueueCommand;
  respond: (c: CmdCtx, r: CommandOk) => Promise<R> | R;
  /** Called after rollback with the refusal code (BR-18: every join refusal is logged). */
  onRefusal?: (code: ErrorCode) => Promise<void>;
  /** Error for a QueueEntry_one_active_per_customer violation (the I5 backstop). */
  activeConflictCode?: ErrorCode;
}

interface Committed {
  prev: QueueDaySnapshot;
  next: QueueDaySnapshot;
  events: QueueEvent[];
  salon: SalonRow;
  cfg: ConfigValues;
  now: number;
  notifications: Notification[];
}

const OWNER_NOTICES = new Set(['OWNER_IM_HERE_UNCONFIRMED', 'OWNER_MISSED_CUSTOMER_BACK', 'OWNER_STALE_QUEUE', 'OWNER_OPEN_AFTER_HOURS']);
const ENTRY_NOTICES = new Set(['CALL_WITHDRAWN', 'UNDO_CORRECTION', 'BACK_IN_LINE_RESTORED']);

/**
 * Queue writes (docs/API.md §8.1, BR-03). One transaction per command:
 *   lock User (joins) → lock QueueDay (FOR UPDATE) → CommandLog idempotency → applyCommand →
 *   persist snapshot / events / outbox / misses / nextTimerAt → CommandLog → COMMIT →
 *   publish sockets and kick the outbox (never before commit, A8; never when events is empty, D-26).
 */
@Injectable()
export class QueueService {
  private readonly log = new Logger('Queue');

  constructor(
    private readonly prisma: PrismaService,
    private readonly cfg: AppConfigService,
    private readonly views: ViewsService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeService,
    private readonly sealed: SealedService,
  ) {}

  private async salonFor(tx: Tx, salonId: string): Promise<SalonRow> {
    return tx.salon.findUniqueOrThrow({ where: { id: salonId }, include: { area: { include: { zone: true } } } });
  }

  async run<R>(o: RunOptions<R>, retried = false): Promise<R> {
    const now = o.now ?? Date.now();
    let committed: Committed | null = null;
    let body: R;
    try {
      body = await this.prisma.$transaction(
        async (tx) => {
          if (o.lockUserId) await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${o.lockUserId} FOR UPDATE`;
          const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "QueueDay" WHERE id = ${o.dayId} FOR UPDATE`;
          if (!locked.length) throw fail('QUEUE_DAY_NOT_FOUND');
          if (o.idempotency) {
            const prior = await tx.commandLog.findUnique({ where: { queueDayId_idempotencyKey: { queueDayId: o.dayId, idempotencyKey: o.idempotency.key } } });
            if (prior) {
              const stored = prior.response as { hash?: string; body?: R } | null;
              if (stored?.hash !== o.idempotency.hash) throw fail('IDEMPOTENCY_CONFLICT');
              return stored.body as R;
            }
          }
          const loaded = (await this.views.loadSnapshot(tx, o.dayId))!;
          const salon = await this.salonFor(tx, loaded.day.salonId);
          const cfg = await this.cfg.forSalon(salon.id, tx, now);
          const ctx: CmdCtx = { tx, day: loaded.day, salon, snapshot: loaded.snapshot, prevSnapshot: loaded.snapshot, cfg, now, newEntryRows: new Map() };
          const command = await o.build(ctx);
          const r = applyCommand(loaded.snapshot, command, { now, config: cfg, actor: o.actor });
          if (!r.ok) {
            if (r.code === 'INVARIANT_VIOLATION') this.log.error(`INVARIANT_VIOLATION on ${o.dayId} (${command.type}): ${String(r.details?.violations)}`);
            throw fail(r.code, r.details);
          }
          let notes: Notification[] = [];
          const commandId = o.idempotency?.key ?? randomUUID();
          if (!r.noop) {
            notes = await this.persist(ctx, r.snapshot, r.events.map((e) => ({ ...e, dayVersion: r.snapshot.version })), r, o.actor, o.deviceId ?? null, commandId);
          }
          const res = await o.respond({ ...ctx, snapshot: r.snapshot }, r);
          if (o.idempotency) {
            await tx.commandLog.create({
              data: {
                queueDayId: o.dayId,
                idempotencyKey: o.idempotency.key,
                commandType: command.type,
                actorType: o.actor.kind,
                actorId: actorId(o.actor),
                deviceId: o.deviceId ?? null,
                resultVersion: r.snapshot.version,
                response: { hash: o.idempotency.hash, body: res } as unknown as Prisma.InputJsonValue,
              },
            });
          }
          if (!r.noop) committed = { prev: loaded.snapshot, next: r.snapshot, events: r.events, salon, cfg, now, notifications: notes };
          return res;
        },
        { timeout: 20_000, maxWait: 10_000 },
      );
    } catch (e) {
      if (e instanceof ApiError) {
        if (o.onRefusal) await o.onRefusal(e.code).catch(() => undefined);
        throw e;
      }
      if (isUniqueViolation(e, 'one_active_per_customer')) {
        const code = o.activeConflictCode ?? 'CUSTOMER_HAS_ACTIVE_ENTRY';
        if (o.onRefusal) await o.onRefusal(code).catch(() => undefined);
        throw fail(code);
      }
      // Two requests with the same Idempotency-Key raced: the loser replays the winner's stored response.
      if (o.idempotency && !retried && isUniqueViolation(e, 'idempotencyKey')) return this.run(o, true);
      throw e;
    }
    if (committed) await this.afterCommit(committed);
    return body;
  }

  /**
   * Persist a committed engine result (§8.1 step 7). Returns the outbox rows (for socket notices).
   * `events` carry the day version each was emitted at (the sweeper may merge several commands).
   */
  private async persist(
    ctx: CmdCtx,
    next: QueueDaySnapshot,
    events: (QueueEvent & { dayVersion: number })[],
    r: Pick<CommandOk, 'notifications' | 'timers'>,
    actor: Actor,
    deviceId: string | null,
    commandId: string,
    timerOverride?: Date | null,
  ): Promise<Notification[]> {
    const { tx, snapshot: prev, salon, cfg, now } = ctx;
    const prevById = new Map(prev.entries.map((e) => [e.id, e]));

    // PII purge at close (D-16, ADM-09): copy walk-in names / notes to the sealed log first.
    for (const ev of events.filter((x) => x.type === 'PII_PURGED')) {
      const ids = (ev.data?.entryIds as string[] | undefined) ?? [];
      const items = ids
        .map((id) => prevById.get(id))
        .filter((e): e is NonNullable<typeof e> => !!e && (e.walkInName !== null || e.note !== null))
        .map((e) => ({ entryId: e.id, tokenNo: e.tokenNo, walkInName: e.walkInName, note: e.note }));
      if (items.length) await this.sealed.write(tx, 'QUEUE_PII', null, { salonId: salon.id, queueDayId: prev.id, businessDate: prev.businessDate, items }, new Date(now));
    }

    await tx.queueDay.update({
      where: { id: next.id },
      data: { ...dayToRow(next), nextTimerAt: timerOverride !== undefined ? timerOverride : toDate(nextTimerAt(r.timers)) },
    });

    // Entries: create new ones, then update changed ones (released locks first, for the partial unique index).
    const changed = next.entries.filter((e) => {
      const p = prevById.get(e.id);
      return !p || JSON.stringify(p) !== JSON.stringify(e);
    });
    for (const e of changed.filter((x) => !prevById.has(x.id))) {
      await tx.queueEntry.create({ data: { ...entryToRow(e), ...(ctx.newEntryRows.get(e.id) ?? {}), id: e.id, queueDayId: next.id, salonId: salon.id } });
    }
    const updates = changed.filter((x) => prevById.has(x.id)).sort((a, b) => Number(a.activeLock) - Number(b.activeLock));
    for (const e of updates) await tx.queueEntry.update({ where: { id: e.id }, data: entryToRow(e) });

    // Chairs: clear holders of changed chairs first (Chair.entryId is unique), then write the new state.
    const prevChairs = new Map(prev.chairs.map((c) => [c.number, c]));
    const changedChairs = next.chairs.filter((c) => JSON.stringify(prevChairs.get(c.number)) !== JSON.stringify(c));
    if (changedChairs.length) {
      await tx.chair.updateMany({ where: { queueDayId: next.id, number: { in: changedChairs.map((c) => c.number) } }, data: { entryId: null } });
      for (const c of changedChairs) {
        await tx.chair.update({ where: { queueDayId_number: { queueDayId: next.id, number: c.number } }, data: { active: c.active, state: c.state, entryId: c.entryId } });
      }
    }

    if (events.length) {
      await tx.queueEvent.createMany({
        data: events.map((ev) => ({
          queueDayId: next.id,
          entryId: ev.entryId ?? null,
          dayVersion: ev.dayVersion,
          type: ev.type,
          actorType: ev.actor,
          actorId: actorId(actor),
          deviceId,
          commandId,
          payload: (ev.data ?? undefined) as Prisma.InputJsonValue | undefined,
          at: new Date(ev.at),
        })),
      });
    }

    const notes = await this.notifications.enqueueIntents(tx, r.notifications, salon, now, cfg['notify.turn_ack_timeout_sec']);

    for (const ev of events) {
      const e = ev.entryId ? next.entries.find((x) => x.id === ev.entryId) : undefined;
      switch (ev.type) {
        case 'MISS_RECORDED':
          if (e?.customerUserId) notes.push(...(await this.recordMiss(tx, e.customerUserId, e.id, salon.id, now, cfg)));
          break;
        case 'MISS_UNRECORDED':
          if (e) await tx.miss.updateMany({ where: { entryId: e.id, voided: false }, data: { voided: true, voidedAt: new Date(now), voidNote: 'Undone by the salon' } });
          break;
        case 'RETURNED_TO_LINE':
        case 'WALKED_OUT':
        case 'ENTRY_AUTO_COMPLETED':
          if (e) await tx.queueEntry.update({ where: { id: e.id }, data: { learnEligible: false } });
          break;
        case 'UNDONE':
          if (e && ev.data?.kind === 'DONE') await tx.queueEntry.update({ where: { id: e.id }, data: { learnEligible: false } });
          break;
        case 'ENTRY_COMPLETED':
          if (e) await this.learn(tx, e.id, e.servingStartedAt, salon.id, next.id, cfg);
          break;
      }
    }
    return notes;
  }

  /** BR-19: a recorded miss → Miss row, gentle warning, optional auto cool-off (BR-19, ADM-05). */
  private async recordMiss(tx: Tx, userId: string, entryId: string, salonId: string, now: number, cfg: ConfigValues): Promise<Notification[]> {
    await tx.miss.create({ data: { userId, entryId, salonId, at: new Date(now) } });
    const rows = await tx.miss.findMany({ where: { userId, at: { gt: new Date(now - cfg['abuse.window_days'] * DAY) } }, select: { at: true, voided: true } });
    const count = missCount(rows.map((m) => ({ at: m.at.getTime(), voided: m.voided })), now, cfg);
    const out: Notification[] = [];
    const active = await tx.joinRestriction.findFirst({ where: { userId, liftedAt: null, until: { gt: new Date(now) } }, orderBy: { until: 'desc' } });
    const block = evaluateAutoBlock(count, now, active ? active.until.getTime() : null, cfg);
    if (block.block && block.until) {
      await tx.joinRestriction.create({ data: { userId, reason: 'AUTO', until: new Date(block.until), note: `${count} misses in ${cfg['abuse.window_days']} days` } });
      const n = await this.notifications.enqueue(tx, { userId, type: 'COOL_OFF', vars: { until: new Date(block.until).toISOString().slice(0, 10) }, priority: 'NORMAL' });
      if (n) out.push(n);
    } else if (missWarning(count, cfg)) {
      const n = await this.notifications.enqueue(tx, { userId, type: 'MISS_WARNING', vars: { count }, priority: 'NORMAL' });
      if (n) out.push(n);
    }
    return out;
  }

  /** BR-15 learning: median of the last eligible completions (offline-spanning services excluded). */
  private async learn(tx: Tx, entryId: string, servingStartedAt: number | null, salonId: string, dayId: string, cfg: ConfigValues) {
    if (servingStartedAt !== null) {
      const frozeDuring = await tx.queueEvent.count({ where: { queueDayId: dayId, type: 'OWNER_FROZEN', at: { gte: new Date(servingStartedAt) } } });
      if (frozeDuring) await tx.queueEntry.update({ where: { id: entryId }, data: { learnEligible: false } });
    }
    const rows = await tx.queueEntry.findMany({
      where: { salonId, state: 'COMPLETED', autoCompleted: false, learnEligible: true, servingStartedAt: { not: null }, completedAt: { not: null } },
      orderBy: { completedAt: 'desc' },
      take: cfg['eta.learn_samples'],
      select: { servingStartedAt: true, completedAt: true, partySize: true },
    });
    const samples = rows.reverse().map((r) => (r.completedAt!.getTime() - r.servingStartedAt!.getTime()) / 60_000 / Math.max(1, r.partySize));
    await tx.salon.update({ where: { id: salonId }, data: { learnedMinutes: learnedMinutes(samples, cfg) } });
  }

  // ------------------------------------------------------------------ open (QUE-01)

  async openDay<R>(o: {
    salonId: string;
    actor: Actor;
    deviceId?: string | null;
    activeChairs: number;
    idempotency: { key: string; hash: string } | null;
    respond: (tx: Tx, s: QueueDaySnapshot, salon: SalonRow, cfg: ConfigValues, now: number) => Promise<R>;
    now?: number;
  }): Promise<R> {
    const now = o.now ?? Date.now();
    let committed: Committed | null = null;
    const body = await this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Salon" WHERE id = ${o.salonId} FOR UPDATE`;
        if (o.idempotency) {
          const prior = await tx.commandLog.findFirst({ where: { idempotencyKey: o.idempotency.key, queueDay: { salonId: o.salonId } } });
          if (prior) {
            const stored = prior.response as { hash?: string; body?: R } | null;
            if (stored?.hash !== o.idempotency.hash) throw fail('IDEMPOTENCY_CONFLICT');
            return stored.body as R;
          }
        }
        const salon = await this.salonFor(tx, o.salonId);
        const cfg = await this.cfg.forSalon(salon.id, tx, now);
        const cutover = cfg['queue.day_cutover'];
        const businessDate = businessDateFor(now, cutover);
        const running = await this.views.currentDay(tx, salon.id, now, cutover);
        if (running && (running.status !== 'CLOSED' || running.businessDate === businessDate)) throw fail('QUEUE_ALREADY_OPEN', { status: running.status });
        const hours = (salon.hours as unknown as HoursRange[]) ?? [];
        const r = openQueueDay(
          {
            id: randomUUID(),
            salonId: salon.id,
            salonType: salon.type,
            // Before the on-site pin exists, the legacy area centroid (or, with no area, the centre of India) stands in:
            // the walk-in queue works before verification, and app joins far from the stand-in are refused anyway.
            salonLocation:
              salon.lat !== null && salon.lng !== null
                ? { lat: salon.lat, lng: salon.lng }
                : salon.area
                  ? { lat: salon.area.centroidLat, lng: salon.area.centroidLng }
                  : INDIA_CENTRE,
            salonStatus: salon.status,
            businessDate,
            chairsTotal: salon.chairsTotal,
            activeChairs: o.activeChairs,
            closesAt: scheduledCloseAt(hours, businessDate, { closedTodayDate: salon.closedTodayDate }),
            cutoverAt: businessDayEnd(businessDate, cutover),
          },
          { now, config: cfg, actor: o.actor },
        );
        if (!r.ok) throw fail(r.code, r.details);
        const s = r.snapshot;
        await tx.queueDay.create({ data: { id: s.id, ...dayToRow(s), nextTimerAt: toDate(nextTimerAt(r.timers)) } });
        await tx.chair.createMany({ data: s.chairs.map((c) => ({ queueDayId: s.id, number: c.number, active: c.active, state: c.state, entryId: null })) });
        await tx.queueEvent.createMany({
          data: r.events.map((ev) => ({ queueDayId: s.id, dayVersion: s.version, type: ev.type, actorType: ev.actor, actorId: actorId(o.actor), deviceId: o.deviceId ?? null, payload: (ev.data ?? undefined) as Prisma.InputJsonValue | undefined, at: new Date(ev.at) })),
        });
        const res = await o.respond(tx, s, salon, cfg, now);
        if (o.idempotency) {
          await tx.commandLog.create({
            data: { queueDayId: s.id, idempotencyKey: o.idempotency.key, commandType: 'OPEN', actorType: o.actor.kind, actorId: actorId(o.actor), deviceId: o.deviceId ?? null, resultVersion: s.version, response: { hash: o.idempotency.hash, body: res } as unknown as Prisma.InputJsonValue },
          });
        }
        committed = { prev: { ...s, entries: [] }, next: s, events: r.events, salon, cfg, now, notifications: [] };
        return res;
      },
      { timeout: 20_000, maxWait: 10_000 },
    );
    if (committed) await this.afterCommit(committed);
    return body;
  }

  // ------------------------------------------------------------------ sweeper (BR-03, D-13)

  /**
   * Apply every due timer of one QueueDay as SYSTEM `TIMER` commands under the day lock. Not-due or
   * no-op timers change nothing; nextTimerAt moves to the next future deadline. Safe to run from any
   * instance at any time (idempotent), so a restart or a second sweeper never double-fires.
   */
  async sweepDay(dayId: string, now = Date.now()): Promise<number> {
    let committed: Committed | null = null;
    let applied = 0;
    await this.prisma.$transaction(
      async (tx) => {
        const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "QueueDay" WHERE id = ${dayId} FOR UPDATE`;
        if (!locked.length) return;
        const loaded = (await this.views.loadSnapshot(tx, dayId))!;
        if (loaded.snapshot.status === 'CLOSED') {
          await tx.queueDay.update({ where: { id: dayId }, data: { nextTimerAt: null } });
          return;
        }
        const salon = await this.salonFor(tx, loaded.day.salonId);
        const cfg = await this.cfg.forSalon(salon.id, tx, now);
        let s = loaded.snapshot;
        const events: (QueueEvent & { dayVersion: number })[] = [];
        const notifications: CommandOk['notifications'] = [];
        for (const t of dueTimers(computeTimers(s, cfg), now)) {
          const r = applyCommand(s, { type: 'TIMER', timer: t.kind, entryId: t.entryId }, { now, config: cfg, actor: { kind: 'SYSTEM' } });
          if (!r.ok) {
            this.log.error(`Timer ${t.kind} on ${dayId} failed: ${r.code} ${JSON.stringify(r.details ?? {})}`);
            continue;
          }
          if (r.noop) continue;
          applied++;
          s = r.snapshot;
          events.push(...r.events.map((e) => ({ ...e, dayVersion: r.snapshot.version })));
          notifications.push(...r.notifications);
        }
        const future = computeTimers(s, cfg).filter((t) => t.dueAt > now);
        const nextAt = toDate(nextTimerAt(future));
        if (!applied) {
          await tx.queueDay.update({ where: { id: dayId }, data: { nextTimerAt: nextAt } });
          return;
        }
        const ctx: CmdCtx = { tx, day: loaded.day, salon, snapshot: loaded.snapshot, prevSnapshot: loaded.snapshot, cfg, now, newEntryRows: new Map() };
        const notes = await this.persist(ctx, s, events, { notifications, timers: [] }, { kind: 'SYSTEM' }, null, randomUUID(), nextAt);
        committed = { prev: loaded.snapshot, next: s, events, salon, cfg, now, notifications: notes };
      },
      { timeout: 20_000, maxWait: 10_000 },
    );
    if (committed) await this.afterCommit(committed);
    return applied;
  }

  /** SYNC after a config change (ADM-02): re-run the commit cycle for an open day. */
  async sync(dayId: string) {
    return this.run({ dayId, actor: { kind: 'SYSTEM' }, build: () => ({ type: 'SYNC' }), respond: () => null }).catch((e) => this.log.warn(`SYNC ${dayId}: ${String(e)}`));
  }

  // ------------------------------------------------------------------ owner presence (BR-16, D-26)

  private presenceAt = new Map<string, number>();

  /**
   * Record owner presence on today's day (`OWNER_PRESENCE`). Bumps the version but emits no events,
   * so nothing is broadcast. `force` skips the 30 s per-salon throttle (heartbeats, ping acks).
   */
  async touchPresence(salonId: string, ownerUserId: string, deviceId: string | null, source: 'HEARTBEAT' | 'PING_ACK' | 'REQUEST', force = false): Promise<{ day: QueueDay | null; frozen: boolean; version: number | null }> {
    const now = Date.now();
    if (!force && (this.presenceAt.get(salonId) ?? 0) + 30_000 > now) return { day: null, frozen: false, version: null };
    this.presenceAt.set(salonId, now);
    const cfg = await this.cfg.forSalon(salonId);
    const day = await this.views.currentDay(this.prisma, salonId, now, cfg['queue.day_cutover']);
    if (!day || day.status === 'CLOSED') return { day, frozen: false, version: day?.version ?? null };
    const res = await this.run({
      dayId: day.id,
      actor: { kind: 'OWNER', userId: ownerUserId, deviceId: deviceId ?? undefined },
      deviceId,
      now,
      build: () => ({ type: 'OWNER_PRESENCE', source }),
      respond: (_c, r) => ({ frozen: r.snapshot.frozenSince !== null, version: r.snapshot.version }),
    });
    return { day, ...res };
  }

  // ------------------------------------------------------------------ publish (after commit)

  private async afterCommit(c: Committed) {
    this.notifications.kick();
    if (!c.events.length) return; // D-26: presence-only commits are not broadcast.
    try {
      const s = c.next;
      const board = await this.views.ownerBoard(this.prisma, s, c.salon, c.cfg, c.now);
      this.realtime.emit(`salon:${s.salonId}:owner`, 'board', { queueDayId: s.id, version: s.version, board });
      this.realtime.emit(`salon:${s.salonId}:public`, 'public', { salonId: s.salonId, version: s.version, summary: publicQueueSummary(s, s.salonId, c.salon.status, c.now, c.cfg) });
      const prevById = new Map(c.prev.entries.map((e) => [e.id, JSON.stringify(e)]));
      for (const e of s.entries) {
        if (!e.customerUserId) continue;
        if (!isActiveEntry(e) && prevById.get(e.id) === JSON.stringify(e)) continue;
        const view = customerEntryView(s, e.id, c.now, c.cfg);
        if (view) this.realtime.emit(`entry:${e.id}`, 'entry', { entryId: e.id, version: s.version, entry: view });
      }
      for (const n of c.notifications) {
        const notice = { type: n.type, ...(n.entryId ? { entryId: n.entryId } : {}), vars: (n.vars as Record<string, string | number>) ?? {}, at: c.now };
        if (OWNER_NOTICES.has(n.type)) this.realtime.emit(`salon:${s.salonId}:owner`, 'notice', notice);
        if (ENTRY_NOTICES.has(n.type) && n.entryId) this.realtime.emit(`entry:${n.entryId}`, 'notice', notice);
      }
    } catch (e) {
      this.log.error(`publish failed: ${String(e)}`);
    }
  }
}

function toDate(m: number | null): Date | null {
  return m === null ? null : new Date(m);
}

export function actorId(a: Actor): string | null {
  return a.kind === 'CUSTOMER' || a.kind === 'OWNER' ? a.userId : a.kind === 'ADMIN' ? a.adminId : null;
}
