import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import type { Prisma, SalonStatus } from '@prisma/client';
import {
  adminBlockRequestSchema,
  adminCustomerSearchQuerySchema,
  adminDashboardQuerySchema,
  adminFeedbackQuerySchema,
  adminNoteRequestSchema,
  adminSalonListQuerySchema,
  boundingBox,
  canConvertRole,
  canRate,
  excludeRatingRequestSchema,
  forceCloseRequestSchema,
  haversineM,
  isLikelyDuplicateSalon,
  maskPhone,
  missCount,
  missedRate,
  publicRating,
  roleConversionRequestSchema,
  salonAdminActionRequestSchema,
  SMS_TEMPLATES,
  transferSalonRequestSchema,
} from '@qcut/shared';
import { CurrentUser, Principal, Roles } from '../../common/auth';
import { AuditService } from '../../common/audit.service';
import { AppConfigService } from '../../common/config.service';
import { fail, parse } from '../../common/http';
import { PrismaService } from '../../common/prisma.service';
import { recomputeRating } from '../feedback/feedback.controller';
import { NotificationsService } from '../notifications/notifications.service';
import { ownerSalonView, SALON_INCLUDE } from '../owner/salon.views';
import { QueueService } from '../queue/queue.service';
import { ViewsService } from '../queue/views.service';
import { RealtimeService } from '../realtime/realtime.gateway';
import { StorageService } from '../storage/storage.service';
import { AdminStatsService } from './admin-stats.service';

const DAY = 86_400_000;
const FAR_FUTURE = new Date('2099-12-31T00:00:00Z');

type Action = 'VERIFY' | 'REQUEST_CHANGES' | 'REJECT' | 'SUSPEND' | 'UNSUSPEND' | 'ARCHIVE';
const ACTION_FROM: Record<Action, SalonStatus[]> = {
  VERIFY: ['SUBMITTED', 'CHANGES_REQUESTED', 'DRAFT'],
  REQUEST_CHANGES: ['SUBMITTED', 'VERIFIED', 'DRAFT'],
  REJECT: ['SUBMITTED', 'CHANGES_REQUESTED', 'DRAFT'],
  SUSPEND: ['VERIFIED', 'SUBMITTED', 'CHANGES_REQUESTED', 'DRAFT'],
  UNSUSPEND: ['SUSPENDED'],
  ARCHIVE: ['DRAFT', 'SUBMITTED', 'VERIFIED', 'CHANGES_REQUESTED', 'REJECTED', 'SUSPENDED'],
};

