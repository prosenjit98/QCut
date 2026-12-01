import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req } from '@nestjs/common';
import type { Reel } from '@prisma/client';
import { parseReelUrl, reelAddRequestSchema, reelUpdateRequestSchema, type ReelView } from '@qcut/shared';
import type { Request } from 'express';
import { AuditService } from '../../common/audit.service';
import { CurrentUser, Principal, Public, Roles } from '../../common/auth';
import { AppConfigService } from '../../common/config.service';
import { fail, isUniqueViolation, parse } from '../../common/http';
import { PrismaService } from '../../common/prisma.service';
import { ownerSalonId, requirePin } from '../../common/request';

/** Per-salon cap on reels (the strip on My Queue stays short). */
const MAX_SALON_REELS = 10;
/** QCut-curated reels shown after the salon's own. */
const MAX_CURATED_SHOWN = 20;

const reelView = (r: Reel): ReelView => ({
  id: r.id,
  provider: r.provider,
  videoId: r.videoId,
  url: r.url,
  title: r.title,
  source: r.salonId ? 'SALON' : 'QCUT',
  active: r.active,
  sortOrder: r.sortOrder,
});

function parsedOrFail(url: string) {
  const p = parseReelUrl(url);
  if (!p) throw fail('VALIDATION_FAILED', { path: 'url', issue: 'UNSUPPORTED_REEL_LINK' });
  return p;
}

/**
 * Reels while you wait. Individual public videos only (YouTube / Instagram / Facebook), played in the provider's own
 * embed; QCut never shows a provider feed. Customers get the salon's own reels first, then QCut's curated list.
 */
@Controller()
export class ReelsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cfg: AppConfigService,
  ) {}

  /** Public like the salon page; empty when `engagement.reels.enabled` is off for this salon. */
  @Public()
  @Get('salons/:salonId/reels')
  async forSalon(@Param('salonId') salonId: string) {
    const s = await this.prisma.salon.findUnique({ where: { id: salonId }, select: { id: true, status: true } });
    if (!s || ['DRAFT', 'REJECTED', 'ARCHIVED'].includes(s.status)) throw fail('SALON_NOT_FOUND');
    const cfg = await this.cfg.forSalon(s.id);
    if (!cfg['engagement.reels.enabled']) return { items: [] };
    const [own, curated] = await Promise.all([
      this.prisma.reel.findMany({ where: { salonId: s.id, active: true }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], take: MAX_SALON_REELS }),
      this.prisma.reel.findMany({ where: { salonId: null, active: true }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], take: MAX_CURATED_SHOWN }),
    ]);
    return { items: [...own, ...curated].map(reelView) };
  }
}

/** The owner's own reel links (PIN, like the other salon-profile edits). */
@Roles('OWNER')
@Controller('owner/salon/reels')
export class OwnerReelsController {
  constructor(private readonly prisma: PrismaService) {}

  private list(salonId: string) {
    return this.prisma.reel
      .findMany({ where: { salonId }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] })
      .then((rows) => ({ items: rows.map(reelView) }));
  }

  @Get()
  get(@CurrentUser() u: Principal) {
    return this.list(ownerSalonId(u));
  }

  @Post()
  @HttpCode(200)
  async add(@CurrentUser() u: Principal, @Body() raw: unknown, @Req() req: Request) {
    const b = parse(reelAddRequestSchema, raw);
    requirePin(req, u);
    const salonId = ownerSalonId(u);
    const p = parsedOrFail(b.url);
    const count = await this.prisma.reel.count({ where: { salonId } });
    if (count >= MAX_SALON_REELS) throw fail('VALIDATION_FAILED', { path: 'url', issue: 'TOO_MANY_REELS', max: MAX_SALON_REELS });
    try {
      await this.prisma.reel.create({ data: { salonId, provider: p.provider, videoId: p.videoId, url: p.url, title: b.title || null, sortOrder: count } });
    } catch (e) {
      if (isUniqueViolation(e)) throw fail('VALIDATION_FAILED', { path: 'url', issue: 'DUPLICATE' });
      throw e;
    }
    return this.list(salonId);
  }

  @Delete(':reelId')
  async remove(@CurrentUser() u: Principal, @Param('reelId') reelId: string, @Req() req: Request) {
    requirePin(req, u);
    const salonId = ownerSalonId(u);
    const r = await this.prisma.reel.findFirst({ where: { id: reelId, salonId } });
    if (!r) throw fail('NOT_FOUND');
    await this.prisma.reel.delete({ where: { id: r.id } });
    return this.list(salonId);
  }
}

/** QCut-curated reels (salonId null), shown to every salon's customers after the salon's own. Audited. */
@Roles('SUPER_ADMIN')
@Controller('admin/reels')
export class AdminReelsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async list() {
    const rows = await this.prisma.reel.findMany({ where: { salonId: null }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
    return { items: rows.map(reelView) };
  }

  @Post()
  @HttpCode(200)
  async add(@CurrentUser() a: Principal, @Body() raw: unknown) {
    const b = parse(reelAddRequestSchema, raw);
    const p = parsedOrFail(b.url);
    // The (salonId, provider, videoId) unique index treats NULL salonIds as distinct, so check curated duplicates here.
    if (await this.prisma.reel.findFirst({ where: { salonId: null, provider: p.provider, videoId: p.videoId } })) throw fail('VALIDATION_FAILED', { path: 'url', issue: 'DUPLICATE' });
    const count = await this.prisma.reel.count({ where: { salonId: null } });
    const r = await this.prisma.$transaction(async (tx) => {
      const row = await tx.reel.create({ data: { salonId: null, provider: p.provider, videoId: p.videoId, url: p.url, title: b.title || null, sortOrder: count } });
      await this.audit.log(tx, { actorType: 'ADMIN', actorId: a.id, action: 'REEL_CREATE', targetType: 'Reel', targetId: row.id, meta: { provider: p.provider, videoId: p.videoId } });
      return row;
    });
    return reelView(r);
  }

  @Patch(':id')
  async update(@CurrentUser() a: Principal, @Param('id') id: string, @Body() raw: unknown) {
    const b = parse(reelUpdateRequestSchema, raw);
    if (!(await this.prisma.reel.findFirst({ where: { id, salonId: null } }))) throw fail('NOT_FOUND');
    const r = await this.prisma.$transaction(async (tx) => {
      const row = await tx.reel.update({ where: { id }, data: { ...(b.title !== undefined ? { title: b.title || null } : {}), ...(b.active !== undefined ? { active: b.active } : {}), ...(b.sortOrder !== undefined ? { sortOrder: b.sortOrder } : {}) } });
      await this.audit.log(tx, { actorType: 'ADMIN', actorId: a.id, action: 'REEL_UPDATE', targetType: 'Reel', targetId: id, meta: b });
      return row;
    });
    return reelView(r);
  }

  @Delete(':id')
  async remove(@CurrentUser() a: Principal, @Param('id') id: string) {
    if (!(await this.prisma.reel.findFirst({ where: { id, salonId: null } }))) throw fail('NOT_FOUND');
    await this.prisma.$transaction(async (tx) => {
      await tx.reel.delete({ where: { id } });
      await this.audit.log(tx, { actorType: 'ADMIN', actorId: a.id, action: 'REEL_DELETE', targetType: 'Reel', targetId: id });
    });
    return { ok: true };
  }
}
