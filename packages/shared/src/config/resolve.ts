/**
 * Config resolution (BR-24). Per key, first match wins:
 *   1. Global admin LOCKED       (masks every salon value at read time; salon rows are kept)
 *   2. Salon admin LOCKED
 *   3. Salon OWNER value         (ownerEditable keys only; clamped to min/max; lower-only keys are
 *                                 clamped to ≤ the effective admin value, and the owner is notified)
 *   4. Salon admin value
 *   5. Global admin value
 *   6. Code default
 *
 * Next-day keys: a ConfigValue row written for a `next_day` key carries `effectiveFrom` (the next
 * business-day start, see time.ts `nextBusinessDayStart`) and the value it replaces (`prevValue`).
 * Until `opts.now` reaches `effectiveFrom`, the row resolves to `prevValue` (or to "no row").
 */
import type { Millis } from '../types';
import { CONFIG_DEFAULTS, CONFIG_DEFINITIONS, CONFIG_KEYS, ConfigDefinition, ConfigKey, ConfigScalar, ConfigValues } from './catalogue';

/** A stored value (a ConfigValue row). Plain scalars are accepted as shorthand for `{ value }`. */
export interface ConfigEntry<V = unknown> {
  value: V;
  /** Admin rows only. */
  locked?: boolean;
  /** For next-day keys: the value in force until `effectiveFrom`. Omit = no row before then. */
  prevValue?: V;
  effectiveFrom?: Millis | null;
}
/** A raw stored value (JSON from the DB: a scalar, or a ConfigEntry). Coerced and validated on read. */
export type ConfigInput = ConfigScalar | ConfigEntry | unknown;
export type ConfigValueMap = Partial<Record<ConfigKey, ConfigInput>>;
export type ConfigLockMap = Partial<Record<ConfigKey, boolean>>;

export type ResolvedSource = 'GLOBAL_LOCKED' | 'SALON_ADMIN_LOCKED' | 'SALON_OWNER' | 'SALON_ADMIN' | 'GLOBAL_ADMIN' | 'DEFAULT';

export interface ResolvedKeyMeta {
  source: ResolvedSource;
  /** True when an admin lock decides the value ("Set by QCut" for owners). */
  locked: boolean;
  /** The value an admin would give without the owner (steps 4–6, or the lock). */
  adminValue: ConfigScalar;
  /** The owner's stored value, if any (for display in owner settings). */
  ownerValue?: ConfigScalar;
  /** Owner value hidden by a lock (kept, not deleted). */
  ownerMasked: boolean;
  /** Owner value clamped to bounds or to the admin value; notify the owner (BR-24 vector b). */
  ownerClamped: boolean;
}

export interface ResolvedConfig {
  values: ConfigValues;
  meta: Record<ConfigKey, ResolvedKeyMeta>;
}

export interface ResolveOptions {
  /** Evaluate next-day rows at this instant. Omitted = every row is treated as already effective. */
  now?: Millis;
}

function isEntry(v: unknown): v is ConfigEntry {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && 'value' in (v as object);
}

const hmToMin = (s: string) => {
  const m = /^(\d{2}):(\d{2})$/.exec(s);
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};

/** Coerce a raw stored value to the key's type. Returns undefined when it can't be used. */
export function coerceConfigValue(def: ConfigDefinition, raw: unknown): ConfigScalar | undefined {
  switch (def.type) {
    case 'boolean':
      return typeof raw === 'boolean' ? raw : raw === 'true' ? true : raw === 'false' ? false : undefined;
    case 'int':
    case 'number': {
      const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
      if (!Number.isFinite(n)) return undefined;
      return def.type === 'int' ? Math.round(n) : n;
    }
    case 'time':
      return typeof raw === 'string' && Number.isFinite(hmToMin(raw)) ? raw : undefined;
    case 'enumList':
    case 'channelSet': {
      if (!Array.isArray(raw)) return undefined;
      const opts = def.options ?? [];
      if (!raw.every((x) => typeof x === 'string' && opts.includes(x))) return undefined;
      return [...new Set(raw as string[])].sort((a, b) => opts.indexOf(a) - opts.indexOf(b)) as ConfigScalar;
    }
  }
}

/** Is the value inside the key's bounds? */
export function inBounds(def: ConfigDefinition, v: ConfigScalar): boolean {
  if (def.type === 'int' || def.type === 'number') {
    const n = v as number;
    return (def.min === undefined || n >= (def.min as number)) && (def.max === undefined || n <= (def.max as number));
  }
  if (def.type === 'time') {
    const n = hmToMin(v as string);
    return (def.min === undefined || n >= hmToMin(def.min as string)) && (def.max === undefined || n <= hmToMin(def.max as string));
  }
  return true;
}

