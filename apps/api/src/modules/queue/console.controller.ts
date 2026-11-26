import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, Req } from '@nestjs/common';
import {
  breakRequestSchema,
  chairsRequestSchema,
  closeRequestSchema,
  CommandOk,
  CommandResponse,
  DaySummary,
  entryCommandRequestSchema,
  HoursRange,
  onlineJoinsRequestSchema,
  openQueueRequestSchema,
  QueueCommand,
  QueueDaySnapshot,
  removeRequestSchema,
  reopenRequestSchema,
  resolveDurationMin,
  scheduledCloseAt,
  startRequestSchema,
  undoRequestSchema,
  walkInRequestSchema,
  arrivalConfirmed,
  isLineState,
} from '@qcut/shared';
import type { Request } from 'express';
import { randomUUID } from 'node:crypto';
import { CurrentUser, Principal, Roles } from '../../common/auth';
import { AppConfigService } from '../../common/config.service';
import { fail, parse } from '../../common/http';
import { PrismaService } from '../../common/prisma.service';
import { idempotency, ownerSalonId, requirePin } from '../../common/request';
import { CmdCtx, QueueService } from './queue.service';
import { ViewsService } from './views.service';

type EntryBody = { entryVersion?: number };

/**
 * Queue console (QUE-01..08). Every write needs the Idempotency-Key header and runs one engine
 * command on the salon's current business day (docs/API.md §8). Online-only (L5).
 */
