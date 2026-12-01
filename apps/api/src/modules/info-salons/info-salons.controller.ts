import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Post, Query } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { haversineM, infoSalonImportRequestSchema, infoSalonInputSchema, nameSimilarity, type InfoSalonImportResult, type InfoSalonInput, type InfoSalonView } from '@qcut/shared';
import { AuditService } from '../../common/audit.service';
import { CurrentUser, Principal, Roles } from '../../common/auth';
import { ApiError, fail, isUniqueViolation, parse } from '../../common/http';
import { PrismaService } from '../../common/prisma.service';
import { newSalonCode } from '../owner/salon.views';

/** A listed salon with a name this close (0..1) within this distance is treated as a duplicate. */
const DUP_SIMILARITY = 0.8;
const DUP_RADIUS_M = 150;

type Row = Prisma.SalonGetPayload<{ include: { createdBy: { select: { email: true } } } }>;
type DupRef = { id: string; code: string; name: string; lat: number | null; lng: number | null };

const view = (s: Row, dup: DupRef | null = null): InfoSalonView => ({
  id: s.id,
  code: s.code,
  name: s.name,
  type: s.type,
  address: s.address,
  lat: s.lat ?? 0,
  lng: s.lng ?? 0,
  phone: s.phone,
  status: s.status,
  createdAt: s.createdAt.getTime(),
  createdBy: s.createdBy?.email ?? null,
  possibleDuplicate:
    dup && !s.duplicateReviewedAt && s.lat !== null && s.lng !== null && dup.lat !== null && dup.lng !== null
      ? { id: dup.id, code: dup.code, name: dup.name, distanceM: Math.round(haversineM({ lat: s.lat, lng: s.lng }, { lat: dup.lat, lng: dup.lng })) }
      : null,
});

/**
 * Info-only salons: listed by an admin or a field agent for information (name, type, address, map, phone) so
 * customers can find them; no owner and no queue, so joins are refused with SALON_NOT_ONBOARDED. Stored VERIFIED
 * with `infoOnly`, pinned from the coordinates given; an admin can later transfer one to an owner (onboarding).
 * A close match nearby never blocks a listing (two salons can stand side by side): it is flagged as a possible
 * duplicate and an admin decides, Keep both (clears the flag) or Remove.
 */
