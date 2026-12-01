import { Controller, Get, Param, Query } from '@nestjs/common';
import type { SalonStatus } from '@prisma/client';
import {
  boundingBox,
  businessDateFor,
  checkJoinGuards,
  ConfigValues,
  discoveryQuerySchema,
  haversineM,
  HoursRange,
  istHm,
  isOpenNow,
  JoinFacts,
  LatLng,
  publicQueueSummary,
  publicRating,
  QueueDaySnapshot,
  SALON_TYPES,
  SalonCard,
  salonTypeSchema,
} from '@qcut/shared';
import { OptionalUser, Principal, Public, Roles } from '../../common/auth';
import { AppConfigService } from '../../common/config.service';
import { fail, parse } from '../../common/http';
import { PrismaService } from '../../common/prisma.service';
import { ViewsService } from '../queue/views.service';
import { photoViews, SALON_INCLUDE, SalonFull, serviceViews } from '../owner/salon.views';
import { StorageService } from '../storage/storage.service';

const DAY = 86_400_000;

/** Discovery and reference data (DSC-01..03, MAP-02, ADM-07 reads). */
@Controller()
export class DiscoveryController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cfg: AppConfigService,
    private readonly views: ViewsService,
    private readonly storage: StorageService,
  ) {}

  @Public()
  @Get(['zones', 'areas'])
  async areas() {
    const [zones, areas] = await Promise.all([this.prisma.zone.findMany({ orderBy: { name: 'asc' } }), this.prisma.area.findMany({ orderBy: { name: 'asc' } })]);
    return {
      zones: zones.map((z) => ({ id: z.id, code: z.code, name: z.name, enabled: z.enabled, cityId: z.cityId })),
      areas: areas.map((a) => ({ id: a.id, name: a.name, nameBn: a.nameBn, pinCode: a.pinCode, zoneId: a.zoneId, centroid: { lat: a.centroidLat, lng: a.centroidLng }, enabled: a.enabled })),
    };
  }

  private card(s: SalonFull, cfg: ConfigValues, snap: QueueDaySnapshot | null, now: number, distanceM: number | null): SalonCard {
    const summary = publicQueueSummary(snap, s.id, s.status, now, cfg);
    const hours = (s.hours as unknown as HoursRange[]) ?? [];
    const open = isOpenNow(hours, now, cfg['queue.day_cutover'], { closedTodayDate: s.closedTodayDate });
    const shop = s.photos.find((p) => p.isShopFront) ?? s.photos[0];
    return {
      id: s.id,
      code: s.code,
      name: s.name,
      type: s.type,
      thumbnailUrl: shop ? this.storage.publicUrl(shop.storageKey) : null,
      // Listed salons are always pinned (the query filters on lat / lng).
      lat: s.lat ?? s.area?.centroidLat ?? 0,
      lng: s.lng ?? s.area?.centroidLng ?? 0,
      distanceM: distanceM === null ? null : Math.round(distanceM),
      areaName: s.area?.name ?? null,
      womenKidsOnly: s.womenKidsOnly,
      status: summary.status,
      breakUntil: summary.breakUntil,
      inLine: summary.inLine,
      people: summary.people,
      waitLowMin: summary.waitLowMin,
      waitHighMin: summary.waitHighMin,
      rating: publicRating({ avg: s.ratingAvg, count: s.ratingCount }, cfg),
      openTill: open.open && open.closesAt ? istHm(open.closesAt) : null,
      infoOnly: s.infoOnly,
    };
  }

  /** DSC-01 / DSC-02. `view=map` additionally requires the `discovery.map.enabled` flag. */
  @Public()
  @Get('discovery/salons')
  async discover(@Query() query: Record<string, string>) {
    const q = parse(discoveryQuerySchema, query);
    const now = Date.now();
    const global = await this.cfg.forSalon(null);
    if (query.view === 'map' && !global['discovery.map.enabled']) throw fail('FEATURE_OFF', { flag: 'discovery.map.enabled' });
    // Open across India: no zones or areas gate discovery. With a point → salons within maxKm, nearest first.
    // Without one (location off) → every listed salon, best rated first, narrowed by the name search.
    // `areaId` from older app builds still centres the search on that area when it exists.
    let center: LatLng | null = q.lat !== undefined && q.lng !== undefined ? { lat: q.lat, lng: q.lng } : null;
    if (!center && q.areaId) {
      const a = await this.prisma.area.findUnique({ where: { id: q.areaId } });
      if (a) center = { lat: a.centroidLat, lng: a.centroidLng };
    }
    const hasPoint = q.lat !== undefined && q.lng !== undefined;
    const maxKm = q.maxKm ?? 10;
    const box = center ? boundingBox(center, maxKm) : null;
    const statuses: SalonStatus[] = global['verification.required_before_listing'] ? ['VERIFIED'] : ['VERIFIED', 'SUBMITTED', 'CHANGES_REQUESTED'];
    const types = global['salon_types.enabled'].filter((t) => !q.type || t === q.type);
    const salons = await this.prisma.salon.findMany({
      where: {
        status: { in: statuses },
        type: { in: types },
        lat: box ? { gte: box.minLat, lte: box.maxLat } : { not: null },
        lng: box ? { gte: box.minLng, lte: box.maxLng } : { not: null },
        ...(q.q ? { name: { contains: q.q, mode: 'insensitive' as const } } : {}),
      },
      include: SALON_INCLUDE,
      // Without a point the list is national: cap the scan (pages of q.limit are cut from it below).
      ...(center ? {} : { orderBy: [{ ratingAvg: { sort: 'desc' as const, nulls: 'last' as const } }, { name: 'asc' as const }], take: 500 }),
    });
    const c0 = center;
    const near = c0
      ? salons
          .map((s) => ({ s, d: haversineM(c0, { lat: s.lat!, lng: s.lng! }) }))
          .filter((x) => x.d <= maxKm * 1000)
          .sort((x, y) => x.d - y.d)
      : salons.map((s) => ({ s, d: 0 }));
    const rows = await this.cfg.rows(this.prisma, near.map((x) => x.s.id));
    const cfgs = new Map(near.map((x) => [x.s.id, this.cfg.resolveFrom(rows, x.s.id, now).values]));
    const snaps = await this.views.currentSnapshots(this.prisma, near.map((x) => ({ id: x.s.id, cutover: cfgs.get(x.s.id)!['queue.day_cutover'] })), now);
    let cards = near.map((x) => this.card(x.s, cfgs.get(x.s.id)!, snaps.get(x.s.id) ?? null, now, hasPoint ? x.d : null));
    if (q.openNow) {
      cards = cards.filter((c) => {
        const s = near.find((x) => x.s.id === c.id)!.s;
        const hoursOpen = isOpenNow((s.hours as unknown as HoursRange[]) ?? [], now, cfgs.get(s.id)!['queue.day_cutover'], { closedTodayDate: s.closedTodayDate }).open;
        return hoursOpen || ['OPEN', 'ONLINE_JOINS_OFF', 'ON_BREAK', 'CLOSING', 'NOT_RESPONDING'].includes(c.status);
      });
    }
    if (q.maxWaitMin !== undefined) cards = cards.filter((c) => c.waitLowMin !== null && c.waitLowMin <= q.maxWaitMin!);
    const offset = Math.max(0, Number(q.cursor) || 0);
    const page = cards.slice(offset, offset + q.limit);
    return { items: page, nextCursor: offset + q.limit < cards.length ? String(offset + q.limit) : null, outOfArea: false, areaId: null };
  }

  /** DSC-03. A customer token adds the personal join hint (active entry, restriction, cooldown). */
  @Public()
  @Get('salons/:salonId')
  async detail(@Param('salonId') salonId: string, @OptionalUser() u: Principal | null) {
    const s = await this.prisma.salon.findUnique({ where: { id: salonId }, include: SALON_INCLUDE });
    if (!s || ['DRAFT', 'REJECTED', 'ARCHIVED'].includes(s.status)) throw fail('SALON_NOT_FOUND');
    const now = Date.now();
    const cfg = await this.cfg.forSalon(s.id);
    const day = await this.views.currentDay(this.prisma, s.id, now, cfg['queue.day_cutover']);
    const snap = day ? (await this.views.loadSnapshot(this.prisma, day.id))!.snapshot : null;
    const card = this.card(s, cfg, snap, now, null);
    const cutover = cfg['queue.day_cutover'];
    const closedToday = s.closedTodayDate !== null && s.closedTodayDate === businessDateFor(now, cutover);
    return {
      ...card,
      address: s.address,
      pinCode: s.pinCode,
      photos: photoViews(s, this.storage),
      hours: (s.hours as unknown as HoursRange[]) ?? [],
      closedToday,
      closedTodayReason: closedToday ? s.closedTodayReason : null,
      services: serviceViews(s),
      phone: s.showPhone ? s.phone : null,
      today: snap ? publicQueueSummary(snap, s.id, s.status, now, cfg) : null,
      join: await this.joinHint(s, cfg, snap, now, u),
    };
  }

  private async joinHint(s: SalonFull, cfg: ConfigValues, snap: QueueDaySnapshot | null, now: number, u: Principal | null) {
    // Info-only listing: not onboarded, so no online joins (call or walk in).
    if (s.infoOnly) return { available: false, reason: 'SALON_NOT_ONBOARDED' };
    if (!snap) return { available: false, reason: 'QUEUE_DAY_NOT_FOUND' };
    const customer = u?.role === 'CUSTOMER' ? u.id : null;
    const facts: JoinFacts = {
      salonStatus: s.status,
      salonTypeEnabled: cfg['salon_types.enabled'].includes(s.type),
      zoneEnabled: true,
      customerHasActiveEntry: false,
      restrictedUntil: null,
      joinsLast24h: 0,
      lastJoinAtThisSalon: null,
      servicesQueueable: true,
    };
    if (customer) {
      const [active, r, joins, last] = await Promise.all([
        this.prisma.queueEntry.count({ where: { customerUserId: customer, activeLock: true } }),
        this.prisma.joinRestriction.findFirst({ where: { userId: customer, liftedAt: null, until: { gt: new Date(now) } }, orderBy: { until: 'desc' } }),
        this.prisma.joinAttempt.count({ where: { userId: customer, outcome: 'JOINED', at: { gt: new Date(now - DAY) } } }),
        this.prisma.joinAttempt.findFirst({ where: { userId: customer, salonId: s.id, outcome: 'JOINED' }, orderBy: { at: 'desc' } }),
      ]);
      Object.assign(facts, { customerHasActiveEntry: active > 0, restrictedUntil: r ? r.until.getTime() : null, joinsLast24h: joins, lastJoinAtThisSalon: last ? last.at.getTime() : null });
    }
    const g = checkJoinGuards(
      snap,
      {
        type: 'JOIN',
        entryId: 'probe',
        customerUserId: customer ?? 'anonymous',
        partySize: 1,
        serviceIds: [],
        durationMin: 20,
        note: null,
        fix: { lat: snap.salonLocation.lat, lng: snap.salonLocation.lng, accuracyM: 10, takenAt: now, mock: false },
        notificationsOk: true,
        facts,
      },
      now,
      cfg,
    );
    return g.ok ? { available: true, reason: null } : { available: false, reason: g.code };
  }

  @Roles('OWNER', 'AGENT', 'SUPER_ADMIN')
  @Get('service-templates')
  async serviceTemplates(@Query('type') type?: string) {
    const t = type ? parse(salonTypeSchema, type) : undefined;
    const rows = await this.prisma.serviceTemplate.findMany({ where: { active: true, ...(t ? { salonType: t } : {}) }, orderBy: [{ salonType: 'asc' }, { sortOrder: 'asc' }] });
    return rows.map((r) => ({ id: r.id, code: r.code, salonType: r.salonType, name: r.name, nameBn: r.nameBn, nameHi: r.nameHi, durationMin: r.durationMin, queueable: r.queueable }));
  }

  @Roles('CUSTOMER', 'OWNER')
  @Get('feedback-tags')
  async feedbackTags(@Query('type') type?: string) {
    const t = type && (SALON_TYPES as readonly string[]).includes(type) ? (type as (typeof SALON_TYPES)[number]) : undefined;
    const rows = await this.prisma.feedbackTag.findMany({ where: { active: true, ...(t ? { OR: [{ salonType: t }, { salonType: null }] } : {}) }, orderBy: { code: 'asc' } });
    return rows.map((r) => ({ id: r.id, code: r.code, salonType: r.salonType, label: r.label, labelBn: r.labelBn, labelHi: r.labelHi }));
  }
}
