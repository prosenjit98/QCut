import { Controller, Get, Query } from '@nestjs/common';
import { analyticsQuerySchema, businessDateFor, type CustomerStats, type OwnerAnalytics } from '@qcut/shared';
import { CurrentUser, Principal, Roles } from '../../common/auth';
import { AppConfigService } from '../../common/config.service';
import { parse } from '../../common/http';
import { PrismaService } from '../../common/prisma.service';
import { ownerSalonId } from '../../common/request';

const DAY = 86_400_000;
const MIN = 60_000;
const IST_OFFSET_MS = 5.5 * 60 * MIN;
/** Waits / service times above this are data errors (day left open, forgotten "Done") and are ignored. */
const MAX_SANE_MS = 6 * 60 * MIN;

const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
const istHour = (ms: number) => new Date(ms + IST_OFFSET_MS).getUTCHours();
const weekday = (businessDate: string) => new Date(`${businessDate}T00:00:00Z`).getUTCDay();

/**
 * Read-only analytics. Owner "Insights" deliberately skips the owner PIN (SAL-04 protects settings and money-like
 * actions; these are aggregate counts with no personal data). Customer stats cover the caller's own entries only.
 */
@Controller()
export class AnalyticsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cfg: AppConfigService,
  ) {}

  @Roles('OWNER')
  @Get('owner/analytics')
  async owner(@CurrentUser() u: Principal, @Query() query: Record<string, string>): Promise<OwnerAnalytics> {
    const { days } = parse(analyticsQuerySchema, query);
    const salonId = ownerSalonId(u);
    const now = Date.now();
    const cfg = await this.cfg.forSalon(salonId);
    const cutover = cfg['queue.day_cutover'];
    const dates = Array.from({ length: days }, (_, i) => businessDateFor(now - (days - 1 - i) * DAY, cutover));
    const from = dates[0];
    const to = dates[dates.length - 1];

    const [entries, salon, services, ratingsInRange] = await Promise.all([
      this.prisma.queueEntry.findMany({
        // createdAt narrows via the (salonId, createdAt) index; the business date decides membership.
        where: { salonId, createdAt: { gte: new Date(now - (days + 1) * DAY) }, queueDay: { businessDate: { gte: from, lte: to } } },
        select: {
          source: true,
          state: true,
          customerUserId: true,
          partySize: true,
          serviceIds: true,
          joinedAt: true,
          servingStartedAt: true,
          completedAt: true,
          autoCompleted: true,
          queueDay: { select: { businessDate: true } },
        },
      }),
      this.prisma.salon.findUniqueOrThrow({ where: { id: salonId }, select: { ratingAvg: true, ratingCount: true } }),
      this.prisma.service.findMany({ where: { salonId }, select: { id: true, name: true } }),
      this.prisma.feedback.count({ where: { salonId, createdAt: { gte: new Date(now - days * DAY) } } }),
    ]);

    const daily = new Map(dates.map((d) => [d, { date: d, served: 0, missed: 0 }]));
    const hours = Array<number>(24).fill(0);
    const weekdays = Array<number>(7).fill(0);
    const waits: number[] = [];
    const serviceTimes: number[] = [];
    const visitsByCustomer = new Map<string, number>();
    const serviceCount = new Map<string, number>();
    const openDays = new Set<string>();
    const t = { joined: entries.length, served: 0, servedApp: 0, servedWalkIn: 0, people: 0, missed: 0, removed: 0, left: 0 };
    let appJoins = 0;

    for (const e of entries) {
      const date = e.queueDay.businessDate;
      openDays.add(date);
      hours[istHour(e.joinedAt.getTime())]++;
      if (e.source === 'APP') appJoins++;
      if (e.state === 'MISSED') {
        t.missed++;
        const d = daily.get(date);
        if (d) d.missed++;
      } else if (e.state === 'REMOVED') t.removed++;
      else if (e.state === 'LEFT') t.left++;
      else if (e.state === 'COMPLETED') {
        t.served++;
        t.people += e.partySize;
        if (e.source === 'APP') t.servedApp++;
        else t.servedWalkIn++;
        const d = daily.get(date);
        if (d) d.served++;
        weekdays[weekday(date)]++;
        if (e.customerUserId) visitsByCustomer.set(e.customerUserId, (visitsByCustomer.get(e.customerUserId) ?? 0) + 1);
        for (const id of e.serviceIds) serviceCount.set(id, (serviceCount.get(id) ?? 0) + 1);
        if (e.servingStartedAt) {
          const w = e.servingStartedAt.getTime() - e.joinedAt.getTime();
          if (w >= 0 && w <= MAX_SANE_MS) waits.push(w / MIN);
          if (e.completedAt && !e.autoCompleted) {
            const s = e.completedAt.getTime() - e.servingStartedAt.getTime();
            if (s > 0 && s <= MAX_SANE_MS) serviceTimes.push(s / MIN);
          }
        }
      }
    }

    const names = new Map(services.map((s) => [s.id, s.name]));
    const topServices = [...serviceCount.entries()]
      .map(([id, count]) => ({ name: names.get(id) ?? '', count }))
      .filter((s) => s.name)
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    return {
      days,
      from,
      to,
      totals: {
        ...t,
        uniqueCustomers: visitsByCustomer.size,
        repeatCustomers: [...visitsByCustomer.values()].filter((n) => n >= 2).length,
        daysOpen: openDays.size,
      },
      missRate: appJoins ? Math.round((t.missed / appJoins) * 1000) / 1000 : null,
      avgWaitMin: avg(waits),
      avgServiceMin: avg(serviceTimes),
      daily: [...daily.values()],
      hours,
      weekdays,
      topServices,
      rating: { avg: salon.ratingAvg, count: salon.ratingCount, inRange: ratingsInRange },
    };
  }

  @Roles('CUSTOMER')
  @Get('me/stats')
  async customer(@CurrentUser() u: Principal): Promise<CustomerStats> {
    const now = Date.now();
    const [user, entries, ratingsGiven] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, select: { createdAt: true } }),
      this.prisma.queueEntry.findMany({
        where: { customerUserId: u.id, createdAt: { gt: new Date(now - 365 * DAY) } },
        select: { salonId: true, state: true, joinedAt: true, servingStartedAt: true, completedAt: true, queueDay: { select: { salon: { select: { name: true } } } } },
      }),
      this.prisma.feedback.count({ where: { userId: u.id } }),
    ]);
    const monthStart = new Date(now + IST_OFFSET_MS);
    const monthKey = `${monthStart.getUTCFullYear()}-${monthStart.getUTCMonth()}`;
    const bySalon = new Map<string, { name: string; visits: number }>();
    const waits: number[] = [];
    let visits = 0;
    let visitsThisMonth = 0;
    let missed = 0;
    let left = 0;
    let lastVisitAt: number | null = null;
    for (const e of entries) {
      if (e.state === 'MISSED') missed++;
      else if (e.state === 'LEFT') left++;
      if (e.state !== 'COMPLETED') continue;
      visits++;
      const at = (e.completedAt ?? e.joinedAt).getTime();
      const d = new Date(at + IST_OFFSET_MS);
      if (`${d.getUTCFullYear()}-${d.getUTCMonth()}` === monthKey) visitsThisMonth++;
      if (lastVisitAt === null || at > lastVisitAt) lastVisitAt = at;
      const s = bySalon.get(e.salonId) ?? { name: e.queueDay.salon.name, visits: 0 };
      s.visits++;
      bySalon.set(e.salonId, s);
      if (e.servingStartedAt) {
        const w = e.servingStartedAt.getTime() - e.joinedAt.getTime();
        if (w >= 0 && w <= MAX_SANE_MS) waits.push(w / MIN);
      }
    }
    const fav = [...bySalon.entries()].sort((a, b) => b[1].visits - a[1].visits)[0];
    return {
      visits,
      visitsThisMonth,
      salonsVisited: bySalon.size,
      avgWaitMin: avg(waits),
      totalWaitMin: Math.round(waits.reduce((a, b) => a + b, 0)),
      missed,
      left,
      ratingsGiven,
      favourite: fav ? { salonId: fav[0], name: fav[1].name, visits: fav[1].visits } : null,
      lastVisitAt,
      memberSince: user.createdAt.getTime(),
    };
  }
}
