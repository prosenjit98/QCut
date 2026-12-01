/**
 * Config catalogue (§4.9). ConfigDefinition lives in code; ConfigValue rows live in the DB.
 * 25 admin-exposed keys (`exposed: true`) + internal tunables (`exposed: false`).
 * Feature flags are boolean keys with `flag: true` in the same model.
 */
import type { ConfigScope, PaidChannel, SalonType } from '../types';

export type ConfigType = 'boolean' | 'int' | 'number' | 'time' | 'enumList' | 'channelSet';
export type OwnerDirection = 'any' | 'lower';
export type ConfigEffect = 'live' | 'next_day';

/** Typed effective values. Every key in the catalogue appears here exactly once. */
export interface ConfigValues {
  // ---- admin-exposed (25) ----
  'queue.remote_join.enabled': boolean;
  'queue.auto_call': boolean;
  'queue.missed_grace_min': number;
  'queue.max_per_chair': number;
  'queue.join_radius_km': number;
  'queue.near_minutes': number;
  'queue.rejoin_after': number;
  'queue.rejoin_window_min': number;
  'queue.last_join_before_close_min': number;
  'queue.party_size_max': number;
  'queue.auto_miss_on_grace_expiry': boolean;
  'queue.day_cutover': string;
  'abuse.auto_block.enabled': boolean;
  'abuse.miss_limit': number;
  'feedback.enabled': boolean;
  'ratings.show_in_discovery': boolean;
  'discovery.map.enabled': boolean;
  'salon_types.enabled': SalonType[];
  'verification.required_before_listing': boolean;
  'notify.turn_fallback': PaidChannel[];
  'eta.show': boolean;
  'engagement.reels.enabled': boolean;
  'presence.ping_after_min': number;
  'presence.freeze_after_min': number;
  'presence.join_block_after_min': number;
  // ---- internal tunables ----
  'otp.ttl_min': number;
  'otp.whatsapp_to_sms_sec': number;
  'otp.max_sends': number;
  'otp.send_window_min': number;
  'otp.resend_min_sec': number;
  'otp.max_attempts': number;
  'otp.ip_hourly_cap': number;
  'otp.global_hourly_cap': number;
  'auth.refresh_idle_days': number;
  'auth.access_ttl_min': number;
  'travel.min_per_km': number;
  'travel.cap_min': number;
  'queue.undo_window_sec': number;
  'queue.nudge_interval_min': number;
  'queue.return_hold_sec': number;
  'queue.owner_miss_window_max_min': number;
  'queue.give_up_window_min': number;
  'queue.stale_after_min': number;
  'queue.closing_wait_min': number;
  'queue.auto_close_idle_min': number;
  'queue.near_travel_margin_min': number;
  'queue.note_max_chars': number;
  'queue.walk_in_name_max_chars': number;
  'presence.heartbeat_sec': number;
  'presence.auto_miss_within_min': number;
  'notify.turn_ack_timeout_sec': number;
  'location.fix_max_age_sec': number;
  'location.verified_accuracy_m': number;
  'location.im_here_radius_m': number;
  'location.im_here_accuracy_cap_m': number;
  'location.pin_accuracy_m': number;
  'location.no_fix_cap': number;
  'location.duplicate_radius_m': number;
  'eta.learn_samples': number;
  'eta.learn_min_service_min': number;
  'eta.learn_max_service_min': number;
  'eta.learn_active_after': number;
  'eta.offline_widen_pct': number;
  'join.max_per_24h': number;
  'join.same_salon_cooldown_min': number;
  'misses.warning_at': number;
  'abuse.window_days': number;
  'abuse.cooloff_days': number;
  'feedback.window_h': number;
  'feedback.prompt_after_min': number;
  'feedback.edit_days': number;
  'ratings.min_count': number;
  'feedback.comment_max_chars': number;
  'devices.owner_max': number;
  'devices.customer_max': number;
  'sweeper.interval_sec': number;
  'stats.missed_rate_days': number;
}

export type ConfigKey = keyof ConfigValues;
export type ConfigScalar = ConfigValues[ConfigKey];