/** Admin portal (ADM-01, ADM-03, ADM-05, ADM-06). Every write is audited (ADM-08, BR-22). */
@Roles('SUPER_ADMIN')
@Controller('admin')
export class AdminController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cfg: AppConfigService,
    private readonly audit: AuditService,
    private readonly queue: QueueService,
    private readonly views: ViewsService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeService,
    private readonly storage: StorageService,
    private readonly stats: AdminStatsService,
  ) {}

  @Get('me')
  async me(@CurrentUser() u: Principal) {
    const a = await this.prisma.adminUser.findUniqueOrThrow({ where: { id: u.id } });
    return { id: a.id, email: a.email, role: a.role, capabilities: a.capabilities };
  }

  @Get('dashboard')
  dashboard(@Query() q: unknown) {
    return this.stats.dashboard(parse(adminDashboardQuerySchema, q).zoneId ?? null);
  }

  // ------------------------------------------------------------------ salons (ADM-03)

  @Get('salons')
  async salons(@Query() raw: unknown) {
    const q = parse(adminSalonListQuerySchema, raw);
    const where: Prisma.SalonWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.type ? { type: q.type } : {}),
      ...(q.zoneId ? { area: { zoneId: q.zoneId } } : {}),
      ...(q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { code: { contains: q.q.toUpperCase() } }] } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.salon.count({ where }),
      this.prisma.salon.findMany({ where, include: { area: { include: { zone: true } } }, orderBy: [{ submittedAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    return {
      items: rows.map((s) => ({ id: s.id, code: s.code, name: s.name, type: s.type, status: s.status, areaName: s.area?.name ?? null, zoneName: s.area?.zone.name ?? null, createdAt: s.createdAt.getTime(), submittedAt: s.submittedAt ? s.submittedAt.getTime() : null, infoOnly: s.infoOnly })),
      total,
      page: q.page,
      pageSize: q.pageSize,
    };
  }

  private async salonDetail(id: string) {
    const s = await this.prisma.salon.findUnique({ where: { id }, include: { ...SALON_INCLUDE, owner: { select: { phone: true } } } });
    if (!s) throw fail('SALON_NOT_FOUND');
    const cfg = await this.cfg.forSalon(id);
    const now = Date.now();
    const since = new Date(now - cfg['stats.missed_rate_days'] * DAY);
    const [appEntries, appMissed, allEntries, removed] = await Promise.all([
      this.prisma.queueEntry.count({ where: { salonId: id, source: 'APP', createdAt: { gt: since } } }),
      this.prisma.queueEntry.count({ where: { salonId: id, source: 'APP', createdAt: { gt: since }, missedAt: { not: null } } }),
      this.prisma.queueEntry.count({ where: { salonId: id, createdAt: { gt: since } } }),
      this.prisma.queueEntry.count({ where: { salonId: id, createdAt: { gt: since }, state: 'REMOVED', removalReason: { notIn: ['DAY_CLOSED'] } } }),
    ]);
    let duplicateCandidates: { id: string; code: string; name: string; distanceM: number }[] = [];
    if (s.lat !== null && s.lng !== null) {
      const box = boundingBox({ lat: s.lat, lng: s.lng }, 0.3);
      const near = await this.prisma.salon.findMany({ where: { id: { not: s.id }, lat: { gte: box.minLat, lte: box.maxLat }, lng: { gte: box.minLng, lte: box.maxLng } }, select: { id: true, code: true, name: true, lat: true, lng: true } });
      duplicateCandidates = near
        .filter((o) => isLikelyDuplicateSalon({ lat: s.lat!, lng: s.lng!, name: s.name }, { lat: o.lat!, lng: o.lng!, name: o.name }, cfg))
        .map((o) => ({ id: o.id, code: o.code, name: o.name, distanceM: Math.round(haversineM({ lat: s.lat!, lng: s.lng! }, { lat: o.lat!, lng: o.lng! })) }));
    }
    const days = await this.prisma.queueDay.findMany({ where: { salonId: id }, orderBy: { businessDate: 'desc' }, take: 14, select: { id: true, businessDate: true } });
    const grouped = days.length
      ? await this.prisma.queueEntry.groupBy({ by: ['queueDayId', 'state'], where: { queueDayId: { in: days.map((d) => d.id) } }, _count: { _all: true } })
      : [];
    const cnt = (dayId: string, st: string) => grouped.find((g) => g.queueDayId === dayId && g.state === st)?._count._all ?? 0;
    return {
      ...ownerSalonView(s, this.storage, cfg['queue.day_cutover'], now),
      ownerUserId: s.ownerUserId,
      ownerPhoneMasked: s.owner ? maskPhone(s.owner.phone) : s.draftOwnerPhoneLast2 ? maskPhone(`00${s.draftOwnerPhoneLast2}`) : null,
      createdByAgentId: s.createdByAgentId,
      missedRate7d: missedRate(appMissed, appEntries),
      removalRate7d: allEntries ? removed / allEntries : 0,
      rating: s.ratingAvg !== null ? { avg: s.ratingAvg, count: s.ratingCount } : publicRating({ avg: null, count: 0 }, cfg),
      duplicateCandidates,
      recentDays: days.map((d) => ({ businessDate: d.businessDate, completed: cnt(d.id, 'COMPLETED'), missed: cnt(d.id, 'MISSED'), removed: cnt(d.id, 'REMOVED') })),
    };
  }

  @Get('salons/:id')
  salon(@Param('id') id: string) {
    return this.salonDetail(id);
  }

  /**
   * Read-only owner board for admins (find entry ids for DELETE /admin/queue/entries/:entryId).
   * Live updates: SUPER_ADMIN may also subscribe to the `salon:<id>:owner` room. Reading does not
   * count as owner presence.
   */
  @Get('salons/:id/queue')
  async salonQueue(@Param('id') id: string) {
    const s = await this.prisma.salon.findUnique({ where: { id } });
    if (!s) throw fail('SALON_NOT_FOUND');
    const cfg = await this.cfg.forSalon(id);
    const now = Date.now();
    const day = await this.views.currentDay(this.prisma, id, now, cfg['queue.day_cutover']);
    if (!day) throw fail('QUEUE_DAY_NOT_FOUND');
    const { snapshot } = (await this.views.loadSnapshot(this.prisma, day.id))!;
    return this.views.ownerBoard(this.prisma, snapshot, s, cfg, now);
  }

  @Post('salons/:id/actions')
  @HttpCode(200)
  async salonAction(@CurrentUser() a: Principal, @Param('id') id: string, @Body() raw: unknown) {
    const b = parse(salonAdminActionRequestSchema, raw);
    const s = await this.prisma.salon.findUnique({ where: { id } });
    if (!s) throw fail('SALON_NOT_FOUND');
    if (!ACTION_FROM[b.action].includes(s.status)) throw fail('INVALID_TRANSITION', { from: s.status, command: b.action });
    const now = new Date();
    const data: Prisma.SalonUpdateInput = { statusNote: b.note };
    switch (b.action) {
      case 'VERIFY':
        Object.assign(data, { status: 'VERIFIED', verifiedAt: now });
        break;
      case 'REQUEST_CHANGES':
        Object.assign(data, { status: 'CHANGES_REQUESTED' });
        break;
      case 'REJECT':
        Object.assign(data, { status: 'REJECTED' });
        break;
      case 'SUSPEND':
        Object.assign(data, { status: 'SUSPENDED', suspendedAt: now });
        break;
      case 'UNSUSPEND':
        Object.assign(data, { status: s.verifiedAt ? 'VERIFIED' : 'SUBMITTED', suspendedAt: null });
        break;
      case 'ARCHIVE':
        Object.assign(data, { status: 'ARCHIVED', archivedAt: now, purgeAfter: new Date(now.getTime() + 30 * DAY) });
        break;
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.salon.update({ where: { id }, data });
      await this.audit.log(tx, { actorType: 'ADMIN', actorId: a.id, action: `SALON_${b.action}`, targetType: 'Salon', targetId: id, meta: { from: s.status } });
      const owner = s.ownerUserId;
      if (owner) {
        const push = { VERIFY: 'SALON_VERIFIED', REQUEST_CHANGES: 'SALON_CHANGES_REQUESTED', SUSPEND: 'SALON_SUSPENDED' } as Partial<Record<Action, keyof typeof SMS_TEMPLATES | 'SALON_CHANGES_REQUESTED'>>;
        const type = push[b.action];
        if (type) {
          await this.notifications.enqueue(tx, { userId: owner, type, salonId: id, vars: { code: s.code }, priority: 'HIGH' });
          // §8: verification and suspension also go by SMS (English, DLT).
          if (type === 'SALON_VERIFIED' || type === 'SALON_SUSPENDED') await this.notifications.enqueue(tx, { userId: owner, type, salonId: id, vars: { code: s.code }, channel: 'SMS', priority: 'HIGH' });
        }
      }
    });
    this.notifications.kick();
    // After commit: tell the owner's app at once (room user:<id>), so the status updates with push off.
    if (s.ownerUserId) this.realtime.emit(`user:${s.ownerUserId}`, 'salon.status', { salonId: id, status: (data.status as string | undefined) ?? s.status });
    return this.salonDetail(id);
  }

  /** ADM-03, A24: `CLOSE {mode: 'NOW'}` as ADMIN (D-30). */
  @Post('salons/:id/force-close')
  @HttpCode(200)
  async forceClose(@CurrentUser() a: Principal, @Param('id') id: string, @Body() raw: unknown) {
    const b = parse(forceCloseRequestSchema, raw);
    const cfg = await this.cfg.forSalon(id);
    const day = await this.views.currentDay(this.prisma, id, Date.now(), cfg['queue.day_cutover']);
    if (!day || day.status === 'CLOSED') throw fail('QUEUE_DAY_NOT_FOUND');
    await this.queue.run({ dayId: day.id, actor: { kind: 'ADMIN', adminId: a.id }, build: () => ({ type: 'CLOSE', mode: 'NOW' }), respond: () => null });
    await this.audit.log(null, { actorType: 'ADMIN', actorId: a.id, action: 'QUEUE_FORCE_CLOSE', targetType: 'QueueDay', targetId: day.id, meta: { salonId: id, note: b.note } });
    return { ok: true };
  }

  @Post('salons/:id/transfer')
  @HttpCode(200)
  async transfer(@CurrentUser() a: Principal, @Param('id') id: string, @Body() raw: unknown) {
    const b = parse(transferSalonRequestSchema, raw);
    const s = await this.prisma.salon.findUnique({ where: { id } });
    if (!s) throw fail('SALON_NOT_FOUND');
    const owner = await this.prisma.user.findUnique({ where: { phone: b.newOwnerPhone }, include: { salon: { select: { id: true } } } });
    if (!owner || owner.status !== 'ACTIVE') throw fail('NOT_FOUND');
    if (owner.role !== 'OWNER') throw fail('VALIDATION_FAILED', { path: 'newOwnerPhone', issue: 'Not an owner account' });
    if (owner.salon) throw fail('SALON_EXISTS');
    await this.prisma.$transaction(async (tx) => {
      // Transferring an info-only listing to its owner onboards it (joins open once the owner opens a queue).
      await tx.salon.update({ where: { id }, data: { ownerUserId: owner.id, infoOnly: false } });
      await this.audit.log(tx, { actorType: 'ADMIN', actorId: a.id, action: 'SALON_TRANSFER', targetType: 'Salon', targetId: id, pii: { newOwnerPhone: b.newOwnerPhone }, meta: { fromUserId: s.ownerUserId, toUserId: owner.id, ticket: b.ticket, note: b.note } });
    });
    return this.salonDetail(id);
  }

  /** T16 admin Remove (reason ADMIN, never an owner undo record; D-30). */
  @Delete('queue/entries/:entryId')
  async removeEntry(@CurrentUser() a: Principal, @Param('entryId') entryId: string, @Body() raw: unknown) {
    const b = parse(adminNoteRequestSchema, raw);
    const e = await this.prisma.queueEntry.findUnique({ where: { id: entryId }, select: { queueDayId: true } });
    if (!e) throw fail('ENTRY_NOT_FOUND');
    await this.queue.run({ dayId: e.queueDayId, actor: { kind: 'ADMIN', adminId: a.id }, build: () => ({ type: 'REMOVE', entryId, reason: 'ADMIN' }), respond: () => null });
    await this.audit.log(null, { actorType: 'ADMIN', actorId: a.id, action: 'ENTRY_REMOVE', targetType: 'QueueEntry', targetId: entryId, meta: { note: b.note } });
    return { ok: true };
  }

  // ------------------------------------------------------------------ customers and accounts (ADM-05)

  private async customerView(id: string) {
    const u = await this.prisma.user.findUnique({ where: { id }, include: { salon: { select: { id: true } } } });
    if (!u) throw fail('NOT_FOUND');
    const now = Date.now();
    const cfg = await this.cfg.forSalon(null);
    const misses = await this.prisma.miss.findMany({ where: { userId: id, at: { gt: new Date(now - 90 * DAY) } }, orderBy: { at: 'desc' } });
    const r = await this.prisma.joinRestriction.findFirst({ where: { userId: id, liftedAt: null, until: { gt: new Date(now) } }, orderBy: { until: 'desc' } });
    const active = await this.prisma.queueEntry.findFirst({ where: { customerUserId: id, activeLock: true } });
    const recent = await this.prisma.queueEntry.findMany({
      where: { customerUserId: id },
      orderBy: { createdAt: 'desc' },
      take: 20,
      include: { queueDay: { select: { businessDate: true, salon: { select: { name: true } } } }, feedback: { select: { id: true } } },
    });
    return {
      id: u.id,
      role: u.role,
      status: u.status,
      displayName: u.displayName,
      createdAt: u.createdAt.getTime(),
      missCount30d: missCount(misses.map((m) => ({ at: m.at.getTime(), voided: m.voided })), now, cfg),
      misses: misses.map((m) => ({ id: m.id, salonId: m.salonId, at: m.at.getTime(), voided: m.voided })),
      restriction: r ? { id: r.id, reason: r.reason, until: r.until.getTime() } : null,
      activeEntry: active ? { entryId: active.id, salonId: active.salonId, state: active.state } : null,
      recentEntries: recent.map((e) => ({
        entryId: e.id,
        salonId: e.salonId,
        salonName: e.queueDay.salon.name,
        businessDate: e.queueDay.businessDate,
        token: e.tokenNo,
        state: e.state,
        removalReason: e.removalReason,
        leftReason: e.leftReason,
        autoCompleted: e.autoCompleted,
        completedAt: e.completedAt ? e.completedAt.getTime() : null,
        canRate: canRate({ ...e, completedAt: e.completedAt ? e.completedAt.getTime() : null }, id, now, !!e.feedback, cfg),
        feedbackId: e.feedback?.id ?? null,
      })),
      salonId: u.salon?.id ?? null,
    };
  }

  /** Exact-phone search, audited with the phone as a hash only (BR-22). */
  @Get('customers')
  async customers(@CurrentUser() a: Principal, @Query() raw: unknown) {
    const q = parse(adminCustomerSearchQuerySchema, raw);
    const u = await this.prisma.user.findUnique({ where: { phone: q.phone } });
    await this.audit.log(null, { actorType: 'ADMIN', actorId: a.id, action: 'CUSTOMER_SEARCH', targetType: 'User', targetId: u?.id ?? null, pii: { phone: q.phone }, meta: { found: !!u } });
    if (!u) throw fail('NOT_FOUND');
    return this.customerView(u.id);
  }

  @Get('customers/:id')
  customer(@Param('id') id: string) {
    return this.customerView(id);
  }

  @Post('customers/:id/misses/:missId/void')
  @HttpCode(200)
  async voidMiss(@CurrentUser() a: Principal, @Param('id') id: string, @Param('missId') missId: string, @Body() raw: unknown) {
    const b = parse(adminNoteRequestSchema, raw);
    const m = await this.prisma.miss.findFirst({ where: { id: missId, userId: id } });
    if (!m) throw fail('NOT_FOUND');
    await this.prisma.$transaction(async (tx) => {
      await tx.miss.update({ where: { id: missId }, data: { voided: true, voidedById: a.id, voidNote: b.note, voidedAt: new Date() } });
      await this.audit.log(tx, { actorType: 'ADMIN', actorId: a.id, action: 'MISS_VOID', targetType: 'Miss', targetId: missId, meta: { userId: id } });
    });
    return this.customerView(id);
  }

  @Post('customers/:id/block')
  @HttpCode(200)
  async block(@CurrentUser() a: Principal, @Param('id') id: string, @Body() raw: unknown) {
    const b = parse(adminBlockRequestSchema, raw);
    if (!(await this.prisma.user.findUnique({ where: { id }, select: { id: true } }))) throw fail('NOT_FOUND');
    await this.prisma.$transaction(async (tx) => {
      const r = await tx.joinRestriction.create({ data: { userId: id, reason: 'ADMIN', until: b.until ? new Date(b.until) : FAR_FUTURE, note: b.note, createdById: a.id } });
      await this.audit.log(tx, { actorType: 'ADMIN', actorId: a.id, action: 'CUSTOMER_BLOCK', targetType: 'JoinRestriction', targetId: r.id, meta: { userId: id, until: b.until } });
    });
    return this.customerView(id);
  }

  @Post('customers/:id/restrictions/:rid/lift')
  @HttpCode(200)
  async lift(@CurrentUser() a: Principal, @Param('id') id: string, @Param('rid') rid: string, @Body() raw: unknown) {
    const b = parse(adminNoteRequestSchema, raw);
    const r = await this.prisma.joinRestriction.findFirst({ where: { id: rid, userId: id } });
    if (!r) throw fail('NOT_FOUND');
    await this.prisma.$transaction(async (tx) => {
      await tx.joinRestriction.update({ where: { id: rid }, data: { liftedAt: new Date(), liftedById: a.id } });
      await this.audit.log(tx, { actorType: 'ADMIN', actorId: a.id, action: 'RESTRICTION_LIFT', targetType: 'JoinRestriction', targetId: rid, meta: { userId: id, note: b.note } });
    });
    return this.customerView(id);
  }

  @Post('users/:id/force-logout')
  @HttpCode(200)
  async forceLogout(@CurrentUser() a: Principal, @Param('id') id: string, @Body() raw: unknown) {
    const b = parse(adminNoteRequestSchema, raw);
    const devices = await this.prisma.device.findMany({ where: { userId: id, revokedAt: null }, select: { id: true } });
    await this.prisma.$transaction(async (tx) => {
      await tx.device.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date(), refreshTokenHash: null, pushToken: null } });
      await this.audit.log(tx, { actorType: 'ADMIN', actorId: a.id, action: 'USER_FORCE_LOGOUT', targetType: 'User', targetId: id, meta: { devices: devices.length, note: b.note } });
    });
    for (const d of devices) this.realtime.revokeSession(id, d.id);
    return { ok: true };
  }

  /** L1: audited support action for mistaken sign-ups only (no active entry, no salon; reason + ticket). */
  @Post('users/:id/convert-role')
  @HttpCode(200)
  async convertRole(@CurrentUser() a: Principal, @Param('id') id: string, @Body() raw: unknown) {
    const b = parse(roleConversionRequestSchema, raw);
    const u = await this.prisma.user.findUnique({ where: { id }, include: { salon: { select: { id: true } } } });
    if (!u || u.status === 'DELETED') throw fail('NOT_FOUND');
    const hasActiveEntry = (await this.prisma.queueEntry.count({ where: { customerUserId: id, activeLock: true } })) > 0;
    if (u.role === b.toRole || !canConvertRole({ hasActiveEntry, hasSalon: !!u.salon, reason: b.reason, ticket: b.ticket })) {
      throw fail('ROLE_CONVERSION_NOT_ALLOWED', { hasActiveEntry, hasSalon: !!u.salon });
    }
    const devices = await this.prisma.device.findMany({ where: { userId: id, revokedAt: null }, select: { id: true } });
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { role: b.toRole, ...(b.toRole === 'OWNER' ? { fallbackChannel: 'NONE' } : {}) } });
      // The role lives in the access token: sign the user out so the next sign-in picks it up.
      await tx.device.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date(), refreshTokenHash: null } });
      await this.audit.log(tx, { actorType: 'ADMIN', actorId: a.id, action: 'USER_ROLE_CONVERT', targetType: 'User', targetId: id, meta: { from: u.role, to: b.toRole, reason: b.reason, ticket: b.ticket } });
    });
    for (const d of devices) this.realtime.revokeSession(id, d.id);
    return this.customerView(id);
  }

  // ------------------------------------------------------------------ feedback moderation (ADM-06)

  @Get('feedback')
  async feedback(@Query() raw: unknown) {
    const q = parse(adminFeedbackQuerySchema, raw);
    const where: Prisma.FeedbackWhereInput = { ...(q.salonId ? { salonId: q.salonId } : {}), ...(q.maxRating ? { rating: { lte: q.maxRating } } : {}), ...(q.reported !== undefined ? { reported: q.reported } : {}) };
    const [total, rows] = await Promise.all([
      this.prisma.feedback.count({ where }),
      this.prisma.feedback.findMany({ where, include: { salon: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    return { items: rows.map((f) => this.feedbackItem(f)), total, page: q.page, pageSize: q.pageSize };
  }

  private feedbackItem(f: Prisma.FeedbackGetPayload<{ include: { salon: { select: { name: true } } } }>) {
    return { id: f.id, salonId: f.salonId, salonName: f.salon.name, rating: f.rating, tags: f.tags, comment: f.comment, commentHidden: f.commentHidden, ratingExcluded: f.ratingExcluded, reported: f.reported, createdAt: f.createdAt.getTime() };
  }

  @Post('feedback/:id/hide-comment')
  @HttpCode(200)
  async hideComment(@CurrentUser() a: Principal, @Param('id') id: string, @Body() raw: unknown) {
    const b = parse(adminNoteRequestSchema, raw);
    if (!(await this.prisma.feedback.findUnique({ where: { id }, select: { id: true } }))) throw fail('NOT_FOUND');
    const f = await this.prisma.$transaction(async (tx) => {
      const f = await tx.feedback.update({ where: { id }, data: { commentHidden: true, hiddenById: a.id }, include: { salon: { select: { name: true } } } });
      await this.audit.log(tx, { actorType: 'ADMIN', actorId: a.id, action: 'FEEDBACK_HIDE_COMMENT', targetType: 'Feedback', targetId: id, meta: { note: b.note } });
      return f;
    });
    return this.feedbackItem(f);
  }

  @Post('feedback/:id/exclude')
  @HttpCode(200)
  async exclude(@CurrentUser() a: Principal, @Param('id') id: string, @Body() raw: unknown) {
    const b = parse(excludeRatingRequestSchema, raw);
    if (!(await this.prisma.feedback.findUnique({ where: { id }, select: { id: true } }))) throw fail('NOT_FOUND');
    const f = await this.prisma.$transaction(async (tx) => {
      const f = await tx.feedback.update({ where: { id }, data: { ratingExcluded: true, excludedReason: b.reason }, include: { salon: { select: { name: true } } } });
      await recomputeRating(tx, f.salonId);
      await this.audit.log(tx, { actorType: 'ADMIN', actorId: a.id, action: 'FEEDBACK_EXCLUDE', targetType: 'Feedback', targetId: id, meta: { reason: b.reason } });
      return f;
    });
    return this.feedbackItem(f);
  }
}
