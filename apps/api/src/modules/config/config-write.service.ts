import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  CONFIG_CATALOGUE,
  CONFIG_DEFINITIONS,
  ConfigDefinition,
  ConfigEntry,
  ConfigKey,
  ConfigWriteError,
  EXPOSED_CONFIG_KEYS,
  OWNER_EDITABLE_KEYS,
  PRESENCE_STEP_KEYS,
  clientConfig,
  nextBusinessDayStart,
  presenceStepsInOrder,
  resolveConfig,
  validateAdminConfigWrite,
  validateOwnerConfigWrite,
} from '@qcut/shared';
import type { ConfigEffectiveItem, ErrorCode } from '@qcut/shared';
import { AuditService } from '../../common/audit.service';
import { AppConfigService, ConfigMaps } from '../../common/config.service';
import { fail } from '../../common/http';
import { PrismaService } from '../../common/prisma.service';
import { QueueService } from '../queue/queue.service';
import { RealtimeService } from '../realtime/realtime.gateway';

type Scope = 'GLOBAL' | 'SALON';

const WRITE_ERRORS: Record<ConfigWriteError, ErrorCode> = {
  UNKNOWN_KEY: 'UNKNOWN_CONFIG_KEY',
  NOT_OWNER_EDITABLE: 'NOT_OWNER_EDITABLE',
  SCOPE_NOT_ALLOWED: 'SCOPE_NOT_ALLOWED',
  CONFIG_LOCKED: 'CONFIG_LOCKED',
  INVALID_VALUE: 'CONFIG_INVALID',
  OUT_OF_RANGE: 'OUT_OF_RANGE',
  ABOVE_ADMIN_VALUE: 'ABOVE_ADMIN_VALUE',
};

const isEntry = (v: unknown): v is ConfigEntry => typeof v === 'object' && v !== null && !Array.isArray(v) && 'value' in v;

function inForce(e: unknown, now: number): unknown {
  if (!isEntry(e)) return e ?? null;
  if (e.effectiveFrom != null && now < e.effectiveFrom) return e.prevValue ?? null;
  return e.value;
}
function pendingOf(e: unknown, now: number): { value: unknown; effectiveFrom: number } | null {
  return isEntry(e) && e.effectiveFrom != null && now < e.effectiveFrom ? { value: e.value, effectiveFrom: e.effectiveFrom } : null;
}

export function catalogueItem(d: ConfigDefinition) {
  return {
    key: d.key,
    type: d.type,
    default: d.default,
    min: d.min ?? null,
    max: d.max ?? null,
    options: d.options ? [...d.options] : null,
    scopes: [...d.scopes],
    ownerEditable: d.ownerEditable,
    ownerDirection: d.ownerDirection,
    effective: d.effective,
    exposed: d.exposed,
    clientVisible: d.clientVisible,
    flag: d.flag,
    unit: d.unit ?? null,
    description: d.description,
  };
}

/**
 * Config writes (ADM-02, SAL-05, BR-24): validate with the shared rules, upsert the ConfigValue row,
 * record a ConfigChange, then push `config` to affected clients and SYNC the open queue days.
 * Next-day keys get effectiveFrom = the next business-day start and prevValue = the value in force (D-18).
 */
@Injectable()
export class ConfigWriteService {
  private readonly log = new Logger('Config');

  constructor(
    private readonly prisma: PrismaService,
    private readonly cfg: AppConfigService,
    private readonly audit: AuditService,
    private readonly queue: QueueService,
    private readonly realtime: RealtimeService,
  ) {}

  catalogue(all: boolean) {
    return { items: CONFIG_CATALOGUE.filter((d) => all || d.exposed).map((d) => catalogueItem(d as ConfigDefinition)) };
  }

  private item(key: ConfigKey, maps: ConfigMaps, now: number): ConfigEffectiveItem {
    const r = resolveConfig(maps.globalValues, maps.globalLocks, maps.salonAdmin, maps.salonOwner, { now });
    const m = r.meta[key];
    const g = maps.globalValues[key];
    const sa = maps.salonAdmin[key];
    return {
      key,
      value: r.values[key],
      source: m.source,
      locked: m.locked,
      globalValue: inForce(g, now) ?? null,
      globalLocked: !!maps.globalLocks[key],
      salonAdminValue: inForce(sa, now) ?? null,
      salonAdminLocked: isEntry(sa) ? !!sa.locked : false,
      ownerValue: m.ownerValue ?? null,
      ownerMasked: m.ownerMasked,
      ownerClamped: m.ownerClamped,
      pending: pendingOf(sa, now) ?? pendingOf(g, now),
    };
  }

