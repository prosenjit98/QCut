/** BR-17 join guards + BR-18 join-location trust, evaluated inside the JOIN command. */
import type { ConfigValues } from '../config/catalogue';
import { etaForNewJoin } from '../eta';
import { classifyJoinLocation, JoinLocationResult } from '../geo';
import type { Millis } from '../types';
import { arrivalConfirmed, isActiveEntry, isLineState, lineEntries, ownerNotResponding } from './line';
import type { QueueCommand, QueueDaySnapshot, QueueError } from './types';

type JoinCommand = Extract<QueueCommand, { type: 'JOIN' }>;

const fail = (code: QueueError['code'], details?: QueueError['details']): QueueError => ({ ok: false, code, details });

/**
 * Evaluate every join guard in PRD order. Returns the location classification when the join may
 * proceed, or the first failing guard as a QueueError (each has a specific message, CUS-01).
 */
export function checkJoinGuards(s: QueueDaySnapshot, c: JoinCommand, now: Millis, cfg: ConfigValues): { ok: true; loc: JoinLocationResult } | QueueError {
  const f = c.facts;
  if (f.salonStatus === 'SUSPENDED') return fail('SALON_SUSPENDED');
  if (f.salonStatus === 'ARCHIVED' || f.salonStatus === 'REJECTED') return fail('SALON_NOT_VERIFIED');
  if (cfg['verification.required_before_listing'] && f.salonStatus !== 'VERIFIED') return fail('SALON_NOT_VERIFIED');
  if (!f.salonTypeEnabled) return fail('SALON_TYPE_DISABLED');
  if (!f.zoneEnabled) return fail('ZONE_NOT_ENABLED');
  if (s.status === 'CLOSED' || now >= s.cutoverAt) return fail('QUEUE_CLOSED');
  if (s.status === 'CLOSING') return fail('QUEUE_CLOSING');
  if (!cfg['queue.remote_join.enabled'] || !s.onlineJoins) return fail('ONLINE_JOINS_OFF');
  if (ownerNotResponding(s, now, cfg)) return fail('OWNER_NOT_RESPONDING');
  if (f.customerHasActiveEntry || s.entries.some((e) => e.customerUserId === c.customerUserId && isActiveEntry(e))) return fail('ALREADY_IN_QUEUE');
  if (f.restrictedUntil !== null && now < f.restrictedUntil) return fail('JOIN_RESTRICTED', { until: f.restrictedUntil });
  if (!c.notificationsOk) return fail('NOTIFICATIONS_REQUIRED');
  if (!f.servicesQueueable) return fail('SERVICE_NOT_QUEUEABLE');
  if (f.joinsLast24h >= cfg['join.max_per_24h']) return fail('JOIN_LIMIT_24H', { max: cfg['join.max_per_24h'] });
  if (f.lastJoinAtThisSalon !== null && now - f.lastJoinAtThisSalon < cfg['join.same_salon_cooldown_min'] * 60_000) {
    return fail('JOIN_COOLDOWN', { retryAt: f.lastJoinAtThisSalon + cfg['join.same_salon_cooldown_min'] * 60_000 });
  }
  if (!Number.isInteger(c.partySize) || c.partySize < 1 || c.partySize > cfg['queue.party_size_max']) return fail('PARTY_TOO_LARGE', { max: cfg['queue.party_size_max'] });
  if ((c.note ?? '').length > cfg['queue.note_max_chars']) return fail('NOTE_TOO_LONG', { max: cfg['queue.note_max_chars'] });
  const limit = cfg['queue.max_per_chair'] * s.activeChairs;
  if (lineEntries(s).length >= limit) return fail('QUEUE_FULL', { limit });
  if (s.closesAt !== null) {
    if (now > s.closesAt - cfg['queue.last_join_before_close_min'] * 60_000) return fail('PAST_LAST_JOIN');
    const eta = etaForNewJoin(s, now, cfg);
    if (now + eta.etaMin * 60_000 >= s.closesAt) return fail('CLOSES_BEFORE_TURN');
  }
  const loc = classifyJoinLocation(c.fix, s.salonLocation, now, cfg);
  if (loc.refused) return fail('OUT_OF_RADIUS', { radiusKm: cfg['queue.join_radius_km'] });
  if (loc.noFix) {
    const unconfirmedNoFix = s.entries.filter((e) => isLineState(e.state) && e.noFix && !arrivalConfirmed(e)).length;
    if (unconfirmedNoFix >= cfg['location.no_fix_cap']) return fail('NO_FIX_CAP');
  }
  return { ok: true, loc };
}
