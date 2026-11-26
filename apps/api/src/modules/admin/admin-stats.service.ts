import { Injectable } from '@nestjs/common';
import { missedRate } from '@qcut/shared';
import { AppConfigService } from '../../common/config.service';
import { PrismaService } from '../../common/prisma.service';

const DAY = 86_400_000;

/** ADM-01 dashboard tiles (also pushed to the `admin` room at most every 10 s). */
@Injectable()
export class AdminStatsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cfg: AppConfigService,
  ) {}

  async dashboard(zoneId: string | null) {
    const now = new Date();
    const cfg = await this.cfg.forSalon(null);
    const salonWhere = zoneId ? { salon: { area: { zoneId } } } : {};
    const openDays = await this.prisma.queueDay.findMany({ where: { status: { in: ['OPEN', 'CLOSING'] }, cutoverAt: { gt: now }, ...salonWhere }, select: { id: true } });
    // "Today" = every day whose business day is still running (cutoverAt in the future).
    const todayDays = await this.prisma.queueDay.findMany({ where: { cutoverAt: { gt: now }, ...salonWhere }, select: { id: true } });
    const since = new Date(now.getTime() - cfg['stats.missed_rate_days'] * DAY);
    const entryZone = zoneId ? { queueDay: { salon: { area: { zoneId } } } } : {};
    const [peopleWaiting, app, walkIn, app7, missed7, backlog, completedToday] = await Promise.all([
      this.prisma.queueEntry.aggregate({ where: { queueDayId: { in: openDays.map((d) => d.id) }, state: { in: ['WAITING', 'NEAR'] } }, _sum: { partySize: true } }),
      this.prisma.queueEntry.count({ where: { queueDayId: { in: todayDays.map((d) => d.id) }, source: 'APP' } }),
      this.prisma.queueEntry.count({ where: { queueDayId: { in: todayDays.map((d) => d.id) }, source: 'WALK_IN' } }),
      this.prisma.queueEntry.count({ where: { source: 'APP', createdAt: { gt: since }, ...entryZone } }),
      this.prisma.queueEntry.count({ where: { source: 'APP', createdAt: { gt: since }, missedAt: { not: null }, ...entryZone } }),
      this.prisma.salon.count({ where: { status: 'SUBMITTED', ...(zoneId ? { area: { zoneId } } : {}) } }),
      this.prisma.queueEntry.count({ where: { queueDayId: { in: todayDays.map((d) => d.id) }, state: 'COMPLETED' } }),
    ]);
    return {
      salonsOpen: openDays.length,
      peopleWaiting: peopleWaiting._sum.partySize ?? 0,
      entriesToday: { app, walkIn },
      appMissedRate7d: missedRate(missed7, app7),
      verificationBacklog: backlog,
      completedToday,
    };
  }
}
