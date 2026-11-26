import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { Feedback, SalonType } from '@prisma/client';
import { businessDateFor, canRate, ConfigValues, feedbackEditableUntil, feedbackRequestSchema, ratingStats, reportCommentRequestSchema, sanitizeComment } from '@qcut/shared';
import type { Request } from 'express';
import { CurrentUser, Principal, Roles } from '../../common/auth';
import { AppConfigService } from '../../common/config.service';
import { fail, isUniqueViolation, parse } from '../../common/http';
import { Db, PrismaService } from '../../common/prisma.service';
import { ownerSalonId, requirePin } from '../../common/request';

/** Average and count over non-excluded ratings (BR-21), kept on the salon row for discovery. */
export async function recomputeRating(db: Db, salonId: string) {
  const rows = await db.feedback.findMany({ where: { salonId }, select: { rating: true, ratingExcluded: true } });
  const st = ratingStats(rows.map((r) => ({ rating: r.rating, excluded: r.ratingExcluded })));
  await db.salon.update({ where: { id: salonId }, data: { ratingAvg: st.avg, ratingCount: st.count } });
}

function view(f: Feedback, cfg: ConfigValues) {
  return { id: f.id, entryId: f.entryId, rating: f.rating, tags: f.tags, comment: f.comment, createdAt: f.createdAt.getTime(), editableUntil: feedbackEditableUntil(f.createdAt.getTime(), cfg) };
}

/** Feedback (FBK-01, FBK-02, BR-21). */
@Controller()
export class FeedbackController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cfg: AppConfigService,
  ) {}

  private async tagsFor(type: string, tags: string[]) {
    if (!tags.length) return [];
    const known = await this.prisma.feedbackTag.findMany({ where: { code: { in: tags }, active: true, OR: [{ salonType: null }, { salonType: type as SalonType }] }, select: { code: true } });
    return [...new Set(tags.filter((t) => known.some((k) => k.code === t)))];
  }

  @Roles('CUSTOMER')
  @Post('entries/:entryId/feedback')
  @HttpCode(200)
  async create(@CurrentUser() u: Principal, @Param('entryId') entryId: string, @Body() raw: unknown) {
    const b = parse(feedbackRequestSchema, raw);
    const e = await this.prisma.queueEntry.findUnique({ where: { id: entryId }, include: { feedback: true, queueDay: { select: { salonType: true } } } });
    if (!e) throw fail('ENTRY_NOT_FOUND');
    const cfg = await this.cfg.forSalon(e.salonId);
    if (!cfg['feedback.enabled']) throw fail('FEATURE_OFF', { flag: 'feedback.enabled' });
    if (!canRate({ ...e, completedAt: e.completedAt ? e.completedAt.getTime() : null }, u.id, Date.now(), !!e.feedback, cfg)) throw fail('FEEDBACK_NOT_ALLOWED');
    try {
      const f = await this.prisma.$transaction(async (tx) => {
        const f = await tx.feedback.create({
          data: { entryId, salonId: e.salonId, userId: u.id, rating: b.rating, tags: await this.tagsFor(e.queueDay.salonType, b.tags), comment: b.comment ? sanitizeComment(b.comment, cfg) || null : null },
        });
        await recomputeRating(tx, e.salonId);
        // The rate prompt is no longer needed.
        await tx.notification.updateMany({ where: { collapseKey: `entry:${entryId}:rate`, status: 'PENDING' }, data: { status: 'CANCELLED' } });
        return f;
      });
      return view(f, cfg);
    } catch (err) {
      if (isUniqueViolation(err, 'entryId')) throw fail('FEEDBACK_NOT_ALLOWED');
      throw err;
    }
  }

  /** The customer's own rating of an entry ("Change rating" pre-fill). 404 when not rated. */
  @Roles('CUSTOMER')
  @Get('me/entries/:entryId/feedback')
  async mine(@CurrentUser() u: Principal, @Param('entryId') entryId: string) {
    const f = await this.prisma.feedback.findUnique({ where: { entryId } });
    if (!f || f.userId !== u.id) throw fail('NOT_FOUND');
    return view(f, await this.cfg.forSalon(f.salonId));
  }

  @Roles('CUSTOMER')
  @Patch('feedback/:feedbackId')
  async edit(@CurrentUser() u: Principal, @Param('feedbackId') id: string, @Body() raw: unknown) {
    const b = parse(feedbackRequestSchema, raw);
    const f = await this.prisma.feedback.findUnique({ where: { id }, include: { salon: { select: { type: true } } } });
    if (!f || f.userId !== u.id) throw fail('NOT_FOUND');
    const cfg = await this.cfg.forSalon(f.salonId);
    if (Date.now() > feedbackEditableUntil(f.createdAt.getTime(), cfg)) throw fail('FEEDBACK_EDIT_EXPIRED');
    const updated = await this.prisma.$transaction(async (tx) => {
      const x = await tx.feedback.update({
        where: { id },
        data: { rating: b.rating, tags: await this.tagsFor(f.salon.type, b.tags), comment: b.comment ? sanitizeComment(b.comment, cfg) || null : null },
      });
      await recomputeRating(tx, f.salonId);
      return x;
    });
    return view(updated, cfg);
  }

  /** FBK-02: average, star breakdown, tag counts and comments with a date only (never a name). */
  @Roles('OWNER')
  @Get('owner/feedback')
  async ownerFeedback(@CurrentUser() u: Principal, @Req() req: Request, @Query('cursor') cursor?: string) {
    requirePin(req, u);
    const salonId = ownerSalonId(u);
    const cfg = await this.cfg.forSalon(salonId);
    const all = await this.prisma.feedback.findMany({ where: { salonId }, orderBy: { createdAt: 'desc' } });
    const used = all.filter((f) => !f.ratingExcluded);
    const st = ratingStats(all.map((f) => ({ rating: f.rating, excluded: f.ratingExcluded })));
    const breakdown = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 } as Record<'1' | '2' | '3' | '4' | '5', number>;
    const tagCounts: Record<string, number> = {};
    for (const f of used) {
      breakdown[String(f.rating) as '1'] += 1;
      for (const t of f.tags) tagCounts[t] = (tagCounts[t] ?? 0) + 1;
    }
    const offset = Math.max(0, Number(cursor) || 0);
    const withComments = all.filter((f) => f.comment && !f.commentHidden);
    const page = withComments.slice(offset, offset + 20);
    return {
      avg: st.avg,
      count: st.count,
      breakdown,
      tagCounts,
      comments: page.map((f) => ({ id: f.id, date: businessDateFor(f.createdAt.getTime(), cfg['queue.day_cutover']), rating: f.rating, tags: f.tags, comment: f.comment, reported: f.reported })),
      nextCursor: offset + 20 < withComments.length ? String(offset + 20) : null,
    };
  }

  @Roles('OWNER')
  @Post('owner/feedback/:feedbackId/report')
  @HttpCode(200)
  async report(@CurrentUser() u: Principal, @Param('feedbackId') id: string, @Body() raw: unknown, @Req() req: Request) {
    const b = parse(reportCommentRequestSchema, raw);
    requirePin(req, u);
    const f = await this.prisma.feedback.findFirst({ where: { id, salonId: ownerSalonId(u) } });
    if (!f) throw fail('NOT_FOUND');
    await this.prisma.feedback.update({ where: { id }, data: { reported: true, reportedAt: new Date(), reportReason: b.reason ?? null } });
    return { ok: true };
  }
}