export interface ConfigDefinition<K extends ConfigKey = ConfigKey> {
  key: K;
  type: ConfigType;
  default: ConfigValues[K];
  /** Numeric bounds, or "HH:mm" bounds for `time`. */
  min?: number | string;
  max?: number | string;
  /** Allowed members for `enumList` / `channelSet`. */
  options?: readonly string[];
  scopes: readonly ConfigScope[];
  ownerEditable: boolean;
  ownerDirection: OwnerDirection;
  effective: ConfigEffect;
  /** Shown in the admin catalogue (the 21 keys). Internal tunables are false. */
  exposed: boolean;
  /** Sent to mobile/web clients (GET /config/client). */
  clientVisible: boolean;
  /** A feature flag (an optional feature's on/off switch). */
  flag: boolean;
  unit?: string;
  description: string;
}

type Def<K extends ConfigKey> = Omit<ConfigDefinition<K>, 'key' | 'ownerEditable' | 'ownerDirection' | 'effective' | 'exposed' | 'clientVisible' | 'flag'> &
  Partial<Pick<ConfigDefinition<K>, 'ownerEditable' | 'ownerDirection' | 'effective' | 'exposed' | 'clientVisible' | 'flag'>>;

const GS: readonly ConfigScope[] = ['GLOBAL', 'SALON'];
const G: readonly ConfigScope[] = ['GLOBAL'];

function exposed<K extends ConfigKey>(key: K, d: Def<K>): ConfigDefinition<K> {
  return {
    key,
    ownerEditable: false,
    ownerDirection: 'any',
    effective: 'live',
    exposed: true,
    clientVisible: false,
    flag: false,
    ...d,
  };
}
function internal<K extends ConfigKey>(key: K, d: Omit<Def<K>, 'scopes'> & { scopes?: readonly ConfigScope[] }): ConfigDefinition<K> {
  return exposed(key, { ...d, scopes: d.scopes ?? G, exposed: false } as Def<K>);
}