  async effective(scope: Scope, scopeId: string | null, all = false) {
    if (scope === 'SALON') {
      const s = await this.prisma.salon.findUnique({ where: { id: scopeId! }, select: { id: true } });
      if (!s) throw fail('SALON_NOT_FOUND');
    }
    const maps = await this.cfg.maps(scope === 'SALON' ? scopeId : null);
    const now = Date.now();
    const keys = (all ? CONFIG_CATALOGUE.map((d) => d.key) : EXPOSED_CONFIG_KEYS) as ConfigKey[];
    return { scope, scopeId: scope === 'SALON' ? scopeId : null, items: keys.map((k) => this.item(k, maps, now)) };
  }

  async effectiveItem(scope: Scope, scopeId: string | null, key: ConfigKey) {
    return this.item(key, await this.cfg.maps(scope === 'SALON' ? scopeId : null), Date.now());
  }

  /** The 3 owner-editable keys (SAL-05); a lock shows "Set by QCut". */
  async ownerItems(salonId: string) {
    const r = await this.cfg.resolved(salonId);
    return {
      items: OWNER_EDITABLE_KEYS.map((k) => {
        const d = CONFIG_DEFINITIONS[k];
        return { key: k, value: r.values[k], locked: r.meta[k].locked, source: r.meta[k].source, min: d.min ?? null, max: d.max ?? null, ownerDirection: d.ownerDirection, clamped: r.meta[k].ownerClamped, adminValue: r.meta[k].adminValue };
      }),
    };
  }

  async ownerWrite(salonId: string, ownerUserId: string, key: string, raw: unknown) {
    const now = Date.now();
    const maps = await this.cfg.maps(salonId);
    const v = validateOwnerConfigWrite(key, raw, maps.globalValues, maps.globalLocks, maps.salonAdmin, { now });
    if (!v.ok) throw fail(WRITE_ERRORS[v.code], { key });
    const k = key as ConfigKey;
    const old = await this.prisma.configValue.findUnique({ where: { key_scope_scopeId_source: { key: k, scope: 'SALON', scopeId: salonId, source: 'OWNER' } } });
    await this.prisma.$transaction(async (tx) => {
      await tx.configValue.upsert({
        where: { key_scope_scopeId_source: { key: k, scope: 'SALON', scopeId: salonId, source: 'OWNER' } },
        create: { key: k, scope: 'SALON', scopeId: salonId, source: 'OWNER', value: v.value as Prisma.InputJsonValue, byType: 'OWNER', byId: ownerUserId },
        update: { value: v.value as Prisma.InputJsonValue, byType: 'OWNER', byId: ownerUserId },
      });
      await tx.configChange.create({
        data: { key: k, scope: 'SALON', scopeId: salonId, source: 'OWNER', oldValue: (old?.value ?? undefined) as Prisma.InputJsonValue | undefined, newValue: v.value as Prisma.InputJsonValue, byType: 'OWNER', byId: ownerUserId, note: 'Owner setting' },
      });
    });
    await this.afterChange('SALON', salonId);
    return this.ownerItems(salonId);
  }

  /**
   * Salon response buffer: ping ≤ not responding ≤ joins blocked must still hold after a write or reset, for the
   * values in force at that scope (GLOBAL: the global values; SALON: that salon's effective values).
   */
  private async assertPresenceOrder(scope: Scope, sid: string, key: ConfigKey, value: unknown | undefined) {
    if (!(PRESENCE_STEP_KEYS as readonly string[]).includes(key)) return;
    const maps = await this.cfg.maps(scope === 'SALON' ? sid : null);
    const target = scope === 'SALON' ? { ...maps.salonAdmin } : { ...maps.globalValues };
    if (value === undefined) delete target[key];
    else target[key] = value as never;
    const r =
      scope === 'SALON'
        ? resolveConfig(maps.globalValues, maps.globalLocks, target, maps.salonOwner, { now: Date.now() })
        : resolveConfig(target, maps.globalLocks, {}, {}, { now: Date.now() });
    if (!presenceStepsInOrder(r.values)) {
      throw fail('CONFIG_ORDER_INVALID', {
        key,
        ping: r.values['presence.ping_after_min'],
        notResponding: r.values['presence.freeze_after_min'],
        joinsBlocked: r.values['presence.join_block_after_min'],
      });
    }
  }

