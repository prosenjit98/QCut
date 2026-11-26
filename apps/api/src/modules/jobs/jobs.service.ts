import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { RETENTION_DAYS } from '@qcut/shared';
import { SealedService } from '../../common/audit.service';
import { PrismaService } from '../../common/prisma.service';
import { config } from '../../config';
import { AdminStatsService } from '../admin/admin-stats.service';
import { NotificationsService } from '../notifications/notifications.service';
import { QueueService } from '../queue/queue.service';
import { RealtimeService } from '../realtime/realtime.gateway';
import { StorageService } from '../storage/storage.service';

const DAY = 86_400_000;
/** pg advisory-lock key for the sweeper leader ("QCUT" as int32). */
export const SWEEPER_LOCK_KEY = 0x51435554;

/**
 * In-process jobs (BR-03, §10.2, ADM-09), like Okidoc. JOBS_ENABLED=false disables them on a node.
 *
 * Sweeper: every SWEEPER_INTERVAL_MS the node that wins `pg_try_advisory_xact_lock` is the leader for
 * that tick; it applies due TIMER commands to every QueueDay with nextTimerAt <= now. The lock lives
 * in a transaction, so it is released if the node dies; the timer commands are idempotent under the
 * QueueDay row lock, so restarts and a second instance never double-fire.
 */
