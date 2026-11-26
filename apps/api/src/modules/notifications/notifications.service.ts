import { Injectable, Logger } from '@nestjs/common';
import type { Notification, NotificationChannel, NotificationPriority, Prisma } from '@prisma/client';
import { I18nKey, NotificationIntent, SMS_TEMPLATES, formatTimeLocal, notificationText, resolveTurnFallback, translate } from '@qcut/shared';
import { AppConfigService } from '../../common/config.service';
import { fail } from '../../common/http';
import { Db, PrismaService } from '../../common/prisma.service';
import { PushService, SmsService, WhatsAppService } from './adapters';

type Vars = Record<string, string | number>;

export interface DirectNotification {
  userId: string;
  type: string;
  vars?: Vars;
  priority?: NotificationPriority;
  channel?: NotificationChannel;
  salonId?: string | null;
  entryId?: string | null;
  collapseKey?: string | null;
  sendAfter?: Date;
}

/** Android channels (§8): turn, near and corrections use the high-importance `qcut_turn`; the rest `qcut_default`. */
export const TURN_CHANNEL_TYPES = new Set(['YOUR_TURN', 'NEAR', 'CALL_WITHDRAWN', 'UNDO_CORRECTION', 'BACK_IN_LINE_RESTORED', 'BREAK_ENDED', 'NUDGE']);
export const channelIdFor = (type: string) => (TURN_CHANNEL_TYPES.has(type) ? 'qcut_turn' : 'qcut_default');

const fill = (tpl: string, vars: Vars) => tpl.replace(/\{(\w+)\}/g, (_, k: string) => (vars[k] === undefined ? '' : String(vars[k])));

/**
 * Notification outbox (§8, A8). Rows are written in the same transaction as the command; the
 * dispatcher sends them after commit. YOUR_TURN needs an ack within notify.turn_ack_timeout_sec,
 * otherwise the customer's fallback channel is used (BR-16).
 */
