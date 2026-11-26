import { Injectable } from '@nestjs/common';
import type { ConfigValue } from '@prisma/client';
import {
  CONFIG_DEFINITIONS,
  CONFIG_KEYS,
  ConfigEntry,
  ConfigKey,
  ConfigValueMap,
  ConfigValues,
  ResolvedConfig,
  resolveConfig,
} from '@qcut/shared';
import { Db, PrismaService } from './prisma.service';

export interface ConfigMaps {
  globalValues: ConfigValueMap;
  globalLocks: Partial<Record<ConfigKey, boolean>>;
  salonAdmin: ConfigValueMap;
  salonOwner: ConfigValueMap;
}

/** ConfigValue row → the resolver's ConfigEntry (DB NULL prevValue = "no row before effectiveFrom"). */
export function rowToEntry(r: Pick<ConfigValue, 'value' | 'locked' | 'prevValue' | 'effectiveFrom'>): ConfigEntry {
  const e: ConfigEntry = { value: r.value, locked: r.locked };
  if (r.effectiveFrom) e.effectiveFrom = r.effectiveFrom.getTime();
  if (r.prevValue !== null && r.prevValue !== undefined) e.prevValue = r.prevValue;
  return e;
}

export function mapsFromRows(rows: ConfigValue[], salonId: string | null): ConfigMaps {
  const m: ConfigMaps = { globalValues: {}, globalLocks: {}, salonAdmin: {}, salonOwner: {} };
  for (const r of rows) {
    if (!(r.key in CONFIG_DEFINITIONS)) continue;
    const k = r.key as ConfigKey;
    if (r.scope === 'GLOBAL' && r.source === 'ADMIN') {
      m.globalValues[k] = rowToEntry(r);
      if (r.locked) m.globalLocks[k] = true;
    } else if (r.scope === 'SALON' && salonId && r.scopeId === salonId) {
      if (r.source === 'ADMIN') m.salonAdmin[k] = rowToEntry(r);
      else m.salonOwner[k] = rowToEntry(r);
    }
  }
  return m;
}

/**
 * Config resolution per salon on every call (NFR-09, BR-24). Rows are few (21 exposed keys × scopes),
 * so each call reads them fresh; there is no cache to invalidate across instances.
 */
@Injectable()
export class AppConfigService {
  constructor(private readonly prisma: PrismaService) {}

  async rows(db: Db = this.prisma, salonIds: string[] = []): Promise<ConfigValue[]> {
    return db.configValue.findMany({
      where: { OR: [{ scope: 'GLOBAL' }, ...(salonIds.length ? [{ scope: 'SALON' as const, scopeId: { in: salonIds } }] : [])] },
    });
  }

  resolveFrom(rows: ConfigValue[], salonId: string | null, now = Date.now()): ResolvedConfig {
    const m = mapsFromRows(rows, salonId);
    return resolveConfig(m.globalValues, m.globalLocks, m.salonAdmin, m.salonOwner, { now });
  }

  async resolved(salonId: string | null, db: Db = this.prisma, now = Date.now()): Promise<ResolvedConfig> {
    return this.resolveFrom(await this.rows(db, salonId ? [salonId] : []), salonId, now);
  }

  async forSalon(salonId: string | null, db: Db = this.prisma, now = Date.now()): Promise<ConfigValues> {
    return (await this.resolved(salonId, db, now)).values;
  }

  async maps(salonId: string | null, db: Db = this.prisma): Promise<ConfigMaps> {
    return mapsFromRows(await this.rows(db, salonId ? [salonId] : []), salonId);
  }

  /** Monotonic config version for clients (ConfigChange rows are never deleted). */
  async version(db: Db = this.prisma): Promise<number> {
    return db.configChange.count();
  }
}

export const ALL_CONFIG_KEYS = CONFIG_KEYS;