@Injectable()
export class JobsService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger('Jobs');
  private timer: NodeJS.Timeout | null = null;
  private running = new Set<string>();
  private lastTiles = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: QueueService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeService,
    private readonly stats: AdminStatsService,
    private readonly sealed: SealedService,
    private readonly storage: StorageService,
  ) {}

  onApplicationBootstrap() {
    if (!config.jobsEnabled) {
      this.log.log('Jobs disabled (JOBS_ENABLED=false)');
      return;
    }
    if (config.sweeperEnabled) {
      this.timer = setInterval(() => void this.once('sweep', () => this.sweepTick().then(() => undefined)), Math.max(500, config.sweeperIntervalMs));
      this.timer.unref();
    }
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  private async once(name: string, fn: () => Promise<void>) {
    if (!config.jobsEnabled || this.running.has(name)) return;
    this.running.add(name);
    try {
      await fn();
    } catch (e) {
      this.log.error(`${name} failed: ${e instanceof Error ? e.stack : String(e)}`);
    } finally {
      this.running.delete(name);
    }
  }

  /**
   * One sweeper tick. Returns the number of timers applied, or null when another node is leader.
   * Public for tests.
   */
  async sweepTick(now = Date.now()): Promise<number | null> {
    return this.prisma.$transaction(
      async (tx) => {
        const [{ locked }] = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(${SWEEPER_LOCK_KEY}::bigint) AS locked`;
        if (!locked) return null;
        const due = await this.prisma.queueDay.findMany({
          where: { status: { not: 'CLOSED' }, nextTimerAt: { lte: new Date(now) } },
          select: { id: true },
          orderBy: { nextTimerAt: 'asc' },
          take: 200,
        });
        let applied = 0;
        for (const d of due) {
          try {
            applied += await this.queue.sweepDay(d.id, now);
          } catch (e) {
            this.log.error(`sweep ${d.id}: ${String(e)}`);
          }
        }
        return applied;
      },
      { timeout: 120_000, maxWait: 10_000 },
    );
  }

  /** Outbox dispatcher (after-commit kicks cover the fast path; this catches delayed rows like RATE_VISIT). */
  @Cron(CronExpression.EVERY_5_SECONDS)
  dispatch() {
    return this.once('dispatch', async () => {
      await this.notifications.dispatchDue();
      await this.notifications.runFallbacks();
    });
  }

  /** Business-day cutover safety net: any day past its cutoverAt gets a timer pass now. */
  @Cron(CronExpression.EVERY_MINUTE)
  cutover() {
    return this.once('cutover', async () => {
      const stale = await this.prisma.queueDay.findMany({ where: { status: { not: 'CLOSED' }, cutoverAt: { lte: new Date() } }, select: { id: true } });
      for (const d of stale) await this.queue.sweepDay(d.id);
      if (stale.length) this.log.log(`Cutover closed ${stale.length} day(s)`);
    });
  }

  /** ADM-01 tiles to the `admin` room, at most every 10 s, only while someone watches. */
  @Cron(CronExpression.EVERY_10_SECONDS)
  tiles() {
    return this.once('tiles', async () => {
      if (Date.now() - this.lastTiles < 9_500) return;
      if (!(await this.realtime.roomSize('admin'))) return;
      this.lastTiles = Date.now();
      this.realtime.emit('admin', 'admin.tiles', { ...(await this.stats.dashboard(null)), zoneId: null });
    });
  }

  /** §10.2 retention schedule (ADM-09). Personal data goes to the sealed log before it is purged. */
  @Cron(CronExpression.EVERY_HOUR)
  purge() {
    return this.once('purge', () => this.runPurge().then(() => undefined));
  }

  async runPurge(now = Date.now()) {
    const ago = (days: number) => new Date(now - days * DAY);
    const p = this.prisma;
    const counts: Record<string, number> = {};
    counts.otpChallenges = (await p.otpChallenge.deleteMany({ where: { createdAt: { lt: ago(RETENTION_DAYS.otpChallenge) } } })).count;
    // OTP send log: live caps need 24 h; the 1-year copy lives in the sealed log.
    const sends = await p.otpSend.findMany({ where: { at: { lt: ago(1) } }, take: 5000 });
    if (sends.length) {
      await this.sealed.write(null, 'OTP_SEND_LOG', null, sends.map((s) => ({ phoneHash: s.phoneHash, ipHash: s.ipHash, channel: s.channel, delivered: s.delivered, at: s.at })), new Date(now));
      counts.otpSends = (await p.otpSend.deleteMany({ where: { id: { in: sends.map((s) => s.id) } } })).count;
    }
    counts.heartbeats = (await p.device.updateMany({ where: { OR: [{ lastHeartbeatAt: { lt: ago(RETENTION_DAYS.heartbeat) } }, { lastPingAckAt: { lt: ago(RETENTION_DAYS.heartbeat) } }] }, data: { lastHeartbeatAt: null, lastPingAckAt: null } })).count;
    counts.devices = (await p.device.deleteMany({ where: { OR: [{ revokedAt: { lt: ago(RETENTION_DAYS.sessionIdle) } }, { lastSeenAt: { lt: ago(RETENTION_DAYS.sessionIdle) }, refreshExpiresAt: { lt: new Date(now) } }] } })).count;
    counts.adminSessions = (await p.adminSession.deleteMany({ where: { OR: [{ revokedAt: { not: null } }, { expiresAt: { lt: new Date(now) } }], lastSeenAt: { lt: ago(1) } } })).count;
    // Join location: rounded, 7 days, then only the distance stays.
    const located = await p.queueEntry.findMany({ where: { joinLat: { not: null }, joinedAt: { lt: ago(RETENTION_DAYS.joinLocation) } }, select: { id: true, customerUserId: true, joinLat: true, joinLng: true, joinAccuracyM: true, joinedAt: true }, take: 5000 });
    if (located.length) {
      await this.sealed.write(null, 'JOIN_LOCATION', null, located, new Date(now));
      counts.joinLocations = (await p.queueEntry.updateMany({ where: { id: { in: located.map((e) => e.id) } }, data: { joinLat: null, joinLng: null, joinAccuracyM: null } })).count;
    }
    // Queue entries and events: 12 months, then anonymised (IDs only remain).
    const old = ago(RETENTION_DAYS.queueEntriesBeforeAnonymise);
    counts.entriesAnonymised = (await p.queueEntry.updateMany({ where: { createdAt: { lt: old }, anonymisedAt: null }, data: { customerUserId: null, walkInName: null, note: null, anonymisedAt: new Date(now) } })).count;
    counts.eventsAnonymised = (await p.queueEvent.updateMany({ where: { at: { lt: old }, actorId: { not: null } }, data: { actorId: null, deviceId: null, payload: Prisma.DbNull } })).count;
    counts.misses = (await p.miss.deleteMany({ where: { at: { lt: ago(RETENTION_DAYS.missesAndRestrictions) } } })).count;
    counts.restrictions = (await p.joinRestriction.deleteMany({ where: { until: { lt: ago(RETENTION_DAYS.missesAndRestrictions) } } })).count;
    counts.notifications = (await p.notification.deleteMany({ where: { createdAt: { lt: ago(RETENTION_DAYS.notifications) } } })).count;
    counts.roleBindings = (await p.roleBinding.deleteMany({ where: { until: { lt: new Date(now) } } })).count;
    counts.audit = (await p.auditLog.deleteMany({ where: { at: { lt: ago(RETENTION_DAYS.adminAudit) } } })).count;
    counts.sealedErased = (await p.sealedRecord.deleteMany({ where: { eraseAt: { lt: new Date(now) } } })).count;
    // Archived salons: profile and photos purged 30 days after archive.
    const archived = await p.salon.findMany({ where: { status: 'ARCHIVED', purgeAfter: { lt: new Date(now) } }, include: { photos: true } });
    for (const s of archived) {
      await this.sealed.write(null, 'SALON_PROFILE', s.phone, { salonId: s.id, code: s.code, name: s.name, address: s.address, phone: s.phone, lat: s.lat, lng: s.lng }, new Date(now));
      for (const ph of s.photos) await this.storage.remove(ph.storageKey);
      await p.salonPhoto.deleteMany({ where: { salonId: s.id } });
      await p.salon.update({ where: { id: s.id }, data: { address: 'Purged', phone: null, showPhone: false, lat: null, lng: null, hours: [], purgeAfter: null, ownerPinHash: null } });
    }
    counts.salonsPurged = archived.length;
    const touched = Object.entries(counts).filter(([, v]) => v);
    if (touched.length) this.log.log(`purge: ${touched.map(([k, v]) => `${k}=${v}`).join(' ')}`);
    return counts;
  }
}