@Injectable()
export class NotificationsService {
  private readonly log = new Logger('Notify');
  private dispatching = false;
  private again = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly cfg: AppConfigService,
    private readonly push: PushService,
    private readonly sms: SmsService,
    private readonly wa: WhatsAppService,
  ) {}

  /** Insert outbox rows for engine intents (inside the command transaction). Returns the rows. */
  async enqueueIntents(db: Db, intents: NotificationIntent[], salon: { id: string; ownerUserId: string | null }, now: number, ackTimeoutSec: number): Promise<Notification[]> {
    const out: Notification[] = [];
    if (!intents.length) return out;
    const userIds = [...new Set(intents.map((i) => (i.to.kind === 'CUSTOMER' ? i.to.userId : salon.ownerUserId)).filter((x): x is string => !!x))];
    const users = new Map((await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, language: true, status: true } })).map((u) => [u.id, u]));
    for (const n of intents) {
      const userId = n.to.kind === 'CUSTOMER' ? n.to.userId : salon.ownerUserId;
      if (!userId) continue;
      const u = users.get(userId);
      if (!u || u.status === 'DELETED') continue;
      const entryId = n.to.kind === 'CUSTOMER' ? n.to.entryId : null;
      // Collapse/replace: a newer intent with the same key cancels older unsent ones (turn → withdrawn, rate → cancel).
      if (n.collapseKey) {
        await db.notification.updateMany({ where: { collapseKey: n.collapseKey, status: 'PENDING' }, data: { status: 'CANCELLED' } });
        if (n.type === 'YOUR_TURN' || n.type === 'CALL_WITHDRAWN' || n.type === 'UNDO_CORRECTION') {
          // A superseded turn alert no longer needs its paid fallback.
          await db.notification.updateMany({ where: { collapseKey: n.collapseKey, fallbackDueAt: { not: null } }, data: { fallbackDueAt: null } });
        }
      }
      if (n.type === 'RATE_VISIT_CANCEL') continue; // only cancels the pending prompt
      const base = {
        userId,
        salonId: salon.id,
        entryId,
        type: n.type,
        language: u.language,
        vars: n.vars as Prisma.InputJsonValue,
        collapseKey: n.collapseKey ?? null,
        sendAfter: new Date(n.notBefore ?? now),
      };
      if (n.priority === 'SILENT') {
        // Presence ping (BR-16): one data message per owner device; pingId = Notification.id.
        const devices = await db.device.findMany({ where: { userId, revokedAt: null }, select: { id: true } });
        for (const d of devices) {
          out.push(await db.notification.create({ data: { ...base, deviceId: d.id, channel: 'SILENT_PUSH', priority: 'SILENT' } }));
        }
        continue;
      }
      out.push(
        await db.notification.create({
          data: { ...base, channel: 'PUSH', priority: n.priority, fallbackDueAt: n.ackRequired ? new Date(now + ackTimeoutSec * 1000) : null },
        }),
      );
    }
    return out;
  }

  /** Direct (non-engine) notifications: salon verified/suspended, miss warning, cool-off. */
  async enqueue(db: Db, n: DirectNotification): Promise<Notification | null> {
    const u = await db.user.findUnique({ where: { id: n.userId }, select: { language: true, status: true } });
    if (!u || u.status === 'DELETED') return null;
    return db.notification.create({
      data: {
        userId: n.userId,
        salonId: n.salonId ?? null,
        entryId: n.entryId ?? null,
        type: n.type,
        channel: n.channel ?? 'PUSH',
        priority: n.priority ?? 'NORMAL',
        language: u.language,
        vars: (n.vars ?? {}) as Prisma.InputJsonValue,
        collapseKey: n.collapseKey ?? null,
        sendAfter: n.sendAfter ?? new Date(),
      },
    });
  }

  /** Ack a push (opened, or app foregrounded on My queue). */
  async ack(userId: string, notificationId: string) {
    const n = await this.prisma.notification.findFirst({ where: { id: notificationId, userId } });
    if (!n) throw fail('NOT_FOUND');
    await this.prisma.notification.update({ where: { id: n.id }, data: { ackedAt: n.ackedAt ?? new Date(), status: 'ACKED', fallbackDueAt: null } });
    return n;
  }

  /** Run the dispatcher soon (after a commit). Never throws. */
  kick() {
    setImmediate(() => void this.dispatchDue().catch((e) => this.log.error(String(e))));
  }

  render(n: Pick<Notification, 'type' | 'language' | 'vars'>): { title: string; body: string } | null {
    const vars = { ...((n.vars as Vars | null) ?? {}) };
    if (typeof vars.reason === 'string') vars.reasonText = translate(n.language, `removal.${vars.reason}` as I18nKey);
    // IST wall times ("HH:mm") are shown in the reader's language: "1:30 PM", "দুপুর ১:৩০", "दोपहर 1:30 बजे".
    for (const [k, v] of Object.entries(vars)) if (typeof v === 'string' && /^\d{2}:\d{2}$/.test(v)) vars[k] = formatTimeLocal(n.language, v);
    return notificationText(n.language, n.type, vars);
  }

  /** Send every due PENDING row. Rows are claimed with a conditional update, so instances never double-send. */
  async dispatchDue(limit = 100): Promise<number> {
    if (this.dispatching) {
      this.again = true;
      return 0;
    }
    this.dispatching = true;
    let sent = 0;
    try {
      do {
        this.again = false;
        const due = await this.prisma.notification.findMany({ where: { status: 'PENDING', sendAfter: { lte: new Date() } }, orderBy: { sendAfter: 'asc' }, take: limit });
        for (const n of due) {
          const claimed = await this.prisma.notification.updateMany({ where: { id: n.id, status: 'PENDING' }, data: { status: 'SENT', sentAt: new Date(), attempts: { increment: 1 } } });
          if (!claimed.count) continue;
          const r = await this.deliver(n).catch((e) => ({ delivered: false, error: String(e) }) as { delivered: boolean; error?: string; providerRef?: string; costPaise?: number });
          await this.prisma.notification.update({
            where: { id: n.id },
            data: r.delivered
              ? { deliveredAt: n.channel === 'PUSH' || n.channel === 'SILENT_PUSH' ? null : new Date(), providerRef: r.providerRef ?? null, costPaise: r.costPaise ?? null }
              : { status: 'FAILED', failedAt: new Date(), error: r.error?.slice(0, 300) ?? 'FAILED' },
          });
          sent++;
        }
      } while (this.again);
    } finally {
      this.dispatching = false;
    }
    return sent;
  }

  private async deliver(n: Notification) {
    const vars = (n.vars as Vars | null) ?? {};
    if (n.channel === 'SILENT_PUSH') {
      const d = n.deviceId ? await this.prisma.device.findUnique({ where: { id: n.deviceId } }) : null;
      const tokens = d && !d.revokedAt && d.pushToken ? [d.pushToken] : [];
      return this.push.send(tokens, { data: { type: 'PRESENCE_PING', pingId: n.id }, priority: 'SILENT' });
    }
    if (n.channel === 'PUSH') {
      const text = this.render(n);
      const devices = n.userId ? await this.prisma.device.findMany({ where: { userId: n.userId, revokedAt: null, pushToken: { not: null } }, select: { pushToken: true } }) : [];
      return this.push.send(
        devices.map((d) => d.pushToken!),
        { title: text?.title ?? n.type, body: text?.body ?? '', priority: n.priority, collapseKey: n.collapseKey, channelId: channelIdFor(n.type), data: { type: n.type, notificationId: n.id, entryId: n.entryId, salonId: n.salonId, channelId: channelIdFor(n.type), ...vars } },
      );
    }
    const user = n.userId ? await this.prisma.user.findUnique({ where: { id: n.userId }, select: { phone: true, status: true } }) : null;
    if (!user || user.status === 'DELETED') return { delivered: false, error: 'NO_RECIPIENT' };
    if (n.channel === 'WHATSAPP') {
      const key = n.type === 'TURN_FALLBACK' ? 'wa.turnFallback' : null;
      const preview = key ? translate(n.language, key, vars) : JSON.stringify(vars);
      return this.wa.send(user.phone, n.type.toLowerCase(), n.language, Object.values(vars).map(String), preview);
    }
    const tpl = (SMS_TEMPLATES as Record<string, string>)[n.type];
    return this.sms.send(user.phone, tpl ? fill(tpl, vars) : n.type);
  }

  /**
   * BR-16 turn fallback: a YOUR_TURN push not acked within the timeout goes out on the customer's
   * chosen paid channel, if the admin allows it and the entry is still called.
   */
  async runFallbacks(): Promise<number> {
    const due = await this.prisma.notification.findMany({ where: { fallbackDueAt: { lte: new Date() }, ackedAt: null, type: 'YOUR_TURN' }, take: 100 });
    let created = 0;
    for (const n of due) {
      const claimed = await this.prisma.notification.updateMany({ where: { id: n.id, fallbackDueAt: { not: null }, ackedAt: null }, data: { fallbackDueAt: null } });
      if (!claimed.count || !n.userId || !n.entryId) continue;
      const entry = await this.prisma.queueEntry.findUnique({ where: { id: n.entryId }, include: { queueDay: { select: { salonId: true } } } });
      // Still called? (A call never binds a chair, so there is no chair number to send.)
      if (!entry || entry.state !== 'NEAR' || !entry.calledAt) continue;
      const user = await this.prisma.user.findUnique({ where: { id: n.userId } });
      if (!user || user.status !== 'ACTIVE') continue;
      const cfg = await this.cfg.forSalon(entry.queueDay.salonId);
      const ch = resolveTurnFallback(cfg['notify.turn_fallback'], user.fallbackChannel);
      if (!ch) continue;
      const salon = await this.prisma.salon.findUnique({ where: { id: entry.queueDay.salonId }, select: { name: true } });
      await this.prisma.notification.create({
        data: {
          userId: user.id,
          salonId: entry.queueDay.salonId,
          entryId: entry.id,
          type: 'TURN_FALLBACK',
          channel: ch,
          priority: 'HIGH',
          language: ch === 'SMS' ? 'en' : user.language,
          vars: { token: entry.tokenNo, salon: salon?.name ?? 'QCut' },
          fallbackOfId: n.id,
        },
      });
      created++;
    }
    if (created) this.kick();
    return created;
  }
}