/** The full catalogue, in admin display order. */
export const CONFIG_CATALOGUE = [
  // ------------------------------------------------------------------ 25 admin-exposed keys
  exposed('queue.remote_join.enabled', { type: 'boolean', default: true, scopes: GS, flag: true, clientVisible: true, description: 'Admin kill switch for online (app) joins. Owners use the daily "Stop online joins" toggle instead.' }),
  exposed('queue.auto_call', { type: 'boolean', default: true, scopes: GS, ownerEditable: true, clientVisible: true, description: 'Call the next callable entry automatically when a chair frees up. Off = owner taps Call next.' }),
  exposed('queue.missed_grace_min', { type: 'int', default: 5, min: 2, max: 30, unit: 'min', scopes: GS, ownerEditable: true, clientVisible: true, description: 'Grace after a call before the entry can be marked missed. Snapshotted on the entry at join.' }),
  exposed('queue.max_per_chair', { type: 'int', default: 10, min: 2, max: 30, scopes: GS, ownerEditable: true, ownerDirection: 'lower', description: 'Line limit = value × active chairs. Owners may only lower it.' }),
  exposed('queue.join_radius_km', { type: 'number', default: 6, min: 0.5, max: 15, unit: 'km', scopes: GS, clientVisible: true, description: 'Soft join radius (L4). A join is refused only if distance − accuracy > radius.' }),
  exposed('queue.near_minutes', { type: 'int', default: 25, min: 10, max: 60, unit: 'min', scopes: GS, description: 'An entry becomes Near when its ETA lower bound ≤ max(this, travel + 5).' }),
  exposed('queue.rejoin_after', { type: 'int', default: 2, min: 0, max: 5, scopes: GS, description: 'K: Back in line places a missed entry behind K uncalled entries. Snapshotted.' }),
  exposed('queue.rejoin_window_min', { type: 'int', default: 60, min: 0, max: 240, unit: 'min', scopes: GS, description: 'How long a MISSED entry stays rejoinable (0 = no rejoin; finalised at once). Snapshotted.' }),
  exposed('queue.last_join_before_close_min', { type: 'int', default: 30, min: 0, max: 120, unit: 'min', scopes: GS, description: 'Online joins stop this long before the scheduled closing time.' }),
  exposed('queue.party_size_max', { type: 'int', default: 3, min: 1, max: 6, scopes: GS, clientVisible: true, description: 'Maximum party size per entry (1 = party size off).' }),
  exposed('queue.auto_miss_on_grace_expiry', { type: 'boolean', default: false, scopes: GS, flag: true, description: 'Mark MISSED automatically when grace expires, only if the owner was present within 2 min.' }),
  exposed('queue.day_cutover', { type: 'time', default: '04:00', min: '02:00', max: '05:00', scopes: GS, effective: 'next_day', clientVisible: true, description: 'Business-day boundary (IST). Changes take effect from the next business day.' }),
  exposed('abuse.auto_block.enabled', { type: 'boolean', default: false, scopes: G, flag: true, description: 'Auto cool-off after miss_limit misses in 30 days. Off until the data says otherwise (D7).' }),
  exposed('abuse.miss_limit', { type: 'int', default: 3, min: 2, max: 10, scopes: G, description: 'Misses in 30 days that trigger the cool-off when auto-block is on.' }),
  exposed('feedback.enabled', { type: 'boolean', default: true, scopes: GS, flag: true, clientVisible: true, description: 'Rate your visit (FBK-01).' }),
  exposed('ratings.show_in_discovery', { type: 'boolean', default: true, scopes: GS, flag: true, clientVisible: true, description: 'Show the public rating average and count (from 5 ratings) (L6).' }),
  exposed('discovery.map.enabled', { type: 'boolean', default: true, scopes: G, flag: true, clientVisible: true, description: 'Map view in Explore (DSC-02).' }),
  exposed('salon_types.enabled', { type: 'enumList', default: ['MALE', 'FEMALE', 'UNISEX'], options: ['MALE', 'FEMALE', 'UNISEX'], scopes: G, effective: 'next_day', clientVisible: true, description: 'Salon types that can register and take joins.' }),
  exposed('verification.required_before_listing', { type: 'boolean', default: true, scopes: G, flag: true, description: 'Only VERIFIED salons are listed and take online joins.' }),
  exposed('notify.turn_fallback', { type: 'channelSet', default: ['WHATSAPP', 'SMS'], options: ['WHATSAPP', 'SMS'], scopes: G, clientVisible: true, description: 'Paid channels allowed for the turn-alert fallback (empty = none).' }),
  exposed('eta.show', { type: 'boolean', default: true, scopes: GS, flag: true, clientVisible: true, description: 'Show wait ranges to customers.' }),
  exposed('engagement.reels.enabled', { type: 'boolean', default: true, scopes: GS, flag: true, clientVisible: true, description: 'Reels while you wait on My Queue (salon links first, then QCut picks).' }),
  // Salon response buffer (BR-16): how long the owner app may stay silent before each step. Steps must stay in order.
  exposed('presence.ping_after_min', { type: 'number', default: 3, min: 1, max: 30, scopes: GS, unit: 'min', description: 'Salon response buffer, step 1: owner app silent this long → QCut quietly pings the owner’s phone.' }),
  exposed('presence.freeze_after_min', { type: 'number', default: 5, min: 1, max: 60, scopes: GS, unit: 'min', description: 'Salon response buffer, step 2: silent this long → customers see "Salon not responding"; calls and grace timers pause.' }),
  exposed('presence.join_block_after_min', { type: 'number', default: 10, min: 1, max: 120, scopes: GS, unit: 'min', description: 'Salon response buffer, step 3: silent this long → new online joins are blocked.' }),

  // ------------------------------------------------------------------ internal tunables
  internal('otp.ttl_min', { type: 'int', default: 5, min: 1, max: 15, unit: 'min', description: 'OTP validity.' }),
  internal('otp.whatsapp_to_sms_sec', { type: 'int', default: 20, min: 5, max: 120, unit: 's', description: 'Fall back from WhatsApp to SMS if not delivered.' }),
  internal('otp.max_sends', { type: 'int', default: 4, min: 1, max: 10, description: 'Sends per phone per window (1 + 3 resends).' }),
  internal('otp.send_window_min', { type: 'int', default: 15, min: 5, max: 60, unit: 'min', description: 'OTP send window.' }),
  internal('otp.resend_min_sec', { type: 'int', default: 30, min: 10, max: 300, unit: 's', description: 'Minimum gap between sends.', clientVisible: true }),
  internal('otp.max_attempts', { type: 'int', default: 5, min: 1, max: 10, description: 'Wrong-code attempts per challenge.' }),
  internal('otp.ip_hourly_cap', { type: 'int', default: 30, min: 1, max: 10000, description: 'OTP sends per IP per hour (alert when hit).' }),
  internal('otp.global_hourly_cap', { type: 'int', default: 2000, min: 1, max: 1000000, description: 'OTP sends per hour across QCut (alert when hit).' }),
  internal('auth.refresh_idle_days', { type: 'int', default: 360, min: 1, max: 720, unit: 'd', description: 'Rotating refresh token idle lifetime.' }),
  internal('auth.access_ttl_min', { type: 'int', default: 15, min: 1, max: 60, unit: 'min', description: 'JWT access token lifetime (NFR-09).' }),
  internal('travel.min_per_km', { type: 'number', default: 4, min: 1, max: 15, unit: 'min/km', description: 'Kolkata travel buffer.' }),
  internal('travel.cap_min', { type: 'int', default: 60, min: 0, max: 120, unit: 'min', description: 'Travel buffer cap.' }),
  internal('queue.undo_window_sec', { type: 'int', default: 10, min: 3, max: 60, unit: 's', description: 'Undo snackbar window (QUE-05).', clientVisible: true }),
  internal('queue.nudge_interval_min', { type: 'int', default: 2, min: 1, max: 30, unit: 'min', description: 'Minimum gap between nudges to one entry.' }),
  internal('queue.return_hold_sec', { type: 'int', default: 60, min: 0, max: 600, unit: 's', description: 'Return-to-line hold before the entry can be re-called.' }),
  internal('queue.owner_miss_window_max_min', { type: 'number', default: 2, min: 0, max: 10, unit: 'min', description: 'Not here within min(this, grace/2) of the call is owner-initiated.' }),
  internal('queue.give_up_window_min', { type: 'int', default: 5, min: 0, max: 60, unit: 'min', description: 'Give up later than this after the miss records a miss.' }),
  internal('queue.stale_after_min', { type: 'int', default: 25, min: 5, max: 120, unit: 'min', description: 'No owner action while people wait → stale.' }),
  internal('queue.closing_wait_min', { type: 'int', default: 30, min: 0, max: 120, unit: 'min', description: 'CLOSING waits this long for MISSED entries.' }),
  internal('queue.auto_close_idle_min', { type: 'int', default: 30, min: 5, max: 240, unit: 'min', description: 'Auto-close after hours end and this long without owner action.' }),
  internal('queue.near_travel_margin_min', { type: 'int', default: 5, min: 0, max: 30, unit: 'min', description: 'Near rule uses travel + this.' }),
  internal('queue.note_max_chars', { type: 'int', default: 80, min: 0, max: 200, description: 'Join note length (CUS-01).', clientVisible: true }),
  internal('queue.walk_in_name_max_chars', { type: 'int', default: 20, min: 0, max: 40, description: 'Walk-in first name length (QUE-04).', clientVisible: true }),
  internal('presence.heartbeat_sec', { type: 'int', default: 60, min: 15, max: 300, unit: 's', description: 'Owner foreground heartbeat interval.', clientVisible: true }),
  internal('presence.auto_miss_within_min', { type: 'number', default: 2, min: 0, max: 10, unit: 'min', description: 'Auto-miss needs owner presence within this window.' }),
  internal('notify.turn_ack_timeout_sec', { type: 'int', default: 60, min: 10, max: 600, unit: 's', description: 'Unacknowledged turn push → fallback channel.' }),
  internal('location.fix_max_age_sec', { type: 'int', default: 120, min: 10, max: 600, unit: 's', description: 'Maximum fix age at join / I am here.', clientVisible: true }),
  internal('location.verified_accuracy_m', { type: 'int', default: 500, min: 10, max: 5000, unit: 'm', description: 'Join accuracy needed for VERIFIED trust.' }),
  internal('location.im_here_radius_m', { type: 'int', default: 300, min: 50, max: 2000, unit: 'm', description: 'I am here radius (plus capped accuracy).' }),
  internal('location.im_here_accuracy_cap_m', { type: 'int', default: 300, min: 0, max: 2000, unit: 'm', description: 'Accuracy allowance cap for I am here.' }),
  internal('location.pin_accuracy_m', { type: 'int', default: 50, min: 5, max: 200, unit: 'm', description: 'On-site pin accuracy required (SAL-01, ADM-04).', clientVisible: true }),
  internal('location.no_fix_cap', { type: 'int', default: 2, min: 0, max: 20, description: 'Unconfirmed no-fix entries a salon may hold at once.' }),
  internal('location.duplicate_radius_m', { type: 'int', default: 30, min: 5, max: 200, unit: 'm', description: 'Duplicate-salon pin radius (with a similar name).' }),
  internal('eta.learn_samples', { type: 'int', default: 30, min: 5, max: 200, description: 'Completions used for the learned duration.' }),
  internal('eta.learn_min_service_min', { type: 'int', default: 3, min: 1, max: 30, unit: 'min', description: 'Shortest service accepted for learning.' }),
  internal('eta.learn_max_service_min', { type: 'int', default: 120, min: 30, max: 600, unit: 'min', description: 'Longest service accepted for learning.' }),
  internal('eta.learn_active_after', { type: 'int', default: 8, min: 1, max: 100, description: 'Samples needed before the learned value is used.' }),
  internal('eta.offline_widen_pct', { type: 'int', default: 50, min: 0, max: 300, unit: '%', description: 'Widen the ETA range while the owner is offline.' }),
  internal('join.max_per_24h', { type: 'int', default: 6, min: 1, max: 50, description: 'Joins per customer per rolling 24 h.' }),
  internal('join.same_salon_cooldown_min', { type: 'int', default: 5, min: 0, max: 120, unit: 'min', description: 'Cooldown before re-joining the same salon.' }),
  internal('misses.warning_at', { type: 'int', default: 2, min: 1, max: 10, description: 'Show the gentle miss warning at this 30-day count.', clientVisible: true }),
  internal('abuse.window_days', { type: 'int', default: 30, min: 7, max: 90, unit: 'd', description: 'Miss-count window.' }),
  internal('abuse.cooloff_days', { type: 'int', default: 7, min: 1, max: 60, unit: 'd', description: 'Auto-block cool-off length.' }),
  internal('feedback.window_h', { type: 'int', default: 72, min: 1, max: 720, unit: 'h', description: 'Rating window after Done.' }),
  internal('feedback.prompt_after_min', { type: 'int', default: 20, min: 0, max: 240, unit: 'min', description: 'Rate-your-visit prompt delay after Done.' }),
  internal('feedback.edit_days', { type: 'int', default: 7, min: 0, max: 30, unit: 'd', description: 'Feedback editable for this long.' }),
  internal('ratings.min_count', { type: 'int', default: 5, min: 1, max: 100, description: 'Public rating shown from this many ratings (L6).' }),
  internal('feedback.comment_max_chars', { type: 'int', default: 300, min: 0, max: 2000, description: 'Feedback comment length.', clientVisible: true }),
  internal('devices.owner_max', { type: 'int', default: 2, min: 1, max: 5, description: 'Signed-in devices per owner.' }),
  internal('devices.customer_max', { type: 'int', default: 1, min: 1, max: 5, description: 'Signed-in devices per customer.' }),
  internal('sweeper.interval_sec', { type: 'int', default: 5, min: 1, max: 60, unit: 's', description: 'Sweeper tick interval.' }),
  internal('stats.missed_rate_days', { type: 'int', default: 7, min: 1, max: 90, unit: 'd', description: 'Window for admin missed/removal rates (ADM-01, ADM-03).' }),
] as const satisfies readonly ConfigDefinition[];