/** Clamp to bounds (numbers and times). */
export function clampToBounds(def: ConfigDefinition, v: ConfigScalar): ConfigScalar {
  if (def.type === 'int' || def.type === 'number') {
    let n = v as number;
    if (def.min !== undefined) n = Math.max(def.min as number, n);
    if (def.max !== undefined) n = Math.min(def.max as number, n);
    return n;
  }
  if (def.type === 'time') {
    const n = hmToMin(v as string);
    if (def.min !== undefined && n < hmToMin(def.min as string)) return def.min as string;
    if (def.max !== undefined && n > hmToMin(def.max as string)) return def.max as string;
  }
  return v;
}

interface Unwrapped {
  value: ConfigScalar;
  locked: boolean;
}

function unwrap(def: ConfigDefinition, input: ConfigInput | undefined, now: Millis | undefined): Unwrapped | undefined {
  if (input === undefined || input === null) return undefined;
  let raw: unknown;
  let locked = false;
  if (isEntry(input)) {
    locked = !!input.locked;
    const pending = input.effectiveFrom != null && now !== undefined && now < input.effectiveFrom;
    if (pending) {
      if (!('prevValue' in input) || input.prevValue === undefined) return locked ? { value: undefined as never, locked } : undefined;
      raw = input.prevValue;
    } else raw = input.value;
  } else raw = input;
  const v = coerceConfigValue(def, raw);
  if (v === undefined) return locked ? { value: undefined as never, locked } : undefined;
  return { value: clampToBounds(def, v), locked };
}

/** Compare for lower-only clamping. */
function greaterThan(def: ConfigDefinition, a: ConfigScalar, b: ConfigScalar): boolean {
  if (def.type === 'int' || def.type === 'number') return (a as number) > (b as number);
  if (def.type === 'time') return hmToMin(a as string) > hmToMin(b as string);
  return false;
}

function resolveKey(
  key: ConfigKey,
  globalValues: ConfigValueMap,
  globalLocks: ConfigLockMap,
  salonAdminValues: ConfigValueMap,
  salonOwnerValues: ConfigValueMap,
  now: Millis | undefined,
): { value: ConfigScalar; meta: ResolvedKeyMeta } {
  const def = CONFIG_DEFINITIONS[key];
  const salonScoped = def.scopes.includes('SALON');
  const dflt = def.default as ConfigScalar;
  const g = unwrap(def, globalValues[key], now);
  const gLocked = !!globalLocks[key] || !!g?.locked;
  const sa = salonScoped ? unwrap(def, salonAdminValues[key], now) : undefined;
  const ow = salonScoped && def.ownerEditable ? unwrap(def, salonOwnerValues[key], now) : undefined;
  const ownerValue = ow?.value;
  const base = { ownerValue, ownerMasked: false, ownerClamped: false };

  // 1. Global admin locked. A lock with no (usable) value locks the code default.
  if (gLocked) {
    const value = g?.value !== undefined ? g.value : dflt;
    return { value, meta: { ...base, source: 'GLOBAL_LOCKED', locked: true, adminValue: value, ownerMasked: ownerValue !== undefined } };
  }
  // 2. Salon admin locked.
  if (sa?.locked && sa.value !== undefined) {
    return { value: sa.value, meta: { ...base, source: 'SALON_ADMIN_LOCKED', locked: true, adminValue: sa.value, ownerMasked: ownerValue !== undefined } };
  }
  // Steps 4–6 give the effective admin value.
  let adminValue: ConfigScalar = dflt;
  let adminSource: ResolvedSource = 'DEFAULT';
  if (sa?.value !== undefined) {
    adminValue = sa.value;
    adminSource = 'SALON_ADMIN';
  } else if (g?.value !== undefined) {
    adminValue = g.value;
    adminSource = 'GLOBAL_ADMIN';
  }
  // 3. Owner value.
  if (ownerValue !== undefined) {
    const rawOwner = isEntry(salonOwnerValues[key]) ? (salonOwnerValues[key] as ConfigEntry).value : salonOwnerValues[key];
    const coerced = coerceConfigValue(def, rawOwner);
    let value = ownerValue;
    let clamped = coerced !== undefined && !inBounds(def, coerced);
    if (def.ownerDirection === 'lower' && greaterThan(def, value, adminValue)) {
      value = adminValue;
      clamped = true;
    }
    return { value, meta: { ...base, source: 'SALON_OWNER', locked: false, adminValue, ownerClamped: clamped } };
  }
  return { value: adminValue, meta: { ...base, source: adminSource, locked: false, adminValue } };
}

/**
 * Resolve every key for one salon (pass empty salon maps for the global view).
 * @param globalValues     Global ADMIN rows (`ConfigValue` scope GLOBAL, source ADMIN).
 * @param globalLocks      Which global rows are locked (may also be given as `locked` on the entry).
 * @param salonAdminValues Salon ADMIN rows (with `locked`).
 * @param salonOwnerValues Salon OWNER rows (never locked).
 */
