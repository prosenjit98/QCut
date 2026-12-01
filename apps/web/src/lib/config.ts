/**
 * Config catalogue helpers for the admin editors (ADM-02, PRD §4.9, BR-24). Every key, type, bound, scope and
 * description comes from the shared catalogue (`CONFIG_CATALOGUE`); nothing here hardcodes config keys.
 */
import { CONFIG_CATALOGUE, CONFIG_DEFINITIONS, isConfigKey, PRESENCE_STEP_KEYS, presenceStepsInOrder, validateAdminConfigWrite, type ConfigDefinition, type ConfigKey, type ConfigScope, type ConfigValues } from '@qcut/shared';
import { salonTypeLabel } from './format';

export const ALL_DEFS = CONFIG_CATALOGUE as readonly ConfigDefinition[];
export const EXPOSED_DEFS = ALL_DEFS.filter((d) => d.exposed);
export const TUNABLE_DEFS = ALL_DEFS.filter((d) => !d.exposed);
export const defFor = (key: string): ConfigDefinition | undefined => (isConfigKey(key) ? CONFIG_DEFINITIONS[key as ConfigKey] : undefined);

const GROUP_LABELS: Record<string, string> = {
  queue: 'Queue',
  abuse: 'Abuse & misses',
  feedback: 'Feedback',
  ratings: 'Ratings',
  discovery: 'Discovery',
  salon_types: 'Salon types',
  verification: 'Verification',
  notify: 'Notifications',
  eta: 'Wait estimates',
  otp: 'OTP',
  auth: 'Sessions',
  travel: 'Travel',
  presence: 'Salon response buffer (owner presence)',
  location: 'Location',
  join: 'Joins',
  misses: 'Misses',
  devices: 'Devices',
  sweeper: 'Sweeper',
  stats: 'Statistics',
};
export const groupOf = (key: string) => key.split('.')[0];
export const groupLabel = (g: string) => GROUP_LABELS[g] ?? g.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

/** Group definitions by key prefix, keeping catalogue order. */
export function groupDefs(defs: readonly ConfigDefinition[]): { group: string; label: string; defs: ConfigDefinition[] }[] {
  const out: { group: string; label: string; defs: ConfigDefinition[] }[] = [];
  for (const d of defs) {
    const g = groupOf(d.key);
    let bucket = out.find((b) => b.group === g);
    if (!bucket) out.push((bucket = { group: g, label: groupLabel(g), defs: [] }));
    bucket.defs.push(d);
  }
  return out;
}

const optionLabel = (key: string, o: string) => (key.startsWith('salon_types') ? salonTypeLabel(o) : o === 'WHATSAPP' ? 'WhatsApp' : o);

/** Human value: On/Off, "5 min", "Barbershop, Beauty parlour", "None". */
export function formatValue(def: ConfigDefinition | undefined, v: unknown): string {
  if (v === undefined || v === null) return '—';
  if (!def) return typeof v === 'object' ? JSON.stringify(v) : String(v);
  switch (def.type) {
    case 'boolean':
      return v === true ? 'On' : v === false ? 'Off' : String(v);
    case 'int':
    case 'number':
      return `${v}${def.unit ? ` ${def.unit}` : ''}`;
    case 'time':
      return `${v} IST`;
    case 'enumList':
    case 'channelSet':
      return Array.isArray(v) ? (v.length ? v.map((o) => optionLabel(def.key, String(o))).join(', ') : 'None') : String(v);
  }
}

export function boundsLabel(def: ConfigDefinition): string | null {
  if (def.min === undefined && def.max === undefined) return null;
  return `${def.min ?? '…'}–${def.max ?? '…'}${def.unit ? ` ${def.unit}` : ''}`;
}

export const scopesLabel = (def: ConfigDefinition) => def.scopes.map((s) => (s === 'GLOBAL' ? 'Global' : 'Salon')).join(' + ');

export const sameValue = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Client-side check mirroring the API (`validateAdminConfigWrite`). Returns an error message or null. */
export function validateValue(key: string, scope: ConfigScope, value: unknown): string | null {
  const def = defFor(key);
  if (!def) return 'Unknown setting.';
  if ((def.type === 'int' || def.type === 'number') && (value === '' || value === null || value === undefined)) return 'Enter a number.';
  const r = validateAdminConfigWrite(key, scope as 'GLOBAL' | 'SALON', value);
  if (r.ok) {
    if (def.type === 'int' && typeof value === 'number' && !Number.isInteger(value)) return 'Whole numbers only.';
    return null;
  }
  switch (r.code) {
    case 'OUT_OF_RANGE':
      return `Must be between ${boundsLabel(def)}.`;
    case 'SCOPE_NOT_ALLOWED':
      return `This setting can only be set at ${scopesLabel(def)} scope.`;
    case 'INVALID_VALUE':
      return def.type === 'time' ? 'Use HH:mm.' : 'Not a valid value.';
    default:
      return 'Not a valid value.';
  }
}

/** Coerce an editor value (strings from inputs) to the key's type for sending. */
export function toWireValue(def: ConfigDefinition, v: unknown): unknown {
  if ((def.type === 'int' || def.type === 'number') && typeof v === 'string') return v.trim() === '' ? '' : Number(v);
  return v;
}

export const SOURCE_LABEL: Record<string, string> = {
  GLOBAL_LOCKED: 'Global · locked',
  SALON_ADMIN_LOCKED: 'Salon admin · locked',
  SALON_OWNER: 'Owner',
  SALON_ADMIN: 'Salon admin',
  GLOBAL_ADMIN: 'Global',
  DEFAULT: 'Default',
};

export { optionLabel };

// ---------------------------------------------------------------- salon response buffer (presence.* steps)

const STEP_INDEX = new Map<string, number>(PRESENCE_STEP_KEYS.map((k, i) => [k, i]));

/**
 * The three steps must stay ping ≤ not responding ≤ joins blocked, and the API checks every single write. When
 * several steps change together, send lowered steps first (ping → joins) and raised steps after (joins → ping):
 * every intermediate state then stays in order, so no write is rejected half-way through a save.
 */
export function orderForSave<T extends { key: string }>(changes: T[], newValue: (c: T) => number, currentValue: (key: string) => number): T[] {
  const rest = changes.filter((c) => !STEP_INDEX.has(c.key));
  const steps = changes.filter((c) => STEP_INDEX.has(c.key));
  const lowered = steps.filter((c) => newValue(c) < currentValue(c.key)).sort((a, b) => STEP_INDEX.get(a.key)! - STEP_INDEX.get(b.key)!);
  const raised = steps.filter((c) => newValue(c) >= currentValue(c.key)).sort((a, b) => STEP_INDEX.get(b.key)! - STEP_INDEX.get(a.key)!);
  return [...rest, ...lowered, ...raised];
}

/** Message when the steps would end up out of order (null when fine). */
export function presenceOrderError(values: Pick<ConfigValues, (typeof PRESENCE_STEP_KEYS)[number]>): string | null {
  if (presenceStepsInOrder(values)) return null;
  return `Keep the salon response steps in order: ping (${values['presence.ping_after_min']} min) ≤ not responding (${values['presence.freeze_after_min']} min) ≤ joins blocked (${values['presence.join_block_after_min']} min).`;
}