@Roles('OWNER')
@Controller('owner/queue')
export class ConsoleController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cfg: AppConfigService,
    private readonly queue: QueueService,
    private readonly views: ViewsService,
  ) {}

  private async dayFor(u: Principal) {
    const salonId = ownerSalonId(u);
    const cfg = await this.cfg.forSalon(salonId);
    const day = await this.views.currentDay(this.prisma, salonId, Date.now(), cfg['queue.day_cutover']);
    if (!day) throw fail('QUEUE_DAY_NOT_FOUND');
    return day;
  }

  private async respond(c: CmdCtx, r: CommandOk): Promise<CommandResponse> {
    const before = new Map(c.prevSnapshot.entries.map((e) => [e.id, e.version]));
    const changed = c.snapshot.entries.filter((e) => before.get(e.id) !== e.version).sort((a, b) => a.tokenNo - b.tokenNo);
    const fresh = c.snapshot.entries.find((e) => !before.has(e.id));
    return {
      board: await this.views.ownerBoard(c.tx, c.snapshot, c.salon, c.cfg, c.now),
      undo: r.undo ?? null,
      entryIds: changed.map((e) => e.id),
      created: fresh ? { entryId: fresh.id, token: fresh.tokenNo } : null,
    };
  }

  private async exec(u: Principal, req: Request, body: unknown, build: (c: CmdCtx) => Promise<QueueCommand> | QueueCommand, lockUserId?: string | null): Promise<CommandResponse> {
    const day = await this.dayFor(u);
    return this.queue.run({
      dayId: day.id,
      actor: { kind: 'OWNER', userId: u.id, deviceId: u.deviceId ?? undefined },
      deviceId: u.deviceId,
      idempotency: idempotency(req, body),
      lockUserId: lockUserId ?? null,
      build,
      respond: (c, r) => this.respond(c, r),
    });
  }

  /** Customer of an entry (to lock the User row before re-activating it: RESTORE, RECALL, UNDO). */
  private async customerOf(entryId: string | undefined): Promise<string | null> {
    if (!entryId) return null;
    const e = await this.prisma.queueEntry.findUnique({ where: { id: entryId }, select: { customerUserId: true } });
    return e?.customerUserId ?? null;
  }

  private async activeElsewhere(c: CmdCtx, entryId: string | undefined): Promise<boolean> {
    const e = entryId ? c.snapshot.entries.find((x) => x.id === entryId) : undefined;
    if (!e?.customerUserId) return false;
    return (await c.tx.queueEntry.count({ where: { customerUserId: e.customerUserId, activeLock: true, queueDayId: { not: c.day.id } } })) > 0;
  }

  // ------------------------------------------------------------------ open / read

  @Post('open')
  @HttpCode(200)
  async open(@CurrentUser() u: Principal, @Body() raw: unknown, @Req() req: Request): Promise<CommandResponse> {
    const b = parse(openQueueRequestSchema, raw);
    return this.queue.openDay({
      salonId: ownerSalonId(u),
      actor: { kind: 'OWNER', userId: u.id, deviceId: u.deviceId ?? undefined },
      deviceId: u.deviceId,
      activeChairs: b.activeChairs,
      idempotency: idempotency(req, b),
      respond: async (tx, s, salon, cfg, now) => ({ board: await this.views.ownerBoard(tx, s, salon, cfg, now), undo: null, entryIds: [], created: null }),
    });
  }

  @Get()
  async board(@CurrentUser() u: Principal) {
    const day = await this.dayFor(u);
    const loaded = (await this.views.loadSnapshot(this.prisma, day.id))!;
    const salon = await this.prisma.salon.findUniqueOrThrow({ where: { id: day.salonId } });
    const cfg = await this.cfg.forSalon(salon.id);
    // Today's day even when CLOSED (so Reopen is reachable); 404 only if nothing was opened this business day.
    return { ...(await this.views.ownerBoard(this.prisma, loaded.snapshot, salon, cfg, Date.now())), summary: daySummary(loaded.snapshot) };
  }

  @Get('summary')
  async summary(@CurrentUser() u: Principal, @Query('date') date?: string): Promise<DaySummary> {
    const salonId = ownerSalonId(u);
    const day = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? await this.prisma.queueDay.findUnique({ where: { salonId_businessDate: { salonId, businessDate: date } } }) : await this.dayFor(u);
    if (!day) throw fail('QUEUE_DAY_NOT_FOUND');
    const { snapshot } = (await this.views.loadSnapshot(this.prisma, day.id))!;
    return daySummary(snapshot);
  }

  // ------------------------------------------------------------------ line commands

  @Post('walk-ins')
  @HttpCode(200)
  async walkIn(@CurrentUser() u: Principal, @Body() raw: unknown, @Req() req: Request) {
    const b = parse(walkInRequestSchema, raw);
    return this.exec(u, req, b, async (c) => {
      const services = b.serviceIds.length ? await c.tx.service.findMany({ where: { id: { in: b.serviceIds }, salonId: c.salon.id, active: true } }) : [];
      if (services.length !== new Set(b.serviceIds).size) throw fail('VALIDATION_FAILED', { path: 'serviceIds', issue: 'Unknown service' });
      const durationMin = resolveDurationMin({ chosenServiceMinutes: services.map((s) => s.durationMin), learnedMin: c.salon.learnedMinutes, salonType: c.salon.type });
      return { type: 'WALK_IN', entryId: randomUUID(), name: b.name || null, partySize: b.partySize, serviceIds: b.serviceIds, durationMin };
    });
  }

  @Post('call-next')
  @HttpCode(200)
  callNext(@CurrentUser() u: Principal, @Body() raw: unknown, @Req() req: Request) {
    return this.exec(u, req, raw ?? {}, () => ({ type: 'CALL_NEXT' }));
  }

  @Post('entries/:id/start')
  @HttpCode(200)
  start(@CurrentUser() u: Principal, @Param('id') id: string, @Body() raw: unknown, @Req() req: Request) {
    const b = parse(startRequestSchema, raw);
    return this.exec(u, req, b, () => ({ type: 'START', entryId: id, entryVersion: b.entryVersion, chairNo: b.chairNo }));
  }

  private simple(type: 'DONE' | 'RETURN_TO_LINE' | 'WALKED_OUT' | 'NOT_HERE' | 'BACK_IN_LINE' | 'CONFIRM_ARRIVAL' | 'NUDGE') {
    return (u: Principal, id: string, raw: unknown, req: Request) => {
      const b: EntryBody = parse(entryCommandRequestSchema, raw);
      return this.exec(u, req, b, () => ({ type, entryId: id, entryVersion: b.entryVersion }) as QueueCommand);
    };
  }

  @Post('entries/:id/done')
  @HttpCode(200)
  done(@CurrentUser() u: Principal, @Param('id') id: string, @Body() raw: unknown, @Req() req: Request) {
    return this.simple('DONE')(u, id, raw, req);
  }

  @Post('entries/:id/return-to-line')
  @HttpCode(200)
  returnToLine(@CurrentUser() u: Principal, @Param('id') id: string, @Body() raw: unknown, @Req() req: Request) {
    return this.simple('RETURN_TO_LINE')(u, id, raw, req);
  }

  @Post('entries/:id/walked-out')
  @HttpCode(200)
  walkedOut(@CurrentUser() u: Principal, @Param('id') id: string, @Body() raw: unknown, @Req() req: Request) {
    return this.simple('WALKED_OUT')(u, id, raw, req);
  }

  @Post('entries/:id/not-here')
  @HttpCode(200)
  notHere(@CurrentUser() u: Principal, @Param('id') id: string, @Body() raw: unknown, @Req() req: Request) {
    return this.simple('NOT_HERE')(u, id, raw, req);
  }

  @Post('entries/:id/back-in-line')
  @HttpCode(200)
  backInLine(@CurrentUser() u: Principal, @Param('id') id: string, @Body() raw: unknown, @Req() req: Request) {
    return this.simple('BACK_IN_LINE')(u, id, raw, req);
  }

  @Post('entries/:id/confirm-arrival')
  @HttpCode(200)
  confirmArrival(@CurrentUser() u: Principal, @Param('id') id: string, @Body() raw: unknown, @Req() req: Request) {
    return this.simple('CONFIRM_ARRIVAL')(u, id, raw, req);
  }

  @Post('entries/:id/nudge')
  @HttpCode(200)
  nudge(@CurrentUser() u: Principal, @Param('id') id: string, @Body() raw: unknown, @Req() req: Request) {
    return this.simple('NUDGE')(u, id, raw, req);
  }

  @Post('entries/:id/recall')
  @HttpCode(200)
  async recall(@CurrentUser() u: Principal, @Param('id') id: string, @Body() raw: unknown, @Req() req: Request) {
    const b = parse(entryCommandRequestSchema, raw);
    return this.exec(u, req, b, async (c) => ({ type: 'RECALL_NOW', entryId: id, entryVersion: b.entryVersion, customerActiveElsewhere: await this.activeElsewhere(c, id) }), await this.customerOf(id));
  }

  @Post('entries/:id/remove')
  @HttpCode(200)
  remove(@CurrentUser() u: Principal, @Param('id') id: string, @Body() raw: unknown, @Req() req: Request) {
    const b = parse(removeRequestSchema, raw);
    return this.exec(u, req, b, () => ({ type: 'REMOVE', entryId: id, entryVersion: b.entryVersion, reason: b.reason }));
  }

  @Post('entries/:id/restore')
  @HttpCode(200)
  async restore(@CurrentUser() u: Principal, @Param('id') id: string, @Body() raw: unknown, @Req() req: Request) {
    const b = parse(entryCommandRequestSchema, raw);
    return this.exec(u, req, b, async (c) => ({ type: 'RESTORE', entryId: id, entryVersion: b.entryVersion, customerActiveElsewhere: await this.activeElsewhere(c, id) }), await this.customerOf(id));
  }

  @Post('undo')
  @HttpCode(200)
  async undo(@CurrentUser() u: Principal, @Body() raw: unknown, @Req() req: Request) {
    const b = parse(undoRequestSchema, raw);
    const day = await this.dayFor(u);
    const rec = ((day.undos as unknown as { id: string; entryId: string }[]) ?? []).find((x) => x.id === b.undoId);
    return this.exec(u, req, b, async (c) => ({ type: 'UNDO', undoId: b.undoId, customerActiveElsewhere: await this.activeElsewhere(c, rec?.entryId) }), await this.customerOf(rec?.entryId));
  }

  // ------------------------------------------------------------------ day controls

  @Put('chairs')
  setChairs(@CurrentUser() u: Principal, @Body() raw: unknown, @Req() req: Request) {
    const b = parse(chairsRequestSchema, raw);
    return this.exec(u, req, b, () => ({ type: 'SET_CHAIRS', count: b.count }));
  }

  @Post('break')
  @HttpCode(200)
  startBreak(@CurrentUser() u: Principal, @Body() raw: unknown, @Req() req: Request) {
    const b = parse(breakRequestSchema, raw);
    return this.exec(u, req, b, () => ({ type: 'START_BREAK', until: b.until }));
  }

  @Delete('break')
  endBreak(@CurrentUser() u: Principal, @Req() req: Request) {
    return this.exec(u, req, {}, () => ({ type: 'END_BREAK' }));
  }

  @Put('online-joins')
  onlineJoins(@CurrentUser() u: Principal, @Body() raw: unknown, @Req() req: Request) {
    const b = parse(onlineJoinsRequestSchema, raw);
    return this.exec(u, req, b, () => ({ type: 'SET_ONLINE_JOINS', enabled: b.enabled }));
  }

  @Post('close')
  @HttpCode(200)
  close(@CurrentUser() u: Principal, @Body() raw: unknown, @Req() req: Request) {
    const b = parse(closeRequestSchema, raw);
    if (b.mode === 'NOW') requirePin(req, u, b.pinToken);
    return this.exec(u, req, { mode: b.mode }, () => ({ type: 'CLOSE', mode: b.mode }));
  }

  @Post('reopen')
  @HttpCode(200)
  reopen(@CurrentUser() u: Principal, @Body() raw: unknown, @Req() req: Request) {
    const b = parse(reopenRequestSchema, raw);
    return this.exec(u, req, b, (c) => ({
      type: 'REOPEN',
      activeChairs: b.activeChairs,
      salonStatus: c.salon.status,
      closesAt: scheduledCloseAt((c.salon.hours as unknown as HoursRange[]) ?? [], c.snapshot.businessDate, { closedTodayDate: c.salon.closedTodayDate }),
    }));
  }
}