export const CONFIG_DEFINITIONS: Readonly<Record<ConfigKey, ConfigDefinition>> = Object.fromEntries(
  CONFIG_CATALOGUE.map((d) => [d.key, d as ConfigDefinition]),
) as Record<ConfigKey, ConfigDefinition>;

export const CONFIG_KEYS = CONFIG_CATALOGUE.map((d) => d.key) as ConfigKey[];
export const EXPOSED_CONFIG_KEYS = CONFIG_CATALOGUE.filter((d) => d.exposed).map((d) => d.key) as ConfigKey[];
export const OWNER_EDITABLE_KEYS = CONFIG_CATALOGUE.filter((d) => (d as ConfigDefinition).ownerEditable).map((d) => d.key) as ConfigKey[];
export const FEATURE_FLAG_KEYS = CONFIG_CATALOGUE.filter((d) => (d as ConfigDefinition).flag).map((d) => d.key) as ConfigKey[];

export const CONFIG_DEFAULTS: ConfigValues = Object.fromEntries(CONFIG_CATALOGUE.map((d) => [d.key, d.default])) as unknown as ConfigValues;

export function isConfigKey(k: string): k is ConfigKey {
  return Object.prototype.hasOwnProperty.call(CONFIG_DEFINITIONS, k);
}

// Compile-time completeness check: every ConfigValues key has a catalogue entry.
type CatalogueKeys = (typeof CONFIG_CATALOGUE)[number]['key'];
type Missing = Exclude<ConfigKey, CatalogueKeys>;
const _complete: Missing extends never ? true : Missing = true;
void _complete;