export function resolveConfig(
  globalValues: ConfigValueMap = {},
  globalLocks: ConfigLockMap = {},
  salonAdminValues: ConfigValueMap = {},
  salonOwnerValues: ConfigValueMap = {},
  opts: ResolveOptions = {},
): ResolvedConfig {
  const values = {} as Record<ConfigKey, ConfigScalar>;
  const meta = {} as Record<ConfigKey, ResolvedKeyMeta>;
  for (const key of CONFIG_KEYS) {
    const r = resolveKey(key, globalValues, globalLocks, salonAdminValues, salonOwnerValues, opts.now);
    values[key] = r.value;
    meta[key] = r.meta;
  }
  return { values: values as unknown as ConfigValues, meta };
}

/** Defaults only (tests, sandbox). */
export function defaultConfig(overrides: Partial<ConfigValues> = {}): ConfigValues {
  return { ...CONFIG_DEFAULTS, ...overrides };
}

export type ConfigWriteError = 'UNKNOWN_KEY' | 'NOT_OWNER_EDITABLE' | 'SCOPE_NOT_ALLOWED' | 'CONFIG_LOCKED' | 'INVALID_VALUE' | 'OUT_OF_RANGE' | 'ABOVE_ADMIN_VALUE';
export type ConfigWriteResult = { ok: true; value: ConfigScalar } | { ok: false; code: ConfigWriteError };

/** Validate an owner write (SAL-05). Vector (c): a salon-admin lock rejects with CONFIG_LOCKED ("Set by QCut"). */
export function validateOwnerConfigWrite(
  key: string,
  raw: unknown,
  globalValues: ConfigValueMap = {},
  globalLocks: ConfigLockMap = {},
  salonAdminValues: ConfigValueMap = {},
  opts: ResolveOptions = {},
): ConfigWriteResult {
  if (!(key in CONFIG_DEFINITIONS)) return { ok: false, code: 'UNKNOWN_KEY' };
  const k = key as ConfigKey;
  const def = CONFIG_DEFINITIONS[k];
  if (!def.ownerEditable || !def.scopes.includes('SALON')) return { ok: false, code: 'NOT_OWNER_EDITABLE' };
  const r = resolveKey(k, globalValues, globalLocks, salonAdminValues, {}, opts.now);
  if (r.meta.locked) return { ok: false, code: 'CONFIG_LOCKED' };
  const v = coerceConfigValue(def, raw);
  if (v === undefined) return { ok: false, code: 'INVALID_VALUE' };
  if (!inBounds(def, v)) return { ok: false, code: 'OUT_OF_RANGE' };
  if (def.ownerDirection === 'lower' && greaterThan(def, v, r.meta.adminValue)) return { ok: false, code: 'ABOVE_ADMIN_VALUE' };
  return { ok: true, value: v };
}

/** Validate an admin write at a scope (ADM-02). */
export function validateAdminConfigWrite(key: string, scope: 'GLOBAL' | 'SALON', raw: unknown): ConfigWriteResult {
  if (!(key in CONFIG_DEFINITIONS)) return { ok: false, code: 'UNKNOWN_KEY' };
  const def = CONFIG_DEFINITIONS[key as ConfigKey];
  if (!def.scopes.includes(scope)) return { ok: false, code: 'SCOPE_NOT_ALLOWED' };
  const v = coerceConfigValue(def, raw);
  if (v === undefined) return { ok: false, code: 'INVALID_VALUE' };
  if (!inBounds(def, v)) return { ok: false, code: 'OUT_OF_RANGE' };
  return { ok: true, value: v };
}

/** Salon response buffer steps, in the order they must fire (each no earlier than the one before). */
export const PRESENCE_STEP_KEYS = ['presence.ping_after_min', 'presence.freeze_after_min', 'presence.join_block_after_min'] as const;

/** ping ≤ not-responding ≤ joins blocked. False when a write would put the steps out of order. */
export function presenceStepsInOrder(v: Pick<ConfigValues, (typeof PRESENCE_STEP_KEYS)[number]>): boolean {
  return v['presence.ping_after_min'] <= v['presence.freeze_after_min'] && v['presence.freeze_after_min'] <= v['presence.join_block_after_min'];
}

/** The subset of effective values sent to clients (GET /config/client). */
export function clientConfig(values: ConfigValues): Partial<ConfigValues> {
  const out: Partial<Record<ConfigKey, ConfigScalar>> = {};
  for (const key of CONFIG_KEYS) if (CONFIG_DEFINITIONS[key].clientVisible) out[key] = values[key];
  return out as Partial<ConfigValues>;
}