/** QUE-07 day summary; `appOnTheWay` lists app tokens in line whose arrival isn't confirmed (A13). */
export function daySummary(s: QueueDaySnapshot): DaySummary {
  const completed = s.entries.filter((e) => e.state === 'COMPLETED');
  const timed = completed.filter((e) => !e.autoCompleted && e.servingStartedAt !== null && e.completedAt !== null);
  return {
    queueDayId: s.id,
    businessDate: s.businessDate,
    status: s.status,
    completed: completed.length,
    completedApp: completed.filter((e) => e.source === 'APP').length,
    completedWalkIn: completed.filter((e) => e.source === 'WALK_IN').length,
    autoCompleted: completed.filter((e) => e.autoCompleted).length,
    missed: s.entries.filter((e) => e.state === 'MISSED').length,
    removed: s.entries.filter((e) => e.state === 'REMOVED').length,
    left: s.entries.filter((e) => e.state === 'LEFT').length,
    lateCancels: s.entries.filter((e) => e.lateCancel).length,
    avgServiceMin: timed.length
      ? Math.round((timed.reduce((n, e) => n + (e.completedAt! - e.servingStartedAt!) / 60_000 / Math.max(1, e.partySize), 0) / timed.length) * 10) / 10
      : null,
    appOnTheWay: s.entries
      .filter((e) => e.source === 'APP' && isLineState(e.state) && !arrivalConfirmed(e))
      .sort((a, b) => a.tokenNo - b.tokenNo)
      .map((e) => e.tokenNo),
  };
}
