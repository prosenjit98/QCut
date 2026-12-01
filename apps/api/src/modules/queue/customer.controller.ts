import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import {
  canRate,
  customerEntryView,
  heartbeatRequestSchema,
  imHereRequestSchema,
  joinRequestSchema,
  JoinFacts,
  notificationAckRequestSchema,
  pingAckRequestSchema,
  QueueCommand,
  resolveDurationMin,
  roundCoord,
} from '@qcut/shared';
import type { Request } from 'express';
import { randomUUID } from 'node:crypto';
import { CurrentUser, Principal, Roles } from '../../common/auth';
import { AppConfigService } from '../../common/config.service';
import { fail, parse } from '../../common/http';
import { PrismaService } from '../../common/prisma.service';
import { idempotency, ownerSalonId } from '../../common/request';
import { NotificationsService } from '../notifications/notifications.service';
import { CmdCtx, QueueService } from './queue.service';
import { ViewsService } from './views.service';

const DAY = 86_400_000;

/** Customer queue (CUS-01..06, BR-17, BR-18). */
@Controller()
export class CustomerQueueController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cfg: AppConfigService,
    private readonly queue: QueueService,
    private readonly views: ViewsService,
    private readonly notifications: NotificationsService,
  ) {}

  /** BR-17 facts, gathered under the User + QueueDay row locks (A25). */
  private async joinFacts(c: CmdCtx, userId: string, serviceIds: string[]): Promise<JoinFacts> {
    const now = new Date(c.now);
    const [active, restriction, joins24h, lastHere, services] = await Promise.all([
      c.tx.queueEntry.count({ where: { customerUserId: userId, activeLock: true } }),
      c.tx.joinRestriction.findFirst({ where: { userId, liftedAt: null, until: { gt: now } }, orderBy: { until: 'desc' } }),
      c.tx.joinAttempt.count({ where: { userId, outcome: 'JOINED', at: { gt: new Date(c.now - DAY) } } }),
      c.tx.joinAttempt.findFirst({ where: { userId, salonId: c.salon.id, outcome: 'JOINED' }, orderBy: { at: 'desc' } }),
      serviceIds.length ? c.tx.service.findMany({ where: { id: { in: serviceIds }, salonId: c.salon.id, active: true } }) : Promise.resolve([]),
    ]);
    return {
      salonStatus: c.salon.status,
      salonTypeEnabled: c.cfg['salon_types.enabled'].includes(c.salon.type),
      // Open anywhere in India: zones no longer gate joins.
      zoneEnabled: true,
      customerHasActiveEntry: active > 0,
      restrictedUntil: restriction ? restriction.until.getTime() : null,
      joinsLast24h: joins24h,
      lastJoinAtThisSalon: lastHere ? lastHere.at.getTime() : null,
      servicesQueueable: services.every((s) => s.queueable),
    };
  }

  @Roles('CUSTOMER')
  @Post('salons/:salonId/queue/join')
  @HttpCode(200)
  async join(@CurrentUser() u: Principal, @Param('salonId') salonId: string, @Body() raw: unknown, @Req() req: Request) {
    const b = parse(joinRequestSchema, raw);
    const idem = idempotency(req, b);
    const salon = await this.prisma.salon.findUnique({ where: { id: salonId } });
    if (!salon || salon.status === 'DRAFT') throw fail('SALON_NOT_FOUND');
    // Info-only listings (added by QCut, not onboarded) never take online joins.
    if (salon.infoOnly) throw fail('SALON_NOT_ONBOARDED');
    const logRefusal = (code: string) =>
      this.prisma.joinAttempt
        .create({ data: { userId: u.id, salonId, outcome: code, noFix: !b.fix, accuracyM: b.fix ? Math.round(b.fix.accuracyM) : null } })
        .then(() => undefined);
    const cfg = await this.cfg.forSalon(salonId);
    const day = await this.views.currentDay(this.prisma, salonId, Date.now(), cfg['queue.day_cutover']);
    if (!day) {
      await logRefusal('QUEUE_DAY_NOT_FOUND');
      throw fail('QUEUE_DAY_NOT_FOUND');
    }
    if (b.serviceIds.length) {
      const known = await this.prisma.service.count({ where: { id: { in: b.serviceIds }, salonId, active: true } });
      if (known !== new Set(b.serviceIds).size) throw fail('VALIDATION_FAILED', { path: 'serviceIds', issue: 'Unknown service' });
    }
    const entryId = randomUUID();
    return this.queue.run({
      dayId: day.id,
      actor: { kind: 'CUSTOMER', userId: u.id },
      idempotency: idem,
      lockUserId: u.id,
      activeConflictCode: 'ALREADY_IN_QUEUE',
      onRefusal: logRefusal,
      build: async (c): Promise<QueueCommand> => {
        const facts = await this.joinFacts(c, u.id, b.serviceIds);
        const services = b.serviceIds.length ? await c.tx.service.findMany({ where: { id: { in: b.serviceIds } }, select: { durationMin: true } }) : [];
        c.newEntryRows.set(entryId, {
          joinLat: b.fix ? roundCoord(b.fix.lat) : null,
          joinLng: b.fix ? roundCoord(b.fix.lng) : null,
          joinAccuracyM: b.fix ? Math.round(b.fix.accuracyM) : null,
        });
        return {
          type: 'JOIN',
          entryId,
          customerUserId: u.id,
          partySize: b.partySize,
          serviceIds: b.serviceIds,
          durationMin: resolveDurationMin({ chosenServiceMinutes: services.map((s) => s.durationMin), learnedMin: c.salon.learnedMinutes, salonType: c.salon.type }),
          note: b.note ?? null,
          fix: b.fix ? { lat: b.fix.lat, lng: b.fix.lng, accuracyM: b.fix.accuracyM, takenAt: b.fix.takenAt, mock: b.fix.mock ?? false } : null,
          notificationsOk: b.notificationsOk,
          facts,
        };
      },
      respond: async (c, r) => {
        const e = r.snapshot.entries.find((x) => x.id === entryId)!;
        await c.tx.joinAttempt.create({
          data: { userId: u.id, salonId, at: new Date(c.now), outcome: 'JOINED', trust: e.trust, noFix: e.noFix, distanceM: e.joinDistanceM, accuracyM: b.fix ? Math.round(b.fix.accuracyM) : null },
        });
        return { entry: customerEntryView(r.snapshot, entryId, c.now, c.cfg)! };
      },
    });
  }

  @Roles('CUSTOMER')
  @Get('me/entry')
  async myEntry(@CurrentUser() u: Principal) {
    const entry =
      (await this.prisma.queueEntry.findFirst({ where: { customerUserId: u.id, activeLock: true } })) ??
      (await this.prisma.queueEntry.findFirst({ where: { customerUserId: u.id, updatedAt: { gt: new Date(Date.now() - 6 * 3_600_000) } }, orderBy: { updatedAt: 'desc' } }));
    if (!entry) return { entry: null, salonName: null };
    const loaded = (await this.views.loadSnapshot(this.prisma, entry.queueDayId))!;
    const salon = await this.prisma.salon.findUniqueOrThrow({ where: { id: entry.salonId }, select: { name: true } });
    const cfg = await this.cfg.forSalon(entry.salonId);
    return { entry: customerEntryView(loaded.snapshot, entry.id, Date.now(), cfg), salonName: salon.name };
  }

  private async entryCommand(u: Principal, entryId: string, req: Request, body: unknown, build: (c: CmdCtx) => QueueCommand) {
    const e = await this.prisma.queueEntry.findUnique({ where: { id: entryId }, select: { queueDayId: true, customerUserId: true } });
    if (!e) throw fail('ENTRY_NOT_FOUND');
    if (e.customerUserId !== u.id) throw fail('NOT_OWN_ENTRY');
    return this.queue.run({
      dayId: e.queueDayId,
      actor: { kind: 'CUSTOMER', userId: u.id },
      idempotency: idempotency(req, body, false),
      build,
      respond: (c) => customerEntryView(c.snapshot, entryId, c.now, c.cfg)!,
    });
  }

  @Roles('CUSTOMER')
  @Post('entries/:entryId/im-here')
  @HttpCode(200)
  imHere(@CurrentUser() u: Principal, @Param('entryId') entryId: string, @Body() raw: unknown, @Req() req: Request) {
    const b = parse(imHereRequestSchema, raw);
    const fix = b.fix ? { lat: b.fix.lat, lng: b.fix.lng, accuracyM: b.fix.accuracyM, takenAt: b.fix.takenAt, mock: b.fix.mock ?? false } : null;
    return this.entryCommand(u, entryId, req, b, () => ({ type: 'IM_HERE', entryId, fix }));
  }

  @Roles('CUSTOMER')
  @Post('entries/:entryId/leave')
  @HttpCode(200)
  leave(@CurrentUser() u: Principal, @Param('entryId') entryId: string, @Req() req: Request) {
    return this.entryCommand(u, entryId, req, {}, () => ({ type: 'LEAVE', entryId, reason: 'LEAVE' }));
  }

  @Roles('CUSTOMER')
  @Post('entries/:entryId/give-up')
  @HttpCode(200)
  giveUp(@CurrentUser() u: Principal, @Param('entryId') entryId: string, @Req() req: Request) {
    return this.entryCommand(u, entryId, req, {}, () => ({ type: 'GIVE_UP', entryId }));
  }

  @Roles('CUSTOMER', 'OWNER')
  @Post('notifications/ack')
  @HttpCode(200)
  async ack(@CurrentUser() u: Principal, @Body() raw: unknown) {
    const b = parse(notificationAckRequestSchema, raw);
    await this.notifications.ack(u.id, b.notificationId);
    return { ok: true };
  }

  /**
   * BR-16 turn ack by entry: call when the "Your turn" screen is shown or the app is foregrounded on
   * My queue while called. Acks every unacknowledged YOUR_TURN push of the entry (stops the paid fallback).
   */
  @Roles('CUSTOMER')
  @Post('me/entries/:entryId/ack-turn')
  @HttpCode(200)
  async ackTurn(@CurrentUser() u: Principal, @Param('entryId') entryId: string) {
    const e = await this.prisma.queueEntry.findUnique({ where: { id: entryId }, select: { customerUserId: true } });
    if (!e || e.customerUserId !== u.id) throw fail('NOT_FOUND');
    const r = await this.prisma.notification.updateMany({ where: { entryId, userId: u.id, type: 'YOUR_TURN', ackedAt: null }, data: { ackedAt: new Date(), status: 'ACKED', fallbackDueAt: null } });
    return { ok: true, acked: r.count };
  }

  @Roles('CUSTOMER')
  @Get('me/history')
  async history(@CurrentUser() u: Principal, @Query('cursor') cursor?: string) {
    const now = Date.now();
    const take = 20;
    const skip = Math.max(0, Number(cursor) || 0);
    const rows = await this.prisma.queueEntry.findMany({
      where: { customerUserId: u.id, createdAt: { gt: new Date(now - 365 * DAY) } },
      orderBy: { createdAt: 'desc' },
      skip,
      take: take + 1,
      include: { queueDay: { select: { businessDate: true, salon: { select: { name: true } } } }, feedback: { select: { id: true } } },
    });
    const cfgs = new Map<string, Awaited<ReturnType<AppConfigService['forSalon']>>>();
    const items = [];
    for (const r of rows.slice(0, take)) {
      if (!cfgs.has(r.salonId)) cfgs.set(r.salonId, await this.cfg.forSalon(r.salonId));
      const cfg = cfgs.get(r.salonId)!;
      items.push({
        entryId: r.id,
        salonId: r.salonId,
        salonName: r.queueDay.salon.name,
        businessDate: r.queueDay.businessDate,
        token: r.tokenNo,
        state: r.state,
        removalReason: r.removalReason,
        leftReason: r.leftReason,
        autoCompleted: r.autoCompleted,
        completedAt: r.completedAt ? r.completedAt.getTime() : null,
        canRate: canRate({ ...r, completedAt: r.completedAt ? r.completedAt.getTime() : null }, u.id, now, !!r.feedback, cfg),
        feedbackId: r.feedback?.id ?? null,
      });
    }
    return { items, nextCursor: rows.length > take ? String(skip + take) : null };
  }

  // ------------------------------------------------------------------ owner presence (BR-16)

  @Roles('OWNER')
  @Post('owner/presence/heartbeat')
  @HttpCode(200)
  async heartbeat(@CurrentUser() u: Principal, @Body() raw: unknown) {
    const b = parse(heartbeatRequestSchema, raw);
    const salonId = ownerSalonId(u);
    await this.prisma.device.updateMany({ where: { userId: u.id, deviceId: b.deviceId }, data: { lastHeartbeatAt: new Date(), boardMode: b.boardMode, lastSeenAt: new Date() } });
    const r = await this.queue.touchPresence(salonId, u.id, b.deviceId, 'HEARTBEAT', true);
    return { serverTime: Date.now(), frozen: r.frozen, queueDayId: r.day && r.day.status !== 'CLOSED' ? r.day.id : null, version: r.version };
  }

  @Roles('OWNER')
  @Post('owner/presence/ping-ack')
  @HttpCode(200)
  async pingAck(@CurrentUser() u: Principal, @Body() raw: unknown) {
    const b = parse(pingAckRequestSchema, raw);
    const salonId = ownerSalonId(u);
    const n = await this.prisma.notification.findFirst({ where: { id: b.pingId, userId: u.id, type: 'OWNER_PRESENCE_PING' } });
    if (!n) throw fail('NOT_FOUND');
    await this.prisma.notification.update({ where: { id: n.id }, data: { ackedAt: n.ackedAt ?? new Date(), status: 'ACKED' } });
    await this.prisma.device.updateMany({ where: { userId: u.id, deviceId: b.deviceId }, data: { lastPingAckAt: new Date() } });
    await this.queue.touchPresence(salonId, u.id, b.deviceId, 'PING_ACK', true);
    return { ok: true };
  }
}