  async adminWrite(scope: Scope, scopeId: string | null, key: string, raw: unknown, locked: boolean, note: string, adminId: string) {
    const v = validateAdminConfigWrite(key, scope, raw);
    if (!v.ok) throw fail(WRITE_ERRORS[v.code], { key });
    const k = key as ConfigKey;
    const sid = scope === 'SALON' ? scopeId! : '';
    if (scope === 'SALON' && !(await this.prisma.salon.findUnique({ where: { id: sid }, select: { id: true } }))) throw fail('SALON_NOT_FOUND');
    await this.assertPresenceOrder(scope, sid, k, v.value);
    const now = Date.now();
    const def = CONFIG_DEFINITIONS[k];
    const where = { key_scope_scopeId_source: { key: k, scope, scopeId: sid, source: 'ADMIN' as const } };
    const old = await this.prisma.configValue.findUnique({ where });
    let effectiveFrom: Date | null = null;
    let prevValue: Prisma.InputJsonValue | typeof Prisma.DbNull = Prisma.DbNull;
    if (def.effective === 'next_day') {
      const cutover = (await this.cfg.forSalon(scope === 'SALON' ? sid : null, this.prisma, now))['queue.day_cutover'];
      effectiveFrom = new Date(nextBusinessDayStart(now, cutover));
      // The value in force until then: an earlier pending row keeps its own prevValue.
      const current = old ? (old.effectiveFrom && old.effectiveFrom.getTime() > now ? old.prevValue : old.value) : null;
      if (current !== null && current !== undefined) prevValue = current as Prisma.InputJsonValue;
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.configValue.upsert({
        where,
        create: { key: k, scope, scopeId: sid, source: 'ADMIN', value: v.value as Prisma.InputJsonValue, locked, note, byType: 'ADMIN', byId: adminId, effectiveFrom, prevValue },
        update: { value: v.value as Prisma.InputJsonValue, locked, note, byType: 'ADMIN', byId: adminId, effectiveFrom, prevValue },
      });
      await tx.configChange.create({
        data: {
          key: k,
          scope,
          scopeId: sid,
          source: 'ADMIN',
          oldValue: (old?.value ?? undefined) as Prisma.InputJsonValue | undefined,
          newValue: v.value as Prisma.InputJsonValue,
          oldLocked: old?.locked ?? null,
          newLocked: locked,
          note,
          byType: 'ADMIN',
          byId: adminId,
        },
      });
      await this.audit.log(tx, { actorType: 'ADMIN', actorId: adminId, action: 'CONFIG_WRITE', targetType: scope === 'SALON' ? 'Salon' : 'Global', targetId: scope === 'SALON' ? sid : null, meta: { key: k, value: v.value, locked } });
    });
    await this.afterChange(scope, scope === 'SALON' ? sid : null);
    return this.effectiveItem(scope, scope === 'SALON' ? sid : null, k);
  }

  async adminDelete(scope: Scope, scopeId: string | null, key: string, note: string, adminId: string) {
    if (!(key in CONFIG_DEFINITIONS)) throw fail('UNKNOWN_CONFIG_KEY', { key });
    const k = key as ConfigKey;
    const sid = scope === 'SALON' ? scopeId! : '';
    const where = { key_scope_scopeId_source: { key: k, scope, scopeId: sid, source: 'ADMIN' as const } };
    const old = await this.prisma.configValue.findUnique({ where });
    if (old) await this.assertPresenceOrder(scope, sid, k, undefined);
    if (old) {
      await this.prisma.$transaction(async (tx) => {
        await tx.configValue.delete({ where });
        await tx.configChange.create({
          data: { key: k, scope, scopeId: sid, source: 'ADMIN', oldValue: old.value as Prisma.InputJsonValue, oldLocked: old.locked, newLocked: false, note, byType: 'ADMIN', byId: adminId },
        });
        await this.audit.log(tx, { actorType: 'ADMIN', actorId: adminId, action: 'CONFIG_DELETE', targetType: scope === 'SALON' ? 'Salon' : 'Global', targetId: scope === 'SALON' ? sid : null, meta: { key: k } });
      });
      await this.afterChange(scope, scope === 'SALON' ? sid : null);
    }
    return this.effectiveItem(scope, scope === 'SALON' ? sid : null, k);
  }

  /** Revert one change (ADM-02): restore its old value and lock (or delete the row when there was none). */
  async revert(changeId: string, note: string, adminId: string) {
    const c = await this.prisma.configChange.findUnique({ where: { id: changeId } });
    if (!c) throw fail('NOT_FOUND');
    const scopeId = c.scope === 'SALON' ? c.scopeId : null;
    if (c.source === 'OWNER') {
      const where = { key_scope_scopeId_source: { key: c.key, scope: c.scope, scopeId: c.scopeId, source: 'OWNER' as const } };
      const cur = await this.prisma.configValue.findUnique({ where });
      await this.prisma.$transaction(async (tx) => {
        if (c.oldValue === null) await tx.configValue.deleteMany({ where: { key: c.key, scope: c.scope, scopeId: c.scopeId, source: 'OWNER' } });
        else
          await tx.configValue.upsert({
            where,
            create: { key: c.key, scope: c.scope, scopeId: c.scopeId, source: 'OWNER', value: c.oldValue as Prisma.InputJsonValue, byType: 'ADMIN', byId: adminId, note },
            update: { value: c.oldValue as Prisma.InputJsonValue, byType: 'ADMIN', byId: adminId, note },
          });
        await tx.configChange.create({
          data: { key: c.key, scope: c.scope, scopeId: c.scopeId, source: 'OWNER', oldValue: (cur?.value ?? undefined) as Prisma.InputJsonValue | undefined, newValue: (c.oldValue ?? undefined) as Prisma.InputJsonValue | undefined, note: `Revert ${c.id}: ${note}`, byType: 'ADMIN', byId: adminId },
        });
        await this.audit.log(tx, { actorType: 'ADMIN', actorId: adminId, action: 'CONFIG_REVERT', targetType: 'ConfigChange', targetId: c.id, meta: { key: c.key } });
      });
      await this.afterChange(c.scope, scopeId);
      return this.effectiveItem(c.scope, scopeId, c.key as ConfigKey);
    }
    if (c.oldValue === null) return this.adminDelete(c.scope, scopeId, c.key, `Revert ${c.id}: ${note}`, adminId);
    return this.adminWrite(c.scope, scopeId, c.key, c.oldValue, !!c.oldLocked, `Revert ${c.id}: ${note}`, adminId);
  }

  async history(q: { page: number; pageSize: number; key?: string; scope?: Scope; scopeId?: string }) {
    const where: Prisma.ConfigChangeWhereInput = { ...(q.key ? { key: q.key } : {}), ...(q.scope ? { scope: q.scope } : {}), ...(q.scopeId ? { scopeId: q.scopeId } : {}) };
    const [total, rows] = await Promise.all([
      this.prisma.configChange.count({ where }),
      this.prisma.configChange.findMany({ where, orderBy: { at: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    return {
      items: rows.map((r) => ({
        id: r.id,
        key: r.key,
        scope: r.scope,
        scopeId: r.scope === 'SALON' ? r.scopeId : null,
        source: r.source,
        oldValue: r.oldValue ?? null,
        newValue: r.newValue ?? null,
        oldLocked: r.oldLocked,
        newLocked: r.newLocked,
        note: r.note,
        byId: r.byId,
        at: r.at.getTime(),
      })),
      total,
      page: q.page,
      pageSize: q.pageSize,
    };
  }

  /** Live push (ADM-02): `config` to clients, SYNC every affected open day. */
  private async afterChange(scope: Scope, salonId: string | null) {
    const version = await this.cfg.version();
    if (scope === 'GLOBAL') {
      this.realtime.emitAll('config', { version, values: clientConfig(await this.cfg.forSalon(null)) });
    } else if (salonId) {
      const s = await this.prisma.salon.findUnique({ where: { id: salonId }, select: { ownerUserId: true } });
      const payload = { version, values: clientConfig(await this.cfg.forSalon(salonId)) };
      if (s?.ownerUserId) this.realtime.emit(`user:${s.ownerUserId}`, 'config', payload);
      this.realtime.emit(`salon:${salonId}:owner`, 'config', payload);
    }
    const days = await this.prisma.queueDay.findMany({
      where: { status: { in: ['OPEN', 'CLOSING'] }, cutoverAt: { gt: new Date() }, ...(scope === 'SALON' && salonId ? { salonId } : {}) },
      select: { id: true },
    });
    for (const d of days) await this.queue.sync(d.id);
    if (days.length) this.log.log(`SYNC ${days.length} open day(s) after a ${scope} config change`);
  }
}
