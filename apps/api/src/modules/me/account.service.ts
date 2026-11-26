import { Injectable } from '@nestjs/common';
import { missCount, missWarning, roleBindingUntil, RETENTION_DAYS } from '@qcut/shared';
import { SealedService } from '../../common/audit.service';
import { AppConfigService } from '../../common/config.service';
import { piiHash } from '../../common/crypto';
import { fail } from '../../common/http';
import { PrismaService } from '../../common/prisma.service';
import { QueueService } from '../queue/queue.service';
import { RealtimeService } from '../realtime/realtime.gateway';

const DAY = 86_400_000;

/** Account deletion (AUTH-04, D-07, L2) and the customer's miss summary (CUS-06). */
@Injectable()
export class AccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cfg: AppConfigService,
    private readonly queue: QueueService,
    private readonly sealed: SealedService,
    private readonly realtime: RealtimeService,
  ) {}

  async missSummary(userId: string) {
    const now = Date.now();
    const cfg = await this.cfg.forSalon(null);
    const rows = await this.prisma.miss.findMany({ where: { userId, at: { gt: new Date(now - cfg['abuse.window_days'] * DAY) } }, select: { at: true, voided: true } });
    const count30d = missCount(rows.map((m) => ({ at: m.at.getTime(), voided: m.voided })), now, cfg);
    const r = await this.prisma.joinRestriction.findFirst({ where: { userId, liftedAt: null, until: { gt: new Date(now) } }, orderBy: { until: 'desc' } });
    return { count30d, warning: missWarning(count30d, cfg), restrictedUntil: r ? r.until.getTime() : null, restrictionReason: r?.reason ?? null };
  }

  /**
   * Delete an app account. Customer: an active WAITING/NEAR entry becomes LEFT (LEAVE as SYSTEM,
   * reason ACCOUNT_DELETED); a MISSED one is given up; SERVING refuses (DELETE_BLOCKED_SERVING).
   * Owner: refused while a queue is OPEN/CLOSING; otherwise the salon is ARCHIVED and purged after 30 days.
   * Then: phone tombstoned, 30-day RoleBinding, feedback anonymised and comments deleted, devices revoked.
   */
  async deleteAccount(userId: string, source: 'APP' | 'WEB', reason?: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { salon: true } });
    if (user.status === 'DELETED') return;
    const now = Date.now();
    if (user.role === 'CUSTOMER') {
      const active = await this.prisma.queueEntry.findFirst({ where: { customerUserId: userId, activeLock: true } });
      if (active?.state === 'SERVING') throw fail('DELETE_BLOCKED_SERVING');
      if (active) {
        await this.queue.run({
          dayId: active.queueDayId,
          actor: active.state === 'MISSED' ? { kind: 'CUSTOMER', userId } : { kind: 'SYSTEM' },
          lockUserId: userId,
          build: () => (active.state === 'MISSED' ? { type: 'GIVE_UP', entryId: active.id } : { type: 'LEAVE', entryId: active.id, reason: 'ACCOUNT_DELETED' }),
          respond: () => null,
        });
      }
    } else if (user.salon) {
      const open = await this.prisma.queueDay.count({ where: { salonId: user.salon.id, status: { in: ['OPEN', 'CLOSING'] }, cutoverAt: { gt: new Date(now) } } });
      if (open) throw fail('DELETE_BLOCKED_QUEUE_OPEN');
    }
    const phoneHash = piiHash(user.phone);
    await this.prisma.$transaction(async (tx) => {
      // ADM-09: account data goes to the sealed log before it leaves the live store.
      await this.sealed.write(tx, 'ACCOUNT_DELETED', user.phone, { userId, role: user.role, displayName: user.displayName, consentVersion: user.consentVersion, createdAt: user.createdAt, source, reason: reason ?? null }, new Date(now));
      if (user.salon) {
        await tx.salon.update({
          where: { id: user.salon.id },
          data: { status: 'ARCHIVED', archivedAt: new Date(now), purgeAfter: new Date(now + RETENTION_DAYS.salonAfterArchive * DAY), statusNote: 'Owner deleted the account' },
        });
      }
      await tx.feedback.updateMany({ where: { userId }, data: { userId: null, comment: null } });
      await tx.device.updateMany({ where: { userId }, data: { revokedAt: new Date(now), refreshTokenHash: null, pushToken: null } });
      await tx.roleBinding.upsert({
        where: { phoneHash },
        create: { phoneHash, role: user.role, until: new Date(roleBindingUntil(now)) },
        update: { role: user.role, until: new Date(roleBindingUntil(now)) },
      });
      await tx.user.update({
        where: { id: userId },
        data: { status: 'DELETED', deletedAt: new Date(now), phone: `deleted:${userId}`, displayName: null, lastOtpChannel: null },
      });
      await tx.deletionRequest.create({ data: { phoneHash, userId, source, reason: reason ?? null, status: 'DONE', processedAt: new Date(now) } });
    });
    const devices = await this.prisma.device.findMany({ where: { userId }, select: { id: true } });
    for (const d of devices) this.realtime.revokeSession(userId, d.id);
  }
}