@Injectable()
export class InfoSalonsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** A listed salon (any kind) with a very similar name nearby. */
  private async duplicateOf(b: InfoSalonInput) {
    const d = 0.002; // ~200 m box, then exact distance
    const near = await this.prisma.salon.findMany({
      where: { lat: { gte: b.lat - d, lte: b.lat + d }, lng: { gte: b.lng - d, lte: b.lng + d }, status: { notIn: ['ARCHIVED', 'REJECTED'] } },
      select: { id: true, code: true, name: true, lat: true, lng: true },
    });
    return near.find((s) => s.lat !== null && s.lng !== null && haversineM(b, { lat: s.lat, lng: s.lng }) <= DUP_RADIUS_M && nameSimilarity(b.name, s.name) >= DUP_SIMILARITY) ?? null;
  }

  private async createOne(b: InfoSalonInput, actorId: string) {
    const dup = await this.duplicateOf(b);
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const s = await tx.salon.create({
            data: {
              code: newSalonCode(),
              name: b.name,
              type: b.type,
              address: b.address,
              lat: b.lat,
              lng: b.lng,
              pinSource: 'AGENT',
              pinCapturedAt: new Date(),
              phone: b.phone ?? null,
              showPhone: !!b.phone,
              chairsTotal: 1,
              status: 'VERIFIED',
              verifiedAt: new Date(),
              infoOnly: true,
              createdByAgentId: actorId,
              statusNote: 'Info-only listing',
              possibleDuplicateOfId: dup?.id ?? null,
            },
            include: { createdBy: { select: { email: true } } },
          });
          await this.audit.log(tx, { actorType: 'ADMIN', actorId, action: 'INFO_SALON_CREATE', targetType: 'Salon', targetId: s.id, meta: { name: s.name, lat: b.lat, lng: b.lng, possibleDuplicateOf: dup?.id ?? null } });
          return { s, dup };
        });
      } catch (e) {
        if (!isUniqueViolation(e, 'code')) throw e;
      }
    }
    throw fail('INTERNAL');
  }

  async create(raw: unknown, actorId: string) {
    const { s, dup } = await this.createOne(parse(infoSalonInputSchema, raw), actorId);
    return view(s, dup);
  }

  /** Bulk upload: each row validated and created on its own; bad rows are reported, not fatal. */
  async import(raw: unknown, actorId: string): Promise<InfoSalonImportResult> {
    const { rows } = parse(infoSalonImportRequestSchema, raw);
    const results: InfoSalonImportResult['results'] = [];
    for (const [i, row] of rows.entries()) {
      const p = infoSalonInputSchema.safeParse(row);
      if (!p.success) {
        const issue = p.error.issues[0]!;
        results.push({ row: i + 1, ok: false, name: (row as { name?: string })?.name, error: `${issue.path.join('.') || 'row'}: ${issue.message}` });
        continue;
      }
      try {
        const { s, dup } = await this.createOne(p.data, actorId);
        results.push({ row: i + 1, ok: true, id: s.id, name: s.name, ...(dup ? { warning: `possible duplicate of ${dup.name} (${dup.code}): flagged for an admin to decide` } : {}) });
      } catch (e) {
        if (!(e instanceof ApiError)) throw e;
        results.push({ row: i + 1, ok: false, name: p.data.name, error: e.code });
      }
    }
    return { created: results.filter((r) => r.ok).length, skipped: results.filter((r) => !r.ok).length, flagged: results.filter((r) => r.warning).length, results };
  }

  async list(createdBy: string | null, q?: string) {
    const rows = await this.prisma.salon.findMany({
      where: { infoOnly: true, status: { not: 'ARCHIVED' }, ...(createdBy ? { createdByAgentId: createdBy } : {}), ...(q ? { name: { contains: q, mode: 'insensitive' as const } } : {}) },
      include: { createdBy: { select: { email: true } } },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    const ids = [...new Set(rows.map((r) => r.possibleDuplicateOfId).filter((x): x is string => !!x))];
    const dups = new Map((await this.prisma.salon.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, name: true, lat: true, lng: true } })).map((d) => [d.id, d]));
    return { items: rows.map((r) => view(r, r.possibleDuplicateOfId ? dups.get(r.possibleDuplicateOfId) ?? null : null)) };
  }

  /** Admin decision on a possible duplicate: both salons are real, keep both (clears the flag). */
  async keepBoth(id: string, actorId: string) {
    const s = await this.prisma.salon.findFirst({ where: { id, infoOnly: true, possibleDuplicateOfId: { not: null } } });
    if (!s) throw fail('NOT_FOUND');
    await this.prisma.$transaction(async (tx) => {
      await tx.salon.update({ where: { id }, data: { duplicateReviewedAt: new Date() } });
      await this.audit.log(tx, { actorType: 'ADMIN', actorId, action: 'INFO_SALON_KEEP_BOTH', targetType: 'Salon', targetId: id, meta: { other: s.possibleDuplicateOfId } });
    });
    return { ok: true };
  }

  /** Removed from Explore (archived, kept for the audit trail). Agents may only remove their own listings. */
  async remove(id: string, actorId: string, ownOnly: boolean) {
    const s = await this.prisma.salon.findFirst({ where: { id, infoOnly: true, status: { not: 'ARCHIVED' }, ...(ownOnly ? { createdByAgentId: actorId } : {}) } });
    if (!s) throw fail('NOT_FOUND');
    await this.prisma.$transaction(async (tx) => {
      await tx.salon.update({ where: { id }, data: { status: 'ARCHIVED', archivedAt: new Date(), statusNote: 'Info-only listing removed' } });
      await this.audit.log(tx, { actorType: 'ADMIN', actorId, action: 'INFO_SALON_REMOVE', targetType: 'Salon', targetId: id, meta: { name: s.name } });
    });
    return { ok: true };
  }
}

@Roles('SUPER_ADMIN')
@Controller('admin/info-salons')
export class AdminInfoSalonsController {
  constructor(private readonly svc: InfoSalonsService) {}

  @Get()
  list(@Query('q') q?: string) {
    return this.svc.list(null, q?.trim() || undefined);
  }

  @Post()
  @HttpCode(200)
  create(@CurrentUser() a: Principal, @Body() raw: unknown) {
    return this.svc.create(raw, a.id);
  }

  @Post('import')
  @HttpCode(200)
  import(@CurrentUser() a: Principal, @Body() raw: unknown) {
    return this.svc.import(raw, a.id);
  }

  @Post(':id/keep-both')
  @HttpCode(200)
  keepBoth(@CurrentUser() a: Principal, @Param('id') id: string) {
    return this.svc.keepBoth(id, a.id);
  }

  @Delete(':id')
  remove(@CurrentUser() a: Principal, @Param('id') id: string) {
    return this.svc.remove(id, a.id, false);
  }
}

@Roles('AGENT')
@Controller('agent/info-salons')
export class AgentInfoSalonsController {
  constructor(private readonly svc: InfoSalonsService) {}

  @Get()
  list(@CurrentUser() a: Principal, @Query('q') q?: string) {
    return this.svc.list(a.id, q?.trim() || undefined);
  }

  @Post()
  @HttpCode(200)
  create(@CurrentUser() a: Principal, @Body() raw: unknown) {
    return this.svc.create(raw, a.id);
  }

  @Post('import')
  @HttpCode(200)
  import(@CurrentUser() a: Principal, @Body() raw: unknown) {
    return this.svc.import(raw, a.id);
  }

  @Delete(':id')
  remove(@CurrentUser() a: Principal, @Param('id') id: string) {
    return this.svc.remove(id, a.id, true);
  }
}
