import { Injectable } from '@nestjs/common';
import type { QueueDay, Salon } from '@prisma/client';
import { BoardOptions, ConfigValues, OwnerBoardView, QueueDaySnapshot, businessDateFor, ownerBoardView } from '@qcut/shared';
import { Db, PrismaService } from '../../common/prisma.service';
import { snapshotFromRows } from './snapshot';

const DAY = 86_400_000;

/** Read helpers shared by the console, customer and discovery endpoints. */
@Injectable()
export class ViewsService {
  constructor(private readonly prisma: PrismaService) {}

  async loadSnapshot(db: Db, dayId: string): Promise<{ day: QueueDay; snapshot: QueueDaySnapshot } | null> {
    const day = await db.queueDay.findUnique({ where: { id: dayId }, include: { chairs: true, entries: true } });
    if (!day) return null;
    return { day, snapshot: snapshotFromRows(day, day.chairs, day.entries) };
  }

  /**
   * The salon's current business-day QueueDay (docs/API.md §8): the latest OPEN or CLOSING day whose
   * cutoverAt > now, else the day for businessDateFor(now, cutover) (possibly CLOSED), else null.
   */
  async currentDay(db: Db, salonId: string, now: number, cutover: string): Promise<QueueDay | null> {
    const open = await db.queueDay.findFirst({
      where: { salonId, status: { in: ['OPEN', 'CLOSING'] }, cutoverAt: { gt: new Date(now) } },
      orderBy: { openedAt: 'desc' },
    });
    if (open) return open;
    return db.queueDay.findUnique({ where: { salonId_businessDate: { salonId, businessDate: businessDateFor(now, cutover) } } });
  }

  /** Current snapshots for many salons at once (discovery). */
  async currentSnapshots(db: Db, salons: { id: string; cutover: string }[], now: number): Promise<Map<string, QueueDaySnapshot>> {
    const out = new Map<string, QueueDaySnapshot>();
    if (!salons.length) return out;
    const dates = [...new Set(salons.map((s) => businessDateFor(now, s.cutover)))];
    const days = await db.queueDay.findMany({
      where: {
        salonId: { in: salons.map((s) => s.id) },
        OR: [{ status: { in: ['OPEN', 'CLOSING'] }, cutoverAt: { gt: new Date(now) } }, { businessDate: { in: dates } }],
      },
      include: { chairs: true, entries: true },
      orderBy: { openedAt: 'desc' },
    });
    const cut = new Map(salons.map((s) => [s.id, s.cutover]));
    for (const d of days) {
      const isOpen = (d.status === 'OPEN' || d.status === 'CLOSING') && d.cutoverAt.getTime() > now;
      const prev = out.get(d.salonId);
      if (prev && (prev.status === 'OPEN' || prev.status === 'CLOSING')) continue;
      if (isOpen || d.businessDate === businessDateFor(now, cut.get(d.salonId) ?? '04:00')) out.set(d.salonId, snapshotFromRows(d, d.chairs, d.entries));
    }
    return out;
  }

  /** Board options: display names (never phones), 30-day miss counts, privacy board, active elsewhere. */
  async boardOptions(db: Db, s: QueueDaySnapshot, salon: Pick<Salon, 'privacyBoard'>, now: number, cfg: ConfigValues): Promise<BoardOptions> {
    const ids = [...new Set(s.entries.map((e) => e.customerUserId).filter((x): x is string => !!x))];
    if (!ids.length) return { displayNames: {}, missCounts: {}, privacyBoard: salon.privacyBoard, activeElsewhere: {} };
    const [users, misses, elsewhere] = await Promise.all([
      db.user.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true } }),
      db.miss.groupBy({ by: ['userId'], where: { userId: { in: ids }, voided: false, at: { gt: new Date(now - cfg['abuse.window_days'] * DAY) } }, _count: { _all: true } }),
      db.queueEntry.findMany({ where: { customerUserId: { in: ids }, activeLock: true, queueDayId: { not: s.id } }, select: { customerUserId: true } }),
    ]);
    return {
      displayNames: Object.fromEntries(users.filter((u) => u.displayName).map((u) => [u.id, u.displayName!])),
      missCounts: Object.fromEntries(misses.map((m) => [m.userId, m._count._all])),
      privacyBoard: salon.privacyBoard,
      activeElsewhere: Object.fromEntries(elsewhere.map((e) => [e.customerUserId!, true])),
    };
  }

  async ownerBoard(db: Db, s: QueueDaySnapshot, salon: Pick<Salon, 'privacyBoard'>, cfg: ConfigValues, now: number): Promise<OwnerBoardView> {
    return ownerBoardView(s, now, cfg, await this.boardOptions(db ?? this.prisma, s, salon, now, cfg));
  }
}
